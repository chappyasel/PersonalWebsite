import Observation
import SwiftUI
import UIKit

/// Images drawn inside running text: book covers, workspace emoji, section
/// and page glyphs, the status dot. SwiftUI draws an image in a `Text` at
/// its own size, so each is made at the size the line needs, cached by key.
/// Remote ones load on first ask; reading `version` in a body redraws the
/// text once they land.
@MainActor
@Observable
final class SystemsInline {
    static let shared = SystemsInline()

    private(set) var version = 0
    @ObservationIgnored private var remote: [URL: UIImage] = [:]
    @ObservationIgnored private var loading: Set<URL> = []
    @ObservationIgnored private var drawn: [String: UIImage] = [:]

    /// A remote image, or nil while it loads.
    func remoteImage(_ url: URL) -> UIImage? {
        _ = version
        if let image = remote[url] { return image }
        if let cached = CoverImages.cached(url) {
            remote[url] = cached
            return cached
        }
        guard !loading.contains(url) else { return nil }
        loading.insert(url)
        Task {
            let image = await CoverImages.image(url)
            loading.remove(url)
            if let image {
                remote[url] = image
                version += 1
            }
        }
        return nil
    }

    /// A template asset drawn `size` points tall, still a template.
    func glyph(_ asset: String, size: CGFloat) -> UIImage? {
        let key = "\(asset)@\(size)"
        if let image = drawn[key] { return image }
        guard let source = UIImage(named: asset) else { return nil }
        let scale = size / max(source.size.height, 1)
        let target = CGSize(width: source.size.width * scale, height: size)
        let image = UIGraphicsImageRenderer(size: target).image { _ in
            source.withRenderingMode(.alwaysOriginal).draw(in: CGRect(origin: .zero, size: target))
        }.withRenderingMode(.alwaysTemplate)
        drawn[key] = image
        return image
    }

    /// The status dot: a 9pt circle with the glue space's room before it.
    func dot(size: CGFloat = 9) -> UIImage {
        let key = "dot@\(size)"
        if let image = drawn[key] { return image }
        let lead: CGFloat = 4
        let image = UIGraphicsImageRenderer(size: CGSize(width: size + lead, height: size)).image { context in
            UIColor.black.setFill()
            context.cgContext.fillEllipse(in: CGRect(x: lead, y: 0, width: size, height: size))
        }.withRenderingMode(.alwaysTemplate)
        drawn[key] = image
        return image
    }

    /// A photo scaled to `height` points with rounded corners (book covers,
    /// workspace emoji).
    func fitted(_ image: UIImage, height: CGFloat, radius: CGFloat, key: String) -> UIImage {
        let id = "\(key)@\(height)"
        if let made = drawn[id] { return made }
        let width = image.size.width * height / max(image.size.height, 1)
        let rect = CGRect(x: 0, y: 0, width: width, height: height)
        let made = UIGraphicsImageRenderer(size: rect.size).image { _ in
            UIBezierPath(roundedRect: rect, cornerRadius: radius).addClip()
            image.draw(in: rect)
        }
        drawn[id] = made
        return made
    }

    static func siteURL(_ src: String) -> URL? {
        URL(string: src, relativeTo: URL(string: SystemsManifest.shared.page.origin))?.absoluteURL
    }
}

/// Builds one `Text` from a paragraph's runs, as RichTextRenderer draws them,
/// with links the page's `openURL` handler routes (`SystemsLinks`).
@MainActor
struct RunText {
    /// The text style the runs sit at (body: the site's 1rem).
    var style: Font.TextStyle = .body
    /// The renderer's softened-description mode (list items' first lines,
    /// words after a dropdown title's arrow).
    var secondary = false
    /// Bold every run (headings).
    var heavy = false
    /// The base ink.
    var ink: Color = DaylightInk.foreground
    /// Over the sky, section and page glyphs take the ink like the words
    /// around them instead of their accents (daylight.css, hero copy).
    var glyphInk: Color?

    private var size: CGFloat { DaylightInk.size(of: style) }
    private var scaled: CGFloat { UIFontMetrics(forTextStyle: style.uiStyle).scaledValue(for: size) }

    func font(bold: Bool, italic: Bool) -> Font {
        let name = switch (bold || heavy, italic) {
        case (true, true): "Georgia-BoldItalic"
        case (true, false): "Georgia-Bold"
        case (false, true): "Georgia-Italic"
        case (false, false): "Georgia"
        }
        return .custom(name, size: size, relativeTo: style)
    }

    func text(_ runs: [NotionRun]) -> Text {
        join(runs.map { piece(SystemsRules.classify($0, secondary: secondary)) })
    }

    func join(_ pieces: [Text]) -> Text {
        pieces.reduce(Text(verbatim: "")) { Text("\($0)\($1)") }
    }

    func image(_ image: UIImage, lift: CGFloat = 0) -> Text {
        Text(Image(uiImage: image)).baselineOffset(lift)
    }

