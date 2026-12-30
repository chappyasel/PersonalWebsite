import Foundation

/// One read of a book, as `books.getAll` sends it. A re-read is its own row
/// with its own id, as on the site's shelf.
struct ShelfBook: Codable, Identifiable, Hashable, Sendable {
    let id: String
    let title: String
    let author: String
    let publicationYear: Int?
    /// ISO 8601 instants, as the site sends them.
    let started: String?
    let finished: String?
    let abandoned: String?
    let abandonedAtMin: Double?
    let rating: Int?
    let audioLengthMin: Double?
    let pageCount: Int?
    let tags: [String]
    let hasNotes: Bool
    let hasSummary: Bool
    let readNumber: Int
    let coverUrl: String?
    let coverColor: String?

    var isReading: Bool { finished == nil && abandoned == nil && started != nil }
    var isAbandoned: Bool { finished == nil && abandoned != nil }

    /// How far through an abandoned book the reading got, as a whole percent.
    var abandonedPercent: Int? {
        guard let at = abandonedAtMin, let length = audioLengthMin, length > 0 else { return nil }
        return min(100, Int((at / length * 100).rounded()))
    }

    /// The page on books.chappyasel.com.
    var pageURL: URL { BooksLink.bookURL(id) }
}

/// A book whose notes mention the search, from `books.searchNotes`.
struct NoteMatch: Decodable, Sendable {
    struct Segment: Decodable, Hashable, Sendable {
        let text: String
        let match: Bool
    }

    let bookId: String
    let excerpt: [Segment]
    let anchor: String?
}

/// The shelf's sort fields, labelled and ordered as the site's sort menu
/// (`SORT_OPTIONS` in `src/app/books/components/BookSort.tsx`).
enum ShelfSortField: String, CaseIterable, Identifiable, Sendable {
    case finished, title, rating, publicationYear, runtime, pageCount, color

    var id: String { rawValue }

    var label: String {
        switch self {
        case .finished: "Read Date"
        case .title: "Title"
        case .rating: "Rating"
        case .publicationYear: "Published"
        case .runtime: "Runtime"
        case .pageCount: "Pages"
        case .color: "Color"
        }
    }

    /// The site's icon for the field (`BookSort` `SORT_ICONS`).
    var icon: String {
        switch self {
        case .finished: Icon.bold("Clock")
        case .title: Icon.bold("TextAa")
        case .rating: Icon.bold("Star")
        case .publicationYear: Icon.bold("CalendarBlank")
        case .runtime: Icon.bold("Headphones")
        case .pageCount: Icon.bold("BookOpenText")
        case .color: Icon.bold("Palette")
        }
    }

    /// The direction a field takes when it is picked (`DEFAULT_SORT_ORDER`).
    var defaultAscending: Bool { self == .title || self == .color }

    /// The order control's words (`SORT_ORDER_LABELS`).
    static func orderLabel(ascending: Bool) -> String { ascending ? "Ascending" : "Descending" }
}

/// Cover sizes, kept in `?size=` on the site and per device in the app.
/// The site's widths (110, 170, 260 px) all give two columns on a phone, so
/// the app gives each size its own column count instead.
enum ShelfSize: String, CaseIterable, Identifiable, Sendable {
    case S, M, L

    static let `default`: ShelfSize = .M

    var id: String { rawValue }

    var label: String {
        switch self {
        case .S: "Small"
        case .M: "Medium"
        case .L: "Large"
        }
    }

    /// The site shows S, M and L as letters; the menu's icons are Phosphor's.
    var icon: String {
        switch self {
        case .S: Icon.bold("GridNine")
        case .M: Icon.bold("SquaresFour")
        case .L: Icon.bold("Square")
        }
    }

    /// The narrowest a cover may get, so a phone shows three, two or one.
    var minimumWidth: Double {
        switch self {
        case .S: 100
        case .M: 150
        case .L: 240
        }
    }
}

/// The site's filter switches (`FILTER_SWITCHES` in
/// `src/app/books/lib/filters.ts`), in its order.
enum ShelfSwitch: String, CaseIterable, Identifiable, Sendable {
    case hasNotes, hasSummary, isReread, abandoned

    var id: String { rawValue }

    var label: String {
        switch self {
        case .hasNotes: "Has Notes"
        case .hasSummary: "Is Summarized"
        case .isReread: "Re-reads"
        case .abandoned: "Show Abandoned"
        }
    }

    /// The site's icon for the switch (`BookFilters` `SWITCH_ICONS`).
    var icon: String {
        switch self {
        case .hasNotes: Icon.bold("Notebook")
        case .hasSummary: Icon.bold("TextAlignLeft")
        case .isReread: Icon.bold("ArrowsClockwise")
        case .abandoned: Icon.bold("BookmarkSimple")
        }
    }

