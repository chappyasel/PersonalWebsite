import SafariServices
import SwiftUI
import UIKit

/// The Search tab: the site's Command palette as it shows on a phone
/// (`UniversalSearchPalette.tsx` on touch), drawn natively. The same
/// corpus, groups, order, words and excerpts; destinations and content
/// only, with no Site actions or keyboard hints. A result opens where the
/// site's own link would: its tab, the Books stack, a page pushed here when
/// it has no tab (the manual, the routine), or a Safari sheet off the site.
/// Its stack also holds the sections with no tab: Musings and the Weight Log.
struct SearchView: View {
    @State private var store = SearchStore.shared
    @State private var navigation = AppNavigation.shared
    @Binding var musingsLink: URL?

    var body: some View {
        NavigationStack(path: $navigation.searchPath) {
            SearchList(store: store, open: open)
                .navigationTitle("Search")
                .navigationBarTitleDisplayMode(.inline)
                // The title stays put at the top left, large and serif,
                // instead of folding into the bar as the list scrolls.
                .toolbar {
                    ToolbarItem(placement: .principal) { Color.clear.frame(width: 1, height: 1) }
                    ToolbarItem(placement: .topBarLeading) {
                        Text("Search")
                            .font(BooksInk.serif(28, bold: true, relativeTo: .largeTitle))
                            .foregroundStyle(BooksInk.foreground)
                            .fixedSize()
                            .accessibilityAddTraits(.isHeader)
                    }
                    .sharedBackgroundVisibility(.hidden)
                }
                .searchable(text: $store.query, prompt: SearchLayout.Copy.placeholder)
                .autocorrectionDisabled()
                .textInputAutocapitalization(.never)
                .navigationDestination(for: AppNavigation.Page.self) {
                    AppPageView(page: $0, musingsLink: $musingsLink)
                }
        }
    }

    /// Follows a picked result's link as a tap on it in the app would.
    private func open(_ href: String) {
        guard let url = URL(string: href, relativeTo: URL(string: "https://www.chappyasel.com/"))?.absoluteURL
        else { return }
        if SiteBrowser.show(url) { return }
        if let host = url.host?.lowercased(), SiteTab.isSiteHost(host) {
            navigation.searchPath.append(.site(url))
            return
        }
        presentSafari(url)
    }

    private func presentSafari(_ url: URL) {
        guard url.scheme == "https" || url.scheme == "http",
              let scene = UIApplication.shared.connectedScenes.first(where: { $0.activationState == .foregroundActive })
                as? UIWindowScene,
              var top = scene.keyWindow?.rootViewController else { return }
        while let next = top.presentedViewController { top = next }
        top.present(SFSafariViewController(url: url), animated: true)
    }
}

private struct SearchList: View {
    let store: SearchStore
    let open: (String) -> Void

    var body: some View {
        let layout = store.layout
        let query = store.normalizedQuery
        List {
            // What the app adds to the site's list: its own Weight Log and
            // Settings, which have no tab (Musings is among the site's
            // destinations).
            if store.normalizedQuery.isEmpty {
                Section {
                    SectionHeading(text: "In the App")
                    NavigationLink(value: AppNavigation.Page.weight) {
                        RowLayout { SlotGlyph(symbol: Icon.bold("Scales")) } text: {
                            Text("Weight Log").font(.subheadline).lineLimit(1)
                        }
                    }
                    .listRowBackground(Color.clear)
                    .listRowInsets(EdgeInsets(top: 6, leading: 16, bottom: 6, trailing: 16))
                    // Theme, font and the room's sound: the site's corner
                    // controls, which the app hides.
                    NavigationLink(value: AppNavigation.Page.settings) {
                        RowLayout { SlotGlyph(symbol: Icon.bold("SlidersHorizontal")) } text: {
                            Text("Settings").font(.subheadline).lineLimit(1)
                        }
                    }
                    .listRowBackground(Color.clear)
                    .listRowInsets(EdgeInsets(top: 6, leading: 16, bottom: 6, trailing: 16))
                }
            }
            ForEach(layout.sections) { section in
                Section {
                    SectionHeading(text: section.heading)
                    ForEach(section.rows) { row in
                        rowView(row, query: query)
                            .listRowBackground(Color.clear)
                            .listRowInsets(EdgeInsets(top: 6, leading: 16, bottom: 6, trailing: 16))
                    }
                }
            }
            if layout.loading {
                Section {
                    ForEach(0..<3, id: \.self) { _ in
                        SkeletonRow().listRowBackground(Color.clear)
                    }
                } header: {
                    SectionHeading(text: "Loading").redacted(reason: .placeholder)
                }
                .accessibilityHidden(true)
            }
            if layout.empty {
                ContentUnavailableView(
                    SearchLayout.Copy.noResults(SearchText.jsTrim(store.query)),
                    systemImage: "magnifyingglass"
                )
                .listRowBackground(Color.clear)
                .listRowSeparator(.hidden)
            }
        }
        .listStyle(.plain)
        .scrollContentBackground(.hidden)
        .background(BooksInk.background.ignoresSafeArea())
        .scrollDismissesKeyboard(.immediately)
    }

