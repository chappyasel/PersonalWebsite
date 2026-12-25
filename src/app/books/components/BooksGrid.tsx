"use client";

import { useKeyboardNavigation } from "../hooks/useKeyboardNavigation";
import { searchParamsParsers } from "../lib/searchParams";
import {
  groupShelf,
  narrowShelf,
  searchShelf,
  sectionCountLabel,
  sortShelf,
} from "../lib/shelf";
import { type ShelfFocusStore, useShelfFocusRing } from "../lib/shelfFocus";
import { BOOK_SIZE_WIDTHS, type BookSize, DEFAULT_BOOK_SIZE } from "../lib/size";
import { resolveSort } from "../lib/sort";
import { keepPreviousData, useIsRestoring } from "@tanstack/react-query";
import { AnimatePresence, motion } from "framer-motion";
import { useQueryStates } from "nuqs";
import { type ComponentProps, useEffect, useMemo, useRef } from "react";
import { Virtuoso, type VirtuosoHandle } from "react-virtuoso";

import { noteSearchQuery } from "~/lib/books/notesSearch";
import type { Book } from "~/lib/books/types";
import { api } from "~/trpc/react";

import { BookCard } from "./BookCard";
import { BookNoteMatches, type BookNoteRow } from "./BookNoteMatches";
import { BooksGridSkeleton } from "./BooksGridSkeleton";
import { EmptyState } from "./EmptyState";
import { ReadingStatsPopover } from "./ReadingStatsPopover";
import { LoadFailed } from "~/components/ui/load-failed";
import { cn } from "@/src/lib/util";

// Size to preferred width mapping
const sizeWidths = Object.fromEntries(
  Object.entries(BOOK_SIZE_WIDTHS).map(([size, width]) => [size, `${width}px`]),
) as Record<BookSize, string>;

/** The last item in the virtualized list while a search has note matches. */
const NOTE_SECTION = { key: "note-matches", books: null } as const;

type BooksGridProps = {
  initialBooks: Book[];
  zoomOutWidth?: number | null;
  /** Drop the section headers and lay every book out in one grid, in sort
   * order. Sections otherwise break the grid at each header. */
  hideHeaders?: boolean;
  onBookCountChange?: (count: number) => void;
};

function scrollBookIntoView(bookId: string) {
  const focusedElement = document.querySelector(`[data-book-id="${bookId}"]`);
  if (!focusedElement) return;

  const rect = focusedElement.getBoundingClientRect();
  const padding = 150; // Buffer space at top and bottom

  // Check if element is above visible area (with padding)
  if (rect.top < padding) {
    const scrollAmount = rect.top - padding;
    // Only scroll if we can actually scroll up (not already at top)
    if (window.scrollY > 0 && scrollAmount < -30) {
      window.scrollBy({ top: scrollAmount, behavior: "smooth" });
    }
  }
  // Check if element is below visible area (with padding)
  else if (rect.bottom > window.innerHeight - padding) {
    const scrollAmount = rect.bottom - window.innerHeight + padding;
    // Only scroll if it's a meaningful amount
    if (scrollAmount > 30) {
      window.scrollBy({ top: scrollAmount, behavior: "smooth" });
    }
  }
}

/** A cover that listens for its own focus ring, so moving the focus renders
 * two covers instead of the grid. */
function ShelfCover({
  focus,
  ...card
}: Omit<
  ComponentProps<typeof BookCard>,
  "isKeyboardFocused" | "keyboardCopyTrigger"
> & { focus: ShelfFocusStore }) {
  const copyTrigger = useShelfFocusRing(focus, card.book.id);
  return (
    <BookCard
      {...card}
      isKeyboardFocused={copyTrigger !== null}
      keyboardCopyTrigger={copyTrigger ?? 0}
    />
  );
}

