import SafariServices
import UIKit
import WebKit

/// One tab's browser, kept for the life of the app. It is created when SwiftUI
/// first shows its tab or once the first tab's page is up (`loadOtherTabs`),
/// never earlier (see `ChappyApp.init`).
///
/// On a room page (Home and its shelf stops) a cover hides the web view until
/// the room says it is on screen. The site skips its drawing handoff in this
/// app (`src/app/components/stacks/boot/nativeShell.ts`) and posts
/// `{boot: "live" | "fallback"}` to the `chappyRoom` handler when the boot
/// settles, with the boot's `failure` on a fallback that failed, which reloads
/// the page once (`reloadFailedRoom`). The cover shows the room as it looked the last time it went live,
/// or the site's background before there is one.
@MainActor
final class SiteBrowser: NSObject, WKNavigationDelegate, WKUIDelegate, WKScriptMessageHandler,
    SFSafariViewControllerDelegate, UIAdaptivePresentationControllerDelegate {
    private static var browsers: [SiteTab: SiteBrowser] = [:]

    static func of(_ tab: SiteTab) -> SiteBrowser {
        if let browser = browsers[tab] { return browser }
        let browser = SiteBrowser(tab: tab)
        browsers[tab] = browser
        return browser
    }

    /// The tab's browser if SwiftUI or `loadOtherTabs` has made it.
    static func existing(_ tab: SiteTab) -> SiteBrowser? { browsers[tab] }

    /// Past this a page that hasn't reported its boot's progress shows its own
    /// boot screen or fallback.
    private static let coverLimit: Duration = .seconds(debugSeconds("ChappyCoverLimit") ?? 10)
    /// The limit for a page that has. The first launches after an install can
    /// take over 20 s while WebKit compiles the room's shaders, and lifting the
    /// cover then swaps the picture for the page's drawing and its number
    /// counts from 2.00 again. The page gives up by itself at 40 s
    /// (`hangBackstopMs` in `worldBootPolicy.ts`) and says so.
    private static let reportingCoverLimit: Duration = .seconds(45)

    let tab: SiteTab
    let view: BrowserView
    let webView: WKWebView
    private var started = false
    private var coverTimeout: Task<Void, Never>?
    /// The covered page said it will report (`starting`, from its inline script).
    private var roomAnnounced = false
    /// The covered page's navigation has committed. Until then the page it
    /// replaces can still post.
    private var roomCommitted = false
    /// The covered page has posted how far its boot has come.
    private var roomReporting = false
    /// Home's section card, in native glass over the room (`HomeCard`).
    private var card: HomeCard?
    /// The page's glass controls, drawn natively above it (`NativeGlass`).
    private let glass: NativeGlass

    private init(tab: SiteTab) {
        self.tab = tab
        let config = WKWebViewConfiguration()
        config.allowsInlineMediaPlayback = true
        config.mediaTypesRequiringUserActionForPlayback = []
        config.applicationNameForUserAgent = "ChappyApp/1"
        if tab == .home, let store = LaunchBenchmark.dataStore { config.websiteDataStore = store }
        webView = WKWebView(frame: .zero, configuration: config)
        view = BrowserView(webView: webView)
        glass = NativeGlass(webView: webView)
        super.init()
        // The content controller holds this handler strongly. Browsers live as
        // long as the app, so the cycle is never collected anyway.
        config.userContentController.add(self, name: "chappyRoom")
        config.userContentController.addUserScript(NativeLook.script)
        config.userContentController.addUserScript(SiteHaptics.script)
        // The room sizes itself to the screen, so only the other tabs follow
        // the phone's text size.
        if tab != .home { config.userContentController.addUserScript(TextSize.script) }
        if let font = SiteFont.script { config.userContentController.addUserScript(font) }
        config.userContentController.addUserScript(AnalyticsSetting.script)
        if tab == .home, let benchmark = LaunchBenchmark.script {
            config.userContentController.addUserScript(benchmark)
        }
        config.userContentController.add(self, contentWorld: .defaultClient, name: SiteHaptics.handler)
        config.userContentController.addUserScript(NativeGlass.script)
        config.userContentController.add(glass, name: NativeGlass.handler)
        view.addGlass(glass.view)
        webView.navigationDelegate = self
        webView.uiDelegate = self
        urlObservation = webView.observe(\.url, options: [.new]) { [weak self] _, _ in
            Task { @MainActor in
                self?.uncoverIfLeftRoom()
                self?.leavePrivatePage()
            }
        }
        webView.allowsBackForwardNavigationGestures = true
        webView.isInspectable = true
        SiteAppearance.track(webView)
        DeviceTilt.shared.track(webView)
        // Clear until the page paints, so the site's background shows, never white.
        webView.isOpaque = false
        webView.backgroundColor = .clear
        webView.scrollView.backgroundColor = .clear
        // No fade at the top of a page (Owner, 2026-12-08: "or anywhere
        // really"); the tab bar's soft blur stays at the bottom.
        webView.scrollView.topEdgeEffect.isHidden = true
        if tab != .home {
            view.tabBarEdge = TabBarEdge(scrollView: webView.scrollView, in: view)
        }
        NotificationCenter.default.addObserver(
            self, selector: #selector(textSizeChanged),
            name: UIContentSizeCategory.didChangeNotification, object: nil
        )
        // Not on Home: a downward drag on the room's bottom card would also
        // pull the page down and reload the whole room.
        if tab != .home {
            let refresh = UIRefreshControl()
            refresh.addTarget(self, action: #selector(pullToRefresh(_:)), for: .valueChanged)
            webView.scrollView.refreshControl = refresh
        }
        if tab == .home {
            // The room's bottom card rests above the floating tab bar.
            view.bottomInsetChanged = { [weak self] inset in self?.setBottomInset(inset) }
            config.userContentController.addUserScript(HomeCard.script)
            let card = HomeCard(room: webView) { [weak self] in
                guard let self else { return nil }
                return self.webView.url ?? Self.testRoot(for: self.tab) ?? self.tab.rootURL
            }
            view.addCard(card.view)
            self.card = card
        }
    }

    /// Loads the tab's first page, or loads it again when the first try
    /// failed without a page (an offline launch preloads every tab, and a
    /// request that never commits leaves nothing to reload).
    func start() {
        guard !started || (webView.url == nil && !webView.isLoading) else { return }
        started = true
        if tab == .home {
            LaunchBenchmark.mark("load")
            // The card shows over the room's cover while the room loads.
            view.raiseCardOverCover()
            card?.showBeforeRoom()
        }
        load(Self.testRoot(for: tab) ?? tab.rootURL)
    }

    /// Debug builds launched with `-ChappyHomeRoot <url>` (devicectl or the
    /// simulator) open Home on that URL, a local build served over the tailnet,
    /// for timing the room boot inside the app. `-ChappySiteOrigin <origin>`
    /// opens every web tab on that origin instead, such as a PR's preview
    /// deploy. Only the launch argument counts: a saved value would leave the
    /// tab on a server that's gone.
    private static func testRoot(for tab: SiteTab) -> URL? {
        #if DEBUG
        let arguments = UserDefaults.standard.volatileDomain(forName: UserDefaults.argumentDomain)
        if tab == .home, let value = arguments["ChappyHomeRoot"] as? String { return URL(string: value) }
        guard let origin = arguments["ChappySiteOrigin"] as? String,
              var parts = URLComponents(string: origin) else { return nil }
        parts.path = tab.rootURL.path
        return parts.url
        #else
        return nil
        #endif
    }

    #if DEBUG
    private var launchScriptRan = false

    /// Debug builds launched with `-ChappyRoomScript <js>` run it once, a
    /// second after the room first goes live, so a check can open the room
    /// in a given state (a photo, a caption) without taps.
    private func runLaunchScript() {
        let arguments = UserDefaults.standard.volatileDomain(forName: UserDefaults.argumentDomain)
        guard !launchScriptRan, let script = arguments["ChappyRoomScript"] as? String else { return }
        launchScriptRan = true
        Task { @MainActor [weak self] in
            try? await Task.sleep(for: .seconds(1))
            self?.webView.evaluateJavaScript("\(script); null", completionHandler: nil)
        }
    }
    #endif

    func load(_ url: URL) {
        started = true
        if webView.url == url, offlineCopy == nil { return }
        offlineCopy = nil
        coverIfRoom(url)
        webView.load(URLRequest(url: url))
    }

    /// Shows a link tapped in another tab. A link to the section itself keeps
    /// the page this tab is already on, scroll position and all.
    private func open(_ url: URL) {
        if let current = webView.url {
            if isRoom(url), isRoom(current) { return }
            if current.host == url.host, current.path == url.path,
               url.query == nil, url.fragment == nil { return }
        }
        load(url)
    }

    /// Switches to the tab a tapped link belongs to. False when the link stays
    /// in this tab.
    private func handOff(_ url: URL) -> Bool {
        guard let destination = SiteTab.destination(url), destination != tab else { return false }
        return Self.show(url)
    }

    /// Switches to the tab a link belongs to and shows it there. Books,
    /// Lifts and Systems are native: their first screen or a pushed page
    /// (`BooksNavigation`, `LiftsNavigation`, `SystemsNavigation`). False when
    /// the link has no tab of its own.
    @discardableResult
    static func show(_ url: URL) -> Bool {
        guard let destination = SiteTab.destination(url) else { return false }
        if destination == .books {
            BooksNavigation.shared.open(url)
        } else if destination == .lifts {
            LiftsNavigation.shared.open(url)
        } else if destination == .systems {
            SystemsNavigation.shared.open(url)
        } else {
            SiteBrowser.of(destination).open(url)
        }
        AppNavigation.shared.show(destination)
        return true
    }

    /// A link tapped in Home's card: its tab, the room, or Safari, as a tap
    /// on the room page would.
    static func openFromCard(_ url: URL) {
        let scheme = url.scheme?.lowercased()
        if scheme == "mailto" || scheme == "tel" || scheme == "sms" {
            UIApplication.shared.open(url)
            return
        }
        of(.home).follow(url)
    }

    @objc private func pullToRefresh(_ sender: UIRefreshControl) {
        if let copy = offlineCopy {
            load(copy)
            return
        }
        guard let url = webView.url else {
            // Nothing committed yet: start over from the tab's first page.
            load(Self.testRoot(for: tab) ?? tab.rootURL)
            return
        }
        coverIfRoom(url)
        webView.reload()
    }

    // MARK: Tab bar

    /// The tab's button tapped while it shows: back to the tab's first page,
    /// then to the top, as iOS apps do.
    func returnToTop() {
        // The room travels back to its first shelf itself, animated, when
        // it's live (`installNativeHomeTravel` on the site).
        if let url = webView.url, isRoom(url) {
            webView.evaluateJavaScript("window.chappyRoomHome?.() === true") { [weak self] result, _ in
                guard (result as? Bool) != true else { return }
                self?.returnThroughHistory()
            }
            return
        }
        returnThroughHistory()
    }

    private func returnThroughHistory() {
        if let first = webView.backForwardList.backList.first {
            webView.go(to: first)
            return
        }
        let scroll = webView.scrollView
        scroll.setContentOffset(CGPoint(x: 0, y: -scroll.adjustedContentInset.top), animated: true)
    }

    // MARK: Text size

    @objc private func textSizeChanged() {
        if tab != .home { TextSize.update(webView) }
    }

    // MARK: Offline

    /// The page showing is a saved copy of this URL, loaded without a connection.
    private var offlineCopy: URL?
    /// A saved copy about to load, which opens with its scripts off.
    private var pendingCopy: URL?

    /// Shows the saved copy of a page that failed to load for want of a
    /// network. True when there was one.
    private func showOfflineCopy(after error: Error) -> Bool {
        guard OfflinePages.isOffline(error),
              let url = (error as NSError).userInfo[NSURLErrorFailingURLErrorKey] as? URL,
              let data = OfflinePages.copy(of: url) else { return false }
        pendingCopy = url
        offlineCopy = url
        webView.load(data, mimeType: "application/x-webarchive", characterEncodingName: "utf-8", baseURL: url)
        return true
    }

    // MARK: Links

    /// Opens a link as a tap on it would.
    private var urlObservation: NSKeyValueObservation?

    /// Next's router moves to a page without a navigation action, so the
    /// policy never sees it. A private page it reaches opens in Safari on
    /// any build but the Owner's (`OwnerBuild`), and this view steps back.
    /// A load in flight is the policy's to stop, so this skips while one runs.
    private func leavePrivatePage() {
        guard !webView.isLoading, let url = webView.url, OwnerBuild.sendsToSafari(url) else { return }
        if webView.canGoBack { webView.goBack() } else { load(tab.rootURL) }
    }

    private func follow(_ url: URL) {
        if OwnerBuild.sendsToSafari(url) || handOff(url) { return }
        if let host = url.host, SiteTab.isSiteHost(host.lowercased()) {
            load(url)
        } else {
            present(url)
        }
    }

    private func share(_ url: URL) {
        guard let presenter = topController() else { return }
        let sheet = UIActivityViewController(activityItems: [url], applicationActivities: nil)
        sheet.popoverPresentationController?.sourceView = webView
        presenter.present(sheet, animated: true)
    }

    private func topController() -> UIViewController? {
        guard var top = webView.window?.rootViewController else { return nil }
        while let next = top.presentedViewController { top = next }
        return top
    }

    /// A long press on a link: the link lifts, with Open, Share and Copy Link,
    /// in place of WebKit's preview of the page under its URL.
    func webView(
        _ webView: WKWebView,
        contextMenuConfigurationForElement elementInfo: WKContextMenuElementInfo,
        completionHandler: @escaping (UIContextMenuConfiguration?) -> Void
    ) {
        guard let url = elementInfo.linkURL, url.scheme == "https" || url.scheme == "http" else {
            completionHandler(nil)
            return
        }
        let configuration = UIContextMenuConfiguration(identifier: nil, previewProvider: nil) { _ in
            UIMenu(children: [
                UIAction(title: "Open", image: Icon.image(Icon.bold("ArrowUpRight"))) { [weak self] _ in
                    self?.follow(url)
                },
                UIAction(title: "Share…", image: Icon.image(Icon.bold("Export"))) { [weak self] _ in
                    self?.share(url)
                },
                UIAction(title: "Copy Link", image: Icon.image(Icon.bold("Link"))) { _ in
                    UIPasteboard.general.url = url
                },
            ])
        }
        completionHandler(configuration)
    }

    func webView(
        _ webView: WKWebView,
        contextMenuForElement elementInfo: WKContextMenuElementInfo,
        willCommitWithAnimator animator: UIContextMenuInteractionCommitAnimating
    ) {
        guard let url = elementInfo.linkURL else { return }
        animator.addCompletion { [weak self] in self?.follow(url) }
    }

    // MARK: Cover

    private func isRoom(_ url: URL) -> Bool {
        guard tab == .home else { return false }
        if SiteTab.isRoom(url) { return true }
        // A test build's room, on its own host.
        guard let root = Self.testRoot(for: tab), url.host == root.host,
              var parts = URLComponents(url: url, resolvingAgainstBaseURL: false) else { return false }
        parts.host = tab.rootURL.host
        return parts.url.map(SiteTab.isRoom) ?? false
    }

    private static var launchCovered = false

    private func coverIfRoom(_ url: URL, retry: Bool = false) {
        guard isRoom(url) else { return }
        roomAnnounced = false
        roomCommitted = false
        roomReporting = false
        if !Self.launchCovered {
            Self.launchCovered = true
            view.sharpensFromLaunch = tab == .home && (url.path == "/" || url.path.isEmpty)
        }
        view.showCover { screen, style in RoomSnapshot.image(for: url, screen: screen, style: style) }
        startCoverTimeout(extends: !retry)
    }

    /// The retry of a failed room doesn't extend: its first try may already
    /// have held the cover for 40 s.
    private func startCoverTimeout(extends: Bool = true) {
        coverTimeout?.cancel()
        coverTimeout = Task { [weak self] in
            try? await Task.sleep(for: Self.coverLimit)
            guard !Task.isCancelled else { return }
            if extends, self?.roomReporting == true, !Self.coverHeldToLimit {
                try? await Task.sleep(for: Self.reportingCoverLimit - Self.coverLimit)
                guard !Task.isCancelled else { return }
            }
            if self?.tab == .home { LaunchBenchmark.mark("coverTimeout") }
            self?.liftCover(atLimit: true)
        }
    }

    /// Back inside one document (a `popstate`) commits nothing, and the boot it
    /// leaves posts nothing, so the cover would wait out its limit.
    private func uncoverIfLeftRoom() {
        guard roomCommitted, coverTimeout != nil, let url = webView.url, !isRoom(url) else { return }
        liftCover()
    }

    /// When the room's boot last failed and reloaded.
    private var failedRoomReloadedAt: ContinuousClock.Instant?
    /// A second failure this soon after a reload stays on the flat page, so a
    /// slow network or a broken deploy can't reload the room in a loop.
    private static let failedRoomRetryGap: Duration = .seconds(120)

    /// The room's boot hung, threw, or lost its GPU for good, and the page fell
    /// back to its flat document. Loads it again behind the cover (Owner,
    /// 2026-12-08: a Back swipe left Home flat after its 3D never loaded). A
    /// room that was never going to run (no WebGL, reduced motion) reports no
    /// failure and isn't reloaded.
    private func reloadFailedRoom() -> Bool {
        guard let url = webView.url, isRoom(url), !(Self.coverHeldToLimit && coverTimeout != nil) else { return false }
        let now = ContinuousClock.now
        if let last = failedRoomReloadedAt, now - last < Self.failedRoomRetryGap { return false }
        failedRoomReloadedAt = now
        coverIfRoom(url, retry: true)
        webView.reload()
        return true
    }

    /// Debug builds launched with `-ChappyCoverLimit` keep the cover until that
    /// limit, whatever the room reports, and don't reload a failed room, which
    /// would put up a new cover, so `CoverLoadingPillTests` can tap it.
    private static let coverHeldToLimit = debugSeconds("ChappyCoverLimit") != nil

    private func liftCover(atLimit: Bool = false, live: Bool = false) {
        if Self.coverHeldToLimit, !atLimit, coverTimeout != nil { return }
        coverTimeout?.cancel()
        coverTimeout = nil
        view.hideCover(live: live)
        if tab == .home { card?.coverLifted() }
        // The room learns its quality from its first seconds live and keeps
        // what it learns, so a burst of the app's own work then (three pages
        // loading beside it) could cost it the grass on every later visit.
        // Home loads the others when it's left instead (`left()`).
        if tab != .home { loadOtherTabs() }
    }

    /// The tab is on screen again. The room pauses while its page lacks
    /// focus, and WKWebView doesn't take focus back on its own after
    /// another tab or Search was in front.
    func appeared() {
        start()
        if tab == .home { MiniTabBar.shared.home(onScreen: true) }
        if tab == .home, started {
            refocus()
            releaseHeldFrame()
        }
    }

    /// Home may be about to give way to another tab: a finger is on the tab
    /// bar, or a link changed the tab. WKWebView drops the room's drawing
    /// while it's off screen and takes about 0.35 s to draw it again on the
    /// way back, so the tab crossfade (`TabCrossfade`) would fade into a blank
    /// page. A still of the room's last frame waits over it instead. It has
    /// to go up while Home is on screen: by the time a tap changes the
    /// selection, Home has left.
    func holdLastFrame() {
        guard tab == .home, started, !view.isCovered else { return }
        view.holdFrame()
    }

    /// The touch that held the room's frame didn't leave Home. The still
    /// mirrors the room while Home shows, so it can go at once.
    func dropHeldFrame() {
        guard tab == .home, view.window != nil else { return }
        view.releaseFrame(view.holdCount)
    }

    /// Lifts the still once the room has drawn: the page's third animation
    /// frame after it is on screen and has focus again, or after a second.
    private func releaseHeldFrame() {
        // Both lift the still only if Home hasn't left again since, so a
        // late one can't lift the still the next departure holds.
        guard view.heldFrame != nil else { return }
        let hold = view.holdCount
        Task { [weak self] in
            // A failed wait (a reload replaced the page) leaves the still to
            // the fallback below. The script resolves to undefined, so
            // success means it didn't throw.
            guard let self else { return }
            do {
                _ = try await webView.callAsyncJavaScript(
                    "await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(r))))",
                    contentWorld: .page
                )
                view.releaseFrame(hold)
            } catch {}
        }
        Task { [weak self] in
            try? await Task.sleep(for: .seconds(1))
            self?.view.releaseFrame(hold)
        }
    }

    /// The tab went off screen.
    func left() {
        guard tab == .home else { return }
        loadOtherTabs()
        MiniTabBar.shared.home(onScreen: false)
    }

    private static var othersLoaded = false
    private var snapshotTask: Task<Void, Never>?

    /// The next launch's cover, taken once the room has settled rather than
    /// in its first seconds live, while it is still learning its quality. The
    /// room moves up behind an open card and turns with a fold, so a frame
    /// from then would open the next launch on half a shelf (seen 2026-12-29):
    /// it waits until the card has rested, at one screen size, for 3 seconds.
    private func snapshotLater(_ url: URL) {
        // A benchmark run's room isn't the Owner's (its own data store).
        guard !LaunchBenchmark.enabled else { return }
        snapshotTask?.cancel()
        snapshotTask = Task { [weak self] in
            try? await Task.sleep(for: .seconds(20))
            while true {
                guard let self, !Task.isCancelled, self.webView.url == url else { return }
                let still = CACurrentMediaTime() - max(self.view.reshapedAt, self.card?.movedAt ?? 0)
                if self.view.window != nil, self.card?.atPeek ?? true, still >= 3 { break }
                try? await Task.sleep(for: .seconds(1))
            }
            guard let self else { return }
            RoomSnapshot.capture(self.webView, for: url, screen: self.view.screen, style: self.view.traitCollection.userInterfaceStyle)
        }
    }

    /// Once the first tab's page is on screen (the room live, or another
    /// tab's page loaded), loads every other tab's first page off screen, so
    /// a tap on one usually finds it ready. Each gets this view's size first:
    /// a page laid out at zero width would measure itself wrong. Books,
    /// Lifts and Systems are native, so they fetch their data instead.
    private func loadOtherTabs() {
        guard !Self.othersLoaded, view.bounds.size != .zero else { return }
        Self.othersLoaded = true
        Task {
            await BooksStore.shared.refreshIfStale()
            await SystemsStore.shared.refreshIfStale()
        }
        Task { await LiftsStore.shared.refresh() }
        for other in SiteTab.allCases where other != tab && other != .books && other != .lifts && other != .systems {
            let browser = SiteBrowser.of(other)
            if browser.view.window == nil {
                browser.view.frame = view.bounds
                browser.view.layoutIfNeeded()
            }
            browser.start()
        }
    }

    func userContentController(
        _ controller: WKUserContentController,
        didReceive message: WKScriptMessage
    ) {
        if message.name == SiteHaptics.handler {
            SiteHaptics.play()
            return
        }
        guard message.name == "chappyRoom",
              let body = message.body as? [String: Any] else { return }
        if body.keys.contains("card") {
            guard message.frameInfo.isMainFrame else { return }
            card?.roomSaid(body["card"])
            return
        }
        if let stage = body["loading"] as? String {
            guard message.frameInfo.isMainFrame else { return }
            if roomCommitted { roomReporting = true }
            view.roomLoading(stage: stage, loaded: (body["loaded"] as? NSNumber)?.doubleValue ?? 0)
            return
        }
        guard let boot = body["boot"] as? String else { return }
        if boot == "starting" {
            roomAnnounced = true
            if tab == .home { LaunchBenchmark.mark("starting") }
            return
        }
        if boot == "fallback", body["failure"] is String, message.frameInfo.isMainFrame,
           reloadFailedRoom() {
            if tab == .home { LaunchBenchmark.mark("failedReload") }
            return
        }
        liftCover(live: boot == "live")
        if tab == .home, boot == "live" || boot == "fallback" {
            LaunchBenchmark.roomSettled(boot, failure: body["failure"] as? String, in: webView)
        }
        if boot == "live", let url = webView.url, isRoom(url) { snapshotLater(url) }
        #if DEBUG
        if boot == "live" { runLaunchScript() }
        #endif
    }

    // MARK: Navigation

    /// The tab bar's room plus a gap, which the room's sheet keeps clear
    /// (`--app-bottom-inset` in PlacardLayer); the page re-measures on resize.
    private var bottomInset: CGFloat?

    private func setBottomInset(_ inset: CGFloat) {
        bottomInset = inset
        applyBottomInset()
    }

    private func applyBottomInset() {
        // Unknown until the view is on screen. Zero is an answer: a Duo opened
        // wide has its tab bar at the side, and a page left with the taller
        // screen's inset framed the room too high.
        guard let bottomInset else { return }
        let px = Int((bottomInset + 8).rounded())
        webView.evaluateJavaScript("""
        document.documentElement.style.setProperty("--app-bottom-inset", "\(px)px");
        window.dispatchEvent(new Event("resize")); null
        """)
    }

    func webView(_ webView: WKWebView, didCommit navigation: WKNavigation!) {
        if tab == .home { LaunchBenchmark.mark("commit") }
        // What the last page said isn't this one's. A second commit under one
        // cover is a page that came without `coverIfRoom`, by a Back swipe.
        roomAnnounced = false
        roomReporting = false
        if roomCommitted, coverTimeout != nil, !Self.coverHeldToLimit { startCoverTimeout() }
        roomCommitted = true
        card?.roomNavigated()
        glass.navigated()
        // Before the page measures its sheet, or the card grows by the tab
        // bar's share and shrinks back once the page has loaded.
        if tab == .home { applyBottomInset() }
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        webView.scrollView.refreshControl?.endRefreshing()
        if tab != .home { TextSize.update(webView) }
        if tab == .home { applyBottomInset() }
        // The room needs its scripts and the network, so a copy of it is no use.
        if offlineCopy == nil, tab != .home, let url = webView.url, url.scheme == "https" {
            OfflinePages.save(webView, for: url)
        }
        // A room page announces itself while it parses, long before load. A
        // page that didn't (no room, or a deploy from before the announcement)
        // will never report, so it shows now.
        if !roomAnnounced { liftCover() }
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        webView.scrollView.refreshControl?.endRefreshing()
        liftCover()
    }

    func webView(
        _ webView: WKWebView,
        didFailProvisionalNavigation navigation: WKNavigation!,
        withError error: Error
    ) {
        webView.scrollView.refreshControl?.endRefreshing()
        if tab != .home, showOfflineCopy(after: error) { return }
        liftCover()
    }

    /// iOS ends a backgrounded page's web process under memory pressure, which
    /// leaves a blank view. Reload it, behind the cover on a room page.
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        let url = webView.url ?? tab.rootURL
        coverIfRoom(url)
        if webView.url == nil {
            webView.load(URLRequest(url: url))
        } else {
            webView.reload()
        }
    }

    func webView(
        _ webView: WKWebView,
        decidePolicyFor action: WKNavigationAction,
        preferences: WKWebpagePreferences
    ) async -> (WKNavigationActionPolicy, WKWebpagePreferences) {
        if action.targetFrame?.isMainFrame != false {
            if pendingCopy != nil {
                pendingCopy = nil
                preferences.allowsContentJavaScript = false
                return (.allow, preferences)
            }
            // Leaving a saved copy: the next page loads live.
            offlineCopy = nil
        }
        return (await policy(for: action), preferences)
    }

    private func policy(for action: WKNavigationAction) async -> WKNavigationActionPolicy {
        guard let url = action.request.url else { return .cancel }
        let scheme = url.scheme?.lowercased()
        if scheme == "mailto" || scheme == "tel" || scheme == "sms" {
            await UIApplication.shared.open(url)
            return .cancel
        }
        // Not Back, Forward or a reload: those return to this tab's own pages.
        if action.targetFrame?.isMainFrame != false,
           action.navigationType != .backForward, action.navigationType != .reload,
           OwnerBuild.sendsToSafari(url) || handOff(url) {
            // The page thinks it is leaving, and Next's router ignores another
            // tap on the same link until it does. Tell it that it came back,
            // as Safari does after Back.
            try? await webView.evaluateJavaScript(
                "window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })); null"
            )
            return .cancel
        }
        let isSite = url.host.map {
            SiteTab.isSiteHost($0.lowercased()) || $0 == Self.testRoot(for: tab)?.host
        } ?? true
        if isSite || action.targetFrame?.isMainFrame == false { return .allow }
        present(url)
        return .cancel
    }

    /// target=_blank links arrive here; open them in their tab, this view or
    /// Safari.
    func webView(
        _ webView: WKWebView,
        createWebViewWith configuration: WKWebViewConfiguration,
        for action: WKNavigationAction,
        windowFeatures: WKWindowFeatures
    ) -> WKWebView? {
        if let url = action.request.url {
            if OwnerBuild.sendsToSafari(url) || handOff(url) { return nil }
            if let host = url.host, SiteTab.isSiteHost(host.lowercased()) {
                webView.load(URLRequest(url: url))
            } else {
                present(url)
            }
        }
        return nil
    }

    // MARK: Safari sheet

    private func present(_ url: URL) {
        guard url.scheme == "https" || url.scheme == "http", let top = topController() else { return }
        let safari = SFSafariViewController(url: url)
        safari.delegate = self
        top.present(safari, animated: true)
        safari.presentationController?.delegate = self
    }

    nonisolated func safariViewControllerDidFinish(_ controller: SFSafariViewController) {
        MainActor.assumeIsolated { refocus() }
    }

    func presentationControllerDidDismiss(_ presentationController: UIPresentationController) {
        refocus()
    }

    /// The room pauses its render loop while the page lacks focus
    /// (StacksCanvas's foreground check), and WKWebView doesn't take focus
    /// back when a sheet over it closes. Without this the scene stays
    /// frozen on the frame it left.
    private func refocus() {
        webView.becomeFirstResponder()
        webView.evaluateJavaScript(
            "window.dispatchEvent(new Event('focus')); document.dispatchEvent(new Event('visibilitychange'));"
        )
    }
}

