import Foundation
import WebKit

/// Settings' Share Analytics switch, on unless turned off. Off stops the
/// app's own events (`ShelfAnalytics`) and sets a cookie on chappyasel.com
/// that the site's pages read before they load PostHog or send an event
/// (`analyticsOptedOut` in `src/lib/analytics.ts`), so turning it off
/// reaches pages already open. Each web view also starts with
/// `window.__chappyNoAnalytics` from the saved choice (`script`), so no page
/// sends before the launch has restored the cookie. Turning it back on
/// reaches pages loaded after that; a web view that started with it off
/// stays off until the app relaunches, which errs toward sending nothing.
@MainActor
enum AnalyticsSetting {
    private static let key = "shareAnalytics"
    static let cookieName = "chappy_no_analytics"

    static var isEnabled: Bool {
        UserDefaults.standard.object(forKey: key) as? Bool ?? true
    }

    /// Cookie writes, one after another, so quick taps can't finish out of
    /// order.
    private static var update: Task<Void, Never>?

    static func set(_ on: Bool) {
        UserDefaults.standard.set(on, forKey: key)
        restore()
    }

    /// Makes the cookie match the saved choice: at launch, in case iOS
    /// cleared the web data, and after each change.
    @discardableResult
    static func restore() -> Task<Void, Never> {
        let previous = update
        let task = Task {
            await previous?.value
            let store = WKWebsiteDataStore.default().httpCookieStore
            if isEnabled {
                for cookie in await store.allCookies() where cookie.name == cookieName {
                    await store.deleteCookie(cookie)
                }
            } else if let cookie = optOutCookie {
                await store.setCookie(cookie)
            }
        }
        update = task
        return task
    }

    /// The saved choice, set on each page before the site's scripts run.
    static var script: WKUserScript {
        WKUserScript(
            source: "window.__chappyNoAnalytics = \(isEnabled ? "false" : "true");",
            injectionTime: .atDocumentStart, forMainFrameOnly: false, in: .page
        )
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
