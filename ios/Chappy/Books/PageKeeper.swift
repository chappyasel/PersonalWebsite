import Foundation

/// A page's web view and what goes with it.
@MainActor
protocol KeptPage: AnyObject {
    /// Some view holds it, on screen or under another page.
    var isHeld: Bool { get }
    func close()
}

/// Owns the open pages' web views, outside the views that show them. An
/// iPhone Duo shows a page pushed while closed and beside its list while
/// open, which are two views, and the page has to pass from one to the other
/// without loading again. A page is closed once it has left its tab's stack
/// and no view holds it.
@MainActor
final class PageKeeper<Page: KeptPage> {
    private var kept: [UUID: Page] = [:]
    private let isOpen: (UUID) -> Bool

    init(isOpen: @escaping (UUID) -> Bool) { self.isOpen = isOpen }

    func page(_ id: UUID, make: () -> Page) -> Page {
        if let page = kept[id] { return page }
        let page = make()
        // Systems and Search show pages of their own, which no stack lists.
        if isOpen(id) { kept[id] = page }
        return page
    }

    /// A view let go of its page.
    func released(_ page: Page) {
        if kept.values.contains(where: { $0 === page }) {
            settle()
        } else if !page.isHeld {
            page.close()
        }
    }

    /// A stack changed.
    func settle() {
        for (id, page) in kept where !isOpen(id) && !page.isHeld {
            kept[id] = nil
            page.close()
        }
    }
}

/// The pages of the Books and Lifts tabs.
@MainActor
enum OpenPages {
    static let keeper = PageKeeper<BookPageBrowser> { id in
        BooksNavigation.shared.path.contains { $0.id == id }
            || LiftsNavigation.shared.path.contains { $0.id == id }
    }
}