/// The web view with the room cover above it.
final class BrowserView: UIView {
    let webView: WKWebView
    /// Clips `coverPicture`, which moves inside it (`CoverMotion`).
    private let cover = UIView()
    private let coverPicture = UIImageView()
    private lazy var coverMotion = CoverMotion(picture: coverPicture)
    /// The picture out of focus, which clears as the cover comes up.
    private let coverBlur = UIImageView()
    /// Set on Home's browser before its first cover of the launch.
    var sharpensFromLaunch = false
    /// Climbs from 2.00 to 3.00 in the picture's grass while the room loads.
    /// It moves with the picture, and outlives it to sink into the live room.
    private let coverNumber = CoverNumber()
    /// The cover goes up when the first page loads, before this view has a
    /// window, a size or an appearance, so its image is looked up at layout.
    private var coverImage: ((RoomScreen, UIUserInterfaceStyle) -> UIImage?)?
    /// The screen the picture on the cover was chosen for.
    private var coverScreen: RoomScreen?
    /// Says the room is still coming on a page with no picture yet, where the
    /// number has nothing to stand in (Owner, 2026-12-14: nobody should take
    /// the cover for the room).
    private let loadingPill = CoverLoadingPill()
    private var loadingPillTimer: Task<Void, Never>?
    /// About 2.3 s on a first launch and 1.9 s after it on Wi-Fi (build 702),
    /// so most launches are live before the pill would show.
    private static let loadingPillDelay: Duration = .seconds(debugSeconds("ChappyLoadingPillDelay") ?? 3)

