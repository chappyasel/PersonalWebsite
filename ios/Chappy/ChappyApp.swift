import CoreSpotlight
import Observation
import SwiftUI
import UIKit

@main
struct ChappyApp: App {
    @UIApplicationDelegateAdaptor(AppTurns.self) private var turns

    init() {
        #if OWNER
        OwnerToken.importDroppedFile()
        #endif
        BooksInk.styleBars()
        // Don't create a web view here: one made before iOS sets up the
        // window crashes on the first swipe (UIGestureRecognizer inserts nil
        // into its delayed touches). ChappyUITests swipes after launch.
    }

    var body: some Scene {
        WindowGroup {
            RootView()
        }
    }
}

/// Which tab shows, and what Search has open, settable from an App Intent.
@MainActor
@Observable
final class AppNavigation {
    static let shared = AppNavigation()

    enum Destination: Hashable {
        case site(SiteTab)
        case search
    }

    /// The pages with no tab of their own, pushed on Search's stack: the
    /// tab bar holds five, Search included (Owner, 2026-12-07).
    enum Page: Hashable {
        case musings
        #if OWNER
        case weight
        #endif
        case settings
        /// A site page with no tab (the manual, the routine).
        case site(URL)
    }

    var selection: Destination = .site(.home) {
        didSet {
            guard selection != oldValue else { return }
            if oldValue == .site(.home) { SiteBrowser.existing(.home)?.holdLastFrame() }
            TabCrossfade.run()
        }
    }
    var searchPath: [Page] = []

    #if OWNER
    func showWeight() { showOnSearch(.weight) }
    #endif

    /// Opens a link from outside the app, such as a Spotlight result, as a
    /// tap in Search would: its tab, a site page on Search's stack, or Safari.
    func open(_ url: URL) {
        if OwnerBuild.sendsToSafari(url) || SiteBrowser.show(url) { return }
        if let host = url.host?.lowercased(), SiteTab.isSiteHost(host) {
            showOnSearch(.site(url))
        } else {
            UIApplication.shared.open(url)
        }
    }

    /// Shows a site tab, or Musings on Search's stack.
    func show(_ tab: SiteTab) {
        if tab == .musings {
            showOnSearch(.musings)
        } else {
            selection = .site(tab)
        }
    }

    private func showOnSearch(_ page: Page) {
        if searchPath != [page] { searchPath = [page] }
        selection = .search
    }
}

/// Crossfades the tabs' pages when the tab changes (Owner, 2026-12-09: "the
/// page should have a smooth animation between them"). A still of the old
/// page goes over the pages, waits for the new page to arrive under it, and
/// then fades out. It sits below the tab bar, so the bar's own animation runs
/// as before.
///
/// The still has to be taken while the old page is on screen, and when that
/// is depends on how the tab changed. A link or an App Intent sets
/// `AppNavigation.selection` first, and TabView swaps the pages a few frames
/// later (longer on a tab's first visit). A tap on the tab bar is the other
/// way round: UIKit has swapped the pages before the selection changes, so a
/// still taken then shows the new page, and the fade used to wait out
/// `swapLimit` over it. Home's still came out blank, since its web view
/// hadn't drawn yet (Owner, 2026-12-10: "a lot of the text just disappeared
/// for like two seconds"). So a touch on the tab bar takes the still
/// (`TabTouches`), and the selection only takes one when the old page is
/// still showing.
@MainActor
enum TabCrossfade {
    static let duration: TimeInterval = 0.25
    /// Past this the still fades even if no swap was seen.
    static let swapLimit: CFTimeInterval = 1.5
    /// A touch on the tab bar that changed nothing: its still goes this long
    /// after the finger lifts. The swap follows the lift within a frame or two.
    static let liftLimit: CFTimeInterval = 0.5
    private static var current: Fade?

    /// Watches the tab bar for touches, once it exists.
    static func install() {
        guard let (tabs, _) = pagesView(),
              !(tabs.tabBar.gestureRecognizers ?? []).contains(where: { $0 is TabTouches }) else { return }
        tabs.tabBar.addGestureRecognizer(TabTouches())
    }

    /// A finger came down on the tab bar: the still goes up now, over the page
    /// it mirrors, in case the touch changes tabs.
    fileprivate static func touchBegan() {
        // Home's frame goes up only with a still, whose fade takes it down
        // again when the touch changes nothing.
        guard begin(touch: true), AppNavigation.shared.selection == .site(.home) else { return }
        SiteBrowser.existing(.home)?.holdLastFrame()
    }

