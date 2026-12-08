import {
  PAGE_BUCKET_LABELS,
  RUNTIME_BUCKET_LABELS,
  compareBucketLabels,
  getPageBucket,
  getRuntimeBucket,
} from "./format";
import type { SortField, SortOrder } from "./sort";

import {
  compareColorLabels,
  coverColorLabel,
  orderByCoverColor,
} from "~/lib/books/coverColor";
import type { Book } from "~/lib/books/types";

/**
 * The shelf's narrowing, sorting and sections, as `BooksGrid` lays them out.
 * Pure, so the iOS app's port can be checked against the same answers
 * (`src/lib/books/parity`).
 */

export type ShelfBook = Pick<
  Book,
  | "id"
  | "title"
  | "author"
  | "publicationYear"
  | "finished"
  | "abandoned"
  | "rating"
  | "audioLengthMin"
  | "pageCount"
  | "tags"
  | "hasNotes"
  | "hasSummary"
  | "readNumber"
  | "coverColor"
>;

/** The filters `searchParamsParsers` reads, as `useQueryStates` returns them. */
export type ShelfFilterParams = {
  tags: string[];
  minRating: number | null;
  hasNotes: boolean | null;
  hasSummary: boolean | null;
  isReread: boolean | null;
  abandoned: boolean | null;
};

/**
 * The shelf under every filter except the text query. Zoom-out shows every
 * book whatever the filters say, except that abandoned books stay hidden
 * until the toggle includes them.
 */
export function narrowShelf<T extends ShelfBook>(
  allBooks: readonly T[],
  params: ShelfFilterParams,
  isZoomOut: boolean,
): T[] {
  let filteredBooks = [...allBooks];

  if (!params.abandoned) {
    filteredBooks = filteredBooks.filter((book) => book.abandoned === null);
  }

  if (isZoomOut) return filteredBooks;

  if (params.tags.length > 0) {
    filteredBooks = filteredBooks.filter((book) =>
      params.tags.some((tag) => book.tags.includes(tag)),
    );
  }

  if (params.minRating) {
    filteredBooks = filteredBooks.filter(
      (book) => book.rating && book.rating >= params.minRating!,
    );
  }

  if (params.hasNotes !== null && params.hasNotes !== undefined) {
    filteredBooks = filteredBooks.filter(
      (book) => book.hasNotes === params.hasNotes,
    );
  }

  if (params.hasSummary !== null && params.hasSummary !== undefined) {
    filteredBooks = filteredBooks.filter(
      (book) => book.hasSummary === params.hasSummary,
    );
  }

  // Show only the re-read events, not the first read
  if (params.isReread !== null && params.isReread !== undefined) {
    filteredBooks = filteredBooks.filter((book) => book.readNumber > 1);
  }

  return filteredBooks;
}

/** The covers' half of the search: title or author holds the text. */
export function searchShelf<T extends ShelfBook>(
  shelf: readonly T[],
  query: string,
  isZoomOut: boolean,
): T[] {
  if (isZoomOut || !query) return [...shelf];
  const searchLower = query.toLowerCase();
  return shelf.filter(
    (book) =>
      book.title.toLowerCase().includes(searchLower) ||
      book.author.toLowerCase().includes(searchLower),
  );
}

/**
 * Sorts the shelf. Color is not a key sort: it walks a smooth path through
 * each color family. `now` stands in for the end date of a book still being
 * read.
 */
export function sortShelf<T extends ShelfBook>(
  books: readonly T[],
  sortField: SortField,
  sortOrder: SortOrder,
  now: Date = new Date(),
): T[] {
  if (sortField === "color") {
    return orderByCoverColor(books, sortOrder);
  }

  const today = now.toISOString();
  return [...books].sort((a, b) => {
    let aValue: string | number | null;
    let bValue: string | number | null;

    if (sortField === "finished") {
      // End date is finished, or abandoned for drops; currently reading
      // (neither) counts as today
      aValue = a.finished ?? a.abandoned ?? today;
      bValue = b.finished ?? b.abandoned ?? today;
    } else if (sortField === "rating") {
      aValue = a.rating ?? 0;
      bValue = b.rating ?? 0;
    } else if (sortField === "publicationYear") {
      // Null publication years sort to the end
      const nullValue = sortOrder === "desc" ? -Infinity : Infinity;
      aValue = a.publicationYear ?? nullValue;
      bValue = b.publicationYear ?? nullValue;
    } else if (sortField === "runtime") {
      // Null runtimes sort to the end
      const nullValue = sortOrder === "desc" ? -Infinity : Infinity;
      aValue = a.audioLengthMin ?? nullValue;
      bValue = b.audioLengthMin ?? nullValue;
    } else if (sortField === "pageCount") {
      // Null page counts sort to the end
      const nullValue = sortOrder === "desc" ? -Infinity : Infinity;
      aValue = a.pageCount ?? nullValue;
      bValue = b.pageCount ?? nullValue;
    } else {
      aValue = a.title;
      bValue = b.title;
    }

    let comparison = 0;
    if (typeof aValue === "string" && typeof bValue === "string") {
      comparison = aValue.localeCompare(bValue);
    } else {
      comparison = (aValue as number) - (bValue as number);
    }

    return sortOrder === "desc" ? -comparison : comparison;
  });
}