    var isCovered: Bool { !cover.isHidden && cover.alpha > 0 }
    /// A still of the page (`holdFrame`), over the web view and under the
    /// card and glass, so those stay live.
    private(set) var heldFrame: UIView?
    /// Counts departures, so a release meant for one visit can't lift a
    /// still that a later departure kept.
    private(set) var holdCount = 0
    /// Called with the room the floating tab bar takes at the bottom.
    var bottomInsetChanged: ((CGFloat) -> Void)?
    private var reportedInsets: UIEdgeInsets?
    /// The insets the loading number was last placed by, nil until this cover
    /// has shown one.
    private var numberInsets: UIEdgeInsets?
    /// The size this view has, and the side its tab bar is on.
    var screen: RoomScreen { RoomScreen(size: bounds.size, safeArea: safeAreaInsets) }
    private var lastScreen: RoomScreen?
    /// When `screen` last changed (`SiteBrowser.snapshotLater`).
    private(set) var reshapedAt: CFTimeInterval = 0
    /// The tab bar's soft blur over the page, on every tab but Home, whose
    /// room and card sit under a dark bar of their own.
    var tabBarEdge: TabBarEdge?

    init(webView: WKWebView) {
        self.webView = webView
        super.init(frame: .zero)
        backgroundColor = UIColor(named: "LaunchBackground")
        addSubview(webView)
        cover.backgroundColor = UIColor(named: "LaunchBackground")
        cover.clipsToBounds = true
        // Touches pass through to the page, as they did through the image
        // view this replaced (WebKit's back swipe).
        cover.isUserInteractionEnabled = false
        cover.isHidden = true
        coverPicture.contentMode = .scaleAspectFill
        coverBlur.contentMode = .scaleAspectFill
        coverPicture.addSubview(coverBlur)
        coverPicture.addSubview(coverNumber)
        cover.addSubview(coverPicture)
        addSubview(cover)
        // Above the cover and under the card, which comes up over the cover
        // on launch (`raiseCardOverCover`), so an expanded card hides it.
        addSubview(loadingPill)
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { fatalError("init(coder:) is not used") }

    override func safeAreaInsetsDidChange() {
        super.safeAreaInsetsDidChange()
        setNeedsLayout()
    }

    override func layoutSubviews() {
        super.layoutSubviews()
        if lastScreen != screen {
            lastScreen = screen
            reshapedAt = CACurrentMediaTime()
        }
        webView.frame = bounds
        card?.frame = bounds
        glass?.frame = bounds
        cover.frame = bounds
        coverPicture.bounds = CGRect(origin: .zero, size: bounds.size)
        coverPicture.center = CGPoint(x: bounds.midX, y: bounds.midY)
        coverBlur.frame = coverPicture.bounds
        heldFrame?.frame = bounds
        let pillSize = loadingPill.sizeThatFits(bounds.size)
        // In the sky, under the room's title and above the shelf.
        loadingPill.frame = CGRect(
            x: HomeCard.span(in: bounds.width, safeArea: safeAreaInsets).midX - pillSize.width / 2,
            y: safeAreaInsets.top + 44,
            width: pillSize.width, height: pillSize.height
        )
        tabBarEdge?.layout(in: self)
        if window != nil, safeAreaInsets != reportedInsets {
            // The sides count too: the page reads them itself, and measures
            // again when it hears from the app.
            reportedInsets = safeAreaInsets
            bottomInsetChanged?(safeAreaInsets.bottom)
        }
        if let coverImage, window != nil, bounds.size != .zero, coverScreen != screen {
            // A Duo can be opened or turned over while the room loads: the
            // cover takes that screen's picture and the number keeps its count.
            let hadPicture = coverPicture.image != nil
            if let coverScreen, coverScreen.size != bounds.size { coverBlur.image = nil }
            coverScreen = screen
            let picture = coverImage(screen, traitCollection.userInterfaceStyle)
            coverPicture.image = picture
            if let picture {
                startNumber(over: picture)
                if !hadPicture {
                    coverMotion.start()
                    // The pill's timer may have run while this view had no
                    // window, or on a screen with no picture.
                    loadingPill.hide(animated: false)
                    sharpenFromLaunch()
                }
            } else if hadPicture {
                // Only a page's visited screens have one: the pill takes over.
                coverMotion.stop()
                coverNumber.pause()
                showPill()
            }
        } else if coverImage != nil, let insets = numberInsets, insets != safeAreaInsets,
                  let picture = coverPicture.image {
            startNumber(over: picture)
        }
    }

    /// Home's first picture of a launch starts out of focus as `LaunchRoom`,
    /// which the launch screen already shows, and sharpens. The number, which
    /// the launch screen can't hold, fades in over it.
    private func sharpenFromLaunch() {
        guard sharpensFromLaunch else { return }
        sharpensFromLaunch = false
        coverBlur.image = RoomShape.nearest(to: bounds.size).image("LaunchRoom", style: traitCollection.userInterfaceStyle)
        coverBlur.alpha = 1
        coverNumber.alpha = 0
        UIView.animate(withDuration: 0.4, delay: 0.15, options: [.curveEaseOut]) { self.coverNumber.alpha = 1 }
        UIView.animate(withDuration: 0.6, delay: 0.1, options: [.curveEaseInOut]) {
            self.coverBlur.alpha = 0
        } completion: { finished in
            if finished { self.coverBlur.image = nil }
        }
    }

    /// Between the shelf's feet and the resting card, as on the site's phone
    /// page, whose card rests on the tab bar's inset plus 8. One cover's
    /// number never counts from 2.00 twice.
    private func startNumber(over picture: UIImage) {
        let inset = safeAreaInsets.bottom
        let keepingCount = numberInsets != nil
        numberInsets = safeAreaInsets
        let cardTop = bounds.height - inset - 8 - HomeCard.sitePeek(height: bounds.height, bottomInset: inset)
        coverPicture.addSubview(coverNumber)
        coverNumber.transform = .identity
        coverNumber.frame = coverPicture.bounds
        coverNumber.start(
            picture: picture,
            foot: CGPoint(x: HomeCard.span(in: bounds.width, safeArea: safeAreaInsets).midX, y: cardTop - 8),
            dark: traitCollection.userInterfaceStyle == .dark,
            keepingCount: keepingCount
        )
    }

    /// How far the page says the room has come.
    func roomLoading(stage: String, loaded: Double) {
        coverNumber.report(stage: stage, loaded: loaded)
    }

    /// `image` gets this view's size and appearance; a snapshot is stored per
    /// both, so one taken at another size or theme is never used.
    override func didMoveToWindow() {
        super.didMoveToWindow()
        setNeedsLayout()
        // A tab coming or going starts or stops the gyroscope.
        DeviceTilt.shared.refresh()
    }

    /// Home's card, above the page and under the cover, so it waits with
    /// the room until the room is on screen.
    private var card: UIView?

    func addCard(_ card: UIView) {
        self.card = card
        insertSubview(card, belowSubview: glass ?? cover)
    }

    /// On launch the card shows above the cover, so a reader has it while the
    /// room loads (`HomeCard.showBeforeRoom`). It goes back under the glass
    /// once the cover has gone.
    func raiseCardOverCover() {
        guard let card else { return }
        bringSubviewToFront(card)
    }

    private func lowerCard() {
        guard let card, subviews.firstIndex(of: card) ?? 0 > subviews.firstIndex(of: cover) ?? 0 else { return }
        insertSubview(card, belowSubview: glass ?? cover)
    }

    /// The page's glass controls (`NativeGlass`): above the card, which the
    /// room puts away while an overlay is up, and under the cover.
    private var glass: UIView?

    func addGlass(_ glass: UIView) {
        self.glass = glass
        insertSubview(glass, belowSubview: cover)
    }

    func showCover(_ image: @escaping (RoomScreen, UIUserInterfaceStyle) -> UIImage?) {
        cover.layer.removeAllAnimations()
        coverMotion.stop()
        coverNumber.stop()
        coverBlur.image = nil
        coverPicture.image = nil
        coverImage = image
        coverScreen = nil
        numberInsets = nil
        cover.alpha = 1
        cover.isHidden = false
        loadingPill.hide(animated: false)
        loadingPillTimer?.cancel()
        loadingPillTimer = Task { [weak self] in
            try? await Task.sleep(for: Self.loadingPillDelay)
            guard !Task.isCancelled, let self, self.isCovered else { return }
            self.showPill()
        }
        setNeedsLayout()
    }

    /// A touch on the cover's picture brings the pill at once. It's seen
    /// here, where UIKit picks the touch's view, because WebKit's own gestures
    /// keep a tap recognizer on this view from firing, and the page still gets
    /// the touch. Touches on the card and glass, which work before the room is
    /// live, don't count.
    override func hitTest(_ point: CGPoint, with event: UIEvent?) -> UIView? {
        let hit = super.hitTest(point, with: event)
        if isCovered, event?.type == .touches, let hit, hit === webView || hit.isDescendant(of: webView) {
            loadingPillTimer?.cancel()
            showPill()
        }
        return hit
    }

    /// Only where no picture, and so no number, says the room is coming.
    private func showPill() {
        guard coverNumber.isHidden else { return }
        loadingPill.show()
    }

    func holdFrame() {
        holdCount += 1
        guard heldFrame == nil, window != nil,
              let still = webView.snapshotView(afterScreenUpdates: false) else { return }
        still.isUserInteractionEnabled = false
        still.frame = bounds
        insertSubview(still, aboveSubview: webView)
        heldFrame = still
    }

    func releaseFrame(_ hold: Int) {
        guard hold == holdCount, let still = heldFrame else { return }
        heldFrame = nil
        UIView.animate(withDuration: 0.15) {
            still.alpha = 0
        } completion: { _ in
            still.removeFromSuperview()
        }
    }

    /// `live` when the room is on screen: the number then runs to 3.00 and
    /// sinks into the live grass, over the fading picture.
    func hideCover(live: Bool) {
        // A cover lifted before this view had a window never drew its picture,
        // and mustn't start its number later, behind the page.
        coverImage = nil
        sharpensFromLaunch = false
        guard isCovered else { return }
        if live, !coverNumber.isHidden {
            coverNumber.frame = bounds
            coverNumber.transform = coverPicture.transform
            insertSubview(coverNumber, aboveSubview: cover)
            coverNumber.finish {}
        }
        loadingPillTimer?.cancel()
        loadingPill.hide(animated: true)
        UIView.animate(withDuration: 0.25, delay: 0, options: [.beginFromCurrentState]) {
            self.cover.alpha = 0
        } completion: { finished in
            guard finished else { return }
            self.cover.isHidden = true
            self.coverMotion.stop()
            if !live { self.coverNumber.stop() }
            self.lowerCard()
        }
    }
}

/// Debug builds take `-ChappyCoverLimit <s>` and `-ChappyLoadingPillDelay <s>`,
/// so a UI test, whose taps over a web view take seconds to land, can hold the
/// cover and keep the pill's timer out of the way (`CoverLoadingPillTests`).
func debugSeconds(_ name: String) -> Double? {
    #if DEBUG
    let value = UserDefaults.standard.volatileDomain(forName: UserDefaults.argumentDomain)[name]
    let seconds = (value as? String).flatMap(Double.init) ?? (value as? NSNumber)?.doubleValue
    return seconds.flatMap { $0.isFinite && $0 >= 0 ? $0 : nil }
    #else
    return nil
    #endif
}

/// A dark glass capsule with a spinner and "Loading the room", in the style
/// of Home's card pill (`HomeCardView`).
final class CoverLoadingPill: UIView {
    private let glass = UIVisualEffectView()
    private let spinner = UIActivityIndicatorView(style: .medium)
    private let label = UILabel()
    private static let padding = UIEdgeInsets(top: 10, left: 14, bottom: 10, right: 16)
    private static let gap: CGFloat = 8

