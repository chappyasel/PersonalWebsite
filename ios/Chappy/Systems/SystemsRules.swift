import SwiftUI
import UIKit

/// The page's tables: titles, fold rules, glyphs, accents, status labels and
/// colours, read from `systems-manifest.json`, which `pnpm
/// generate:systems-parity` writes from the site's own modules and
/// stylesheets (`src/lib/systems/parity`). The app ships the file, so a
/// retint or a relabel on the site reaches the app with its next build.
struct SystemsManifest: Decodable, Sendable {
    struct Page: Decodable, Sendable { let title, shortTitle, path, origin, data, heroGlyph: String }
    struct Event: Decodable, Sendable {
        let event: String
        let properties: [String: String]
    }
    struct Analytics: Decodable, Sendable { let visit: Event }
    struct Folds: Decodable, Sendable {
        let sectionsFolded, layersFolded: [String]
        let phoneLayers: String
    }
    struct SitePage: Decodable, Sendable { let glyph, accent, title, path, host: String }
    struct Glyphs: Decodable, Sendable {
        let byId, byEmoji, accents: [String: String]
        let sitePages: [String: SitePage]
    }
    struct CalloutIcon: Decodable, Sendable {
        let glyph: String
        let accent: String?
    }
    struct Paint: Decodable, Sendable {
        let hex: String
        let alpha: Double
    }
    struct Themed: Decodable, Sendable { let light, dark: Paint }
    struct Callouts: Decodable, Sendable {
        let icons: [String: CalloutIcon]
        let borders: [String: Themed?]
        let recapId: String
    }
    struct Status: Decodable, Sendable {
        let status, label: String
        let color: Themed
    }
    struct NotionColor: Decodable, Sendable {
        let kind: String
        let color: Themed?
    }
    struct HSL: Decodable, Sendable { let light, dark: [Double] }
    struct Colors: Decodable, Sendable { let accents, ink, daylight: [String: HSL] }
    struct Print: Decodable, Sendable { let maxHeight: Double }

    let page: Page
    let analytics: Analytics
    let folds: Folds
    let tocShortLabels: [String: String]
    let glyphs: Glyphs
    let callouts: Callouts
    let statuses: [Status]
    let notionColors: [String: NotionColor]
    let colors: Colors
    let print: Print
    let cards: Cards
    let manual: Manual
    let routine: Routine

    struct Routine: Decodable, Sendable {
        struct Section: Decodable, Sendable { let id, title, icon: String }
        struct Arm: Decodable, Sendable { let id, label, arc: String }
        struct Stack: Decodable, Sendable { let label, glyph, arc: String }
        struct Supp: Decodable, Sendable {
            let id, title: String
            let stacks: [Stack]
        }
        let title, phoneTitle, shortTitle, path, data, heroGlyph: String
        let whyEarly: Section
        let arms: [Arm]
        let suppStacks: Supp
        let rantLabels: [String: String]
        let rantsStartFolded: Bool
        let visit: Event
    }

    struct Manual: Decodable, Sendable {
        let title, phoneTitle, shortTitle, path, data, heroGlyph: String
        let sectionShortTitles: [String: String]
        let sectionsFolded: [String]
        let visit: Event
    }

    static let shared: SystemsManifest = {
        guard let url = Bundle.main.url(forResource: "systems-manifest", withExtension: "json"),
              let data = try? Data(contentsOf: url),
              let manifest = try? JSONDecoder().decode(SystemsManifest.self, from: data) else {
            fatalError("systems-manifest.json is missing from the app bundle")
        }
        return manifest
    }()
}

// MARK: - The renderer's decisions, ported

/// What the site's RichTextRenderer draws for one run (`classifyRun` in
/// `src/components/notion/runs.ts`).
enum RunView: Equatable, Sendable {
    case emoji(src: String, name: String)
    case mbti(String)
    case book(slug: String, href: String, label: String?)
    case text(TextRun)
}

struct TextRun: Equatable, Sendable {
    var text: String
    var bold, italic, code, soft: Bool
    var color: String?
    var link: RunLink?
}

enum RunLink: Equatable, Sendable {
    case section(id: String, readMore: Bool)
    case site(page: String, href: String)
    case link(href: String, external: Bool)
}

