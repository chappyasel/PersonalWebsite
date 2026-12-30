import CryptoKit
import SwiftUI
import UIKit
import WebKit

/// Styles every site page so it reads as part of the app, not a web page: no
/// grey flash on a tap, no text selection or callout on controls, no zoom, and
/// no focus ring from a tap. Prose and its links stay selectable, so a quote
/// can be copied; a long press on a link opens the app's menu (`SiteBrowser`).
/// The sheet is adopted rather than inserted, so React never sees a node it
/// didn't render.
enum NativeLook {
    static let script = WKUserScript(
        source: """
        (() => {
          const sheet = new CSSStyleSheet();
          sheet.replaceSync(`
            html { -webkit-tap-highlight-color: transparent; touch-action: manipulation; }
            button, summary, label, select, img, svg, [role=button], [role=tab],
            [role=switch], [role=checkbox], [role=option], [role=menuitem] {
              -webkit-user-select: none; user-select: none;
            }
            button, summary, [role=button], img:not(a img), svg:not(a svg) {
              -webkit-touch-callout: none;
            }
            :focus:not(:focus-visible) { outline: none !important; }
            /* What the app does natively: the room's section rail and search
               (the tab bar, the Search tab), the theme and sound buttons and
               the header rows' back link and theme toggle (the app's menu).
               The site tags them data-app-chrome; a header separator beside
               a hidden item goes with it. */
            [data-app-chrome] { display: none !important; }
            [data-app-chrome] + [data-hero-sep],
            [data-hero-sep]:has(+ [data-app-chrome]:last-child) { display: none !important; }
          `);
          document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
          // Pinch zoom off. Next can replace the viewport tag on a client
          // navigation, so it is patched each time one appears.
          const patch = () => {
            for (const meta of document.querySelectorAll('meta[name="viewport"]')) {
              if (!/maximum-scale/.test(meta.content)) {
                meta.content += ", maximum-scale=1, user-scalable=no";
              }
            }
          };
          document.addEventListener("DOMContentLoaded", () => {
            patch();
            new MutationObserver(patch).observe(document.head, { childList: true });
          });
        })();
        """,
        injectionTime: .atDocumentStart,
        forMainFrameOnly: true,
        in: .page
    )
}

/// One haptic for each tap on a control, on every page of the site. The app's
/// own script listens for the taps, so the site needs no code for it, and it
/// runs apart from the page's scripts, which can't call it.
@MainActor
enum SiteHaptics {
    static let handler = "chappyHaptic"

    static let script = WKUserScript(
        source: """
        if (/(^|\\.)chappyasel\\.com$/.test(location.hostname) || location.hostname.endsWith(".ts.net")) {
          const controls = "a[href], button, summary, select, input, [role=button], "
            + "[role=checkbox], [role=switch], [role=option], [role=menuitem], [role=tab]";
          window.addEventListener("click", (event) => {
            if (!event.isTrusted || !(event.target instanceof Element)) return;
            const control = event.target.closest(controls);
            if (!control || control.matches(":disabled, [aria-disabled=true]")) return;
            window.webkit.messageHandlers.chappyHaptic.postMessage(null);
          }, { capture: true, passive: true });
        }
        """,
        injectionTime: .atDocumentStart,
        forMainFrameOnly: true,
        in: .defaultClient
    )

    /// Kept for the app's run: a generator made and dropped in the same call
    /// can let its tap go unplayed.
    private static let generator = UIImpactFeedbackGenerator(style: .medium)

    static func play() {
        generator.impactOccurred()
        generator.prepare()
    }
}

/// The phone's text size setting, applied to a page's text with
/// `-webkit-text-size-adjust`. Page zoom scaled the whole layout without
/// reflowing it, so large sizes ran past the screen's edge; this sets only
/// the text larger and the page reflows around it.
@MainActor
enum TextSize {
    static var percent: Int { Int((setting * siteScale * 100).rounded()) }

    /// The site's text on the app's type scale (`BooksInk.size(of:)`): its
    /// 12, 14 and 16px sizes come out at iOS's footnote, subheadline and
    /// body, 13, 15 and 17pt, at the default text size. Home's room keeps
    /// the site's own sizes (it never loads this script).
    static let siteScale: CGFloat = 1.08