    override init(frame: CGRect) {
        super.init(frame: frame)
        isUserInteractionEnabled = false
        alpha = 0
        isHidden = true
        let effect = UIGlassEffect(style: .regular)
        glass.effect = effect
        glass.overrideUserInterfaceStyle = .dark
        glass.cornerConfiguration = .capsule()
        addSubview(glass)
        spinner.color = .white
        label.text = String(localized: "Loading the room")
        label.font = HomeCardView.boldSerif(.subheadline, .subheadline)
        label.adjustsFontForContentSizeCategory = true
        // At the largest text sizes it shrinks rather than run off a narrow screen.
        label.adjustsFontSizeToFitWidth = true
        label.minimumScaleFactor = 0.5
        label.textColor = .white
        glass.contentView.addSubview(spinner)
        glass.contentView.addSubview(label)
        isAccessibilityElement = true
        accessibilityLabel = label.text
        accessibilityTraits = .updatesFrequently
        accessibilityIdentifier = "coverLoadingPill"
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { fatalError("init(coder:) is not used") }

    /// Keeps the pill this far from each side of the screen.
    private static let margin: CGFloat = 16

    override func sizeThatFits(_ size: CGSize) -> CGSize {
        let text = label.sizeThatFits(size)
        let spin = spinner.intrinsicContentSize
        let pad = Self.padding
        let width = pad.left + spin.width + Self.gap + text.width + pad.right
        return CGSize(
            width: ceil(min(width, size.width - 2 * Self.margin)),
            height: ceil(pad.top + max(spin.height, text.height) + pad.bottom)
        )
    }

    override func layoutSubviews() {
        super.layoutSubviews()
        glass.frame = bounds
        let spin = spinner.intrinsicContentSize
        let text = label.sizeThatFits(bounds.size)
        let pad = Self.padding
        spinner.frame = CGRect(x: pad.left, y: (bounds.height - spin.height) / 2, width: spin.width, height: spin.height)
        label.frame = CGRect(
            x: spinner.frame.maxX + Self.gap, y: (bounds.height - text.height) / 2,
            width: min(text.width, bounds.width - spinner.frame.maxX - Self.gap - pad.right), height: text.height
        )
    }

    func show() {
        guard isHidden || alpha < 1 else { return }
        isHidden = false
        spinner.startAnimating()
        UIView.animate(withDuration: 0.3, delay: 0, options: [.beginFromCurrentState]) { self.alpha = 1 }
        // Only on screen: Home can load behind another tab.
        if window != nil {
            UIAccessibility.post(notification: .announcement, argument: accessibilityLabel)
        }
    }

    func hide(animated: Bool) {
        guard !isHidden else { return }
        let done = { (_: Bool) in
            guard self.alpha == 0 else { return }
            self.isHidden = true
            self.spinner.stopAnimating()
        }
        guard animated else {
            layer.removeAllAnimations()
            alpha = 0
            done(true)
            return
        }
        UIView.animate(withDuration: 0.25, delay: 0, options: [.beginFromCurrentState], animations: { self.alpha = 0 }, completion: done)
    }
}

/// Moves the room's cover while the room loads, so a still picture doesn't
/// read as a frozen app (Owner, 2026-12-12). The picture starts 5% larger and
/// eases to its true size over 4 s, so by the time the room goes live (about
/// 2.8 s on a first launch, 1.6 s after) it matches the live frame and the
/// crossfade doesn't jump. While it's larger than the screen it also leans
/// with the phone's tilt (`DeviceTilt`), as the live room does, by up to
/// 10 pt and never past its own edge. Off under Reduce Motion.
@MainActor
final class CoverMotion {
    private static let startScale: CGFloat = 1.05
    private static let duration: CFTimeInterval = 4
    private static let maxLean: CGFloat = 10

