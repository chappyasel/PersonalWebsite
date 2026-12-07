import SwiftUI

/// The More tab: the site's sections that don't get a tab of their own,
/// each opened on this tab's stack.
struct MoreView: View {
    @State private var navigation = AppNavigation.shared
    /// A Musings link the app was opened with, handed to its page once.
    @Binding var musingsLink: URL?

    var body: some View {
        NavigationStack(path: $navigation.morePath) {
            List {
                NavigationLink(value: AppNavigation.MoreItem.musings) {
                    Label(SiteTab.musings.title, systemImage: SiteTab.musings.symbol)
                }
                NavigationLink(value: AppNavigation.MoreItem.weight) {
                    Label("Weight Log", systemImage: "scalemass")
                }
            }
            .navigationTitle("More")
            .navigationDestination(for: AppNavigation.MoreItem.self) { item in
                switch item {
                case .musings:
                    SiteWebView(tab: .musings, pending: $musingsLink)
                        .ignoresSafeArea()
                        // The page's own hero names it.
                        .navigationTitle(SiteTab.musings.title)
                        .navigationBarTitleDisplayMode(.inline)
                        .toolbar {
                            ToolbarItem(placement: .principal) { Color.clear.frame(width: 1, height: 1) }
                        }
                case .weight:
                    WeightLogView()
                }
            }
        }
    }
}