    /// Returns what to call if the touch opened Home's shrunk bar
    /// (`MiniTabBar`). No swap follows then, and the still would hide the card
    /// coming back until `liftLimit`. It leaves a later touch's still up.
    fileprivate static func touchEnded() -> () -> Void {
        guard let touched = current, touched.touch else { return {} }
        touched.lifted()
        return {
            guard touched === current, !touched.done, touched.claimedAt == nil else { return }
            SiteBrowser.existing(.home)?.dropHeldFrame()
            touched.finish()
        }
    }

    /// The selection changed. A tap's still is already up; a link's goes up
    /// now, unless UIKit has already selected the new tab and shows its page.
    static func run() {
        install()
        if let current, current.touch, !current.done, current.claimedAt == nil {
            current.claimedAt = CACurrentMediaTime()
            return
        }
        if let (tabs, pages) = pagesView(), let page = shownPage(in: pages),
           tabs.selectedIndex == index(of: AppNavigation.shared.selection),
           let selected = tabs.selectedViewController?.viewIfLoaded, page.isDescendant(of: selected) {
            return
        }
        begin(touch: false)
    }

    /// The tab bar's index for a destination: the site tabs in order, then Search.
    private static func index(of destination: AppNavigation.Destination) -> Int? {
        switch destination {
        case .site(let tab): SiteTab.bottomTabs.firstIndex(of: tab)
        case .search: SiteTab.bottomTabs.count
        }
    }

    @discardableResult
    private static func begin(touch: Bool) -> Bool {
        guard let (tabs, pages) = pagesView(), let page = shownPage(in: pages),
              let still = page.snapshotView(afterScreenUpdates: false) else { return false }
        current?.finish()
        // A snapshot view mirrors its source until the source leaves the
        // window, then keeps its last frame. So it's taken of the old page,
        // which leaves, not of the pages' container, which would show the new
        // page. A bitmap (`drawHierarchy`) would leave out Liquid Glass.
        still.frame = page.convert(page.bounds, to: tabs.view)
        still.isUserInteractionEnabled = false
        tabs.view.insertSubview(still, aboveSubview: pages)
        current = Fade(still: still, pages: pages, before: page, touch: touch)
        return true
    }

    /// The page view on show: the leaf of the transition view's first
    /// subviews, the page's own view inside UIKit's wrapper.
    fileprivate static func shownPage(in pages: UIView) -> UIView? {
        var view = pages
        for _ in 0..<2 {
            guard let next = view.subviews.last(where: { !$0.isHidden && $0.alpha > 0 }) else { break }
            view = next
        }
        return view === pages ? nil : view
    }

    @MainActor
    private final class Fade: NSObject {
        let still: UIView
        weak var pages: UIView?
        weak var before: UIView?
        /// Taken at a touch on the tab bar rather than at the selection.
        let touch: Bool
        let started = CACurrentMediaTime()
        /// When the touch's finger lifted.
        var liftedAt: CFTimeInterval?
        /// When the selection changed while the touch's still was up. From
        /// then it waits for the swap as a link's does, up to `swapLimit`.
        var claimedAt: CFTimeInterval?
        var link: CADisplayLink?
        private(set) var done = false

