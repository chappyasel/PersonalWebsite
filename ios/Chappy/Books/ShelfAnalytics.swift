import Foundation
import UIKit
import WebKit

/// The shelf's PostHog events, sent as the site sends them
/// (`src/lib/analytics.ts`): a /books visit is one `deep_page_entered`
/// with `page: "books"` (the site sends no `$pageview`), and Copy Link is
/// `book_link_copied`. They go to PostHog's capture endpoint over HTTP, with
/// the site's public project key (`NEXT_PUBLIC_POSTHOG_KEY`).
///
/// Like the site's client, events never make a person profile, and the URL
/// properties carry no query: the site strips them (`sanitizeAnalyticsProperties`).
/// The distinct id is the one the web views' PostHog keeps in its cookie, so
/// the app and its web pages count as one visitor; before any web page has
/// set one, the app uses its own id, kept per install.
@MainActor
enum ShelfAnalytics {
    static let host = URL(string: "https://us.i.posthog.com/i/v0/e/")!
    /// The site's public project key: it ships in every page's JavaScript.
    static let projectKey = "phc_3170VnKvKzE2bB0rqTT9eT5NQ0XAhefA0M7Igytk4np"

    static let shelfVisitEvent = "deep_page_entered"
    static let shelfVisitProperties: [String: String] = ["page": "books"]
    static let linkCopiedEvent = "book_link_copied"

    /// The visit counts once per time the app comes to the front, as the
    /// site's counts once per page load (`captureOnce`).
    private static var countedThisVisit = false

    static func shelfShown() {
        guard !countedThisVisit else { return }
        countedThisVisit = true
        send(shelfVisitEvent, shelfVisitProperties)
    }

    /// Called when the app goes to the background: the next showing is a new visit.
    static func visitEnded() { countedThisVisit = false }

    static func linkCopied(_ book: ShelfBook) {
        send(linkCopiedEvent, ["book_id": book.id, "book_title": book.title])
    }

    // MARK: Sending

    /// Where an event happened, as posthog-js records the page.
    struct Page: Sendable {
        let url: String
        let host: String
        let path: String

        static let shelf = Page(url: ShelfURL.origin + "/", host: "books.chappyasel.com", path: "/")

        init(url: String, host: String, path: String) {
            self.url = url
            self.host = host
            self.path = path
        }

        /// A site page by its URL, as posthog-js reads `location`.
        init(_ page: URL) {
            self.init(url: page.absoluteString, host: page.host ?? "", path: page.path.isEmpty ? "/" : page.path)
        }
    }

    /// Sends an event as the site's client would on `page`. Other native
    /// tabs (`LiftsAnalytics`, `SystemsAnalytics`) send theirs through here.
    static func send(_ event: String, _ properties: [String: String], page: Page = .shelf) {
        guard AnalyticsSetting.isEnabled else { return }
        #if targetEnvironment(simulator)
        // Simulator and test runs stay out of the site's numbers.
        if ProcessInfo.processInfo.environment["CHAPPY_ANALYTICS"] != "1" { return }
        #endif
        Task {
            let id = await distinctID()
            // Turned off while the id was read.
            guard AnalyticsSetting.isEnabled else { return }
            let body = payload(event: event, properties: properties, distinctID: id, now: Date(), page: page)
            guard let data = try? JSONSerialization.data(withJSONObject: body) else { return }
            var request = URLRequest(url: host)
            request.httpMethod = "POST"
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
            request.httpBody = data
            request.timeoutInterval = 10
            _ = try? await URLSession.shared.data(for: request)
        }
    }

    /// The capture body: the event, its properties, and the properties
    /// posthog-js adds to every event, with the shelf's address as the page.
    static func payload(
        event: String, properties: [String: String], distinctID: String, now: Date, page: Page = .shelf
    ) -> [String: Any] {
        var all: [String: Any] = properties
        all["$current_url"] = page.url
        all["$host"] = page.host
        all["$pathname"] = page.path
        all["$lib"] = "chappy-ios"
        all["$lib_version"] = Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String ?? ""
        all["$app_build"] = Bundle.main.infoDictionary?["CFBundleVersion"] as? String ?? ""
        all["$os"] = "iOS"
        all["$os_version"] = UIDevice.current.systemVersion
        all["$device_type"] = "Mobile"
        all["$process_person_profile"] = false
        return [
            "api_key": projectKey,
            "event": event,
            "distinct_id": distinctID,
            "properties": all,
            "timestamp": ShelfLayout.isoString(now),
        ]
    }

    // MARK: Identity

    private static let installKey = "posthog-distinct-id"

    /// The web views' PostHog id when a page has set one, else this install's.
    static func distinctID() async -> String {
        let cookies = await WKWebsiteDataStore.default().httpCookieStore.allCookies()
        if let id = webDistinctID(cookies) { return id }
        if let id = UserDefaults.standard.string(forKey: installKey) { return id }
        let id = UUID().uuidString.lowercased()
        UserDefaults.standard.set(id, forKey: installKey)
        return id
    }

    /// posthog-js keeps `{"distinct_id": …}` in the `ph_<key>_posthog` cookie.
    static func webDistinctID(_ cookies: [HTTPCookie]) -> String? {
        guard let cookie = cookies.first(where: { $0.name == "ph_\(projectKey)_posthog" }),
              let json = cookie.value.removingPercentEncoding?.data(using: .utf8),
              let object = try? JSONSerialization.jsonObject(with: json) as? [String: Any],
              let id = object["distinct_id"] as? String, !id.isEmpty else { return nil }
        return id
    }
}
