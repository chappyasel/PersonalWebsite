import CoreSpotlight
import Observation
import SwiftUI
import UIKit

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

    var selection: Destination = .site(.home)
    var searchPath: [Page] = []

    func showWeight() { showOnSearch(.weight) }

    /// Opens a link from outside the app, such as a Spotlight result, as a
    /// tap in Search would: its tab, a site page on Search's stack, or Safari.
    func open(_ url: URL) {
        if SiteBrowser.show(url) { return }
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
            // After the room's first load, which the covers would slow.
            try? await Task.sleep(for: .seconds(10))
            await SpotlightIndex.refresh()
        }
        .onContinueUserActivity(CSSearchableItemActionType) { activity in
            guard let identifier = activity.userInfo?[CSSearchableItemActivityIdentifier] as? String,
                  let url = SpotlightIndex.link(fromIdentifier: identifier) else { return }
            navigation.open(url)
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
