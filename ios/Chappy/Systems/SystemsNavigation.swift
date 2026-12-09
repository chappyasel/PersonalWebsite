import Observation
import SwiftUI

/// A screen pushed on the Systems tab's stack, over the three document
/// cards: a native Daylight document (Personal Systems, the manual, the
/// routine), or a page live from the site (a book's page).
enum SystemsPage: Hashable {
    case systems
    case manual
    case routine
    case site(URL)
}

/// The Systems tab's stack, and each native document's folds.
@MainActor
@Observable
final class SystemsNavigation {
    static let shared = SystemsNavigation()

    var path: [SystemsPage] = []

    let systems = DaylightFolds(doc: .systems, data: DaylightDoc.systems.data)
    let manual = DaylightFolds(doc: .manual, data: DaylightDoc.manual.data)
    let routine = DaylightFolds(doc: .routine, data: DaylightDoc.routine.data)

    func folds(_ doc: DaylightDoc) -> DaylightFolds {
        switch doc {
        case .systems: systems
        case .manual: manual
        case .routine: routine
        }
    }

    private init() {}

    /// Debug builds launched with `-ChappySystemsURL <url>` show the Systems
    /// tab at that address, as a link from another tab does (a simulator
    /// sends https links to Safari). `RootView` calls this once.
    static func openLaunchArgument() {
        #if DEBUG
        let arguments = UserDefaults.standard.volatileDomain(forName: UserDefaults.argumentDomain)
        guard let value = arguments["ChappySystemsURL"] as? String, let url = URL(string: value) else { return }
        AppNavigation.shared.show(.systems)
        shared.open(url)
        #endif
    }

    /// Shows one of the three documents over the cards, at its anchor when
    /// the link has one. From a page already on this stack (the manual's
    /// link to the routine) a document pushes, so Back returns.
    func open(_ url: URL) {
        let page = Self.page(for: url)
        if AppNavigation.shared.selection == .site(.systems), !path.isEmpty, path.last != page {
            path.append(page)
        } else if path != [page] {
            path = [page]
        }
        guard let doc = Self.doc(of: page) else { return }
        if let anchor = url.fragment, !anchor.isEmpty {
            doc.folds.reveal(anchor, in: doc.data)
        } else {
            doc.folds.scrollToTop()
        }
    }

    /// The document a Systems address shows.
    static func page(for url: URL) -> SystemsPage {
        guard SiteTab.isSystemsCompanion(url) else { return .systems }
        let host = url.host?.lowercased() ?? ""
        let first = url.path.lowercased().split(separator: "/").first
        if host.hasPrefix("manual.") || first == "manual" { return .manual }
        return .routine
    }

    private static func doc(of page: SystemsPage) -> DaylightDoc? {
        switch page {
        case .systems: .systems
        case .manual: .manual
        case .routine: .routine
        case .site: nil
        }
    }

    func push(_ url: URL) {
        path.append(.site(url))
    }

    /// A card tapped: its document over the cards.
    func show(_ card: SystemsCards.Key) {
        switch card {
        case .systems: path = [.systems]
        case .manual: path = [.manual]
        case .routine: path = [.routine]
        }
    }

    /// Bumped to scroll the cards back to their top.
    private(set) var cardsToTopRequests = 0

    /// The tab's button tapped while it shows: back to the cards, then to
    /// their top.
    func returnToTop() {
        if path.isEmpty { cardsToTopRequests += 1 } else { path = [] }
    }
}
