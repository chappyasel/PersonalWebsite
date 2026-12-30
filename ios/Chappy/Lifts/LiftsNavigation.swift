import Observation
import SwiftUI

/// A weightlifting address: the dashboard (with any controls in its query)
/// or a page under it, an exercise (`/<slug>`) or a workout
/// (`/workout/<date>`), which stays the live site.
enum LiftsLink {
    case dashboard(URLComponents)
    case page(URL)

    /// Nil for an address outside Lifts. A page on the weightlifting host
    /// moves to www, as the site's own links on a phone go.
    init?(_ url: URL) {
        guard SiteTab.owning(url) == .lifts,
              let parts = URLComponents(url: url, resolvingAgainstBaseURL: false) else { return nil }
        var segments = url.path.split(separator: "/").map(String.init)
        if !(url.host?.lowercased().hasPrefix("weightlifting.") ?? false) { segments = Array(segments.dropFirst()) }
        guard !segments.isEmpty else {
            self = .dashboard(parts)
            return
        }
        var page = URLComponents(string: LiftsDashboard.origin)!
        page.path += "/" + segments.joined(separator: "/")
        page.query = parts.query
        page.fragment = parts.fragment
        self = .page(page.url ?? url)
    }

    /// The exercise page's slug, nil for a workout.
    static func slug(_ url: URL) -> String? {
        let segments = url.path.split(separator: "/").map(String.init).drop { $0 == "weightlifting" }
        guard segments.count == 1, let slug = segments.first else { return nil }
        return slug
    }
}

/// The Lifts tab's stack, which other tabs, widget taps, Search and links in
/// a pushed page drive (`SiteBrowser.show`, `RootView.onOpenURL`).
@MainActor
@Observable
final class LiftsNavigation {
    static let shared = LiftsNavigation()

    var path: [BooksPage] = [] { didSet { OpenPages.keeper.settle() } }
    /// Bumped to scroll the dashboard to its top (`LiftsView`).
    private(set) var scrollToTopRequests = 0
    /// Debug builds launched with `-ChappyLiftsSection <id>` scroll to that
    /// section once it draws, for simulator captures.
    private(set) var debugSection: String?

    private init() {
        #if DEBUG
        // `-ChappyLiftsURL <url>` switches to Lifts at launch and opens that
        // address, for simulator checks (a simulator sends https to Safari).
        let arguments = UserDefaults.standard.volatileDomain(forName: UserDefaults.argumentDomain)
        if let value = arguments["ChappyLiftsURL"] as? String, let url = URL(string: value) {
            // Set after the tab view first draws: a selection set before
            // that holds, but the tab view still shows Home.
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) {
                AppNavigation.shared.show(.lifts)
                self.open(url)
            }
        }
        debugSection = arguments["ChappyLiftsSection"] as? String
        #endif
    }

    /// Shows a Lifts address: the dashboard pops to the top of the stack
    /// (applying any controls the link carries); a page pushes. False when
    /// the address isn't in Lifts.
    @discardableResult
    func open(_ url: URL) -> Bool {
        guard let link = LiftsLink(url) else { return false }
        switch link {
        case .dashboard(let parts):
            path = []
            let query = parts.percentEncodedQuery
            if LiftsDashboard.hasParams(query) {
                LiftsStore.shared.apply(LiftsDashboard.params(fromQuery: query))
            }
        case .page(let url):
            push(url)
        }
        return true
    }

    func push(_ url: URL) {
        if path.last?.url == url { return }
        path.append(BooksPage(url: url, stack: .lifts))
    }

    /// A press on the dashboard, which takes the place of a page already open
    /// beside it (`BooksNavigation.pick`).
    func pick(_ url: URL) {
        if path.last?.url == url { return }
        path = [BooksPage(url: url, stack: .lifts)]
    }

    func exerciseURL(_ slug: String) -> URL { URL(string: "\(LiftsDashboard.origin)/\(slug)")! }

    func workoutURL(_ date: String) -> URL { URL(string: "\(LiftsDashboard.origin)/workout/\(date)")! }

    /// The tab's button tapped while it shows: back to the dashboard, then
    /// to the top.
    func returnToTop() {
        if !path.isEmpty {
            path = []
            return
        }
        scrollToTopRequests += 1
    }
}

/// The dashboard's one PostHog event, as the site sends it
/// (`AnalyticsRouteTracker`): a visit is `deep_page_entered` with
/// `page: "weightlifting"`, once per time the app comes to the front.
@MainActor
enum LiftsAnalytics {
    static let visitEvent = "deep_page_entered"
    static let visitProperties = ["page": "weightlifting"]
    private static let page = ShelfAnalytics.Page(
        url: LiftsDashboard.origin, host: "www.chappyasel.com", path: "/weightlifting"
    )
    private static var countedThisVisit = false

    static func shown() {
        guard !countedThisVisit else { return }
        countedThisVisit = true
        ShelfAnalytics.send(visitEvent, visitProperties, page: page)
    }

    static func visitEnded() { countedThisVisit = false }
}
