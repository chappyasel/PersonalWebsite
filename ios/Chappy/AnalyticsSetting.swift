import Foundation
import WebKit

/// Settings' Share Analytics switch, on unless turned off. Off stops the
/// app's own events (`ShelfAnalytics`) and sets a cookie on chappyasel.com
/// that the site's pages read before they load PostHog or send an event
/// (`analyticsOptedOut` in `src/lib/analytics.ts`). A cookie, not a page
/// script, so every web view and page, open or not yet loaded, sees the
/// switch as it is now.
@MainActor
enum AnalyticsSetting {
    private static let key = "shareAnalytics"
    static let cookieName = "chappy_no_analytics"

    static var isEnabled: Bool {
        UserDefaults.standard.object(forKey: key) as? Bool ?? true
    }

    static func set(_ on: Bool) async {
        UserDefaults.standard.set(on, forKey: key)
        let store = WKWebsiteDataStore.default().httpCookieStore
        if on {
            for cookie in await store.allCookies() where cookie.name == cookieName {
                await store.deleteCookie(cookie)
            }
        } else if let cookie = optOutCookie {
            await store.setCookie(cookie)
        }
    }

    /// Writes the cookie again at launch, in case iOS cleared the web data.
    static func restore() async {
        guard !isEnabled, let cookie = optOutCookie else { return }
        await WKWebsiteDataStore.default().httpCookieStore.setCookie(cookie)
    }

    private static var optOutCookie: HTTPCookie? {
        HTTPCookie(properties: [
            .name: cookieName,
            .value: "1",
            .domain: ".chappyasel.com",
            .path: "/",
            .secure: "TRUE",
            .expires: Date().addingTimeInterval(5 * 365 * 24 * 60 * 60),
        ])
    }
}