    var keyPath: WritableKeyPath<ShelfFilters, Bool?> {
        switch self {
        case .hasNotes: \.hasNotes
        case .hasSummary: \.hasSummary
        case .isReread: \.isReread
        case .abandoned: \.abandoned
        }
    }
}

/// The site's filter parameters (`searchParamsParsers`), with its meanings:
/// a switch is nil when off and true when on, and a link may carry false
/// (`?hasNotes=false` shows the books without notes, as on the site).
struct ShelfFilters: Equatable, Sendable {
    /// In the order they were picked, as the address keeps them.
    var tags: [String] = []
    var minRating: Int?
    var hasNotes: Bool?
    var hasSummary: Bool?
    var isReread: Bool?
    var abandoned: Bool?

    /// Any filter set (`hasActiveFilters` in `BookFilters.tsx`).
    var isActive: Bool { self != ShelfFilters() }

    mutating func toggle(_ tag: String) {
        if let index = tags.firstIndex(of: tag) { tags.remove(at: index) } else { tags.append(tag) }
    }

    /// A switch as the site shows it: on only when true.
    func isOn(_ toggle: ShelfSwitch) -> Bool { self[keyPath: toggle.keyPath] ?? false }

    /// The site sets true or clears.
    mutating func set(_ toggle: ShelfSwitch, _ on: Bool) { self[keyPath: toggle.keyPath] = on ? true : nil }
}

/// The Filters menu's words (`src/app/books/lib/filters.ts`).
enum ShelfFilterWords {
    static let title = "Filters"
    static let clear = "Clear"
    static let tags = "Tags"
    static let minRating = "Min Rating"
    static let minRatingStars = Array(1...5)
}

/// The filter list's tag orders (`TAG_SORT_MODES`).
enum TagSortMode: String, CaseIterable, Identifiable, Sendable {
    case `default`, count, alphabetical

    var id: String { rawValue }

    var label: String {
        switch self {
        case .default: "Natural"
        case .count: "By Count"
        case .alphabetical: "A-Z"
        }
    }

    /// The site's icon for the order (`BookFilters` `TAG_SORT_ICONS`).
    var icon: String {
        switch self {
        case .default: Icon.bold("List")
        case .count: Icon.bold("Hash")
        case .alphabetical: Icon.bold("SortAscending")
        }
    }
}

/// What `books.getTags` and `books.getStats` answer: the tags most used
/// first, and how many reads (abandoned ones aside) carry each.
struct ShelfTagStats: Codable, Equatable, Sendable {
    var tags: [String]
    var counts: [String: Int]

    /// The same answer worked out from the shelf, for when the server
    /// hasn't answered: every tag on a book that isn't abandoned, per read.
    static func counted(_ books: [ShelfBook]) -> ShelfTagStats {
        var counts: [String: Int] = [:]
        for book in books where book.abandoned == nil {
            for tag in book.tags { counts[tag, default: 0] += 1 }
        }
        let tags = counts.sorted { a, b in
            a.value != b.value ? a.value > b.value : a.key.localizedCompare(b.key) == .orderedAscending
        }.map(\.key)
        return ShelfTagStats(tags: tags, counts: counts)
    }
}

struct ShelfSection: Identifiable, Sendable {
    let id: String
    let books: [ShelfBook]

    /// The count after the header, as the site prints it.
    var countLabel: String { ShelfLayout.sectionCountLabel(books.count) }
}

struct NoteRow: Identifiable, Sendable {
    let book: ShelfBook
    let excerpt: [NoteMatch.Segment]
    let anchor: String?
    var id: String { book.id }
}

/// The shelf's narrowing, sorting and sections, ported from
/// `src/app/books/lib/shelf.ts` so the app lays books out as
/// books.chappyasel.com does. `ios/ChappyTests` checks it against the
/// site's answers in `src/lib/books/parity/vectors.json`.
enum ShelfLayout {
    /// The shelf under every filter except the text query. Zoomed out it is
    /// every book, abandoned ones still hidden unless shown (`narrowShelf`).
    static func shelf(_ books: [ShelfBook], filters: ShelfFilters, zoomOut: Bool = false) -> [ShelfBook] {
        books.filter { book in
            if !(filters.abandoned ?? false), book.abandoned != nil { return false }
            if zoomOut { return true }
            if !filters.tags.isEmpty, !filters.tags.contains(where: book.tags.contains) { return false }
            if let min = filters.minRating, min != 0 {
                guard let rating = book.rating, rating != 0, rating >= min else { return false }
            }
            if let hasNotes = filters.hasNotes, book.hasNotes != hasNotes { return false }
            if let hasSummary = filters.hasSummary, book.hasSummary != hasSummary { return false }
            if filters.isReread != nil, book.readNumber <= 1 { return false }
            return true
        }
    }

