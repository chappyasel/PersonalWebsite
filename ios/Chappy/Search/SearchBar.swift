import SwiftUI

/// Search's field, in the tab bar's own circle (Owner, 2026-12-07: "I
/// really like the separate circle"). `.searchable` sits on the TabView:
/// picking Search folds the tab bar into one circle beside a bottom field,
/// all drawn and animated by iOS. iOS 26 does that by default. iOS 27 draws
/// the search role as a plain tab with its field at the top unless Search
/// activates the field when it's picked, so there the field opens on
/// selection (with the keyboard), and cancelling leaves the bottom row.
struct SystemSearch: ViewModifier {
    @Binding var query: String

    func body(content: Content) -> some View {
        if #available(iOS 27.0, *) {
            searchable(content).tabViewSearchActivation(.searchTabSelection)
        } else {
            searchable(content)
        }
    }

    private func searchable(_ content: Content) -> some View {
        content
            .searchable(text: $query, prompt: SearchLayout.Copy.placeholder)
            .autocorrectionDisabled()
            .textInputAutocapitalization(.never)
    }
}