/// One piece of a dropdown's title line (`splitToggleTitle` in
/// `src/components/notion/toggleTitle.ts`).
enum ToggleSegment: Equatable, Sendable {
    case run(NotionRun, soft: Bool)
    case arrow
    case dot(String)
}

/// One row of the page's Sections rail (`systemsToc`).
struct SystemsTOCItem: Equatable, Sendable, Identifiable {
    let id: String
    var label: String
    let emoji: String
    let depth: Int?
}

enum SystemsRules {
    static var manifest: SystemsManifest { SystemsManifest.shared }

    // MARK: Runs

    private static let mbti = try! NSRegularExpression(pattern: "([EINSFTJP]{4})-([AT])")
    private static let readMore = try! NSRegularExpression(
        pattern: #"^\s*read more\s*(?:→|->)?\s*$"#, options: [.caseInsensitive])
    private static let leadingEmoji = try! NSRegularExpression(pattern: #"^\p{Extended_Pictographic}\x{FE0F}?\s*"#)
    private static let bookURL = try! NSRegularExpression(pattern: #"^https?://books\.chappyasel\.com/([a-z0-9-]+)/?$"#)
    private static let bareURL = try! NSRegularExpression(pattern: #"^https?://\S+$"#, options: [.caseInsensitive])
    private static let leadingArrow = try! NSRegularExpression(pattern: #"^\s*→\s*"#)

    private static func matches(_ regex: NSRegularExpression, _ text: String) -> NSTextCheckingResult? {
        regex.firstMatch(in: text, range: NSRange(text.startIndex..., in: text))
    }

    /// `bookSlugFromUrl` (`src/lib/books/inlineFacts.ts`).
    static func bookSlug(_ text: String) -> String? {
        let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard let match = matches(bookURL, trimmed), let range = Range(match.range(at: 1), in: trimmed) else { return nil }
        return String(trimmed[range])
    }

    /// `isBareUrl` (`src/lib/site/pages.ts`).
    static func isBareURL(_ text: String) -> Bool {
        matches(bareURL, text.trimmingCharacters(in: .whitespacesAndNewlines)) != nil
    }

    /// `sitePageForHref` (`src/lib/site/pages.ts`), in the site's key order.
    static func sitePage(for href: String) -> String? {
        guard let url = URL(string: href), url.scheme != nil, let rawHost = url.host?.lowercased() else { return nil }
        let host = rawHost.hasPrefix("www.") ? String(rawHost.dropFirst(4)) : rawHost
        var path = url.path
        while path.hasSuffix("/") { path.removeLast() }
        let main = "chappyasel.com"
        for key in ["manual", "routine", "systems", "weightlifting", "books"] {
            guard let page = manifest.glyphs.sitePages[key] else { continue }
            if host == page.host && page.host != main {
                if key == "books" && !path.isEmpty { return nil }
                return key
            }
            if host == main && path == page.path { return key }
        }
        return nil
    }

    /// A section anchor with a glyph of its own (`sectionIcon(id)`).
    static func hasSectionGlyph(_ id: String) -> Bool { manifest.glyphs.byId[id] != nil }

    static func classify(_ run: NotionRun, secondary: Bool = false) -> RunView {
        if let emoji = run.customEmoji, !emoji.src.isEmpty {
            return .emoji(src: emoji.src, name: emoji.name)
        }
        if matches(mbti, run.text) != nil { return .mbti(run.text) }
        if let slug = bookSlug(run.text) ?? run.link.flatMap(bookSlug) {
            return .book(slug: slug, href: run.link ?? run.text, label: isBareURL(run.text) ? nil : run.text)
        }

        var sectionID: String?
        if let link = run.link, link.hasPrefix("#"), hasSectionGlyph(String(link.dropFirst())) {
            sectionID = String(link.dropFirst())
        }
        let page = sectionID == nil ? run.link.flatMap(sitePage(for:)) : nil

        var text = run.text
        if sectionID != nil {
            text = leadingEmoji.stringByReplacingMatches(
                in: text, range: NSRange(text.startIndex..., in: text), withTemplate: "")
        } else if let page, isBareURL(run.text), let title = manifest.glyphs.sitePages[page]?.title {
            text = title.replacingOccurrences(of: "'", with: "\u{2019}")
        }

        var link: RunLink?
        if let sectionID {
            link = .section(id: sectionID, readMore: matches(readMore, run.text) != nil)
        } else if let page, let href = run.link {
            link = .site(page: page, href: href)
        } else if let href = run.link {
            // The site maps a migrated Medium post to its musing
            // (`localMusingHref`); the app has no migration table, so a
            // Medium link stays on Medium. The page has none today.
            link = .link(href: href, external: href.hasPrefix("http") || href.hasPrefix("//"))
        }

        let bold = run.bold ?? false
        let color = run.color
        return .text(TextRun(
            text: text,
            bold: bold,
            italic: run.italic ?? false,
            code: run.code ?? false,
            soft: secondary && !bold && (color == nil || color == "default"),
            color: color,
            link: link
        ))
    }

    // MARK: Dropdown titles

    static func splitToggleTitle(_ title: [NotionRun], status: String?) -> [ToggleSegment] {
        let arrowAt = title.firstIndex { matches(leadingArrow, $0.text) != nil }
        var segments: [ToggleSegment] = []
        for (index, run) in title.enumerated() {
            guard let match = matches(leadingArrow, run.text), let range = Range(match.range, in: run.text) else {
                segments.append(.run(run, soft: arrowAt.map { index > $0 } ?? false))
                continue
            }
            if index == arrowAt, let status { segments.append(.dot(status)) }
            segments.append(.arrow)
            let remaining = String(run.text[range.upperBound...])
            if !remaining.isEmpty {
                var rest = run
                rest.text = remaining
                segments.append(.run(rest, soft: true))
            }
        }
        if arrowAt == nil, let status { segments.append(.dot(status)) }
        return segments
    }

    // MARK: Outline

    static func toc(_ data: SystemsData) -> [SystemsTOCItem] {
        data.sections.flatMap { section in
            [SystemsTOCItem(id: section.id, label: section.title, emoji: section.icon, depth: nil)]
                + (section.layers ?? []).map {
                    SystemsTOCItem(id: $0.id, label: manifest.tocShortLabels[$0.id] ?? $0.title, emoji: $0.icon, depth: 1)
                }
        }
    }

    private static func folds(to id: String, in blocks: [NotionBlock]) -> [String]? {
        for block in blocks {
            switch block {
            case .heading(_, _, let anchor) where anchor == id:
                return []
            case .toggle(let toggle):
                if toggle.id == id { return [id] }
                if let inner = folds(to: id, in: toggle.children) {
                    return toggle.id.map { [$0] + inner } ?? inner
                }
            case .callout(_, _, let content):
                if let inner = folds(to: id, in: content) { return inner }
            case .bulletedList(let items), .numberedList(_, let items):
                for item in items {
                    if let inner = folds(to: id, in: item) { return inner }
                }
            default:
                continue
            }
        }
        return nil
    }

    /// Every fold a link to `#id` opens, outermost first (`revealPath`).
    static func revealPath(_ data: SystemsData, id: String) -> [String] {
        for section in data.sections {
            if section.id == id { return [id] }
            if let layers = section.layers {
                for layer in layers {
                    if layer.id == id { return [section.id, id] }
                    if let inner = folds(to: id, in: layer.blocks) { return [section.id, layer.id] + inner }
                }
            } else if let inner = folds(to: id, in: section.blocks ?? []) {
                return [section.id] + inner
            }
        }
        return []
    }

    // MARK: Small rules

    /// "Last updated September 2026", month and year in UTC (`lastUpdatedLabel`).
    static func lastUpdatedLabel(_ iso: String) -> String? {
        let parser = ISO8601DateFormatter()
        parser.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        guard let date = parser.date(from: iso) ?? ISO8601DateFormatter().date(from: iso) else { return nil }
        let formatter = DateFormatter()
        formatter.locale = Locale(identifier: "en_US")
        formatter.timeZone = TimeZone(identifier: "UTC")
        formatter.dateFormat = "MMMM yyyy"
        return "Last updated \(formatter.string(from: date))"
    }

    /// A sized image's drawn width before the column caps it (`printWidth`).
    static func printWidth(width: Double, height: Double) -> Double {
        (min(width / 2, manifest.print.maxHeight * (width / height))).rounded(.toNearestOrAwayFromZero)
    }

    /// The link the site's copy button makes for a section (`sectionShareUrl`).
    static func shareURL(_ id: String) -> URL {
        var parts = URLComponents(string: manifest.page.origin + manifest.page.path)!
        parts.queryItems = [URLQueryItem(name: "section", value: id)]
        parts.fragment = id
        return parts.url!
    }

    static var pageURL: URL { URL(string: manifest.page.origin + manifest.page.path)! }

    // MARK: Glyphs

    /// A section or layer's duotone glyph asset, by id then emoji.
    static func sectionGlyph(id: String, emoji: String?) -> String? {
        let name = manifest.glyphs.byId[id] ?? emoji.flatMap { manifest.glyphs.byEmoji[$0] }
        return name.map { "ph.\($0).duotone" }
    }

    static func accent(forSection id: String) -> Color? {
        manifest.glyphs.accents[id].flatMap(DaylightInk.accent)
    }

    static func statusLabel(_ status: String) -> String {
        manifest.statuses.first { $0.status == status }?.label ?? status
    }

    static func statusColor(_ status: String) -> Color {
        manifest.statuses.first { $0.status == status }.map { DaylightInk.paint($0.color) } ?? DaylightInk.muted
    }
}

// MARK: - Colours

/// The Daylight pages' colours, light and dark, from the manifest's copy of
/// `globals.css` and `daylight.css`.
enum DaylightInk {
    private static var colors: SystemsManifest.Colors { SystemsManifest.shared.colors }

    static func hsl(_ value: SystemsManifest.HSL, alpha: Double = 1) -> Color {
        Color(UIColor { traits in
            let c = traits.userInterfaceStyle == .dark ? value.dark : value.light
            return uiColor(h: c[0], s: c[1], l: c[2], alpha: alpha)
        })
    }

    static func token(_ name: String, alpha: Double = 1) -> Color {
        guard let value = colors.daylight[name] ?? colors.ink[name] else { return .primary }
        return hsl(value, alpha: alpha)
    }

    static func accent(_ name: String) -> Color? { colors.accents[name].map { hsl($0) } }

    static func paint(_ themed: SystemsManifest.Themed) -> Color {
        Color(UIColor { traits in
            let p = traits.userInterfaceStyle == .dark ? themed.dark : themed.light
            return uiColor(hex: p.hex, alpha: p.alpha)
        })
    }

    static var foreground: Color { token("foreground") }
    static var muted: Color { token("muted-foreground") }
    static var border: Color { token("border") }
    static var skyInk: Color { token("dl-sky-ink") }

    static func uiColor(h: Double, s: Double, l: Double, alpha: Double = 1) -> UIColor {
        let s = s / 100, l = l / 100
        let c = (1 - abs(2 * l - 1)) * s
        let x = c * (1 - abs((h / 60).truncatingRemainder(dividingBy: 2) - 1))
        let m = l - c / 2
        let (r, g, b): (Double, Double, Double) = switch h {
        case ..<60: (c, x, 0)
        case ..<120: (x, c, 0)
        case ..<180: (0, c, x)
        case ..<240: (0, x, c)
        case ..<300: (x, 0, c)
        default: (c, 0, x)
        }
        return UIColor(red: r + m, green: g + m, blue: b + m, alpha: alpha)
    }

    static func uiColor(hex: String, alpha: Double) -> UIColor {
        var value: UInt64 = 0
        Scanner(string: hex.trimmingCharacters(in: CharacterSet(charactersIn: "#"))).scanHexInt64(&value)
        return UIColor(
            red: Double((value >> 16) & 0xFF) / 255,
            green: Double((value >> 8) & 0xFF) / 255,
            blue: Double(value & 0xFF) / 255,
            alpha: alpha
        )
    }

    /// Georgia on the app's type scale (`BooksInk.serif`): an iOS text
    /// style at its standard size, never a point size (AGENTS.md "iOS app
    /// parity"). The site's px map through `TextSize.siteScale`: its 16px
    /// body reads as 17.
    static func serif(_ style: Font.TextStyle, bold: Bool = false) -> Font {
        BooksInk.serif(style, bold: bold)
    }

    static func size(of style: Font.TextStyle) -> CGFloat { BooksInk.size(of: style) }
}
