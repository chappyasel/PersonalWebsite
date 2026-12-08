import Observation
import SwiftUI

/// A screen pushed on the Systems tab's stack, over the three document
/// cards: the native Personal Systems page, or a page live from the site
/// (the manual, the routine, a book's page).
enum SystemsPage: Hashable {
    case systems
    case site(URL)
}

/// The Systems tab's stack and which folds are open. Deep links (Search
/// results, other tabs' links, `onOpenURL`) open the folds around their
/// anchor and scroll to it, as `/systems#<id>` does on the site.
@MainActor
@Observable
final class SystemsNavigation {
    static let shared = SystemsNavigation()

    var path: [SystemsPage] = []

    /// Open top-level sections; every one but Further Reading at first.
    var openSections: Set<String>
    /// The one open layer: below 640px the site's layers are an accordion
    /// that starts with all seven folded.
    var openLayer: String?
    /// Open dropdowns, by anchor.
    var openToggles: Set<String> = []

    /// The anchor waiting to be scrolled to, bumped with `scrollRequests`
    /// so the same anchor twice still scrolls. The page takes it when it
    /// shows, so a link that arrives before the page exists still lands.
    private var scrollTarget: String?
    private(set) var scrollRequests = 0

    func takeScrollTarget() -> String? {
        defer { scrollTarget = nil }
        return scrollTarget
    }
    private(set) var scrollToTopRequests = 0

    /// An anchor asked for before the page's data was there.
    private var pendingAnchor: String?

    private init() {
        let folded = Set(SystemsManifest.shared.folds.sectionsFolded)
        let ids = SystemsStore.shared.data?.sections.map(\.id) ?? []
        openSections = Set(ids).subtracting(folded)
        seen = Set(ids)
    }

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

    /// Sections the data names that nobody has folded or opened yet start in
    /// their default state (a section added in Notion after launch).
    func adopt(_ data: SystemsData) {
        let folded = Set(SystemsManifest.shared.folds.sectionsFolded)
        let known = openSections.union(seen)
        for section in data.sections where !known.contains(section.id) && !folded.contains(section.id) {
            openSections.insert(section.id)
        }
        seen.formUnion(data.sections.map(\.id))
        if let anchor = pendingAnchor {
            pendingAnchor = nil
            reveal(anchor, in: data)
        }
    }

    private var seen: Set<String> = []

    /// Shows one of the three documents over the cards: /systems at its
    /// anchor, or the manual or the routine. From a page already on this
    /// stack (the manual's link to the routine) a document pushes, so Back
    /// returns.
    func open(_ url: URL) {
        if SiteTab.isSystemsCompanion(url) {
            if AppNavigation.shared.selection == .site(.systems), !path.isEmpty {
                path.append(.site(url))
            } else {
                path = [.site(url)]
            }
            return
        }
        path = [.systems]
        guard let anchor = url.fragment, !anchor.isEmpty else {
            scrollToTopRequests += 1
            return
        }
        if let data = SystemsStore.shared.data {
            reveal(anchor, in: data)
        } else {
            pendingAnchor = anchor
        }
    }

    /// Opens every fold around `anchor` and scrolls to it.
    func reveal(_ anchor: String, in data: SystemsData) {
        let route = SystemsRules.revealPath(data, id: anchor)
        guard !route.isEmpty else { return }
        let layers = Set(data.sections.flatMap { $0.layers ?? [] }.map(\.id))
        let sections = Set(data.sections.map(\.id))
        for id in route {
            if sections.contains(id) {
                openSections.insert(id)
            } else if layers.contains(id) {
                openLayer = id
            } else {
                openToggles.insert(id)
            }
        }
        scrollTarget = anchor
        scrollRequests += 1
    }

    func toggleSection(_ id: String) {
        if openSections.contains(id) { openSections.remove(id) } else { openSections.insert(id) }
    }

    /// The accordion: opening one layer closes the one that was open.
    func toggleLayer(_ id: String) {
        openLayer = openLayer == id ? nil : id
    }

    func toggleDropdown(_ id: String) {
        if openToggles.contains(id) { openToggles.remove(id) } else { openToggles.insert(id) }
    }

    func push(_ url: URL) {
        path.append(.site(url))
    }

    /// A card tapped: its document over the cards.
    func show(_ card: SystemsCards.Key) {
        if card == .systems {
            path = [.systems]
        } else {
            path = [.site(SystemsCards.url(of: card))]
        }
    }

    /// The tab's button tapped while it shows: back to the cards.
    func returnToTop() {
        path = []
    }
}
