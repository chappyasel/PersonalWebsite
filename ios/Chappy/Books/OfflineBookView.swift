import SwiftUI

/// One block of a book's notes, read from the Notion export's markdown.
enum NoteBlock: Equatable {
    case heading(level: Int, text: String)
    case paragraph(String)
    /// A list item: `depth` counts four-space indents, `marker` is "•" or "3.".
    case item(depth: Int, marker: String, text: String)
    case quote(String)
    case image(alt: String, url: URL)
    case code(String)
    case rule
}

/// Splits the notes into blocks the native reader draws. It covers what
/// the notes use: headings, nested bullets and numbers, quotes, images,
/// rules, code, and Notion's toggles (`<details>` with a `<summary>`),
/// which open as a heading over their contents. Inline marks stay
/// markdown for `AttributedString` to read.
enum NoteBlocks {
    static func parse(_ markdown: String) -> [NoteBlock] {
        var blocks: [NoteBlock] = []
        var paragraph: [String] = []
        var quote: [String] = []
        var code: [String]?

        func flush() {
            if !paragraph.isEmpty { blocks.append(.paragraph(paragraph.joined(separator: "\n"))) }
            if !quote.isEmpty { blocks.append(.quote(quote.joined(separator: "\n"))) }
            paragraph = []
            quote = []
        }

        for raw in markdown.components(separatedBy: "\n") {
            if code != nil, !raw.trimmingCharacters(in: .whitespaces).hasPrefix("```") {
                // Code keeps its text as written.
                code?.append(raw)
                continue
            }
            // A `<br>` breaks the line inside its block, after the split, so
            // the text it starts is never read as a block of its own.
            let line = inlineHTML(raw.replacingOccurrences(of: "\t", with: "    "))
            let trimmed = line.trimmingCharacters(in: .whitespaces)

            if trimmed.hasPrefix("```") {
                if let lines = code {
                    blocks.append(.code(lines.joined(separator: "\n")))
                    code = nil
                } else {
                    flush()
                    code = []
                }
                continue
            }
            if trimmed.isEmpty || trimmed == "<details>" || trimmed == "</details>" {
                flush()
                continue
            }
            if let summary = match(trimmed, #"^<summary>(.*)</summary>$"#)?[1] {
                flush()
                blocks.append(.heading(level: 3, text: summary))
                continue
            }
            if let heading = match(trimmed, #"^(#{1,6})\s+(.*)$"#) {
                flush()
                blocks.append(.heading(level: heading[1].count, text: heading[2]))
                continue
            }
            if match(trimmed, #"^(-{3,}|\*{3,}|_{3,})$"#) != nil {
                flush()
                blocks.append(.rule)
                continue
            }
            if let image = match(trimmed, #"^!\[([^\]]*)\]\(([^)\s]+)\)$"#), let url = URL(string: image[2]) {
                flush()
                blocks.append(.image(alt: image[1], url: url))
                continue
            }
            if let quoted = match(trimmed, #"^>\s?(.*)$"#) {
                if !paragraph.isEmpty { flush() }
                quote.append(quoted[1])
                continue
            }
            if let item = match(line, #"^(\s*)([-*+]|\d+[.)])\s+(.*)$"#) {
                flush()
                let marker = item[2].first?.isNumber == true ? item[2] : "•"
                blocks.append(.item(depth: item[1].count / 4, marker: marker, text: item[3]))
                continue
            }
            if !quote.isEmpty { flush() }
            paragraph.append(trimmed)
        }
        if let lines = code { blocks.append(.code(lines.joined(separator: "\n"))) }
        flush()
        return blocks
    }

