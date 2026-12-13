// Writes the Books shelf the iOS app ships with, ios/Chappy/Books/BundledShelf.json.
// A fresh install shows it until its first `books.getAll` answers, so the
// Books tab is full on the first open instead of waiting on the network
// (`BooksStore` in ios/Chappy/Books/BooksStore.swift). Later launches use the
// shelf they saved.
//
//   pnpm ios:books-shelf [--origin URL]
//
// Asks production the way the app does (`BooksAPI.shelf`) and keeps only the
// fields `ShelfBook` decodes. Rerun it before an App Store release so a new
// install's shelf isn't months old.
import { writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const originIndex = args.indexOf("--origin");
const origin =
  originIndex === -1 ? "https://www.chappyasel.com" : args[originIndex + 1];
const out = resolve(here, "../../ios/Chappy/Books/BundledShelf.json");

// The fields of `ShelfBook` (ios/Chappy/Books/ShelfModels.swift).
const FIELDS = [
  "id",
  "title",
  "author",
  "publicationYear",
  "started",
  "finished",
  "abandoned",
  "abandonedAtMin",
  "rating",
  "audioLengthMin",
  "pageCount",
  "tags",
  "hasNotes",
  "hasSummary",
  "readNumber",
  "coverUrl",
  "coverColor",
];

const input = JSON.stringify({
  json: { sortField: "finished", sortOrder: "desc", limit: 500 },
});
const response = await fetch(
  `${origin}/api/trpc/books.getAll?input=${encodeURIComponent(input)}`,
);
if (!response.ok) {
  console.error(`books.getAll answered ${response.status}`);
  process.exit(1);
}
const books = (await response.json()).result.data.json;
if (!Array.isArray(books) || books.length === 0) {
  console.error("books.getAll returned no books");
  process.exit(1);
}
const shelf = books.map((book) =>
  Object.fromEntries(
    FIELDS.filter((key) => book[key] !== undefined).map((key) => [
      key,
      book[key],
    ]),
  ),
);
writeFileSync(out, `${JSON.stringify(shelf)}\n`);
console.log(`Wrote ${shelf.length} books to ${out}`);
