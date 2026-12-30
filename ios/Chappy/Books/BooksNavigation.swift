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

    /// The book a page's address is for.
    static func bookID(_ url: URL) -> String? {
        guard case .book(let url)? = BooksLink(url) else { return nil }
        return url.path.split(separator: "/").first.map(String.init)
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

/// One screen pushed on a native tab's stack: a book's page, an exercise
/// or workout page on Lifts, a page Systems links to, or another site page
/// opened from one that has no tab of its own.
struct BooksPage: Hashable {
    /// The native tab whose stack the page is on: its links push there.
    enum Stack: Hashable { case books, lifts, systems }

    /// The same address can be on a stack twice.
    let id = UUID()
    let url: URL
    var stack: Stack = .books
}

/// The Books tab's stack, which other tabs, widget taps and links in a book
/// page drive (`SiteBrowser.show`, `RootView.onOpenURL`).
@MainActor
@Observable
final class BooksNavigation {
    static let shared = BooksNavigation()

    var path: [BooksPage] = [] { didSet { OpenPages.keeper.settle() } }
    /// Bumped to scroll the shelf to its top (`ShelfView`).
    private(set) var scrollToTopRequests = 0

    private init() {
        #if DEBUG
        // Debug builds launched with `-ChappyBooksURL <url>` open that Books
        // address once the tab first shows, the way a widget tap or a link
        // from another tab does. Simulator checks use it, since a simulator
        // sends https links to Safari.
        let arguments = UserDefaults.standard.volatileDomain(forName: UserDefaults.argumentDomain)
        if let value = arguments["ChappyBooksURL"] as? String, let url = URL(string: value) {
            DispatchQueue.main.async { self.open(url) }
        }
        #endif
    }

    /// Shows a Books address: the shelf pops to the list (applying any
    /// filters the link carries), a book pushes its page. False when the
    /// address isn't in Books.
    @discardableResult
    func open(_ url: URL) -> Bool {
        guard let link = BooksLink(url) else { return false }
        switch link {
        case .shelf(let parts):
            path = []
            applyShelfQuery(parts.percentEncodedQuery)
        case .book(let url):
            push(url)
        }
        return true
    }

    func push(_ url: URL) {
        if path.last?.url == url { return }
        path.append(BooksPage(url: url))
    }

    /// A press on the shelf. With a book already open beside it, on an open
    /// iPhone Duo, the new one takes its place, so Back closes it.
    func pick(_ url: URL) {
        if path.last?.url == url { return }
        path = [BooksPage(url: url)]
    }

    /// The tab's button tapped while it shows: back to the list, then to the top.
    func returnToTop() {
        if !path.isEmpty {
            path = []
            return
        }
        scrollToTopRequests += 1
    }

    /// The site's shelf parameters (`src/app/books/lib/searchParams.ts`),
    /// read as the site reads them (`ShelfURL`). A link without any keeps
    /// the shelf as it is, as a link to a tab's own first page keeps that
    /// tab's page.
    private func applyShelfQuery(_ query: String?) {
        guard ShelfURL.hasShelfParams(query) else { return }
        let params = ShelfURL.params(fromQuery: query)
        let hasSize = ShelfURL.searchParams(query ?? "").contains { $0.0 == "size" }
        BooksStore.shared.apply(params, hasSize: hasSize)
        scrollToTopRequests += 1
    }
}