export function BooksGrid({
  initialBooks,
  zoomOutWidth,
  hideHeaders = false,
  onBookCountChange,
}: BooksGridProps) {
  const [params, setParams] = useQueryStates(searchParamsParsers);
  const isRestoring = useIsRestoring();

  // Track scrolling state for conditional animations
  // When scrolling, skip enter animations (items appear instantly)
  // When filter/sort changes, animate items in
  // A ref, because only a cover that is mounting reads it. As state it
  // re-rendered and re-measured the whole grid at both ends of every scroll.
  const isScrollingRef = useRef(false);
  const dataVersionRef = useRef(0);

  // Ref for virtuoso scroll control
  const virtuosoRef = useRef<VirtuosoHandle>(null);

  // Reset scroll flag when filters/sort change (data change = should animate)
  useEffect(() => {
    dataVersionRef.current++;
    isScrollingRef.current = false;
  }, [
    params.tags,
    params.minRating,
    params.hasNotes,
    params.hasSummary,
    params.isReread,
    params.abandoned,
    params.q,
    params.sort,
    params.order,
  ]);

  // Parse sort parameters (handles legacy combined "field-order" links)
  const [sortField, sortOrder] = resolveSort(params.sort, params.order);

  // Get preferred width based on size or zoom-out width
  const isZoomOut = zoomOutWidth != null && zoomOutWidth > 0;
  const preferredWidth = isZoomOut
    ? `${zoomOutWidth}px`
    : (sizeWidths[(params.size as BookSize) ?? DEFAULT_BOOK_SIZE] ??
      sizeWidths[DEFAULT_BOOK_SIZE]);

  // Determine effective size for BookCard styling
  const effectiveSize: "XS" | "S" | "M" | "L" = isZoomOut
    ? "XS"
    : ((params.size as "S" | "M" | "L") ?? "M");

  // Fetch ALL books once (no filters, no pagination). The server render
  // supplies the first answer, so a failed refetch keeps showing it.
  const {
    data: allBooks,
    isLoading,
    isError: shelfFailed,
    isFetching: shelfFetching,
    refetch: refetchShelf,
  } = api.books.getAll.useQuery(
    {
      // No filters - get everything
      sortField: "finished",
      sortOrder: "desc",
      limit: 500, // Get all books
    },
    {
      staleTime: 5 * 60 * 1000, // 5 minutes
      initialData: initialBooks,
    },
  );

  const handleClearFilters = () => {
    void setParams({
      tags: [],
      minRating: null,
      hasNotes: null,
      hasSummary: null,
      isReread: null,
      abandoned: null,
      q: "",
    });
  };

  // The shelf under every filter except the text query. The covers narrow
  // it by title and author; the notes search narrows the same set by what
  // the notes say, so tags and ratings apply to both.
  const shelf = useMemo(
    () =>
      allBooks
        ? narrowShelf(
            allBooks,
            {
              tags: params.tags,
              minRating: params.minRating,
              hasNotes: params.hasNotes,
              hasSummary: params.hasSummary,
              isReread: params.isReread,
              abandoned: params.abandoned,
            },
            isZoomOut,
          )
        : [],
    [
      allBooks,
      isZoomOut,
      params.tags,
      params.minRating,
      params.hasNotes,
      params.hasSummary,
      params.isReread,
      params.abandoned,
    ],
  );

  // Client-side text filter and sorting (memoized to allow useEffect before
  // early returns)
  const books = useMemo(
    () =>
      sortShelf(searchShelf(shelf, params.q, isZoomOut), sortField, sortOrder),
    [shelf, isZoomOut, params.q, sortField, sortOrder],
  );

  // Full-text search of the notes, the second half of the search box. The
  // covers above answer instantly from the loaded shelf; this asks the
  // server and lists its answers under them. Zoom-out shows every book
  // whatever the filters say, so it skips the search.
  const noteQuery = isZoomOut ? null : noteSearchQuery(params.q);
  const noteSearch = api.books.searchNotes.useQuery(
    { query: noteQuery ?? "" },
    {
      enabled: noteQuery !== null,
      staleTime: 5 * 60 * 1000,
      // Hold the last answer while the next one loads, so the list dims
      // and updates instead of collapsing on every keystroke.
      placeholderData: keepPreviousData,
    },
  );
  const noteMatches = noteQuery === null ? undefined : noteSearch.data;
  const noteSearchFailed = noteQuery !== null && noteSearch.isError;
  const isSearchingNotes =
    noteQuery !== null &&
    !noteSearch.isError &&
    (noteSearch.isPending || noteSearch.isPlaceholderData);

  // A book the covers already show is not repeated as a row.
  const noteRows = useMemo<BookNoteRow[]>(() => {
    if (!noteMatches) return [];
    const shown = new Set(books.map((book) => book.id));
    const onShelf = new Map(shelf.map((book) => [book.id, book]));
    return noteMatches.flatMap((match) => {
      const book = onShelf.get(match.bookId);
      return book && !shown.has(book.id)
        ? [{ book, excerpt: match.excerpt, anchor: match.anchor }]
        : [];
    });
  }, [noteMatches, books, shelf]);
  const showNoteMatches =
    isSearchingNotes || noteRows.length > 0 || noteSearchFailed;

  // Arrow keys walk the covers and carry on into the note rows.
  const navigableBooks = useMemo(
    () => [...books, ...noteRows.map((row) => row.book)],
    [books, noteRows],
  );
  const noteAnchors = useMemo(
    () => new Map(noteRows.map((row) => [row.book.id, row.anchor])),
    [noteRows],
  );

  // Report total book count to parent (for zoom-out button calculation)
  // We use allBooks.length since zoom-out mode shows ALL books regardless of filters
  useEffect(() => {
    onBookCountChange?.(allBooks?.length ?? 0);
  }, [allBooks?.length, onBookCountChange]);

  // Initialize keyboard navigation
  const { focus, setHoveredBookId } = useKeyboardNavigation({
    books: navigableBooks,
    isZoomOut,
    noteAnchors,
  });

  // Scroll focused book into view with padding buffer (keyboard navigation only)
  useEffect(() => {
    if (isZoomOut) return;
    let revealed: string | null = null;
    const reveal = () => {
      const { bookId, showIndicator } = focus.get();
      const target = showIndicator ? bookId : null;
      if (target === revealed) return;
      revealed = target;
      if (target) scrollBookIntoView(target);
    };
    reveal();
    return focus.subscribe(reveal);
  }, [focus, isZoomOut]);

  // Only show loading skeleton when restoring cache or loading without any data
  // Once we have cached data, show it immediately (background refetch won't show skeleton)
  if ((isRestoring || isLoading) && !allBooks) {
    return (
      <BooksGridSkeleton
        size={isZoomOut ? "S" : ((params.size as "S" | "M" | "L") ?? "M")}
      />
    );
  }

  if (!allBooks || allBooks.length === 0) {
    if (shelfFailed) {
      return (
        <LoadFailed
          message="The shelf failed to load."
          retrying={shelfFetching}
          onRetry={() => void refetchShelf()}
          className="min-h-[40vh] justify-center"
        />
      );
    }
    return <EmptyState type="no-books" onClearFilters={handleClearFilters} />;
  }

  // Check if filters resulted in no books. A search is only empty once the
  // notes have answered too.
  if (books.length === 0 && !showNoteMatches) {
    const hasFilters =
      params.tags.length > 0 ||
      (params.minRating ??
        params.hasNotes ??
        params.hasSummary ??
        params.isReread ??
        params.q) !== null;

    return (
      <EmptyState
        type={hasFilters ? "no-results" : "no-books"}
        onClearFilters={handleClearFilters}
      />
    );
  }

  // Group books under their section headers, in header order
  const groupedSections = groupShelf(books, sortField, sortOrder);

  // Create sections array for virtualization. Without headers there is one
  // section holding the whole sorted list, so the grid never breaks a row.
  const coverSections = hideHeaders
    ? [{ key: "all", books }]
    : groupedSections;
  const sections: Array<(typeof coverSections)[number] | typeof NOTE_SECTION> =
    showNoteMatches
      ? [...coverSections.filter((s) => s.books.length > 0), NOTE_SECTION]
      : coverSections;

  const renderNoteMatches = () => (
    <BookNoteMatches
      key={NOTE_SECTION.key}
      rows={noteRows}
      isSearching={isSearchingNotes}
      failure={
        noteSearchFailed
          ? {
              retrying: noteSearch.isFetching,
              retry: () => void noteSearch.refetch(),
            }
          : null
      }
      focus={focus}
      onHover={setHoveredBookId as (bookId: string | null) => void}
    />
  );

  // Shared section renderer
  const renderSection = (section: (typeof coverSections)[number]) => (
    <div key={section.key} className="flex flex-col gap-4 pb-8">
      {/* Section Header — year headers get a stats popover */}
      {!hideHeaders && (
        <h2 className="text-2xl font-semibold text-foreground">
          {sortField === "finished" ? (
            <ReadingStatsPopover scope={section.key}>
              {section.key}
            </ReadingStatsPopover>
          ) : (
            section.key
          )}
          <span className="ml-1 inline-block -translate-y-0.5 text-sm text-muted-foreground">
            {sectionCountLabel(section.books.length)}
          </span>
        </h2>
      )}

      {/* Books Grid with AnimatePresence preserved */}
      <motion.div
        data-books-grid
        {...(!isZoomOut && { layout: true })}
        className={cn("grid gap-4", isZoomOut && "gap-2")}
        style={{
          gridTemplateColumns: `repeat(auto-fill, minmax(min(${preferredWidth}, calc((100% - 1rem) / 2)), 1fr))`,
        }}
      >
        <AnimatePresence mode="popLayout">
          {section.books.map((book) => (
            <motion.div
              key={book.id}
              {...(!isZoomOut && { layout: true })}
              // Conditional initial: skip animation during scroll/zoom, animate on filter/sort
              initial={
                isScrollingRef.current || isZoomOut
                  ? { opacity: 1, scale: 1, y: 0 } // Match animate = no animation
                  : { opacity: 0, scale: 0.9, y: -10 } // Animate on data change
              }
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.85, y: 20 }}
              transition={{
                layout: { type: "spring", stiffness: 300, damping: 30 },
                opacity: { duration: 0.15 },
                scale: { duration: 0.15 },
                y: { duration: 0.15 },
              }}
            >
              <ShelfCover
                focus={focus}
                book={book}
                size={effectiveSize}
                onHover={setHoveredBookId as (bookId: string | null) => void}
              />
            </motion.div>
          ))}
        </AnimatePresence>
      </motion.div>
    </div>
  );

  // In zoom-out mode, render all sections without virtualization
  if (isZoomOut) {
    return (
      <div className="flex flex-col">{coverSections.map(renderSection)}</div>
    );
  }

  // Normal mode with virtualization
  return (
    <Virtuoso
      ref={virtuosoRef}
      useWindowScroll
      data={sections}
      isScrolling={(scrolling) => {
        isScrollingRef.current = scrolling;
      }}
      overscan={200} // Buffer pixels above/below viewport
      initialItemCount={1}
      itemContent={(_, section) =>
        section.books === null ? renderNoteMatches() : renderSection(section)
      }
    />
  );
}
