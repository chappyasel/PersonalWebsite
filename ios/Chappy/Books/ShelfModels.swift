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
/// (`src/app/books/components/BookSort.tsx`).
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

    var symbol: String {
        switch self {
        case .finished: "clock"
        case .title: "textformat"
        case .rating: "star"
        case .publicationYear: "calendar"
        case .runtime: "headphones"
        case .pageCount: "book.pages"
        case .color: "paintpalette"
        }
    }

    /// The direction a field takes when it is picked (`DEFAULT_SORT_ORDER`).
    var defaultAscending: Bool { self == .title || self == .color }
}

/// The site's filter sidebar (`BookFilters.tsx`). Each switch narrows when
/// on and does nothing when off, as on the site.
struct ShelfFilters: Equatable, Sendable {
    var tags: Set<String> = []
    var minRating: Int?
    var hasNotes = false
    var hasSummary = false
    var rereads = false
    var showAbandoned = false

    var isActive: Bool { self != ShelfFilters() }
}

struct ShelfSection: Identifiable, Sendable {
    let id: String
    let books: [ShelfBook]
}

struct NoteRow: Identifiable, Sendable {
    let book: ShelfBook
    let excerpt: [NoteMatch.Segment]
    let anchor: String?
    var id: String { book.id }
}

/// The shelf's narrowing, sorting and sections, ported from `BooksGrid.tsx`
/// so the app lays books out as books.chappyasel.com does.
enum ShelfLayout {
    /// The shelf under every filter except the text query.
    static func shelf(_ books: [ShelfBook], filters: ShelfFilters) -> [ShelfBook] {
        books.filter { book in
            if !filters.showAbandoned, book.abandoned != nil { return false }
            if !filters.tags.isEmpty, !book.tags.contains(where: filters.tags.contains) { return false }
            if let min = filters.minRating, (book.rating ?? 0) < min { return false }
            if filters.hasNotes, !book.hasNotes { return false }
            if filters.hasSummary, !book.hasSummary { return false }
            if filters.rereads, book.readNumber <= 1 { return false }
            return true
        }
    }

    static func matches(_ book: ShelfBook, query: String) -> Bool {
        guard !query.isEmpty else { return true }
        let needle = query.lowercased()
        return book.title.lowercased().contains(needle) || book.author.lowercased().contains(needle)
    }

    static func sorted(_ books: [ShelfBook], by field: ShelfSortField, ascending: Bool) -> [ShelfBook] {
        if field == .color { return CoverColor.order(books, ascending: ascending) }
        let today = isoNow()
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
                let order = a.key.compare(b.key)
                if order == .orderedSame { return a.offset < b.offset }
                return ascending ? order == .orderedAscending : order == .orderedDescending
            }
            .map(\.book)
    }

    private enum Key {
        case text(String), title(String), number(Double)

        func compare(_ other: Key) -> ComparisonResult {
            switch (self, other) {
            case let (.text(a), .text(b)): a == b ? .orderedSame : (a < b ? .orderedAscending : .orderedDescending)
            case let (.title(a), .title(b)): a.localizedCompare(b)
            case let (.number(a), .number(b)): a == b ? .orderedSame : (a < b ? .orderedAscending : .orderedDescending)
            default: .orderedSame
            }
        }
    }

    /// Splits sorted books into the site's section headers, in its order.
    static func sections(_ books: [ShelfBook], by field: ShelfSortField, ascending: Bool) -> [ShelfSection] {
        var groups: [String: [ShelfBook]] = [:]
        for book in books {
            groups[groupKey(book, field), default: []].append(book)
        }
        let keys = groups.keys.sorted { a, b in keyPrecedes(a, b, field: field, ascending: ascending) }
        return keys.map { ShelfSection(id: $0, books: groups[$0]!) }
    }

    private static func groupKey(_ book: ShelfBook, _ field: ShelfSortField) -> String {
        switch field {
        case .finished:
            let date = (book.finished ?? book.abandoned).flatMap(parseISO) ?? Date()
            return String(Calendar.current.component(.year, from: date))
        case .rating:
            guard let rating = book.rating, rating > 0 else { return "Other" }
            return "\(rating) \(rating == 1 ? "star" : "stars")"
        case .publicationYear:
            return book.publicationYear.map(String.init) ?? "Unknown"
        case .runtime:
            return runtimeBucket(book.audioLengthMin)
        case .pageCount:
            return pageBucket(book.pageCount)
        case .title:
            guard let first = book.title.first.map({ String($0).uppercased() }),
                  first.count == 1, ("A"..."Z").contains(first) else { return "#" }
            return first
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

    private static func keyPrecedes(_ a: String, _ b: String, field: ShelfSortField, ascending: Bool) -> Bool {
        func byIndex(_ labels: [String]) -> Bool {
            if a == "Unknown" { return false }
            if b == "Unknown" { return true }
            let diff = (labels.firstIndex(of: a) ?? 0) - (labels.firstIndex(of: b) ?? 0)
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
            return ascending ? a < b : a > b
        }
    }

    /// The text the notes search sends, or nil when there is too little to
    /// search for (`noteSearchQuery` in `src/lib/books/notesSearch.ts`).
    static func noteQuery(_ raw: String) -> String? {
        let cleaned = String(raw.unicodeScalars.map { CharacterSet.controlCharacters.contains($0) ? " " : Character($0) })
            .split(whereSeparator: \.isWhitespace)
            .joined(separator: " ")
        guard cleaned.count >= 2 else { return nil }
        return String(cleaned.prefix(80))
    }

    /// The tags the filter offers: those on the default shelf, in the site's
    /// curated order (`defaultTagOrder` in `src/lib/books/tagColors.ts`).
    static func tags(in books: [ShelfBook]) -> [String] {
        let present = Set(books.filter { $0.abandoned == nil }.flatMap(\.tags))
        return tagOrder.filter(present.contains)
    }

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

    private static func isoNow() -> String {
        Date.ISO8601FormatStyle(includingFractionalSeconds: true).format(Date())
    }

    static func parseISO(_ value: String) -> Date? {
        (try? Date.ISO8601FormatStyle(includingFractionalSeconds: true).parse(value))
            ?? (try? Date.ISO8601FormatStyle().parse(value))
    }
}
