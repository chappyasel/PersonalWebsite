import SwiftUI

/// Search's field, in the tab bar's own circle (Owner, 2026-12-07: "I
/// really like the separate circle"). The circle is the TabView's search
/// tab; the field itself sits on Search's own screen (`SearchTabField`),
/// since a `.searchable` on the TabView pins its field atop every other
/// tab's bar too (Owner, 2026-12-08: "a few too many places to search").
/// iOS 27 draws the search role as a plain tab with its field at the top
/// unless Search activates the field when it's picked, so there the field
/// opens on selection (with the keyboard), and cancelling leaves the
/// bottom row.
struct SystemSearch: ViewModifier {
    func body(content: Content) -> some View {
        if #available(iOS 27.0, *) {
            content.tabViewSearchActivation(.searchTabSelection)
        } else {
            content
        }
    }
}

/// The Search tab's field (see `SystemSearch`).
struct SearchTabField: ViewModifier {
    @Binding var query: String

    func body(content: Content) -> some View {
        content
            .searchable(text: $query, prompt: SearchLayout.Copy.placeholder)
            .autocorrectionDisabled()
            .textInputAutocapitalization(.never)
    }
}
