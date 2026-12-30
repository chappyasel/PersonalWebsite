import { and, isNotNull, like } from "drizzle-orm";
import { unstable_cache } from "next/cache";
import "server-only";

import { collectQuotes } from "~/lib/books/quotes";
import { db } from "~/server/db";
import { books } from "~/server/db/schema";

import { BOOKS_DATA_TAG, BOOKS_REVALIDATE_SECONDS } from "./books";

/** Every quote the app may show on its own, from finished books' notes. */
export const getBookQuotes = unstable_cache(
  async () =>
    collectQuotes(
      await db.query.books.findMany({
        where: and(isNotNull(books.finished), like(books.notes, "%>%")),
        columns: {
          id: true,
          title: true,
          author: true,
          coverUrl: true,
          isAutomated: true,
          notes: true,
        },
        orderBy: books.id,
      }),
    ),
  ["book-quotes"],
  { revalidate: BOOKS_REVALIDATE_SECONDS, tags: [BOOKS_DATA_TAG] },
);
