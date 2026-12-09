import SwiftUI

/// The Filters menu's tag list, as the site's filter drawer lays it out
/// (`BookFilters`): each tag's badge with its count beside it, in the
/// picked order, a check on the ones turned on. A menu row can't fit a
/// badge and its count on one line, so the list opens as a popover from
/// the Filters button.
struct TagFilterList: View {
    @Bindable var store: BooksStore
    /// Wider at larger Text Sizes, up to what a phone's screen leaves.
    @ScaledMetric(relativeTo: .footnote) private var width: CGFloat = 300

    var body: some View {
        VStack(spacing: 0) {
            HStack {
                Label(ShelfFilterWords.tags, image: Icon.bold("Tag"))
                    .font(BooksInk.serif(.headline, bold: true))
                    .foregroundStyle(BooksInk.foreground)
                Spacer()
                Menu {
                    Picker("Tag Order", selection: $store.tagSortMode) {
                        ForEach(TagSortMode.allCases) { mode in
                            Label(mode.label, image: mode.icon).tag(mode)
                        }
                    }
                } label: {
                    Label(store.tagSortMode.label, image: store.tagSortMode.icon)
                        .font(BooksInk.serif(.subheadline))
                }
                .tint(BooksInk.foreground)
                .accessibilityLabel("Tag Order")
            }
            .padding(.horizontal, 14)
            .padding(.top, 14)
            .padding(.bottom, 8)
            Divider()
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
            if !store.filters.tags.isEmpty {
                Divider()
                Button {
                    store.filters.tags = []
                } label: {
                    Label("Clear Tags", image: Icon.bold("X"))
                        .font(BooksInk.serif(.subheadline))
                        .frame(maxWidth: .infinity, alignment: .leading)
                }
                .tint(BooksInk.foreground)
                .padding(.horizontal, 14)
                .padding(.vertical, 10)
            }
        }
        .frame(width: min(width, 370), height: 460)
    }
}

private struct TagFilterRow: View {
    let tag: String
    let count: String?
    let isOn: Bool
    let toggle: () -> Void
    @ScaledMetric(relativeTo: .footnote) private var check: CGFloat = 12

    var body: some View {
        Button(action: toggle) {
            HStack(spacing: 6) {
                Image(Icon.bold("Check"))
                    .resizable()
                    .scaledToFit()
                    .frame(width: check, height: check)
                    .foregroundStyle(BooksInk.foreground)
                    .opacity(isOn ? 1 : 0)
                    // The row says it's selected; the check is only drawn.
                    .accessibilityHidden(true)
                TagPill(tag: tag)
                if let count {
                    // The count keeps its width; a long tag wraps instead.
                    Text(count)
                        .font(BooksInk.serif(.caption))
                        .foregroundStyle(BooksInk.muted)
                        .fixedSize()
                }
                Spacer(minLength: 0)
            }
            .padding(.horizontal, 12)
            .padding(.vertical, 4)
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