    private let picture: UIView
    private var link: CADisplayLink?
    private var startedAt: CFTimeInterval = 0

    init(picture: UIView) { self.picture = picture }

    func start() {
        stop()
        guard !UIAccessibility.isReduceMotionEnabled else { return }
        startedAt = CACurrentMediaTime()
        DeviceTilt.shared.addViewer()
        let link = CADisplayLink(target: self, selector: #selector(tick))
        link.add(to: .main, forMode: .common)
        self.link = link
        tick()
    }

    func stop() {
        guard let link else { return }
        link.invalidate()
        self.link = nil
        DeviceTilt.shared.removeViewer()
        picture.transform = .identity
    }

    @objc private func tick() {
        let progress = min(1, (CACurrentMediaTime() - startedAt) / Self.duration)
        let eased = 1 - pow(1 - progress, 3)
        let scale = Self.startScale - (Self.startScale - 1) * CGFloat(eased)
        let size = picture.bounds.size
        let room = (x: (scale - 1) * size.width / 2, y: (scale - 1) * size.height / 2)
        let tilt = DeviceTilt.shared.eased
        let lean = (
            x: -CGFloat(tilt.x) * min(Self.maxLean, room.x),
            y: -CGFloat(tilt.y) * min(Self.maxLean, room.y)
        )
        picture.transform = CGAffineTransform(translationX: lean.x, y: lean.y).scaledBy(x: scale, y: scale)
        if progress >= 1 { stop() }
    }
}

/// The screens the app ships a first cover for: `RoomCover` in focus and
/// `LaunchRoom` out of it, each with this suffix (`pnpm ios:room-cover`). One
/// portrait picture filled an open iPhone Duo with a blurred middle strip, the
/// shelf's top cut off and the number up on the shelf.
enum RoomShape: String, CaseIterable {
    case phone = ""
    case duoClosed = "DuoClosed"
    /// Upright, a Duo opens wider than it is tall.
    case duoOpen = "DuoOpen"
    case duoTall = "DuoTall"

