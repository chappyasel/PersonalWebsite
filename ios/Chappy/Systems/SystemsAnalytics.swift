import Foundation

/// The page's one PostHog event, as the site sends it: a /systems visit is
/// `deep_page_entered {page: "systems"}` once per page load
/// (`AnalyticsRouteTracker`), here once per return to the front. The event
/// and its properties come from the parity manifest.
@MainActor
enum SystemsAnalytics {
    private static var countedThisVisit = false

    static func pageShown() {
        guard !countedThisVisit else { return }
        countedThisVisit = true
        let visit = SystemsManifest.shared.analytics.visit
        ShelfAnalytics.send(visit.event, visit.properties, page: .init(SystemsRules.pageURL))
    }

    static func visitEnded() { countedThisVisit = false }
}
