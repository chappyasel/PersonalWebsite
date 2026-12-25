"use client";

import { BOOK_MODAL_HISTORY_STATE } from "../components/modalHistory";
import { useModalActions, useModalState } from "../contexts/BookPreviewContext";
import { useBookPath } from "../hooks/useBookPath";
import { noteMatchHref } from "../lib/noteMatchLink";
import { createShelfFocus } from "../lib/shelfFocus";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";

import { getBookShareUrl } from "~/lib/books/paths";
import { withoutSearchHighlight } from "~/lib/books/searchHighlight";
import type { Book } from "~/lib/books/types";

import { loadFullPageOnSmallViewport } from "~/components/modal-sheet/sheetRoute";

interface UseKeyboardNavigationOptions {
  books: Book[];
  isZoomOut: boolean;
  /** The "Mentioned in Notes" books among `books`, each with the anchor of
   * its matched passage (null when the match spans passages). */
  noteAnchors?: ReadonlyMap<string, string | null>;
}

export function useKeyboardNavigation({
  books,
  isZoomOut,
  noteAnchors,
}: UseKeyboardNavigationOptions) {
  const { isModalOpen } = useModalState();
  const { openModal, closeModal } = useModalActions();
  const [focus] = useState(createShelfFocus);
  const searchParams = useSearchParams();
  const bookPath = useBookPath();

  // Track the last focused book ID to restore after modal close
  const lastFocusedBookIdRef = useRef<string | null>(null);

  // Track mouse movement to distinguish real hover from scroll-induced mouseenter
  const lastMousePosRef = useRef<{ x: number; y: number } | null>(null);
  const isMouseMovingRef = useRef(false);
  const mouseMovementTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(
    null,
  );

  // Global mouse move listener to detect actual mouse movement
  useEffect(() => {
    const handleMouseMove = (e: MouseEvent) => {
      const lastPos = lastMousePosRef.current;
      // Consider it "moving" if position changed by more than 2px (accounts for sub-pixel rendering)
      if (
        lastPos &&
        (Math.abs(e.clientX - lastPos.x) > 2 ||
          Math.abs(e.clientY - lastPos.y) > 2)
      ) {
        isMouseMovingRef.current = true;

        // Reset the "moving" flag after a short delay of no movement
        if (mouseMovementTimeoutRef.current) {
          clearTimeout(mouseMovementTimeoutRef.current);
        }
        mouseMovementTimeoutRef.current = setTimeout(() => {
          isMouseMovingRef.current = false;
        }, 100);
      }
      lastMousePosRef.current = { x: e.clientX, y: e.clientY };
    };

    window.addEventListener("mousemove", handleMouseMove);
    return () => {
      window.removeEventListener("mousemove", handleMouseMove);
      if (mouseMovementTimeoutRef.current) {
        clearTimeout(mouseMovementTimeoutRef.current);
      }
    };
  }, []);

  // Hover handler - updates selection but hides indicator
  // Only responds to real mouse movement, not scroll-induced mouseenter
  const setHoveredBookId = useCallback(
    (bookId: string | null) => {
      // Ignore hover events that weren't caused by actual mouse movement
      if (!isMouseMovingRef.current) {
        return;
      }

      if (bookId) {
        const index = books.findIndex((b) => b.id === bookId);
        if (index !== -1) {
          focus.set({ index, bookId, showIndicator: false });
        }
      }
    },
    [books, focus],
  );

  // Find the book element that is visually above or below the current one
  // This handles cross-section navigation by using actual DOM positions
  const findVerticallyAdjacentBook = useCallback(
    (direction: "up" | "down"): { index: number; bookId: string } | null => {
      const focusedBookId = focus.get().bookId;
      if (!focusedBookId) return null;

      // Get current focused element
      const currentElement = document.querySelector(
        `[data-book-id="${focusedBookId}"]`,
      );
      if (!currentElement || !(currentElement instanceof HTMLElement))
        return null;

      const currentRect = currentElement.getBoundingClientRect();
      const currentCenterX = currentRect.left + currentRect.width / 2;
      const currentCenterY = currentRect.top + currentRect.height / 2;

      // Get all book elements
      const allBookElements = document.querySelectorAll("[data-book-id]");

      let bestCandidate: {
        bookId: string;
        verticalDistance: number;
        horizontalDistance: number;
      } | null = null;

      allBookElements.forEach((element) => {
        const bookId = element.getAttribute("data-book-id");
        if (!bookId || bookId === focusedBookId) return;

        const rect = element.getBoundingClientRect();
        const centerY = rect.top + rect.height / 2;
        const centerX = rect.left + rect.width / 2;

        // Check direction: element must be meaningfully above/below
        // Use a threshold to account for elements in the same row
        const rowThreshold = currentRect.height * 0.5;

        const isAbove = centerY < currentCenterY - rowThreshold;
        const isBelow = centerY > currentCenterY + rowThreshold;

        if (direction === "up" && !isAbove) return;
        if (direction === "down" && !isBelow) return;

        const verticalDistance = Math.abs(centerY - currentCenterY);
        const horizontalDistance = Math.abs(centerX - currentCenterX);

        // Prefer candidates that are:
        // 1. In the same column (minimal horizontal distance)
        // 2. Closest vertically (immediate neighbor)
        if (!bestCandidate) {
          bestCandidate = { bookId, verticalDistance, horizontalDistance };
        } else {
          // Column alignment tolerance (60% of book width)
          const columnTolerance = currentRect.width * 0.6;

          const currentIsAligned =
            bestCandidate.horizontalDistance < columnTolerance;
          const candidateIsAligned = horizontalDistance < columnTolerance;

          // Prefer aligned candidates over non-aligned
          if (candidateIsAligned && !currentIsAligned) {
            bestCandidate = { bookId, verticalDistance, horizontalDistance };
          } else if (candidateIsAligned === currentIsAligned) {
            // Both aligned or both not aligned: prefer closer vertically
            // If same vertical distance, prefer closer horizontally
            if (
              verticalDistance < bestCandidate.verticalDistance ||
              (verticalDistance === bestCandidate.verticalDistance &&
                horizontalDistance < bestCandidate.horizontalDistance)
            ) {
              bestCandidate = { bookId, verticalDistance, horizontalDistance };
            }
          }
        }
      });

      if (!bestCandidate) return null;

      // Find the index in the books array
      // TypeScript needs explicit type narrowing after the null check
      const candidate: {
        bookId: string;
        verticalDistance: number;
        horizontalDistance: number;
      } = bestCandidate;
      const index = books.findIndex((b) => b.id === candidate.bookId);
      if (index === -1) return null;

      return { index, bookId: candidate.bookId };
    },
    [books, focus],
  );

  // Navigate to a new index based on direction
  const navigate = useCallback(
    (direction: "up" | "down" | "left" | "right") => {
      if (books.length === 0) return;

      // Use current keyboard focus, or start from beginning
      const currentIndex = focus.get().index ?? -1;

      let newIndex: number;
      let newBookId: string | undefined;

      // For vertical navigation, use DOM-based position querying
      // This properly handles navigation across section boundaries
      if (direction === "up" || direction === "down") {
        if (currentIndex === -1) {
          // No current focus: start at first book for down, last for up
          newIndex = direction === "down" ? 0 : books.length - 1;
          newBookId = books[newIndex]?.id;
        } else {
          const adjacent = findVerticallyAdjacentBook(direction);
          if (adjacent) {
            newIndex = adjacent.index;
            newBookId = adjacent.bookId;
          } else {
            // No adjacent book found, stay at current position
            return;
          }
        }
      } else {
        // Horizontal navigation: use flat index (left/right within visual order)
        if (direction === "left") {
          newIndex = currentIndex <= 0 ? 0 : currentIndex - 1;
        } else {
          newIndex =
            currentIndex >= books.length - 1
              ? books.length - 1
              : currentIndex + 1;
        }
        newBookId = books[newIndex]?.id;
      }

      if (newBookId) {
        focus.set({ index: newIndex, bookId: newBookId, showIndicator: true });
        lastFocusedBookIdRef.current = newBookId;
      }
    },
    [books, focus, findVerticallyAdjacentBook],
  );

  // Open the focused book or the first book
  const openFocusedBook = useCallback(() => {
    if (books.length === 0) return;

    // Use current keyboard focus, or first book
    const focusedIndex = focus.get().index;
    const indexToOpen =
      focusedIndex !== null && focusedIndex >= 0 ? focusedIndex : 0;

    const book = books[indexToOpen];

    if (book) {
      // Set focus if not already set
      if (focusedIndex === null) {
        focus.set({ index: indexToOpen, bookId: book.id, showIndicator: true });
        lastFocusedBookIdRef.current = book.id;
      }
      // A "Mentioned in Notes" row opens where its click does: at the
      // passage, with the search marked.
      const href = noteAnchors?.has(book.id)
        ? noteMatchHref(
            bookPath,
            book.id,
            searchParams.toString(),
            noteAnchors.get(book.id) ?? null,
          )
        : bookPath(book.id, withoutSearchHighlight(searchParams.toString()));
      // On a phone the book is its own page, not a modal over the shelf.
      if (loadFullPageOnSmallViewport(href)) return;
      // Open the modal
      openModal(book, "M");
      // Update URL without navigation (preserve query params)
      window.history.pushState(BOOK_MODAL_HISTORY_STATE, "", href);
    }
  }, [
    books,
    focus,
    openModal,
    searchParams,
    bookPath,
    noteAnchors,
  ]);

  // Clear focus when the number of books changes (e.g., filters applied), and
  // restore it to the last keyboard-focused book if that is still on the shelf,
  // also after the modal closes. One write, because the shelf scrolls to a
  // book that gains focus, so clearing it first would jump back to it.
  const bookCountRef = useRef<number | null>(null);
  useEffect(() => {
    const countChanged = bookCountRef.current !== books.length;
    bookCountRef.current = books.length;

    const lastFocused = isModalOpen ? null : lastFocusedBookIdRef.current;
    const index = lastFocused
      ? books.findIndex((b) => b.id === lastFocused)
      : -1;
    if (index !== -1) {
      focus.set({ index, bookId: lastFocused });
    } else if (countChanged) {
      focus.set({ index: null, bookId: null });
    }
  }, [isModalOpen, books, focus]);

  // Global keyboard event handler
  useEffect(() => {
    // Disable keyboard navigation in zoom-out mode or when no books
    if (isZoomOut || books.length === 0) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      const tagName = target.tagName.toLowerCase();
      const isInInput =
        tagName === "input" ||
        tagName === "textarea" ||
        tagName === "select" ||
        target.isContentEditable;

      // Cmd+C or Ctrl+C to copy URL (works even in search bar)
      if ((e.metaKey || e.ctrlKey) && e.key === "c") {
        // Only handle if nothing is selected
        if (!window.getSelection()?.toString()) {
          // Copy focused book URL, or first book if none focused
          const bookIdToCopy = focus.get().bookId ?? books[0]?.id;
          if (bookIdToCopy) {
            e.preventDefault();
            const shareUrl = getBookShareUrl(bookIdToCopy);
            void navigator.clipboard.writeText(shareUrl);
            focus.set({ copyTrigger: focus.get().copyTrigger + 1 });
          }
        }
        return;
      }

      // Don't handle other keys if user is in input/textarea/select
      if (isInInput) {
        return;
      }

      // Spacebar to toggle modal (works when modal is open or closed)
      if (e.key === " " || e.key === "Spacebar") {
        e.preventDefault();
        if (isModalOpen) {
          closeModal();
          window.history.back();
        } else {
          openFocusedBook();
        }
        return;
      }

      // The rest only applies when modal is NOT open
      if (isModalOpen) return;

      // Arrow key navigation
      if (e.key === "ArrowUp") {
        e.preventDefault();
        navigate("up");
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        navigate("down");
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        navigate("left");
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        navigate("right");
      }
      // Enter to open book
      else if (e.key === "Enter") {
        e.preventDefault();
        openFocusedBook();
      }
      // Escape to clear selection
      else if (e.key === "Escape" && focus.get().bookId) {
        e.preventDefault();
        focus.set({ index: null, bookId: null });
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [
    isZoomOut,
    isModalOpen,
    books,
    focus,
    navigate,
    openFocusedBook,
    closeModal,
  ]);

  return { focus, setHoveredBookId };
}