    /// Sets the text size as the page starts. The size it carries is the one
    /// when the browser was made, so `update` runs again after each load.
    static var script: WKUserScript {
        WKUserScript(
            source: """
            (() => {
              const sheet = new CSSStyleSheet();
              window.__chappyTextSize = (percent) => sheet.replaceSync(percent === 100 ? "" :
                `html { -webkit-text-size-adjust: ${percent}% !important; text-size-adjust: ${percent}% !important; }`);
              window.__chappyTextSize(\(percent));
              document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
            })();
            """,
            injectionTime: .atDocumentStart,
            forMainFrameOnly: true,
            in: .page
        )
    }

    static func update(_ webView: WKWebView) {
        webView.evaluateJavaScript("window.__chappyTextSize?.(\(percent)); null")
    }

    private static var setting: CGFloat {
        switch UIApplication.shared.preferredContentSizeCategory {
        case .extraSmall: 0.82
        case .small: 0.88
        case .medium: 0.94
        case .extraLarge: 1.12
        case .extraExtraLarge: 1.24
        case .extraExtraExtraLarge: 1.36
        case .accessibilityMedium: 1.5
        case .accessibilityLarge: 1.65
        case .accessibilityExtraLarge: 1.8
        case .accessibilityExtraExtraLarge: 1.95
        case .accessibilityExtraExtraExtraLarge: 2.1
        default: 1
        }
    }
}

/// The last copy of each page seen, for reading without a connection. A copy
/// opens with its scripts off: it is the page as it looked, not a working app.
@MainActor
enum OfflinePages {
    private static let limit = 80

    private static var directory: URL {
        FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0]
            .appending(path: "offline-pages", directoryHint: .isDirectory)
    }

    private static func file(for url: URL) -> URL {
        var parts = URLComponents(url: url, resolvingAgainstBaseURL: false)
        parts?.fragment = nil
        let key = parts?.string ?? url.absoluteString
        let digest = SHA256.hash(data: Data(key.utf8)).map { String(format: "%02x", $0) }.joined()
        return directory.appending(path: "\(digest.prefix(32)).webarchive")
    }

    static func save(_ webView: WKWebView, for url: URL) {
        let target = file(for: url)
        webView.createWebArchiveData { result in
            guard case let .success(data) = result else { return }
            let fm = FileManager.default
            try? fm.createDirectory(at: directory, withIntermediateDirectories: true)
            try? data.write(to: target, options: .atomic)
            prune()
        }
    }

    static func copy(of url: URL) -> Data? {
        try? Data(contentsOf: file(for: url))
    }

    /// Keeps the most recent pages.
    private static func prune() {
        let fm = FileManager.default
        guard let files = try? fm.contentsOfDirectory(
            at: directory, includingPropertiesForKeys: [.contentModificationDateKey]
        ), files.count > limit else { return }
        let dated = files.map { file in
            (file, (try? file.resourceValues(forKeys: [.contentModificationDateKey]))?.contentModificationDate ?? .distantPast)
        }
        for (file, _) in dated.sorted(by: { $0.1 > $1.1 }).dropFirst(limit) {
            try? fm.removeItem(at: file)
        }
    }

    /// Errors that mean the network, not the page, failed.
    static func isOffline(_ error: Error) -> Bool {
        let error = error as NSError
        guard error.domain == NSURLErrorDomain else { return false }
        return [
            NSURLErrorNotConnectedToInternet, NSURLErrorNetworkConnectionLost, NSURLErrorTimedOut,
            NSURLErrorCannotFindHost, NSURLErrorCannotConnectToHost, NSURLErrorDNSLookupFailed,
            NSURLErrorDataNotAllowed, NSURLErrorInternationalRoamingOff,
        ].contains(error.code)
    }
}