    /// The few HTML tags the export writes inside text.
    private static func inlineHTML(_ text: String) -> String {
        text
            .replacingOccurrences(of: #"<br\s*/?>"#, with: "\n", options: .regularExpression)
            .replacingOccurrences(of: #"</?strong>"#, with: "**", options: .regularExpression)
    }

    private static func match(_ text: String, _ pattern: String) -> [String]? {
        guard let regex = try? NSRegularExpression(pattern: pattern, options: .dotMatchesLineSeparators),
              let result = regex.firstMatch(in: text, range: NSRange(text.startIndex..., in: text))
        else { return nil }
        return (0..<result.numberOfRanges).map { index in
            Range(result.range(at: index), in: text).map { String(text[$0]) } ?? ""
        }
    }

    /// Bold, italics and links, as `AttributedString` reads markdown inline.
    static func inline(_ text: String) -> AttributedString {
        let options = AttributedString.MarkdownParsingOptions(interpretedSyntax: .inlineOnlyPreservingWhitespace)
        return (try? AttributedString(markdown: text, options: options)) ?? AttributedString(text)
    }
}

/// A book's saved notes, drawn natively when its page can't load and the
/// phone has no saved copy of the page (`OfflineBooks`). Pulling down tries
/// the live page again.
struct OfflineBookView: View {
    let book: OfflineBook
    let retry: () -> Void

    @State private var cover: UIImage?

    private var blocks: [NoteBlock] { NoteBlocks.parse(book.notes ?? "") }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 12) {
                Label {
                    Text(book.notes?.isEmpty == false
                         ? "Offline. These are the notes saved on this phone."
                         : book.notesNotSaved == true && !OfflineBooks.shared.isEnabled
                         ? "Offline. Turn on Offline Reading in Settings to save notes."
                         : book.notesNotSaved == true
                         ? "Offline. This book's notes aren't saved on this phone yet."
                         : "Offline. This book has no notes.")
                } icon: {
                    Image(Icon.bold("CloudSlash"))
                }
                .font(BooksInk.serif(.footnote))
                .foregroundStyle(BooksInk.muted)

                HStack(alignment: .top, spacing: 16) {
                    if let cover {
                        Image(uiImage: cover)
                            .resizable()
                            .aspectRatio(contentMode: .fit)
                            .frame(width: 72)
                            .clipShape(RoundedRectangle(cornerRadius: 4))
                    }
                    VStack(alignment: .leading, spacing: 4) {
                        Text(book.title)
                            .font(BooksInk.serif(.title2, bold: true))
                            .foregroundStyle(BooksInk.foreground)
                        Text(book.author)
                            .font(BooksInk.serif(.body))
                            .foregroundStyle(BooksInk.muted)
                    }
                }
                .padding(.bottom, 8)

                ForEach(Array(blocks.enumerated()), id: \.offset) { _, block in
                    NoteBlockView(block: block)
                }
            }
            .padding(.horizontal, 20)
            .padding(.vertical, 16)
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .refreshable { retry() }
        // The text blurs softly into the tab bar, as on the native tabs.
        .scrollEdgeEffectStyle(.soft, for: .bottom)
        .opensTabBarAtTop()
        // The shelf's 640 px copy, which the shelf keeps on disk, so a
        // cover it has drawn shows here offline.
        .task {
            guard let url = CoverImages.url(for: book.coverUrl, width: 640) else { return }
            cover = await CoverImages.image(url)
        }
        .background(BooksInk.background.ignoresSafeArea())
        .environment(\.openURL, OpenURLAction { url in
            BooksNavigation.shared.open(url) ? .handled : .systemAction
        })
    }
}

private struct NoteBlockView: View {
    let block: NoteBlock

    var body: some View {
        switch block {
        case .heading(let level, let text):
            Text(NoteBlocks.inline(text))
                .font(BooksInk.serif(level <= 1 ? .title2 : level == 2 ? .title3 : .headline, bold: true))
                .foregroundStyle(BooksInk.foreground)
                .padding(.top, level <= 2 ? 12 : 6)
        case .paragraph(let text):
            prose(text)
        case .item(let depth, let marker, let text):
            HStack(alignment: .firstTextBaseline, spacing: 8) {
                Text(marker)
                    .font(BooksInk.serif(.body))
                    .foregroundStyle(BooksInk.muted)
                    .frame(minWidth: 14, alignment: .trailing)
                prose(text)
            }
            .padding(.leading, CGFloat(depth) * 20)
        case .quote(let text):
            prose(text)
                .padding(.leading, 12)
                .overlay(alignment: .leading) {
                    Rectangle().fill(BooksInk.muted.opacity(0.4)).frame(width: 2)
                }
        case .image(let alt, let url):
            NoteImage(alt: alt, url: url)
        case .code(let text):
            Text(text)
                .font(.system(.footnote, design: .monospaced))
                .foregroundStyle(BooksInk.foreground)
                .padding(10)
                .frame(maxWidth: .infinity, alignment: .leading)
                .background(BooksInk.muted.opacity(0.1), in: RoundedRectangle(cornerRadius: 6))
        case .rule:
            Rectangle().fill(BooksInk.muted.opacity(0.3)).frame(height: 1).padding(.vertical, 6)
        }
    }

    fileprivate func prose(_ text: String) -> some View {
        Text(NoteBlocks.inline(text))
            .font(BooksInk.serif(.body))
            .foregroundStyle(BooksInk.foreground)
            .lineSpacing(3)
            .fixedSize(horizontal: false, vertical: true)
    }
}

/// A picture in the notes, from the copy the save kept on disk
/// (`OfflineBooks.save`), or its alt text when there is none.
private struct NoteImage: View {
    let alt: String
    let url: URL
    @State private var image: UIImage?
    @State private var missing = false

    var body: some View {
        Group {
            if let image {
                Image(uiImage: image).resizable().aspectRatio(contentMode: .fit)
                    .clipShape(RoundedRectangle(cornerRadius: 6))
            } else if missing, !alt.isEmpty {
                Text(alt).font(BooksInk.serif(.footnote)).foregroundStyle(BooksInk.muted)
            }
        }
        .task(id: url) {
            image = await CoverImages.image(url)
            missing = image == nil
        }
    }
}