    /// The covers' half of the search (`searchShelf`).
    static func search(_ books: [ShelfBook], query: String, zoomOut: Bool = false) -> [ShelfBook] {
        if zoomOut || query.isEmpty { return books }
        return books.filter { matches($0, query: query) }
    }

    static func matches(_ book: ShelfBook, query: String) -> Bool {
        guard !query.isEmpty else { return true }
        let needle = query.lowercased()
        return book.title.lowercased().contains(needle) || book.author.lowercased().contains(needle)
    }

    /// `localeCompare` in the reader's locale, as the site's sort uses.
    static func localeCompare(_ a: String, _ b: String, locale: Locale = .current) -> ComparisonResult {
        a.compare(b, options: [], range: nil, locale: locale)
    }

    static func sorted(
        _ books: [ShelfBook],
        by field: ShelfSortField,
        ascending: Bool,
        now: Date = Date(),
        locale: Locale = .current
    ) -> [ShelfBook] {
        if field == .color { return CoverColor.order(books, ascending: ascending) }
        let today = isoString(now)
        // Missing years and lengths go last in either direction.
        let missing = ascending ? Double.infinity : -Double.infinity
        func key(_ book: ShelfBook) -> Key {
            switch field {
            case .finished: .text(book.finished ?? book.abandoned ?? today)
            case .rating: .number(Double(book.rating ?? 0))
            case .publicationYear: .number(book.publicationYear.map(Double.init) ?? missing)
            case .runtime: .number(book.audioLengthMin ?? missing)
            case .pageCount: .number(book.pageCount.map(Double.init) ?? missing)
            case .title, .color: .title(book.title)
            }
        }
        // Stable: ties keep the server's order, as Array.prototype.sort does.
        return books.enumerated()
            .map { (offset: $0.offset, book: $0.element, key: key($0.element)) }
            .sorted { a, b in
                let order = a.key.compare(b.key, locale: locale)
                if order == .orderedSame { return a.offset < b.offset }
                return ascending ? order == .orderedAscending : order == .orderedDescending
            }
            .map(\.book)
    }

    private enum Key {
        case text(String), title(String), number(Double)

        func compare(_ other: Key, locale: Locale) -> ComparisonResult {
            switch (self, other) {
            case let (.text(a), .text(b)): a == b ? .orderedSame : (a < b ? .orderedAscending : .orderedDescending)
            case let (.title(a), .title(b)): ShelfLayout.localeCompare(a, b, locale: locale)
            case let (.number(a), .number(b)): a == b ? .orderedSame : (a < b ? .orderedAscending : .orderedDescending)
            default: .orderedSame
            }
        }
    }

    /// Splits sorted books into the site's section headers, in its order.
    static func sections(
        _ books: [ShelfBook],
        by field: ShelfSortField,
        ascending: Bool,
        now: Date = Date(),
        calendar: Calendar = .current,
        locale: Locale = .current
    ) -> [ShelfSection] {
        var groups: [String: [ShelfBook]] = [:]
        for book in books {
            groups[groupKey(book, field, now: now, calendar: calendar), default: []].append(book)
        }
        let keys = groups.keys.sorted { a, b in
            keyPrecedes(a, b, field: field, ascending: ascending, locale: locale)
        }
        return keys.map { ShelfSection(id: $0, books: groups[$0]!) }
    }

    static func sectionCountLabel(_ count: Int) -> String { "(\(count))" }

    static func groupKey(_ book: ShelfBook, _ field: ShelfSortField, now: Date = Date(), calendar: Calendar = .current) -> String {
        switch field {
        case .finished:
            let date = (book.finished ?? book.abandoned).flatMap(parseISO) ?? now
            return String(calendar.component(.year, from: date))
        case .rating:
            guard let rating = book.rating, rating != 0 else { return "Other" }
            return "\(rating) \(rating == 1 ? "star" : "stars")"
        case .publicationYear:
            return book.publicationYear.map(String.init) ?? "Unknown"
        case .runtime:
            return runtimeBucket(book.audioLengthMin)
        case .pageCount:
            return pageBucket(book.pageCount)
        case .title:
            guard let first = book.title.unicodeScalars.first,
                  ("a"..."z").contains(first) || ("A"..."Z").contains(first) else { return "#" }
            return String(first).uppercased()
        case .color:
            return CoverColor.label(book.coverColor)
        }
    }