/// The site's theme (System, Light or Dark) is the app's too. The site keeps
/// it in a `theme` cookie its hosts share, written whenever a page's theme
/// changes. The app reads that cookie, sets its windows to match, and tells
/// every open page, so a choice made on any page or in a book's Aa menu
/// reaches the whole app, native screens included.
@MainActor
enum SiteAppearance {
    /// The site's order and labels (`THEME_ORDER`, `THEME_LABEL`).
    /// With the site's icons (`theme-toggle.tsx` `THEME_ICON`).
    static let choices: [(value: String, label: String, icon: String)] = [
        ("system", "System", Icon.bold("CircleHalf")),
        ("light", "Light", Icon.bold("Sun")),
        ("dark", "Dark", Icon.bold("Moon")),
    ]

    private static let key = "siteTheme"
    private static let pages = NSHashTable<WKWebView>.weakObjects()
    private static let watcher = CookieWatcher()
    private static var started = false

    static var theme: String { UserDefaults.standard.string(forKey: key) ?? "system" }

    static func track(_ webView: WKWebView) { pages.add(webView) }

    /// Every open site page, for a setting that should reach them all.
    static var openPages: [WKWebView] { pages.allObjects }

    static func start() {
        guard !started else { return }
        started = true
        applyToWindows()
        WKWebsiteDataStore.default().httpCookieStore.add(watcher)
        refresh()
    }

    /// A choice from the app's own menu, made on the page in front: it sets
    /// the cookie as the site's toggle would, then every page follows.
    static func choose(_ choice: String, on webView: WKWebView) {
        webView.evaluateJavaScript("""
        (() => {
          const domain = /(^|\\.)chappyasel\\.com$/.test(location.hostname) ? "; domain=.chappyasel.com" : "";
          document.cookie = "theme=\(choice); path=/" + domain + "; max-age=31536000; SameSite=Lax";
        })(); null
        """)
        adopt(choice)
    }

    fileprivate static func refresh() {
        Task { @MainActor in
            let cookies = await WKWebsiteDataStore.default().httpCookieStore.allCookies()
            let site = cookies.filter { cookie in
                cookie.name == "theme" && SiteTab.isSiteHost(
                    cookie.domain.hasPrefix(".") ? String(cookie.domain.dropFirst()) : cookie.domain
                )
            }
            // The site writes the shared `.chappyasel.com` cookie; a host's
            // own is older.
            let value = (site.first { $0.domain.hasPrefix(".") } ?? site.first)?.value
            if let value, choices.contains(where: { $0.value == value }) { adopt(value) }
        }
    }

    /// Posted once the windows and pages have switched.
    static let changed = Notification.Name("SiteAppearanceChanged")

    private static func adopt(_ choice: String) {
        guard choice != theme else { return }
        UserDefaults.standard.set(choice, forKey: key)
        applyToWindows()
        NotificationCenter.default.post(name: changed, object: nil)
        // next-themes listens for `storage` events, so each page re-themes
        // as it would for a change in another browser tab.
        for page in pages.allObjects {
            page.evaluateJavaScript("""
            (() => { try {
              localStorage.setItem("theme", "\(choice)");
              window.dispatchEvent(new StorageEvent("storage", { key: "theme", newValue: "\(choice)" }));
            } catch (_) {} })(); null
            """)
        }
    }

    private static func applyToWindows() {
        let style: UIUserInterfaceStyle = switch theme {
        case "dark": .dark
        case "light": .light
        default: .unspecified
        }
        for case let scene as UIWindowScene in UIApplication.shared.connectedScenes {
            for window in scene.windows where window.overrideUserInterfaceStyle != style {
                // A plain switch left the screen on show with its old status
                // bar and bar buttons until it went away; a crossfade redraws
                // everything at once.
                UIView.transition(with: window, duration: 0.25, options: .transitionCrossDissolve) {
                    window.overrideUserInterfaceStyle = style
                }
                var top = window.rootViewController
                while let next = top?.presentedViewController { top = next }
                top?.setNeedsStatusBarAppearanceUpdate()
                window.rootViewController?.setNeedsStatusBarAppearanceUpdate()
            }
        }
    }

    private final class CookieWatcher: NSObject, WKHTTPCookieStoreObserver {
        func cookiesDidChange(in cookieStore: WKHTTPCookieStore) {
            Task { @MainActor in SiteAppearance.refresh() }
        }
    }
}

