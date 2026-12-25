// @vitest-environment jsdom
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { NuqsTestingAdapter } from "nuqs/adapters/testing";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Book } from "~/lib/books/types";

import { BookPreviewProvider } from "../contexts/BookPreviewContext";
import { BooksGrid } from "./BooksGrid";

const mocks = vi.hoisted(() => ({
  renders: [] as string[],
  setScrolling: (_scrolling: boolean): void => undefined,
  shelf: { data: [] as unknown[] },
  idle: {},
}));

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@tanstack/react-query", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useIsRestoring: () => false,
}));
vi.mock("~/trpc/react", () => ({
  api: {
    books: {
      getAll: { useQuery: () => mocks.shelf },
      searchNotes: { useQuery: () => mocks.idle },
    },
  },
}));
vi.mock("./ReadingStatsPopover", () => ({
  ReadingStatsPopover: ({ children }: { children: ReactNode }) => children,
}));
vi.mock("react-virtuoso", () => ({
  Virtuoso: ({
    data,
    itemContent,
    isScrolling,
  }: {
    data: unknown[];
    itemContent: (index: number, item: unknown) => ReactNode;
    isScrolling: (scrolling: boolean) => void;
  }) => {
    mocks.setScrolling = isScrolling;
    return data.map((item, index) => itemContent(index, item));
  },
}));
// Not memoized, so it renders whenever the grid does.
vi.mock("./BookCard", () => ({
  BookCard: ({
    book,
    isKeyboardFocused,
    onHover,
  }: {
    book: Book;
    isKeyboardFocused: boolean;
    onHover: (bookId: string | null) => void;
  }) => {
    mocks.renders.push(book.id);
    return (
      <button
        data-book-id={book.id}
        data-keyboard-focused={isKeyboardFocused}
        onMouseEnter={() => onHover(book.id)}
      />
    );
  },
}));

const IDS = ["a", "b", "c", "d"];
const BOOKS = IDS.map((id, index) => ({
  id,
  title: id,
  author: id,
  finished: `2026-0${9 - index}-01`,
  abandoned: null,
  tags: [],
  readNumber: 1,
})) as unknown as Book[];

const cover = (id: string) =>
  document.querySelector<HTMLElement>(`[data-book-id="${id}"]`)!;
const focused = () =>
  Array.from(
    document.querySelectorAll<HTMLElement>('[data-keyboard-focused="true"]'),
    (element) => element.dataset.bookId,
  );
const press = (key: string) => fireEvent.keyDown(document.body, { key });
/** The shelf ignores a mouseenter that no pointer movement caused. */
const hover = (id: string) => {
  fireEvent.mouseMove(window, { clientX: 0, clientY: 0 });
  fireEvent.mouseMove(window, { clientX: 50, clientY: 50 });
  fireEvent.mouseEnter(cover(id));
};

const shelf = () => (
  <NuqsTestingAdapter>
    <BookPreviewProvider>
      <BooksGrid initialBooks={BOOKS} />
    </BookPreviewProvider>
  </NuqsTestingAdapter>
);
let view: ReturnType<typeof render>;

beforeEach(() => {
  mocks.shelf.data = BOOKS;
  window.scrollBy = vi.fn() as unknown as typeof window.scrollBy;
  view = render(shelf());
  mocks.renders.length = 0;
});
afterEach(cleanup);

describe("BooksGrid focus", () => {
  it("renders nothing when the pointer crosses covers", () => {
    hover("b");
    hover("c");

    expect(mocks.renders).toEqual([]);
    expect(focused()).toEqual([]);
  });

  it("starts the arrow keys from the hovered cover", () => {
    hover("b");
    press("ArrowRight");

    expect(focused()).toEqual(["c"]);
  });

  it("renders only the covers whose ring changes", () => {
    press("ArrowRight");
    expect(mocks.renders).toEqual(["a"]);
    mocks.renders.length = 0;

    press("ArrowRight");
    expect(mocks.renders.sort()).toEqual(["a", "b"]);
    expect(focused()).toEqual(["b"]);
  });

  it("hides the ring on hover and on Escape", () => {
    press("ArrowRight");
    hover("c");
    expect(focused()).toEqual([]);

    press("ArrowRight");
    expect(focused()).toEqual(["d"]);
    press("Escape");
    expect(focused()).toEqual([]);
  });

  it("scrolls a cover into view for the keyboard, never for the pointer", () => {
    vi.spyOn(cover("b"), "getBoundingClientRect").mockReturnValue({
      top: 5000,
      bottom: 5200,
    } as DOMRect);

    hover("b");
    expect(window.scrollBy).not.toHaveBeenCalled();

    hover("a");
    press("ArrowRight");
    expect(window.scrollBy).toHaveBeenCalledOnce();
  });

  it("keeps the focus without scrolling back when other books leave", () => {
    vi.spyOn(cover("b"), "getBoundingClientRect").mockReturnValue({
      top: 5000,
      bottom: 5200,
    } as DOMRect);
    press("ArrowRight");
    press("ArrowRight");
    expect(window.scrollBy).toHaveBeenCalledOnce();

    mocks.shelf.data = BOOKS.slice(1);
    view.rerender(shelf());
    expect(focused()).toEqual(["b"]);
    expect(window.scrollBy).toHaveBeenCalledOnce();

    press("ArrowRight");
    expect(focused()).toEqual(["c"]);
  });

  it("drops the ring when the focused book leaves", () => {
    press("ArrowRight");
    mocks.shelf.data = BOOKS.slice(1);
    view.rerender(shelf());

    expect(focused()).toEqual([]);
    press("ArrowRight");
    expect(focused()).toEqual(["b"]);
  });

  it("renders nothing when a scroll starts or stops", () => {
    act(() => mocks.setScrolling(true));
    act(() => mocks.setScrolling(false));

    expect(mocks.renders).toEqual([]);
  });
});
