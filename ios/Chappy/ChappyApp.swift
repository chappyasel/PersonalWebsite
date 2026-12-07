import Observation
import SwiftUI

@main
struct ChappyApp: App {
    init() {
        OwnerToken.importDroppedFile()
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

/// Which tab shows, and what More has open, settable from an App Intent.
@MainActor
@Observable
final class AppNavigation {
    static let shared = AppNavigation()

    enum Destination: Hashable {
        case site(SiteTab)
        case more
    }

    /// What More lists, each pushed on its stack.
    enum MoreItem: Hashable {
        case musings
        case weight
    }

    var selection: Destination = .site(.home)
    var morePath: [MoreItem] = []

    func showWeight() { showMore(.weight) }

    /// Shows a site tab, or Musings in More.
    func show(_ tab: SiteTab) {
        if tab == .musings {
            showMore(.musings)
        } else {
            selection = .site(tab)
        }
    }

    private func showMore(_ item: MoreItem) {
        if morePath != [item] { morePath = [item] }
        selection = .more
    }
}

struct RootView: View {
    @State private var navigation = AppNavigation.shared
    /// A link the app was opened with (a widget tap), handed to its tab once.
    @State private var pending: [SiteTab: URL] = [:]

    var body: some View {
        TabView(selection: selection) {
            ForEach(SiteTab.bottomTabs) { tab in
                Tab(tab.title, systemImage: tab.symbol, value: AppNavigation.Destination.site(tab)) {
                    if tab == .books {
                        BooksView()
                    } else {
                        SiteWebView(tab: tab, pending: binding(for: tab))
                            .ignoresSafeArea()
                    }
                }
            }
            Tab("More", systemImage: "ellipsis", value: AppNavigation.Destination.more) {
                MoreView(musingsLink: binding(for: .musings))
            }
        }
        .task { SiteAppearance.start() }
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
                if next == navigation.selection, next == .more {
                    navigation.morePath = []
                } else if next == navigation.selection, case let .site(tab) = next {
                    if tab == .books {
                        BooksNavigation.shared.returnToTop()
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
