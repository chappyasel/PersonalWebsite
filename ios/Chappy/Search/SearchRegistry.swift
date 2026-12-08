import Foundation

/// The Command registry's destinations (`registry.ts`), the palette's
/// headings and words on a touch screen, and Recent results (`recents.ts`).
/// Touch shows no Site actions, so none are listed. `SearchParityTests`
/// checks every value against the manifest the site writes.
enum SearchLayout {
    /// `RESULT_GROUP_PREVIEW`: rows a group shows before "Show N more".
    static let groupPreview = 6
    /// `UNIVERSAL_SEARCH_DEBOUNCE_MS`.
    static let debounce: Duration = .milliseconds(140)
    static let debounceMs = 140
    /// The index and the server answer from two characters on.
    static let minAsyncQueryLength = 2

    static let indexURL = URL(string: "https://www.chappyasel.com/data/universal-search-index.json")!
    static let serverURL = URL(string: "https://www.chappyasel.com/api/search")!

    enum Copy {
        static let placeholder = "Search..."
        static let recent = "Recent"
        static let destinations = "Destinations"
        static let inNotes = "In notes"
        static func showMore(_ count: Int) -> String { "Show \(count) more" }
        static func unavailable(_ heading: String) -> String { "\(heading) search unavailable" }
        static func noResults(_ query: String) -> String { "No results for “\(query)”" }
    }

    /// `ASYNC_GROUP_HEADINGS` (`presentation.ts`), in the palette's order.
    static let asyncGroups: [(group: SearchGroup, heading: String)] = [
        (.books, "Book Notes"),
        (.publicWriting, "Site"),
        (.weightlifting, "Weightlifting"),
        (.dad, "Dad's Journal"),
    ]

    static func heading(_ group: SearchGroup) -> String {
        asyncGroups.first { $0.group == group }?.heading ?? ""
    }

    /// `PUBLIC_SOURCE_HEADINGS`: the public index split under the site's
    /// section names by document id, with the group's glyph for a row with
    /// no picture.
    static let publicSources: [(prefix: String, heading: String, symbol: String)] = [
        ("public:manual:", "Manual", Icon.bold("BookOpenText")),
        ("public:routine:", "Routine", Icon.bold("Clock")),
        ("public:systems:", "Systems", Icon.bold("Gear")),
        ("public:musing:", "Musings", Icon.bold("PenNib")),
        ("public:project:", "Projects", Icon.bold("Code")),
    ]

    /// The glyph a result shows with no picture (`resultIcon`).
    static func symbol(for result: SearchResult) -> String {
        if result.group == .publicWriting,
           let source = publicSources.first(where: { result.id.hasPrefix($0.prefix) }) {
            return source.symbol
        }
        switch result.group {
        case .books: return Icon.bold("Books")
        case .weightlifting: return Icon.bold("Barbell")
        case .dad: return Icon.bold("User")
        default: return Icon.bold("PenNib")
        }
    }
}

/// The palette's Phosphor glyphs (`ICONS`), from the site's package.
enum SearchIcon: String, CaseIterable, Sendable {
    case house, books, manual, routine, weightlifting, about, systems, projects, musings, dice

    var symbol: String {
        switch self {
        case .house: Icon.bold("House")
        case .books: Icon.bold("Books")
        case .manual: Icon.bold("BookOpenText")
        case .routine: Icon.bold("Clock")
        case .weightlifting: Icon.bold("Barbell")
        case .about: Icon.bold("User")
        case .systems: Icon.bold("Gear")
        case .projects: Icon.bold("Code")
        case .musings: Icon.bold("PenNib")
        case .dice: Icon.bold("DiceFive")
        }
    }
}

struct SearchDestination: Identifiable, Hashable, Sendable {
    /// One of the site's own pages (`SITE_PAGES`): its row wears the page's
    /// tile and the one line it publishes.
    struct Page: Hashable, Sendable {
        let key: String
        let description: String
    }

    let id: String
    let label: String
    let aliases: [String]
    let keywords: [String]
    let icon: SearchIcon
    let promoted: Bool
    let site: SearchURLs.Site
    var path: String?
    var hash: String?
    var page: Page?

    var href: String { SearchURLs.destination(site, path: path, hash: hash) }

    /// `siteIconUrl(prefix, "app")`: the PNG of the tile the page's tab wears.
    var tile: String? {
        guard page != nil else { return nil }
        let prefix = (path ?? "").replacingOccurrences(of: "/+$", with: "", options: .regularExpression)
        return SearchURLs.destination(site, path: "\(prefix)/icon/app?v=\(Self.iconVersion)")
    }

    /// `SITE_ICON_VERSION`.
    static let iconVersion = "9"