    @ViewBuilder
    private func rowView(_ row: SearchSection.Row, query: String) -> some View {
        switch row {
        case .recent(let recent):
            Button {
                let href = SearchURLs.resolveResultHref(recent.href)
                store.picked(recent, href: href)
                open(href)
            } label: {
                RowLayout { SlotGlyph(symbol: Icon.bold("Clock")) } text: {
                    Text(recent.label).font(.subheadline).lineLimit(1)
                }
            }
        case .destination(let ranked):
            Button {
                store.picked(ranked.destination)
                open(ranked.destination.href)
            } label: {
                DestinationRow(destination: ranked.destination, query: query)
            }
        case .result(let result):
            Button {
                guard let href = result.href else { return }
                let resolved = SearchURLs.resolveResultHref(href)
                store.picked(result, href: resolved)
                open(resolved)
            } label: {
                ResultRow(result: result, query: query)
            }
        case .more(let key, _, let count):
            Button {
                withAnimation { store.expand(key) }
            } label: {
                RowLayout { SlotGlyph(symbol: Icon.bold("CaretDown")) } text: {
                    Text(SearchLayout.Copy.showMore(count))
                        .font(.caption)
                        .foregroundStyle(.secondary)
                }
            }
        case .unavailable(let text):
            Text(text)
                .font(.caption)
                .foregroundStyle(.secondary)
        }
    }
}

/// The palette's group heading: small, spaced capitals.
/// A group's heading, as the first row of its section: the palette's
/// headings scroll with their rows, so these don't pin over them.
private struct SectionHeading: View {
    let text: String

    var body: some View {
        Text(text.uppercased())
            .font(.caption2.weight(.semibold))
            .tracking(1.3)
            .foregroundStyle(.secondary)
            .listRowBackground(Color.clear)
            .listRowSeparator(.hidden)
            .listRowInsets(EdgeInsets(top: 18, leading: 16, bottom: 2, trailing: 16))
            .accessibilityAddTraits(.isHeader)
    }
}

/// Every row's anatomy (`ICON_SLOT`): one picture column, one text column.
private struct RowLayout<Picture: View, Content: View>: View {
    var alignment: VerticalAlignment = .center
    @ViewBuilder let picture: Picture
    @ViewBuilder let text: Content

    var body: some View {
        HStack(alignment: alignment, spacing: 12) {
            picture
            VStack(alignment: .leading, spacing: 2) { text }
                .frame(maxWidth: .infinity, alignment: .leading)
        }
        .foregroundStyle(.primary)
        .contentShape(Rectangle())
    }
}

private struct SlotGlyph: View {
    let symbol: String

    var body: some View {
        // The palette's glyph: bold, 18px (`SlotGlyph`).
        Image(symbol)
            .resizable()
            .scaledToFit()
            .frame(width: 18, height: 18)
            .foregroundStyle(.secondary)
            .frame(width: 28, height: 28)
            .accessibilityHidden(true)
    }
}

/// A destination: a page of the site's own wears its tab's tile and the one
/// line it publishes; the rest wear a glyph.
private struct DestinationRow: View {
    let destination: SearchDestination
    let query: String

    var body: some View {
        if let page = destination.page {
            RowLayout {
                RemoteImage(url: destination.tile.flatMap(URL.init(string:)), symbol: destination.icon.symbol)
                    .frame(width: 28, height: 28)
                    .clipShape(RoundedRectangle(cornerRadius: 6.5, style: .continuous))
            } text: {
                Text(SearchMarks.text(destination.label, query: query))
                    .font(.subheadline)
                    .lineLimit(1)
                Text(SearchMarks.text(page.description, query: query))
                    .font(.caption)
                    .foregroundStyle(.secondary)
                    .lineLimit(1)
            }
        } else {
            RowLayout { SlotGlyph(symbol: destination.icon.symbol) } text: {
                Text(destination.label).font(.subheadline).lineLimit(1)
            }
        }
    }
}