    static let runtimeBuckets = ["Under 5h", "5–10h", "10–15h", "15–20h", "20h+"]
    static let pageBuckets = ["Under 200 pages", "200–400", "400–600", "600+"]

    private static func runtimeBucket(_ minutes: Double?) -> String {
        guard let minutes else { return "Unknown" }
        let hours = minutes / 60
        if hours < 5 { return runtimeBuckets[0] }
        if hours < 10 { return runtimeBuckets[1] }
        if hours < 15 { return runtimeBuckets[2] }
        if hours < 20 { return runtimeBuckets[3] }
        return runtimeBuckets[4]
    }

    private static func pageBucket(_ pages: Int?) -> String {
        guard let pages else { return "Unknown" }
        if pages < 200 { return pageBuckets[0] }
        if pages < 400 { return pageBuckets[1] }
        if pages < 600 { return pageBuckets[2] }
        return pageBuckets[3]
    }

    private static func keyPrecedes(_ a: String, _ b: String, field: ShelfSortField, ascending: Bool, locale: Locale) -> Bool {
        func byIndex(_ labels: [String]) -> Bool {
            if a == "Unknown" { return false }
            if b == "Unknown" { return true }
            let diff = (labels.firstIndex(of: a) ?? -1) - (labels.firstIndex(of: b) ?? -1)
            return ascending ? diff < 0 : diff > 0
        }
        func byNumber(last: String) -> Bool {
            if a == last { return false }
            if b == last { return true }
            let x = Int(a.prefix { $0.isNumber }) ?? 0
            let y = Int(b.prefix { $0.isNumber }) ?? 0
            return ascending ? x < y : x > y
        }
        switch field {
        case .finished: return byNumber(last: "")
        case .rating: return byNumber(last: "Other")
        case .publicationYear: return byNumber(last: "Unknown")
        case .runtime: return byIndex(runtimeBuckets)
        case .pageCount: return byIndex(pageBuckets)
        case .color: return CoverColor.labelPrecedes(a, b, ascending: ascending)
        case .title:
            if a == "#" { return true }
            if b == "#" { return false }
            let order = localeCompare(a, b, locale: locale)
            return ascending ? order == .orderedAscending : order == .orderedDescending
        }
    }

    /// The tags the filter list offers, in the chosen order
    /// (`sortFilterTags`). `tags` is the server's list, most used first.
    static func filterTags(_ tags: [String], mode: TagSortMode, counts: [String: Int]) -> [String] {
        switch mode {
        case .default:
            return tagOrder.filter(tags.contains)
        case .count:
            // Stable, as Array.prototype.sort is: ties keep the server's order.
            return tags.filter(tagOrder.contains).enumerated()
                .sorted { a, b in
                    let x = counts[a.element] ?? 0, y = counts[b.element] ?? 0
                    return x != y ? x > y : a.offset < b.offset
                }
                .map(\.element)
        case .alphabetical:
            // The default sort compares UTF-16 code units.
            return tags.filter(tagOrder.contains).sorted { $0.utf16.lexicographicallyPrecedes($1.utf16) }
        }
    }

    /// The count after a tag, "(12)", or nil when it has none (`tagCountLabel`).
    static func tagCountLabel(_ count: Int) -> String? { count > 0 ? "(\(count))" : nil }

    /// The tag's badge icon, a Phosphor name (`getTagIconName` in
    /// `src/lib/books/tagColors.ts`), and Book for a tag the list lacks.
    static func tagIcon(_ tag: String) -> String { tagIcons[tag] ?? "Book" }

    private static let tagIcons = [
        "Business Strategy": "Compass",
        "Business Operations": "Gear",
        "Entrepreneurship": "RocketLaunch",
        "Innovation": "Lightbulb",
        "Leadership": "Crown",
        "Management": "Briefcase",
        "Information Technology": "HardDrives",
        "Emerging Technology": "Circuitry",
        "AI": "Sparkle",
        "Futurism": "Binoculars",
        "Pure Science": "Flask",
        "Applied Science": "Wrench",
        "Stats & data": "ChartLineUp",
        "Physical Health": "Heart",
        "Clinical Psychology": "Stethoscope",
        "Cognitive Psychology": "Brain",
        "Habits & Biases": "Repeat",
        "Personal Growth": "Plant",
        "Productivity": "CheckCircle",
        "Personal Finance": "CurrencyDollar",
        "Interpersonal": "Handshake",
        "Philosophy": "Scroll",
        "Happiness & Success": "Sun",
        "Sociology": "UsersThree",
        "Politics": "Gavel",
        "Macroeconomics": "GlobeHemisphereWest",
        "Microeconomics": "Storefront",
        "Contemporary Issues": "Newspaper",
        "History (Pre-WWII)": "Hourglass",
        "History (Post-WWII)": "ClockCounterClockwise",
        "Biographies": "IdentificationCard",
        "Classical Literature": "Bookmarks",
        "Contemporary Literature": "Book",
        "Science Fiction": "Alien",
    ]

