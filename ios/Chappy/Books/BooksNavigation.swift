import Observation
import SwiftUI

/// A books.chappyasel.com address: the shelf (with any filters in its
/// query, as the site's tag links carry) or one book's page.
enum BooksLink {
    case shelf(URLComponents)
    case book(URL)

    static let origin = URL(string: "https://books.chappyasel.com")!

    static func bookURL(_ id: String, query: [URLQueryItem] = [], anchor: String? = nil) -> URL {
        var parts = URLComponents(url: origin, resolvingAgainstBaseURL: false)!
        parts.path = "/\(id)"
        if !query.isEmpty { parts.queryItems = query }
        parts.fragment = anchor
        return parts.url!
    }

    /// Nil for an address outside Books. A book on www (`/books/<id>`) is
    /// moved to the books host, where its saved copy is kept.
    init?(_ url: URL) {
        guard SiteTab.owning(url) == .books,
              let parts = URLComponents(url: url, resolvingAgainstBaseURL: false) else { return nil }
        var segments = url.path.split(separator: "/").map(String.init)
        if !(url.host?.lowercased().hasPrefix("books.") ?? false) { segments = Array(segments.dropFirst()) }
        guard let id = segments.first, !id.isEmpty else {
            self = .shelf(parts)
            return
        }
        var book = URLComponents(url: Self.origin, resolvingAgainstBaseURL: false)!
        book.path = "/" + segments.joined(separator: "/")
        book.query = parts.query
        book.fragment = parts.fragment
        self = .book(book.url ?? url)
    }
}

/// One screen pushed on the Books stack: a book's page, or another site page
/// opened from one that has no tab of its own.
struct BooksPage: Hashable {
    let url: URL
}

/// The Books tab's stack, which other tabs, widget taps and links in a book
/// page drive (`SiteBrowser.show`, `RootView.onOpenURL`).
@MainActor
@Observable
final class BooksNavigation {
    static let shared = BooksNavigation()

    var path: [BooksPage] = []
    /// Bumped to scroll the shelf to its top (`ShelfView`).
    private(set) var scrollToTopRequests = 0

    private init() {}

    /// Shows a Books address: the shelf pops to the list (applying any
    /// filters the link carries), a book pushes its page. False when the
    /// address isn't in Books.
    @discardableResult
    func open(_ url: URL) -> Bool {
        guard let link = BooksLink(url) else { return false }
        switch link {
        case .shelf(let parts):
            path = []
            applyShelfQuery(parts.queryItems ?? [])
        case .book(let url):
            push(url)
        }
        return true
    }

    func push(_ url: URL) {
        if path.last?.url == url { return }
        path.append(BooksPage(url: url))
    }

    /// The tab's button tapped while it shows: back to the list, then to the top.
    func returnToTop() {
        if !path.isEmpty {
            path = []
            return
        }
        scrollToTopRequests += 1
    }

    /// The site's shelf parameters (`src/app/books/lib/searchParams.ts`). A
    /// link without any keeps the shelf as it is, as a link to a tab's own
    /// first page keeps that tab's page.
    private func applyShelfQuery(_ items: [URLQueryItem]) {
        let known: Set<String> = ["tags", "minRating", "hasNotes", "hasSummary", "isReread", "abandoned", "q", "sort", "order"]
        guard items.contains(where: { known.contains($0.name) }) else { return }
        let store = BooksStore.shared
        func value(_ name: String) -> String? { items.first { $0.name == name }?.value }
        func flag(_ name: String) -> Bool { value(name) == "true" }
        var filters = ShelfFilters()
        filters.tags = Set((value("tags") ?? "").split(separator: ",").map(String.init).filter { !$0.isEmpty })
        filters.minRating = value("minRating").flatMap(Int.init)
        filters.hasNotes = flag("hasNotes")
        filters.hasSummary = flag("hasSummary")
        filters.rereads = flag("isReread")
        filters.showAbandoned = flag("abandoned")
        store.filters = filters
        store.query = value("q") ?? ""
        if let sort = value("sort") {
            // Old links combine the two: `finished-desc`.
            let parts = sort.split(separator: "-").map(String.init)
            let field = ShelfSortField(rawValue: parts.first ?? "") ?? .finished
            let order = value("order") ?? (parts.count > 1 ? parts[1] : nil)
            store.sortField = field
            store.ascending = order.map { $0 == "asc" } ?? field.defaultAscending
        }
        scrollToTopRequests += 1
    }
}
