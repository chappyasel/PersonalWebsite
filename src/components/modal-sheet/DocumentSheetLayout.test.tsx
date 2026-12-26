// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const { navigation, sheetLoaded } = vi.hoisted(() => ({
  navigation: { segment: null as string | null },
  sheetLoaded: vi.fn(),
}));
vi.mock("next/navigation", () => ({
  usePathname: () => "/manual",
  useSelectedLayoutSegment: () => navigation.segment,
}));

const headers = {} as never;
const reload = vi.fn();
let idle: (() => void) | undefined;

/** A fresh module each time, since React keeps a lazy component's result. */
async function loadLayout(sheet: () => object) {
  vi.resetModules();
  vi.doMock("~/components/modal-sheet/DocumentSheet", () => {
    sheetLoaded();
    return sheet();
  });
  return (await import("./DocumentSheetLayout")).default;
}
const workingSheet = () => ({
  default: ({ document }: { document: { label: string } }) => (
    <div role="dialog" aria-label={document.label} />
  ),
});

beforeEach(() => {
  vi.clearAllMocks();
  navigation.segment = null;
  idle = undefined;
  vi.stubGlobal("requestIdleCallback", (callback: () => void) => {
    idle = callback;
    return 1;
  });
  vi.stubGlobal("cancelIdleCallback", vi.fn());
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("shows the page without the sheet's code, then fetches it when idle", async () => {
  const Layout = await loadLayout(workingSheet);
  render(<Layout headers={headers}>Page</Layout>);
  expect(screen.getByText("Page")).toBeDefined();
  expect(sheetLoaded).not.toHaveBeenCalled();
  await act(async () => idle?.());
  await waitFor(() => expect(sheetLoaded).toHaveBeenCalledOnce());
});

it("never preloads the sheet on a viewport that opens documents as pages", async () => {
  vi.stubGlobal("matchMedia", () => ({ matches: true }));
  const Layout = await loadLayout(workingSheet);
  render(<Layout headers={headers}>Page</Layout>);
  expect(idle).toBeUndefined();
});

it("opens the sheet for a click that beats the preload", async () => {
  const Layout = await loadLayout(workingSheet);
  navigation.segment = "(.)manual";
  render(<Layout headers={headers}>Document</Layout>);
  expect(
    await screen.findByRole("dialog", { name: "Personal Operating Manual" }),
  ).toBeDefined();
});

it("opens the full page when the sheet's code fails to load", async () => {
  vi.stubGlobal("location", { ...window.location, reload });
  const Layout = await loadLayout(() => {
    throw new Error("chunk failed");
  });
  navigation.segment = "(.)manual";
  render(<Layout headers={headers}>Document</Layout>);
  // A reload keeps the query and anchor the link carried.
  await waitFor(() => expect(reload).toHaveBeenCalledOnce());
});