        init(still: UIView, pages: UIView, before: UIView, touch: Bool) {
            self.still = still
            self.pages = pages
            self.before = before
            self.touch = touch
            super.init()
            let link = CADisplayLink(target: self, selector: #selector(tick))
            link.add(to: .main, forMode: .common)
            self.link = link
        }

        func lifted() {
            if touch, liftedAt == nil { liftedAt = CACurrentMediaTime() }
        }

        @objc func tick() {
            // Swapped once another page shows. No page at all means UIKit
            // is between the two, so the still waits.
            let swapped = pages.map { pages in
                TabCrossfade.shownPage(in: pages).map { $0 !== before } ?? false
            } ?? true
            let now = CACurrentMediaTime()
            if !swapped {
                if touch, claimedAt == nil {
                    // The finger is down, or lifted without changing tabs: a
                    // tap on the tab that shows, or a drag off the bar. The
                    // still mirrors the page under it, so it goes at once.
                    guard let liftedAt, now - liftedAt > TabCrossfade.liftLimit else { return }
                    if AppNavigation.shared.selection == .site(.home) {
                        SiteBrowser.existing(.home)?.dropHeldFrame()
                    }
                    finish()
                    return
                }
                guard now - (claimedAt ?? started) > TabCrossfade.swapLimit else { return }
            }
            stopWatching()
            // The new page is under the old page's still now, so a tap on
            // what the still shows would land on the new page. Its pages
            // ignore taps until the fade ends. The tab bar isn't in them.
            pages?.isUserInteractionEnabled = false
            UIView.animate(withDuration: TabCrossfade.duration, delay: 0, options: [.curveEaseOut]) {
                self.still.alpha = 0
            } completion: { _ in
                self.finish()
            }
        }

        /// Ends the fade. A second switch before this one is done drops
        /// this still at once.
        func finish() {
            // Runs once: a superseded fade's late completion must not turn
            // taps back on during the next fade.
            guard !done else { return }
            done = true
            stopWatching()
            pages?.isUserInteractionEnabled = true
            still.removeFromSuperview()
        }

        private func stopWatching() {
            link?.invalidate()
            link = nil
        }
    }

    /// The app's tab bar controller, once its window is up.
    static var tabs: UITabBarController? { pagesView()?.0 }

    /// The tab bar controller's child that holds the pages (UIKit's
    /// transition view), the one without the tab bar. When the selection
    /// changes, UIKit has already made the new tab its selected controller,
    /// but the old page is still the one in this view.
    private static func pagesView() -> (UITabBarController, UIView)? {
        for case let scene as UIWindowScene in UIApplication.shared.connectedScenes {
            for window in scene.windows {
                guard let tabs = tabBarController(in: window.rootViewController),
                      let root = tabs.viewIfLoaded else { continue }
                guard let pages = root.subviews.first(where: { !tabs.tabBar.isDescendant(of: $0) }) else { return nil }
                return (tabs, pages)
            }
        }
        return nil
    }

    private static func tabBarController(in controller: UIViewController?) -> UITabBarController? {
        guard let controller else { return nil }
        if let tabs = controller as? UITabBarController { return tabs }
        for child in controller.children {
            if let tabs = tabBarController(in: child) { return tabs }
        }
        return nil
    }
}

/// Tells `TabCrossfade` when a finger comes down on the tab bar and when it
/// lifts. It never recognizes, delays or cancels a touch, so the bar's own
/// taps and drags run as before.
private final class TabTouches: UIGestureRecognizer, UIGestureRecognizerDelegate {
    init() {
        super.init(target: nil, action: nil)
        cancelsTouchesInView = false
        delaysTouchesBegan = false
        delaysTouchesEnded = false
        delegate = self
    }

    override func touchesBegan(_ touches: Set<UITouch>, with event: UIEvent) {
        if numberOfTouches == touches.count {
            TabCrossfade.touchBegan()
        }
    }

    override func touchesEnded(_ touches: Set<UITouch>, with event: UIEvent) {
        lift(touches, event)
    }

    override func touchesCancelled(_ touches: Set<UITouch>, with event: UIEvent) {
        lift(touches, event)
    }

    private func lift(_ touches: Set<UITouch>, _ event: UIEvent) {
        let down = event.touches(for: self)?.filter { $0.phase != .ended && $0.phase != .cancelled } ?? []
        guard down.isEmpty else { return }
        MiniTabBar.shared.touchEnded(ifOpened: TabCrossfade.touchEnded())
        state = .failed
    }

    func gestureRecognizer(
        _ gestureRecognizer: UIGestureRecognizer,
        shouldRecognizeSimultaneouslyWith other: UIGestureRecognizer
    ) -> Bool { true }
}

struct RootView: View {
    @State private var navigation = AppNavigation.shared
    @State private var search = SearchStore.shared
    /// A link the app was opened with (a widget tap), handed to its tab once.
    @State private var pending: [SiteTab: URL] = [:]