/// The soft blur the native tabs draw under the floating tab bar
/// (`.scrollEdgeEffectStyle(.soft, for: .bottom)`), for a site page. The
/// tab bar never finds a web view's scroll view, so a page's text passed
/// under it sharp, bent by the glass (Owner, 2026-12-10: "broken blur"). A
/// band over the bar's height takes the scroll view's bottom edge effect,
/// as Home's card does for its own edges (`EdgeBand`). The page's controller
/// is told of the scroll view too, so the bar shrinks as the page scrolls,
/// and opens at its top. The blur is hidden while the bar is shrunk.
@MainActor
final class TabBarEdge {
    private let band = EdgeBand()
    private weak var scrollView: UIScrollView?
    private var offset: NSKeyValueObservation?
    private var atTop = true
    /// A native view is drawn over the page, so the bar follows that one's
    /// scroll view instead, which iOS finds itself.
    var isCovered = false {
        didSet {
            // Back in view at its top, which it may have reached unseen.
            if oldValue, !isCovered, atTop { MiniTabBar.shared.reachedTop() }
        }
    }

    init(scrollView: UIScrollView, in container: UIView) {
        self.scrollView = scrollView
        offset = scrollView.observe(\.contentOffset) { [weak self] scroll, _ in
            MainActor.assumeIsolated {
                if scroll.window != nil { MiniTabBar.shared.follow() }
                let top = scroll.contentOffset.y <= 1 - scroll.adjustedContentInset.top
                guard let self, top != self.atTop else { return }
                self.atTop = top
                if top, !self.isCovered, scroll.window != nil { MiniTabBar.shared.reachedTop() }
            }
        }
        scrollView.bottomEdgeEffect.style = .soft
        let interaction = UIScrollEdgeElementContainerInteraction()
        interaction.scrollView = scrollView
        interaction.edge = .bottom
        band.addInteraction(interaction)
        container.addSubview(band)
    }

    /// Call from the container's `layoutSubviews`: the band covers what the
    /// tab bar and the home indicator take at the bottom. On an iPhone Duo
    /// closed or open wide the tab bar stands along one side, which insets
    /// that side, and a short band blurs the page's foot, as in the native
    /// tabs.
    func layout(in container: UIView) {
        let onSide = container.safeAreaInsets.left > 0 || container.safeAreaInsets.right > 0
        let height = onSide ? SideBarFade.full : container.safeAreaInsets.bottom
        band.frame = CGRect(x: 0, y: container.bounds.height - height, width: container.bounds.width, height: height)
        container.bringSubviewToFront(band)
        // Read during layout, so UIKit lays out again when the bar changes.
        let hidden = MiniTabBar.shared.isShrunk && !onSide
        if let edge = scrollView?.bottomEdgeEffect, edge.isHidden != hidden {
            UIView.animate(withDuration: MiniTabBar.fade) { edge.isHidden = hidden }
        }
        guard container.window != nil else { return }
        var responder = container.next
        while let next = responder, !(next is UIViewController) { responder = next.next }
        guard let page = responder as? UIViewController else { return }
        let named = page.contentScrollView(for: .bottom) === scrollView
        if isCovered, named {
            page.setContentScrollView(nil, for: .bottom)
        } else if !isCovered, !named {
            page.setContentScrollView(scrollView, for: .bottom)
        }
    }
}

// MARK: - A screen with no status bar over it

/// An iPhone Duo closed or open wide has its clock in the side column, so
/// the top safe area is nothing and a page with no bar of its own would rest
/// against the glass, in the screen's rounded corner.
enum ScreenEdge {
    static let margin: CGFloat = 20
}

private struct ClearsScreenEdge: ViewModifier {
    @State private var top = ScreenEdge.margin

    func body(content: Content) -> some View {
        content
            .safeAreaPadding(.top, max(ScreenEdge.margin - top, 0))
            .onGeometryChange(for: CGFloat.self) { $0.safeAreaInsets.top } action: { top = $0 }
    }
}

extension View {
    /// Keeps a scrolling page that hides its bar off the top of the glass.
    func clearsScreenEdge() -> some View { modifier(ClearsScreenEdge()) }
}