    static let all: [SearchDestination] = [
        .init(id: "destination-home", label: "Home", aliases: ["chappy", "homepage"],
              keywords: ["start", "world"], icon: .house, promoted: true, site: .home),
        .init(id: "destination-books", label: "Book Notes", aliases: ["books", "library", "reading"],
              keywords: ["reviews", "notes", "authors"], icon: .books, promoted: true, site: .books,
              page: .init(key: "books", description: "My reading collection with notes and reviews")),
        .init(id: "destination-manual", label: "Personal Operating Manual",
              aliases: ["manual", "personal manual", "user guide"],
              keywords: ["personality", "values", "working with me"], icon: .manual, promoted: true,
              site: .manual,
              page: .init(key: "manual",
                          description: "How I work, communicate, and collaborate. A guide to working with Chappy Asel.")),
        .init(id: "destination-routine", label: "Core Daily Routine",
              aliases: ["routine", "daily routine", "schedule"],
              keywords: ["morning", "evening", "supplements", "habits"], icon: .routine, promoted: true,
              site: .routine,
              page: .init(key: "routine",
                          description: "My infamously early morning routine, workout schedule, supplement stacks, and sleep optimization.")),
        .init(id: "destination-systems", label: "Personal Systems",
              aliases: ["systems", "seven layers", "life systems"],
              keywords: ["foundations", "planning", "execution", "feedback", "tools"], icon: .systems,
              promoted: true, site: .home, path: "/systems",
              page: .init(key: "systems",
                          description: "The seven layers of personal systems I use to run my life, with tips for getting started and further reading.")),
        .init(id: "destination-weightlifting", label: "Weightlifting",
              aliases: ["lifting", "training", "workouts"],
              keywords: ["strength", "exercise", "gym", "personal records"], icon: .weightlifting,
              promoted: true, site: .weightlifting,
              page: .init(key: "weightlifting", description: "Workout stats, personal records, and training log")),
        .init(id: "section-about", label: "About", aliases: ["about chappy", "bio"],
              keywords: ["contact", "introduction"], icon: .about, promoted: true, site: .home, hash: "about"),
        .init(id: "section-projects", label: "Projects", aliases: ["work", "apps"],
              keywords: ["software", "code", "portfolio"], icon: .projects, promoted: true, site: .home,
              path: "/projects"),
        .init(id: "section-musings", label: "Musings", aliases: ["blog", "writing", "articles"],
              keywords: ["medium", "posts", "essays"], icon: .musings, promoted: true, site: .home,
              path: "/musings"),
        .init(id: "destination-liars-dice", label: "Liar's Dice", aliases: ["liars dice", "dice calculator"],
              keywords: ["probability", "game", "calculator"], icon: .dice, promoted: false, site: .home,
              path: "/liarsdice"),
        .init(id: "section-books", label: "Book Notes section", aliases: ["books section", "reading shelf"],
              keywords: ["homepage", "library"], icon: .books, promoted: false, site: .home, hash: "books"),
        .init(id: "section-systems", label: "Personal Systems section", aliases: ["systems section"],
              keywords: ["homepage", "manual", "routine"], icon: .systems, promoted: false, site: .home,
              hash: "systems"),
        .init(id: "section-weightlifting", label: "Weightlifting section",
              aliases: ["training section", "gym section"], keywords: ["homepage", "strength"],
              icon: .weightlifting, promoted: false, site: .home, hash: "weightlifting"),
    ]

    struct Ranked: Hashable, Sendable {
        let destination: SearchDestination
        let match: SearchRanking.Match?
    }

    /// The Destinations group on touch: the promoted ones with no query,
    /// else every destination that matches, ranked (`commandMatches`). The
    /// registry's actions rank among them on a computer; dropping them after
    /// ranking keeps the destinations' order.
    static func shown(for normalizedQuery: String) -> [Ranked] {
        guard !normalizedQuery.isEmpty else {
            return all.filter(\.promoted).map { Ranked(destination: $0, match: nil) }
        }
        return SearchRanking.rank(
            normalizedQuery, all,
            label: \.label, aliases: \.aliases, metadata: \.keywords
        ).map { Ranked(destination: $0.candidate, match: $0.match) }
    }
}


// MARK: - Recent results

/// A destination or content result picked before, kept on this phone as
/// the site keeps them in its browser (`recents.ts`), under the same key and
/// in the same shape.
struct RecentResult: Codable, Hashable, Identifiable, Sendable {
    let id: String
    let kind: SearchResult.Kind
    let label: String
    let href: String
    let selectedAt: Double
}

struct RecentResults {
    static let key = "universal-search-recents:v1"
    static let limit = 5

    private struct Stored: Codable {
        let version: Int
        let items: [RecentResult]
    }

    let defaults: UserDefaults

    static func isSafe(_ href: String) -> Bool {
        if href.hasPrefix("//") { return false }
        if href.hasPrefix("/") { return true }
        guard let url = URL(string: href), let scheme = url.scheme?.lowercased(),
              scheme == "http" || scheme == "https", url.host != nil else { return false }
        return !PublicSearchIndex.isYouTube(url)
    }

    func read() -> [RecentResult] {
        guard let data = defaults.data(forKey: Self.key),
              let stored = try? JSONDecoder().decode(Stored.self, from: data),
              stored.version == 1 else { return [] }
        return Array(stored.items.filter { $0.kind != .action && Self.isSafe($0.href) }.prefix(Self.limit))
    }

    /// `recordRecentResult`: a pick moves to the front; Dad's writing,
    /// actions and unsafe links are never kept.
    @discardableResult
    func record(id: String, kind: SearchResult.Kind, group: SearchGroup, label: String, href: String?,
                at selectedAt: Double = Date().timeIntervalSince1970 * 1000) -> [RecentResult] {
        guard group != .dad, kind != .action, let href, Self.isSafe(href) else { return read() }
        let next = RecentResult(id: id, kind: kind, label: label, href: href, selectedAt: selectedAt)
        let items = Array(([next] + read().filter { $0.id != id }).prefix(Self.limit))
        if let data = try? JSONEncoder().encode(Stored(version: 1, items: items)) {
            defaults.set(data, forKey: Self.key)
        }
        return items
    }
}
