/**
 * The lines a book's notes quote, for the app's quote screen on a standing
 * iPhone Duo (docs/plans/iphone-duo.md, slice 8). Each is shown on its own
 * under the book's title and author, so a line the notes credit to someone
 * else is left out, and so is one from a summary the notes say was generated.
 */
export type BookQuote = {
  bookId: string;
  title: string;
  author: string;
  coverUrl: string | null;
  text: string;
};

export type QuotableBook = {
  id: string;
  title: string;
  author: string;
  coverUrl: string | null;
  isAutomated: boolean;
  notes: string | null;
};

const MIN_CHARS = 40;
const MAX_CHARS = 160;

const ENTITIES: Record<string, string> = {
  "&amp;": "&",
  "&lt;": "<",
  "&gt;": ">",
  "&quot;": '"',
  "&#39;": "'",
  "&nbsp;": " ",
};

/** The words of one Markdown line, without its marks. */
function plain(markdown: string): string {
  return markdown
    .replace(/<[^>]+>/g, "")
    .replace(/&(?:amp|lt|gt|quot|#39|nbsp);/g, (entity) => ENTITIES[entity]!)
    .replace(/\\([\\`*_{}[\]()#+\-.!>~|^$])/g, "\u0000$1")
    .replace(/(?<!\u0000)(?:\*+|`+|~~|(?<!\w)_+|_+(?!\w))/g, "")
    .replace(/\u0000/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** The quote inside its own quote marks, when they wrap all of it. */
function unwrapped(text: string): string {
  const inner = /^["\u201c](.*)["\u201d]([.,!?]?)$/.exec(text);
  if (!inner) return text;
  // Marks inside mean the outer two belong to different phrases.
  return /["\u201c\u201d]/.test(inner[1]!) ? text : inner[1]! + inner[2]!;
}

const wordsOf = (text: string) =>
  text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

/** A dash with a short name after it, or anything after the closing mark. */
const CREDIT =
  /(?:^|["\u201d.!?]\s*|\s)[~\u2013\u2014-]+\s*[A-Z][^.!?"\u201d]{1,60}$|["\u201d]\s*(?:\(|[~\u2013\u2014-])/;

/** The same with periods in or after the name: "- J. R. R. Tolkien.", "- Dr.
 * Seuss". Each word is a name's, so a sentence after a dash stays. */
const CREDIT_WITH_PERIODS =
  /\s[~\u2013\u2014-]+\s*\p{Lu}[\p{L}.'\u2019-]*(?:,?\s+(?:(?:de|der|di|la|le|of|the|van|von)\s+)*\p{Lu}[\p{L}.'\u2019-]*){0,5}$/u;

/** Shorthand, a line cut from the middle of a sentence, or two quotes in one
 * line: none reads alone on a screen. */
const FRAGMENT = /^\p{Ll}|[<>\u2192=[\]]|^["\u201c]|["\u201d\u201c]$/u;

export function bookQuotes(book: QuotableBook): BookQuote[] {
  const quotes: BookQuote[] = [];
  // The level of the generated section's heading, or 0 outside one.
  let generated = 0;
  // The marks that opened a fenced block, or "" outside one.
  let fence = "";
  let block: string[] = [];

  const take = () => {
    const lines = block;
    block = [];
    // Two lines are a quote and its speaker, or a passage too long to show.
    if (lines.length !== 1 || generated) return;
    const line = lines[0]!;
    if (/<br|\]\(|https?:/i.test(line)) return;
    const words = plain(line);
    if (CREDIT.test(words) || CREDIT_WITH_PERIODS.test(words)) return;
    const text = unwrapped(words);
    if (text.length < MIN_CHARS || text.length > MAX_CHARS) return;
    if (FRAGMENT.test(text)) return;
    quotes.push({
      bookId: book.id,
      title: book.title,
      author: book.author,
      coverUrl: book.coverUrl,
      text,
    });
  };

  for (const line of (book.notes ?? "").split("\n")) {
    const marks = /^\s*(`{3,}|~{3,})(.*)$/.exec(line);
    if (fence) {
      // Only the same mark, as long or longer and alone, closes it.
      if (marks?.[1]!.startsWith(fence) && !marks[2]!.trim()) fence = "";
      continue;
    }
    if (marks) {
      take();
      fence = marks[1]!;
      continue;
    }
    const quoted = /^\s*(?:[-*]\s+)?>\s?(.*)$/.exec(line);
    if (quoted) {
      if (quoted[1]!.trim()) block.push(quoted[1]!.trim());
      continue;
    }
    // Markdown runs a quote on into the next line of plain words, which here
    // is its speaker or the rest of a passage.
    if (
      block.length &&
      line.trim() &&
      !/^\s*(?:#{1,6}\s|[-*+]\s|\d+[.)]\s|<|\|)/.test(line)
    ) {
      block.push(line.trim());
      continue;
    }
    take();
    // The notice on these pages says both sections were generated.
    const heading = /^(#{1,6})\s+(.*?)(?:\s+#+)?\s*$/.exec(line);
    if (!heading) continue;
    const level = heading[1]!.length;
    // A deeper heading is still inside the generated section.
    if (generated && level > generated) continue;
    generated =
      book.isAutomated &&
      /^(?:summary|key takeaways)$/i.test(plain(heading[2]!))
        ? level
        : 0;
  }
  take();
  return quotes;
}

/** Every book's quotes, without the words a second reading repeats. */
export function collectQuotes(books: readonly QuotableBook[]): BookQuote[] {
  const seen = new Set<string>();
  return books.flatMap(bookQuotes).filter((quote) => {
    const key = wordsOf(quote.text);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
