/** The shelf's cover sizes, cycled by `BookSize` and kept in `?size=`. */
export const BOOK_SIZES = ["S", "M", "L"] as const;

export type BookSize = (typeof BOOK_SIZES)[number];

export const DEFAULT_BOOK_SIZE: BookSize = "M";

/** Preferred cover width in CSS pixels for each size (`BooksGrid`). */
export const BOOK_SIZE_WIDTHS: Record<BookSize, number> = {
  S: 110,
  M: 170,
  L: 260,
};
