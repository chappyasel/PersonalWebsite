import SwiftUI

/// iOS 26's search tab: picking Search folds the tab bar into one circle
/// (the tab you came from) beside a search field, both at the bottom
/// (Owner, 2026-12-07: "I really like the separate circle"). iOS 26 draws
/// that itself from `.searchable` on the TabView. iOS 27 puts the field at
/// the top instead, so there the app draws the same bottom row itself.
struct SystemSearch: ViewModifier {
    @Binding var query: String

    func body(content: Content) -> some View {
        if #available(iOS 27.0, *) {
            content
        } else {
            content
                .searchable(text: $query, prompt: SearchLayout.Copy.placeholder)
                .autocorrectionDisabled()
                .textInputAutocapitalization(.never)
        }
    }
}

/// The bottom row on iOS 27, on Search's list in place of the tab bar.
struct BottomSearchBar: ViewModifier {
    @Binding var query: String

    func body(content: Content) -> some View {
        if #available(iOS 27.0, *) {
            content
                .toolbar(.hidden, for: .tabBar)
                .safeAreaInset(edge: .bottom) { SearchBarRow(query: $query) }
        } else {
            content
        }
    }
}

private struct SearchBarRow: View {
    @Binding var query: String
    @State private var navigation = AppNavigation.shared
    @FocusState private var focused: Bool

    var body: some View {
        HStack(spacing: 10) {
            if !focused {
                let tab = navigation.lastSite
                Button { navigation.selection = .site(tab) } label: {
                    Image(tab.icon).frame(width: 48, height: 48)
                }
                .glassEffect(.regular.interactive(), in: .circle)
                .accessibilityLabel(tab.title)
            }
            HStack(spacing: 8) {
                Image(Icon.bold("MagnifyingGlass")).foregroundStyle(.secondary)
                TextField(SearchLayout.Copy.placeholder, text: $query)
                    .focused($focused)
                    .submitLabel(.search)
                    .autocorrectionDisabled()
                    .textInputAutocapitalization(.never)
                if !query.isEmpty {
                    Button { query = "" } label: {
                        Image(Icon.bold("X")).foregroundStyle(.secondary)
                    }
                    .accessibilityLabel("Clear text")
                }
            }
            .padding(.horizontal, 16)
            .frame(height: 48)
            .glassEffect(.regular.interactive(), in: .capsule)
            .onTapGesture { focused = true }
            if focused {
                Button {
                    query = ""
                    focused = false
                } label: {
                    Image(Icon.bold("X")).frame(width: 48, height: 48)
                }
                .glassEffect(.regular.interactive(), in: .circle)
                .accessibilityLabel("Cancel Search")
            }
        }
        .tint(.primary)
        .padding(.horizontal, 20)
        .padding(.bottom, 6)
        .animation(.snappy(duration: 0.2), value: focused)
    }
}