    var size: CGSize {
        switch self {
        case .phone: CGSize(width: 402, height: 874)
        case .duoClosed: CGSize(width: 466, height: 678)
        case .duoOpen: CGSize(width: 951, height: 669)
        case .duoTall: CGSize(width: 669, height: 951)
        }
    }

    /// Every iPhone but a Duo is a good deal taller than it is wide, down to
    /// the SE at 0.56, and takes the phone's picture. The Duo's go by both
    /// sides, not the ratio: closed and open tall share one, and only closed
    /// has the tab bar at the side.
    static func nearest(to size: CGSize) -> RoomShape {
        func distance(_ shape: RoomShape) -> CGFloat {
            abs(log(size.width / shape.size.width)) + abs(log(size.height / shape.size.height))
        }
        guard size.width > 0, size.height > 0, size.width / size.height > 0.62 else { return .phone }
        return [.duoClosed, .duoOpen, .duoTall].min { distance($0) < distance($1) } ?? .phone
    }

    @MainActor
    func image(_ name: String, style: UIUserInterfaceStyle) -> UIImage? {
        UIImage(named: name + rawValue, in: nil, compatibleWith: UITraitCollection(userInterfaceStyle: style))
    }
}

/// What a room's picture is framed for: a size, and the side an iPhone Duo's
/// tab bar is on, which the shelf stands clear of (`sideInsets.ts`).
struct RoomScreen: Equatable {
    enum Bar: String { case none = "", left = "-left", right = "-right" }

