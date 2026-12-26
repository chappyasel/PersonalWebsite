"use client";

import { type ReactNode, Suspense } from "react";

import DaylightSheet from "~/components/daylight/DaylightSheet";
import DocumentSheetContent from "~/components/modal-sheet/DocumentSheetContent";
import DocumentSheetLoading, {
  type DocumentSheetHeaders,
} from "~/components/modal-sheet/DocumentSheetLoading";
import DocumentSheetNavigation from "~/components/modal-sheet/DocumentSheetNavigation";

/** The open sheet around a document. `DocumentSheetLayout` loads it on
 * demand, so nothing here may be imported by a module every page carries. */
export default function DocumentSheet({
  document,
  headers,
  children,
}: {
  document: { label: string; href: string };
  headers: DocumentSheetHeaders;
  children: ReactNode;
}) {
  return (
    <DaylightSheet label={document.label} expandHref={document.href}>
      {/* Keep this boundary unkeyed so later transitions retain the current
          document until its replacement is ready. The shell can mount while
          the first document loads, and navigation waits for actual content. */}
      <Suspense
        fallback={
          <DocumentSheetLoading
            label={document.label}
            href={document.href}
            headers={headers}
          />
        }
      >
        <DocumentSheetNavigation documentPath={document.href}>
          <DocumentSheetContent key={document.href}>
            {children}
          </DocumentSheetContent>
        </DocumentSheetNavigation>
      </Suspense>
    </DaylightSheet>
  );
}