/** The section header a book sits under for the sort field. */
export function shelfSectionKey(
  book: ShelfBook,
  sortField: SortField,
  now: Date = new Date(),
): string {
  if (sortField === "finished") {
    // Group by end-date year (abandoned counts as the end for drops);
    // currently reading books go in the current year
    const endDate = book.finished ?? book.abandoned;
    const date = endDate ? new Date(endDate) : now;
    return date.getFullYear().toString();
  }
  if (sortField === "rating" && book.rating) {
    return `${book.rating} ${book.rating === 1 ? "star" : "stars"}`;
  }
  if (sortField === "publicationYear") {
    return book.publicationYear?.toString() ?? "Unknown";
  }
  if (sortField === "runtime") return getRuntimeBucket(book.audioLengthMin);
  if (sortField === "pageCount") return getPageBucket(book.pageCount);
  if (sortField === "title") {
    // Group by first letter, combine non-letters into "#"
    const firstChar = book.title[0]?.toUpperCase();
    return firstChar && /[A-Z]/.test(firstChar) ? firstChar : "#";
  }
  if (sortField === "color") return coverColorLabel(book.coverColor);
  return "Other";
}

/** The order section headers run in for the sort field and direction. */
export function compareSectionKeys(
  sortField: SortField,
  sortOrder: SortOrder,
  a: string,
  b: string,
): number {
  if (sortField === "finished") {
    return sortOrder === "desc" ? Number(b) - Number(a) : Number(a) - Number(b);
  }
  if (sortField === "rating") {
    // "Other" always last
    if (a === "Other") return 1;
    if (b === "Other") return -1;
    const ratingA = parseInt(a);
    const ratingB = parseInt(b);
    return sortOrder === "desc" ? ratingB - ratingA : ratingA - ratingB;
  }
  if (sortField === "publicationYear") {
    // "Unknown" always last
    if (a === "Unknown") return 1;
    if (b === "Unknown") return -1;
    return sortOrder === "desc" ? Number(b) - Number(a) : Number(a) - Number(b);
  }
  if (sortField === "runtime") {
    return compareBucketLabels(RUNTIME_BUCKET_LABELS, a, b, sortOrder);
  }
  if (sortField === "pageCount") {
    return compareBucketLabels(PAGE_BUCKET_LABELS, a, b, sortOrder);
  }
  if (sortField === "color") return compareColorLabels(a, b, sortOrder);
  // Alphabetical, "#" always first
  if (a === "#") return -1;
  if (b === "#") return 1;
  return sortOrder === "asc" ? a.localeCompare(b) : b.localeCompare(a);
}

export type ShelfSection<T> = { key: string; books: T[] };

/** Sorted books split under their section headers, in header order. */
export function groupShelf<T extends ShelfBook>(
  books: readonly T[],
  sortField: SortField,
  sortOrder: SortOrder,
  now: Date = new Date(),
): ShelfSection<T>[] {
  const groups: Record<string, T[]> = {};
  for (const book of books) {
    const key = shelfSectionKey(book, sortField, now);
    groups[key] ??= [];
    groups[key].push(book);
  }
  return Object.keys(groups)
    .sort((a, b) => compareSectionKeys(sortField, sortOrder, a, b))
    .map((key) => ({ key, books: groups[key]! }));
}

/** The count after a section header, as the site prints it: "(54)". */
export function sectionCountLabel(count: number): string {
  return `(${count})`;
}