    let size: CGSize
    let bar: Bar

    init(size: CGSize, safeArea: UIEdgeInsets) {
        self.size = size
        bar = safeArea.left == safeArea.right ? .none : safeArea.left > safeArea.right ? .left : .right
    }
}

/// The last live frame of each room page, per appearance and `RoomScreen`.
/// Before Home has one, as on the first launch after install, the cover is
/// the `RoomCover` picture the app ships with (`pnpm ios:room-cover`).
enum RoomSnapshot {
    private static var directory: URL {
        FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0]
            .appending(path: "room-cover", directoryHint: .isDirectory)
    }

    /// Home's saved picture belongs to the build that took it: an update brings
    /// its own `RoomCover`, and one saved before a photo changed would show the
    /// old photo and then swap it.
    private static let home = "home-b\(Bundle.main.object(forInfoDictionaryKey: "CFBundleVersion") as? String ?? "0")"

    private static func file(for url: URL, screen: RoomScreen, style: UIUserInterfaceStyle) -> URL {
        let page = url.path == "/" || url.path.isEmpty ? home : url.path.trimmingCharacters(in: CharacterSet(charactersIn: "/"))
        let theme = style == .dark ? "dark" : "light"
        return directory.appending(path: "\(page)-\(theme)-\(Int(screen.size.width))x\(Int(screen.size.height))\(screen.bar.rawValue).jpg")
    }

