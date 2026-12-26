"use client";

import dynamic from "next/dynamic";
import { usePathname, useSelectedLayoutSegment } from "next/navigation";
import { type ReactNode, useEffect } from "react";

import type { DocumentSheetHeaders } from "~/components/modal-sheet/DocumentSheetLoading";
import { prefersFullPage } from "~/components/modal-sheet/sheetRoute";
import { scheduleIdlePreload } from "~/lib/idlePreload";

import "~/styles/daylight.css";

const DOCUMENTS: Record<string, { label: string; href: string }> = {
  "(.)manual": { label: "Personal Operating Manual", href: "/manual" },
  "(.)routine": { label: "Core Daily Routine", href: "/routine" },
  "(.)systems": { label: "Personal Systems", href: "/systems" },
};

// The root layout puts this file on every page, and the sheet's own graph
// (Framer Motion, Radix, the heroes, the photo viewer) is about a third of a
// plain page's JavaScript. It opens only over a page already on screen, so it
// loads after that page is idle. No `loading` here: a click that beats the
// preload keeps the current page until the sheet is ready.
const loadSheet = () => import("~/components/modal-sheet/DocumentSheet");
const DocumentSheet = dynamic(() =>
  loadSheet().catch(() => ({ default: FullPageDocument })),
);

/** The sheet's code didn't arrive, so open the document as its own page. */
function FullPageDocument({ document }: { document: { href: string } }) {
  useEffect(() => window.location.replace(document.href), [document.href]);
  return null;
}

// Keep one shell, its original launch rect, and the scene suspension alive
// while links replace the document inside this slot.
export default function DocumentSheetLayout({
  children,
  headers,
}: {
  children: ReactNode;
  headers: DocumentSheetHeaders;
}) {
  const segment = useSelectedLayoutSegment();
  const pathname = usePathname();
  useEffect(() => {
    // Small viewports load these documents as full pages, never as a sheet.
    if (prefersFullPage()) return;
    return scheduleIdlePreload(() => void loadSheet().catch(() => undefined));
  }, []);
  const document =
    segment === "(.)musings"
      ? { label: "Musings", href: pathname }
      : segment
        ? DOCUMENTS[segment]
        : undefined;
  if (!document) return children;
  return (
    <DocumentSheet document={document} headers={headers}>
      {children}
    </DocumentSheet>
  );
}
