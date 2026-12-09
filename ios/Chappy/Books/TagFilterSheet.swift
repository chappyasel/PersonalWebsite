import SwiftUI

/// The Filters menu's tag list, as the site's filter drawer lays it out
/// (`BookFilters`): each tag's badge with its count beside it, in the
/// picked order, a check on the ones turned on. A menu row can't fit a
/// badge and its count on one line, so the list opens as a sheet, which
/// swipes away like any other (Owner, 2026-12-09: "a little more native").
struct TagFilterSheet: View {
    @Bindable var store: BooksStore
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            // A stack, not a List: a List's self-sizing rows wrapped the
            // badges well short of the row's width at large Text Sizes.
            ScrollView {
                LazyVStack(alignment: .leading, spacing: 0) {
                    ForEach(store.filterTags, id: \.tag) { item in
                        TagFilterRow(
                            tag: item.tag,
                            count: item.count,
                            isOn: store.filters.tags.contains(item.tag)
                        ) { store.filters.toggle(item.tag) }
                    }
                }
                .padding(.vertical, 4)
            }
            .navigationTitle(ShelfFilterWords.tags)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button { dismiss() } label: { Label("Close", image: Icon.bold("X")) }
                }
                ToolbarItem(placement: .primaryAction) {
                    Menu {
                        Picker("Tag Order", selection: $store.tagSortMode) {
                            ForEach(TagSortMode.allCases) { mode in
                                Label(mode.label, image: mode.icon).tag(mode)
                            }
                        }
                    } label: {
                        Label("Tag Order", image: store.tagSortMode.icon)
                    }
                }
                if !store.filters.tags.isEmpty {
                    ToolbarItem(placement: .bottomBar) {
                        Button("Clear Tags") { store.filters.tags = [] }
                    }
                }
            }
        }
        .tint(BooksInk.foreground)
        .presentationDetents([.medium, .large])
    }
}

private struct TagFilterRow: View {
    let tag: String
    let count: String?
    let isOn: Bool
    let toggle: () -> Void
    @ScaledMetric(relativeTo: .footnote) private var check: CGFloat = 13

    var body: some View {
        Button(action: toggle) {
            HStack(spacing: 6) {
                // Takes the row's width before the spacer does, so a tag
                // wraps only when it can't fit.
                TagPill(tag: tag).layoutPriority(1)
                if let count {
                    // The count keeps its width; a long tag wraps instead.
                    Text(count)
                        .font(BooksInk.serif(.caption))
                        .foregroundStyle(BooksInk.muted)
                        .fixedSize()
                }
                Spacer(minLength: 8)
                // A list's check sits at the row's end, as in Settings.
                Image(Icon.bold("Check"))
                    .resizable()
                    .scaledToFit()
                    .frame(width: check, height: check)
                    .foregroundStyle(BooksInk.foreground)
                    .opacity(isOn ? 1 : 0)
                    // The row says it's selected; the check is only drawn.
                    .accessibilityHidden(true)
            }
            .padding(.horizontal, 16)
            .padding(.vertical, 3)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(isOn ? .isSelected : [])
    }
}

/// The site's `TagBadge`: the tag's icon and name on its colour, with a
/// faint outline in the darker shade.
struct TagPill: View {
    let tag: String
    @Environment(\.colorScheme) private var colorScheme
    @ScaledMetric(relativeTo: .footnote) private var glyph: CGFloat = 13

    var body: some View {
        let colors = TagBadge.colors(tag, dark: colorScheme == .dark)
        let fg = Color(uiColor: colors.fg.color)
        HStack(spacing: 4) {
            Image(Icon.bold(ShelfLayout.tagIcon(tag)))
                .resizable()
                .scaledToFit()
                .frame(width: glyph, height: glyph)
                .accessibilityHidden(true)
            // Wraps at large Text Sizes, so "History (Pre-WWII)" keeps the
            // part that tells it from "History (Post-WWII)".
            Text(tag)
                .fixedSize(horizontal: false, vertical: true)
        }
        .font(BooksInk.serif(.footnote))
        .foregroundStyle(fg)
        .padding(.horizontal, 8)
        .padding(.vertical, 3)
        .background(Color(uiColor: colors.bg.color), in: RoundedRectangle(cornerRadius: 6))
        .overlay(RoundedRectangle(cornerRadius: 6).strokeBorder(fg.opacity(0.3), lineWidth: 1))
    }
}