/// A content result: its picture, the label, the line of metadata (with a
/// weightlifting category's swatch), and the matching passage.
private struct ResultRow: View {
    let result: SearchResult
    let query: String

    var body: some View {
        RowLayout(alignment: .top) {
            picture.padding(.top, 2)
        } text: {
            Text(SearchMarks.text(result.label, query: query))
                .font(.subheadline)
                .lineLimit(1)
            if let description = result.description, !description.isEmpty {
                HStack(spacing: 6) {
                    if let color = result.accentColor.flatMap(Self.color) {
                        Circle().fill(color).frame(width: 8, height: 8)
                    }
                    Text(SearchMarks.text(description, query: query)).lineLimit(1)
                }
                .font(.caption)
                .foregroundStyle(.secondary)
            }
            if let excerpt = result.excerpt {
                Text(excerptText(excerpt))
                    .font(.caption)
                    .foregroundStyle(.secondary)
                    .lineLimit(2)
            }
        }
    }

    @ViewBuilder
    private var picture: some View {
        let symbol = SearchLayout.symbol(for: result)
        if let image = result.imageUrl, result.group == .books {
            RemoteImage(url: CoverImages.url(for: image, width: 256), symbol: symbol)
                .frame(width: 28, height: 42)
                .clipShape(RoundedRectangle(cornerRadius: 3))
                .shadow(color: .black.opacity(0.1), radius: 1, y: 1)
        } else if let image = result.imageUrl {
            RemoteImage(url: URL(string: image, relativeTo: URL(string: "https://www.chappyasel.com/"))?.absoluteURL,
                        symbol: symbol)
                .frame(width: 42, height: 28)
                .clipShape(RoundedRectangle(cornerRadius: 3))
                .shadow(color: .black.opacity(0.1), radius: 1, y: 1)
        } else {
            SlotGlyph(symbol: symbol)
        }
    }

    /// A notes match opens with the palette's small "In notes" label.
    private func excerptText(_ excerpt: String) -> AttributedString {
        var text = AttributedString()
        if result.group == .books, result.matchKind == .body {
            var label = AttributedString(SearchLayout.Copy.inNotes.uppercased() + "  ")
            label.font = BooksInk.serif(9, bold: true, relativeTo: .caption2)
            label.kern = 0.9
            label.foregroundColor = .secondary.opacity(0.7)
            text += label
        }
        text += SearchMarks.text(excerpt, query: query)
        return text
    }

    private static func color(_ hex: String) -> Color? {
        guard let rgb = CoverColor.parseHex(hex) else { return nil }
        return Color(red: rgb.r / 255, green: rgb.g / 255, blue: rgb.b / 255)
    }
}

/// The palette's `SearchMark`: the query tinted amber where it occurs.
enum SearchMarks {
    static func text(_ value: String, query: String) -> AttributedString {
        SearchHighlight.parts(value, query: query).reduce(into: AttributedString()) { text, part in
            var piece = AttributedString(part.text)
            if part.match { piece.backgroundColor = BooksInk.mark }
            text += piece
        }
    }
}

/// A small picture from the site, with the row's glyph if it never comes.
private struct RemoteImage: View {
    let url: URL?
    let symbol: String

    @State private var image: UIImage?
    @State private var failed = false

    var body: some View {
        ZStack {
            if let image = image ?? url.flatMap(CoverImages.cached) {
                Image(uiImage: image).resizable().scaledToFill()
            } else if failed || url == nil {
                SlotGlyph(symbol: symbol)
            } else {
                Color.secondary.opacity(0.12)
            }
        }
        .task(id: url) {
            guard let url else { return }
            image = await CoverImages.image(url)
            failed = image == nil
        }
    }
}

private struct SkeletonRow: View {
    var body: some View {
        HStack(spacing: 12) {
            RoundedRectangle(cornerRadius: 4).frame(width: 18, height: 18).padding(5)
            VStack(alignment: .leading, spacing: 6) {
                RoundedRectangle(cornerRadius: 3).frame(width: 140, height: 12)
                RoundedRectangle(cornerRadius: 3).frame(width: 200, height: 10).opacity(0.7)
            }
        }
        .foregroundStyle(.secondary.opacity(0.18))
        .phaseAnimator([0.5, 1]) { view, phase in view.opacity(phase) } animation: { _ in .easeInOut(duration: 0.8) }
    }
}