    /// The text the notes search sends, or nil when there is too little to
    /// search for (`noteSearchQuery` in `src/lib/books/notesSearch.ts`).
    static func noteQuery(_ raw: String) -> String? {
        let cleaned = String(raw.unicodeScalars.map { CharacterSet.controlCharacters.contains($0) ? " " : Character($0) })
            .split(whereSeparator: \.isWhitespace)
            .joined(separator: " ")
        guard cleaned.count >= 2 else { return nil }
        return String(cleaned.prefix(80))
    }

    /// The site's curated tag order (`defaultTagOrder` in
    /// `src/lib/books/tagColors.ts`).
    static let tagOrder = [
        "Business Strategy", "Business Operations", "Entrepreneurship", "Innovation", "Leadership",
        "Management", "Information Technology", "Emerging Technology", "AI", "Futurism",
        "Pure Science", "Applied Science", "Stats & data", "Physical Health", "Clinical Psychology",
        "Cognitive Psychology", "Habits & Biases", "Personal Growth", "Productivity",
        "Personal Finance", "Interpersonal", "Philosophy", "Happiness & Success", "Sociology",
        "Politics", "Macroeconomics", "Microeconomics", "Contemporary Issues", "History (Pre-WWII)",
        "History (Post-WWII)", "Biographies", "Classical Literature", "Contemporary Literature",
        "Science Fiction",
    ]

    static func isoString(_ date: Date) -> String {
        Date.ISO8601FormatStyle(includingFractionalSeconds: true).format(date)
    }

    static func parseISO(_ value: String) -> Date? {
        (try? Date.ISO8601FormatStyle(includingFractionalSeconds: true).parse(value))
            ?? (try? Date.ISO8601FormatStyle().parse(value))
    }
}

/// The shelf's columns on an iPhone Duo open wide, whose screen folds down
/// the middle. Equal covers fill from the leading edge, sized so a gap
/// between two of them falls on the fold and no cover crosses it.
enum ShelfFold {
    static let gap = 16.0
    /// Wider than any screen with a side column that doesn't fold in half.
    static let openWidth = 600.0

    /// `width` is the row's and `fold` the fold's place along it.
    static func columns(minimum: Double, width: Double, fold: Double) -> (count: Int, width: Double) {
        let left = ((fold + gap / 2) / (minimum + gap)).rounded()
        return columns(left: left, gap: gap, width: width, fold: fold)
    }

    /// The full view's: no cover wider than `maximum`, so every book still
    /// fits on the screen.
    static func columns(maximum: Double, width: Double, fold: Double) -> (count: Int, width: Double) {
        let gap = ShelfZoom.gap
        let left = ((fold + gap / 2) / (maximum + gap)).rounded(.up)
        return columns(left: left, gap: gap, width: width, fold: fold)
    }

    private static func columns(left: Double, gap: Double, width: Double, fold: Double) -> (count: Int, width: Double) {
        let left = max(1, left)
        let before = fold - gap / 2
        let after = width - fold - gap / 2
        let cover = (before - (left - 1) * gap) / left
        let right = max(0, ((after + gap) / (cover + gap)).rounded(.down))
        return (Int(left + right), cover)
    }
}

/// The full view: every book on one screen when it fits, as the site's
/// `ZoomOutButton` works it out for the window.
enum ShelfZoom {
    static let gap = 4.0
    /// Covers never go below this, so a long shelf scrolls instead.
    static let minimumWidth = 18.0
    /// Nor above this, the site's largest zoomed-out cover.
    static let maximumWidth = 100.0

    /// The widest cover at which `count` books, 2:3 and `gap` apart, fit in
    /// `width` by `height`.
    static func coverWidth(count: Int, width: Double, height: Double) -> Double {
        guard count > 0, width > 0, height > 0 else { return maximumWidth }
        var cover = maximumWidth
        while cover > minimumWidth {
            let perRow = max(1, Int((width + gap) / (cover + gap)))
            let rows = (count + perRow - 1) / perRow
            if Double(rows) * (cover * 1.5 + gap) - gap <= height { return cover }
            cover -= 1
        }
        return minimumWidth
    }
}