    @MainActor
    static func image(for url: URL, screen: RoomScreen, style: UIUserInterfaceStyle) -> UIImage? {
        let size = screen.size
        guard size.width > 0 else { return nil }
        // A blank one saved before `isBlank` guarded `capture` is passed over,
        // and a cold benchmark run shows what a fresh install would.
        guard !LaunchBenchmark.cold,
              let data = try? Data(contentsOf: file(for: url, screen: screen, style: style)),
              let pixels = UIImage(data: data)?.cgImage, !isBlank(pixels) else {
            let home = url.path == "/" || url.path.isEmpty
            return home ? RoomShape.nearest(to: size).image("RoomCover", style: style) : nil
        }
        // Saved at the screen's scale; recover it from the pixel width.
        return UIImage(cgImage: pixels, scale: CGFloat(pixels.width) / size.width, orientation: .up)
    }

    /// True when every pixel of an 8 by 8 reduction is close to black. A
    /// snapshot taken while WebKit had dropped the room's drawing comes back
    /// black, and was kept as the dark cover on the Owner's phone (seen
    /// 2026-12-12), so every dark launch opened on black.
    static func isBlank(_ image: CGImage) -> Bool {
        var pixels = [UInt8](repeating: 0, count: 8 * 8 * 4)
        let drawn = pixels.withUnsafeMutableBytes { buffer -> Bool in
            guard let context = CGContext(
                data: buffer.baseAddress, width: 8, height: 8, bitsPerComponent: 8, bytesPerRow: 32,
                space: CGColorSpaceCreateDeviceRGB(),
                bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
            ) else { return false }
            context.interpolationQuality = .medium
            context.draw(image, in: CGRect(x: 0, y: 0, width: 8, height: 8))
            return true
        }
        guard drawn else { return false }
        return stride(from: 0, to: pixels.count, by: 4).allSatisfy { i in
            max(pixels[i], pixels[i + 1], pixels[i + 2]) < 8
        }
    }

    @MainActor
    static func capture(_ webView: WKWebView, for url: URL, screen: RoomScreen, style: UIUserInterfaceStyle) {
        guard screen.size != .zero else { return }
        let target = file(for: url, screen: screen, style: style)
        let folder = directory
        webView.takeSnapshot(with: nil) { image, _ in
            guard let image else { return }
            // Encoding a full-screen JPEG takes the main thread long enough
            // to drop the room's frames.
            Task.detached(priority: .utility) {
                guard let pixels = image.cgImage, !RoomSnapshot.isBlank(pixels),
                      let data = image.jpegData(compressionQuality: 0.8) else { return }
                try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
                try? data.write(to: target, options: .atomic)
                let saved = (try? FileManager.default.contentsOfDirectory(at: folder, includingPropertiesForKeys: nil)) ?? []
                for old in saved where old.lastPathComponent.hasPrefix("home-") && !old.lastPathComponent.hasPrefix(home + "-") {
                    try? FileManager.default.removeItem(at: old)
                }
            }
        }
    }
}
