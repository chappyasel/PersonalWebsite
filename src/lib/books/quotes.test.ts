import { describe, expect, it } from "vitest";

import saved from "./parity/quotes.json";
import {
  type BookQuote,
  type QuotableBook,
  bookQuotes,
  collectQuotes,
} from "./quotes";

const book = (notes: string, isAutomated = false): QuotableBook => ({
  id: "a-book",
  title: "A Book",
  author: "Its Author",
  coverUrl: null,
  isAutomated,
  notes,
});
const texts = (notes: string, isAutomated = false) =>
  bookQuotes(book(notes, isAutomated)).map((quote) => quote.text);

const LINE = "Every sun casts a shadow, and genius\u2019 shadow is resistance.";

describe("the quotes a book's notes hold", () => {
  it("takes the words out of their Markdown and their own quote marks", () => {
    expect(texts(`# **Summary**\n\n> *\u201c${LINE}\u201d*`)).toEqual([LINE]);
    expect(texts(`- A point\n    > "${LINE}"`)).toEqual([LINE]);
    expect(bookQuotes(book(`> ${LINE}`))[0]).toEqual({
      bookId: "a-book",
      title: "A Book",
      author: "Its Author",
      coverUrl: null,
      text: LINE,
    });
  });

  it("leaves out a generated summary, and keeps the notes under it", () => {
    const notes = `# **Summary**\n\n> ${LINE}\n\n# Key Takeaways\n\n> ${LINE}`;
    expect(texts(notes, true)).toEqual([]);
    expect(texts(notes)).toHaveLength(2);
    expect(texts(`${notes}\n\n# Quotes\n\n> ${LINE}`, true)).toEqual([LINE]);
  });

  it("finds a generated section under any heading", () => {
    const under = `# A Book\n\n## Summary\n\n> ${LINE}`;
    expect(texts(under, true)).toEqual([]);
    expect(texts(under.replace("Summary", "Summary ##"), true)).toEqual([]);
    expect(texts(`${under}\n\n### More\n\n> ${LINE}`, true)).toEqual([]);
    expect(texts(`${under}\n\n## Quotes\n\n> ${LINE}`, true)).toEqual([LINE]);
  });

  it("leaves out an example in a fenced block", () => {
    expect(texts(`\`\`\`md\n> ${LINE}\n\`\`\``)).toEqual([]);
    expect(texts(`~~~\n\`\`\`\n> ${LINE}\n~~~`)).toEqual([]);
    expect(texts(`\`\`\`\ncode\n\`\`\`\n> ${LINE}`)).toEqual([LINE]);
  });

  it("leaves out a credit with periods in or after the name", () => {
    for (const name of [
      "Ada Lovelace.",
      "J. R. R. Tolkien",
      "Ludwig van Beethoven.",
      "Dr. Seuss",
    ])
      expect(texts(`> ${LINE} \u2014 ${name}`)).toEqual([]);
    const sentence =
      "One rule matters more than the others here - It is the first one.";
    expect(texts(`> ${sentence}`)).toEqual([sentence]);
  });

  it("leaves out a line credited to someone else", () => {
    expect(texts(`> "${LINE}" - Ada Lovelace`)).toEqual([]);
    expect(texts(`> ${LINE} ~ Ada Lovelace`)).toEqual([]);
    expect(texts(`> ${LINE}<br>Ada Lovelace`)).toEqual([]);
    expect(texts(`> ${LINE}\n> Ada Lovelace`)).toEqual([]);
    expect(texts(`> ${LINE}\n\u2014 Ada Lovelace`)).toEqual([]);
    expect(texts(`> ${LINE}\n- The next point`)).toEqual([LINE]);
  });

  it("keeps a dash inside a sentence", () => {
    const dashed =
      "If beauty is objective, then a new work of art - like a newly found law - adds something new.";
    expect(texts(`> ${dashed}`)).toEqual([dashed]);
  });

  it("leaves out what doesn't read alone", () => {
    expect(texts("> Too short to show")).toEqual([]);
    expect(texts(`> ${LINE.repeat(4)}`)).toEqual([]);
    expect(texts(`> [${LINE}](https://example.com)`)).toEqual([]);
    expect(texts(`> and then ${LINE}`)).toEqual([]);
    expect(
      texts(`> Constant change \u2192 constant doubt and agitation.`),
    ).toEqual([]);
  });

  it("shows words quoted in two readings once", () => {
    const again = { ...book(`> "${LINE}"`), id: "a-book-again" };
    expect(collectQuotes([book(`> ${LINE}`), again])).toHaveLength(1);
    const bare = book(`> ${LINE.slice(0, -1)}`);
    expect(collectQuotes([bare, again])).toHaveLength(1);
  });

  it("answers in the shape the app decodes in its own tests", () => {
    const answer: BookQuote[] = saved;
    for (const quote of answer) {
      const { bookId: id, title, author, coverUrl, text } = quote;
      expect(
        bookQuotes({
          id,
          title,
          author,
          coverUrl,
          isAutomated: false,
          notes: `> *"${text}"*`,
        }),
      ).toEqual([quote]);
    }
  });
});
