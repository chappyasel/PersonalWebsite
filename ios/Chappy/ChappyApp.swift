import Observation
import SwiftUI

@main
struct ChappyApp: App {
    init() {
        OwnerToken.importDroppedFile()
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
        case weight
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

    func showWeight() { showOnSearch(.weight) }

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
/// page should have a smooth animation between them"). TabView swaps pages in
/// one frame, a few frames after the selection changes, so a Core Animation
/// transition added here often missed the swap. Instead a still of the old
/// page goes over the pages, waits for the new page to arrive under it, and
/// then fades out. It sits below the tab bar, so the bar's own animation runs
/// as before.
@MainActor
enum TabCrossfade {
    static let duration: TimeInterval = 0.25
    /// Past this the still fades even if no swap was seen.
    static let swapLimit: CFTimeInterval = 0.5
    private static var current: Fade?

    static func run() {
        #if DEBUG
        debugLog("run called: tabs \(pagesView().map { String(describing: type(of: $0.1)) } ?? "none")")
        #endif
        guard let (tabs, pages) = pagesView(), let page = shownPage(in: pages),
              let still = page.snapshotView(afterScreenUpdates: false) else { return }
        current?.finish()
        // The old page's own view, not the pages': a snapshot mirrors its
        // view live, so one of the pages showed the new page the moment it
        // swapped in, while one of a page keeps its last frame once that page
        // leaves the window. A bitmap (`drawHierarchy`) left out Liquid Glass.
        still.frame = page.convert(page.bounds, to: tabs.view)
        still.isUserInteractionEnabled = false
        tabs.view.insertSubview(still, aboveSubview: pages)
        current = Fade(still: still, pages: pages, before: page)
        #if DEBUG
        debugLog("run: pages \(type(of: pages)) subviews \(pages.subviews.map { "\(type(of: $0))[\($0.subviews.map { String(describing: type(of: $0)) }.joined(separator: ","))]" }) leaf \(type(of: page))")
        #endif
    }

    #if DEBUG
    /// Capture builds read this from the app's container (`tabfade.log`).
    static func debugLog(_ line: String) {
        let url = FileManager.default.temporaryDirectory.appendingPathComponent("tabfade.log")
        let text = String(format: "%.3f ", CACurrentMediaTime()) + line + "\n"
        if let handle = try? FileHandle(forWritingTo: url) {
            handle.seekToEndOfFile()
            handle.write(Data(text.utf8))
            try? handle.close()
        } else {
            try? Data(text.utf8).write(to: url)
        }
    }
    #endif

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
        let started = CACurrentMediaTime()
        var link: CADisplayLink?

        init(still: UIView, pages: UIView, before: UIView) {
            self.still = still
            self.pages = pages
            self.before = before
            super.init()
            let link = CADisplayLink(target: self, selector: #selector(tick))
            link.add(to: .main, forMode: .common)
            self.link = link
        }

        @objc func tick() {
            let swapped = pages.map { TabCrossfade.shownPage(in: $0) !== before } ?? true
            guard swapped || CACurrentMediaTime() - started > TabCrossfade.swapLimit else { return }
            stopWatching()
            #if DEBUG
            TabCrossfade.debugLog(String(format: "swap=%d after %.3f s, before %@ now %@ in window %d",
                swapped ? 1 : 0, CACurrentMediaTime() - started,
                String(describing: before.map { type(of: $0) }),
                String(describing: pages.flatMap { TabCrossfade.shownPage(in: $0) }.map { type(of: $0) }),
                before?.window != nil ? 1 : 0))
            #endif
            UIView.animate(withDuration: TabCrossfade.duration, delay: 0, options: [.curveEaseOut]) {
                self.still.alpha = 0
            } completion: { _ in
                self.still.removeFromSuperview()
            }
        }

        /// A second switch before this one is done drops this still at once.
        func finish() {
            stopWatching()
            still.removeFromSuperview()
        }

        private func stopWatching() {
            link?.invalidate()
            link = nil
        }
    }

    /// The child of the tab bar controller's view that holds the selected
    /// page: UIKit's transition view, which swaps one page for the next.
    private static func pagesView() -> (UITabBarController, UIView)? {
        for case let scene as UIWindowScene in UIApplication.shared.connectedScenes {
            for window in scene.windows {
                guard let tabs = tabBarController(in: window.rootViewController),
                      var page = tabs.selectedViewController?.view else {
                    #if DEBUG
                    debugLog("no tab bar controller under \(String(describing: window.rootViewController.map { type(of: $0) }))")
                    #endif
                    continue
                }
                #if DEBUG
                var chain: [String] = []
                var v: UIView? = page
                while let x = v { chain.append(String(describing: type(of: x))); v = x.superview }
                debugLog("chain \(chain.joined(separator: " < ")); tabs.view \(type(of: tabs.view!)) \(tabs.view.subviews.map { String(describing: type(of: $0)) }); tabBar super \(String(describing: tabs.tabBar.superview.map { type(of: $0) })) vc \(type(of: tabs))")
                #endif
                while let parent = page.superview, parent !== tabs.view { page = parent }
                guard page.superview === tabs.view, !tabs.tabBar.isDescendant(of: page) else { return nil }
                return (tabs, page)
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
        .task {
            SiteAppearance.start()
            #if DEBUG
            _ = LiftsNavigation.shared // reads `-ChappyLiftsURL` at launch
            #endif
            SystemsNavigation.openLaunchArgument()
        }
        .onOpenURL { url in
            if url.scheme == "chappy", url.host == "weight" {
                navigation.showWeight()
                return
            }
            if url.host == "www.chappyasel.com", url.path.hasPrefix("/weight-log/edit") {
                navigation.showWeight()
                return
            }
            guard let tab = SiteTab.owning(url) else { return }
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