    func glyph(_ asset: String, color: Color, size glyphSize: CGFloat, opacity: Double = 1) -> Text {
        guard let image = SystemsInline.shared.glyph(asset, size: glyphSize) else { return Text(verbatim: "") }
        // Seated an eighth of its height below the baseline, as the site's
        // icon-font rule does (`align-[-0.125em]`).
        return Text(Image(uiImage: image)).foregroundStyle(color.opacity(opacity)).baselineOffset(-glyphSize * 0.125)
    }

    func piece(_ view: RunView) -> Text {
        switch view {
        case .emoji(let src, _):
            guard let url = SystemsInline.siteURL(src),
                  let image = SystemsInline.shared.remoteImage(url) else { return Text(verbatim: "\u{2002}") }
            let height = scaled * 1.1
            return self.image(SystemsInline.shared.fitted(image, height: height, radius: 3, key: src), lift: -height * 0.15)

        case .mbti(let text):
            return Text(verbatim: text).font(font(bold: false, italic: false)).foregroundStyle(ink)

        case .book(let slug, let href, let label):
            let book = BooksStore.shared.book(id: slug)
            let title = label ?? book?.title ?? Self.humanize(slug)
            var words = AttributedString(title)
            words.swiftUI.font = font(bold: false, italic: true)
            words.swiftUI.foregroundColor = ink
            words.link = URL(string: href)
            words.swiftUI.underlineStyle = SystemsLinks.underline
            let titleText = Text(words)
            guard let cover = book?.coverUrl.flatMap({ CoverImages.url(for: $0, width: 96) }),
                  let image = SystemsInline.shared.remoteImage(cover) else { return titleText }
            let height = scaled * 1.2
            let thumb = SystemsInline.shared.fitted(image, height: height, radius: 2, key: cover.absoluteString)
            return Text("\(self.image(thumb, lift: -height * 0.2))\u{2006}\(titleText)")

        case .text(let run):
            return text(run)
        }
    }

    private func text(_ run: TextRun) -> Text {
        var words = AttributedString(run.text)
        words.swiftUI.font = run.code
            ? .system(style == .body ? .subheadline : style, design: .monospaced)
            : font(bold: run.bold, italic: run.italic)
        words.swiftUI.foregroundColor = run.soft ? ink.opacity(0.75) : ink
        if run.code { words.swiftUI.backgroundColor = DaylightInk.muted.opacity(0.12) }
        if let color = run.color, let paint = SystemsManifest.shared.notionColors[color] {
            if paint.kind == "wash" {
                words.swiftUI.backgroundColor = paint.color.map(DaylightInk.paint) ?? DaylightInk.muted.opacity(0.12)
            } else if let ink = paint.color {
                words.swiftUI.foregroundColor = DaylightInk.paint(ink)
            }
        }

        guard let link = run.link else { return Text(words) }
        words.swiftUI.underlineStyle = SystemsLinks.underline
        let glyphSize = scaled
        switch link {
        case .section(let id, let readMore):
            words.link = SystemsLinks.sectionURL(id)
            let accent = glyphInk ?? SystemsRules.accent(forSection: id) ?? DaylightInk.muted
            let mark = SystemsRules.sectionGlyph(id: id, emoji: nil).map {
                glyph($0, color: accent, size: glyphSize, opacity: 0.8)
            } ?? Text(verbatim: "")
            if readMore {
                var arrow = AttributedString("\u{2009}")
                arrow.link = SystemsLinks.sectionURL(id)
                return Text("\(mark)\(glyph(Icon.bold("ArrowBendRightDown"), color: DaylightInk.muted, size: glyphSize * 0.8, opacity: 0.7))\(Text(arrow))")
            }
            return Text("\(mark)\u{2009}\(Text(words))")
        case .site(let page, let href):
            words.link = URL(string: href)
            guard let info = SystemsManifest.shared.glyphs.sitePages[page] else { return Text(words) }
            let mark = glyph("ph.\(info.glyph).duotone", color: glyphInk ?? DaylightInk.accent(info.accent) ?? DaylightInk.muted,
                             size: glyphSize, opacity: 0.8)
            return Text("\(mark)\u{2009}\(Text(words))")
        case .link(let href, _):
            words.link = URL(string: href, relativeTo: SystemsRules.pageURL)?.absoluteURL
            return Text(words)
        }
    }

    static func humanize(_ slug: String) -> String {
        let small: Set<String> = ["a", "an", "the", "of", "and", "for", "in", "on", "to", "with", "is"]
        return slug.split(separator: "-").enumerated().map { index, word in
            index > 0 && small.contains(String(word)) ? String(word) : word.prefix(1).uppercased() + word.dropFirst()
        }.joined(separator: " ")
    }
}

extension Font.TextStyle {
    var uiStyle: UIFont.TextStyle {
        switch self {
        case .largeTitle: .largeTitle
        case .title: .title1
        case .title2: .title2
        case .title3: .title3
        case .headline: .headline
        case .subheadline: .subheadline
        case .callout: .callout
        case .footnote: .footnote
        case .caption: .caption1
        case .caption2: .caption2
        default: .body
        }
    }
}
