import SwiftUI

/// A page with no tab of its own, on Search's stack: Musings, the Weight
/// Log, or a site page such as the manual.
struct AppPageView: View {
    let page: AppNavigation.Page
    /// A Musings link the app was opened with, handed to its page once.
    @Binding var musingsLink: URL?

    var body: some View {
        switch page {
        case .musings:
            SiteWebView(tab: .musings, pending: $musingsLink)
                .ignoresSafeArea()
                // The page's own hero names it.
                .navigationTitle(SiteTab.musings.title)
                .navigationBarTitleDisplayMode(.inline)
                .toolbar {
                    ToolbarItem(placement: .principal) { Color.clear.frame(width: 1, height: 1) }
                    ToolbarItem(placement: .topBarTrailing) {
                        SiteMenu(webView: SiteBrowser.of(.musings).webView, floating: false)
                    }
                }
        case .weight:
            WeightLogView()
        case .site(let url):
            BookPageView(page: BooksPage(url: url))
        }
    }
}
