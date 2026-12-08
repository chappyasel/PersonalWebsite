import Foundation

/// The page's one PostHog event, as the site sends it: a /systems visit is
/// `deep_page_entered {page: "systems"}` once per page load
/// (`AnalyticsRouteTracker`), here once per return to the front. The event
/// and its properties come from the parity manifest.
@MainActor
enum SystemsAnalytics {
    private static var counted: Set<DaylightDoc> = []

    /// The manual's visit is its own (`deep_page_entered {page: "manual"}`).
    static func pageShown(_ doc: DaylightDoc = .systems) {
        guard !counted.contains(doc) else { return }
        counted.insert(doc)
        let visit = doc.visit
        ShelfAnalytics.send(visit.event, visit.properties, page: .init(doc.pageURL))
    }

    static func visitEnded() { counted = [] }
}