    var body: some View {
        TabView(selection: selection) {
            ForEach(SiteTab.bottomTabs) { tab in
                Tab(tab.title, image: tab.icon, value: AppNavigation.Destination.site(tab)) {
                    if tab == .books {
                        BooksView()
                    } else if tab == .lifts {
                        LiftsView()
                    } else if tab == .systems {
                        SystemsView()
                    } else {
                        SiteWebView(tab: tab, pending: binding(for: tab))
                            .ignoresSafeArea()
                            // Home's tab bar is dark glass with white items,
                            // so it stands apart from the room's card and
                            // pill above it (Owner, 2026-12-08).
                            .toolbarColorScheme(tab == .home ? .dark : nil, for: .tabBar)
                            // A tab whose first load failed (offline) tries again.
                            .onAppear { SiteBrowser.of(tab).appeared() }
                            .onDisappear { SiteBrowser.of(tab).left() }
                    }
                }
            }
            Tab("Search", image: Icon.nav("MagnifyingGlass"), value: AppNavigation.Destination.search, role: .search) {
                SearchView(musingsLink: binding(for: .musings))
                    .modifier(SearchTabField(query: $search.query))
            }
        }
        .modifier(SystemSearch())
        .tabBarMinimizeBehavior(MiniTabBar.shared.behavior)
        .task {
            await AnalyticsSetting.restore().value
            SiteAppearance.start()
            TabCrossfade.install()
            #if DEBUG
            _ = LiftsNavigation.shared // reads `-ChappyLiftsURL` at launch
            #endif
            SystemsNavigation.openLaunchArgument()
            #if DEBUG
            if let value = UserDefaults.standard.volatileDomain(forName: UserDefaults.argumentDomain)["ChappyOpenURL"]
                as? String, let url = URL(string: value) {
                openIncoming(url)
            }
            #endif
            // After the room's first load, which the covers would slow.
            try? await Task.sleep(for: .seconds(10))
            Task {
                // A fresh shelf finds new books, and fetching it starts the
                // save (`BooksStore.refresh`). Offline, the saved shelf does.
                let store = BooksStore.shared
                await store.refresh()
                if store.loadFailed { await OfflineBooks.shared.sync(store.books) }
            }
            await SpotlightIndex.refresh()
        }
        .onContinueUserActivity(CSSearchableItemActionType) { activity in
            guard let identifier = activity.userInfo?[CSSearchableItemActivityIdentifier] as? String,
                  let url = SpotlightIndex.link(fromIdentifier: identifier) else { return }
            navigation.open(url)
        }
        .onOpenURL { openIncoming($0) }
        .watchesHinge()
    }

    /// A link the app was opened with: a universal link, a widget tap, or
    /// `chappy://`. Debug builds launched with `-ChappyOpenURL <url>` open
    /// one the same way, so a simulator check can reach a page a tapped
    /// link would.
    private func openIncoming(_ url: URL) {
        #if OWNER
        if url.scheme == "chappy", url.host == "weight" {
            navigation.showWeight()
            return
        }
        if url.host == "www.chappyasel.com", url.path.hasPrefix("/weight-log/edit") {
            navigation.showWeight()
            return
        }
        #endif
        if OwnerBuild.sendsToSafari(url) { return }
        guard let tab = SiteTab.owning(url) else { return }
        // A universal link to a page with no tab (/meet, /privacy) opens
        // on Search's stack, as a Spotlight result does, so Home keeps
        // the room.
        if SiteTab.destination(url) == nil {
            navigation.open(url)
            return
        }
        if tab == .books {
            BooksNavigation.shared.open(url)
        } else if tab == .lifts {
            LiftsNavigation.shared.open(url)
        } else if tab == .systems {
            SystemsNavigation.shared.open(url)
        } else {
            pending[tab] = url
        }
        navigation.show(tab)
    }

    /// Tapping the tab that shows sets the same value again: that takes the
    /// tab back to its first page, then to the top.
    private var selection: Binding<AppNavigation.Destination> {
        Binding(
            get: { navigation.selection },
            set: { next in
                if next == navigation.selection, next == .search {
                    navigation.searchPath = []
                } else if next == navigation.selection, case let .site(tab) = next {
                    if tab == .books {
                        BooksNavigation.shared.returnToTop()
                    } else if tab == .lifts {
                        LiftsNavigation.shared.returnToTop()
                    } else if tab == .systems {
                        SystemsNavigation.shared.returnToTop()
                    } else {
                        SiteBrowser.of(tab).returnToTop()
                    }
                }
                navigation.selection = next
            }
        )
    }

    private func binding(for tab: SiteTab) -> Binding<URL?> {
        Binding(get: { pending[tab] }, set: { pending[tab] = $0 })
    }
}
