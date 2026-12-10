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
                            .font(BooksInk.serif(.title, bold: true))
                            .foregroundStyle(BooksInk.foreground)
                            .fixedSize()
                            .accessibilityAddTraits(.isHeader)
                    }
                    .sharedBackgroundVisibility(.hidden)
                }
                .navigationDestination(for: AppNavigation.Page.self) {
                    AppPageView(page: $0, musingsLink: $musingsLink)
                }
        }
    }

    /// Follows a picked result's link as a tap on it in the app would.
    private func open(_ href: String) {
        guard let url = URL(string: href, relativeTo: URL(string: "https://www.chappyasel.com/"))?.absoluteURL
        else { return }
        if OwnerBuild.sendsToSafari(url) || SiteBrowser.show(url) { return }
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

/// The list: each group's heading over a glass card of its rows, as the
/// homepage's Personal Systems cards are drawn (`DocCardView`), in the
/// site's serif and inks. Every row of a group keeps one anatomy: one
/// picture column and one text column (Owner, 2026-09-07).
private struct SearchList: View {
    let store: SearchStore
    let open: (String) -> Void

    var body: some View {
        let layout = store.layout
        let query = store.normalizedQuery
        ScrollView {
            LazyVStack(alignment: .leading, spacing: 0) {
                // What the app adds to the site's list: its own Weight Log
                // (the Owner's phone only) and Settings, which have no tab
                // (Musings is among the site's destinations).
                if query.isEmpty {
                    SectionHeading(text: "In the App")
                    SearchCard {
                        #if OWNER
                        NavigationLink(value: AppNavigation.Page.weight) {
                            RowLayout(pushes: true) { SlotGlyph(symbol: Icon.bold("Scales")) } text: {
                                RowLabel(text: AttributedString("Weight Log"))
                            }
                        }
                        RowDivider()
                        #endif
                        // Theme, font and the room's sound: the site's corner
                        // controls, which the app hides.
                        NavigationLink(value: AppNavigation.Page.settings) {
                            RowLayout(pushes: true) { SlotGlyph(symbol: Icon.bold("SlidersHorizontal")) } text: {
                                RowLabel(text: AttributedString("Settings"))
                            }
                        }
                    }
                }
                ForEach(layout.sections) { section in
                    SectionHeading(text: section.heading)
                    SearchCard {
                        ForEach(Array(section.rows.enumerated()), id: \.element.id) { index, row in
                            if index > 0 { RowDivider() }
                            rowView(row, query: query)
                        }
                    }
                }
                if layout.loading {
                    SectionHeading(text: "Loading").redacted(reason: .placeholder)
                    SearchCard {
                        ForEach(0..<3, id: \.self) { index in
                            if index > 0 { RowDivider() }
                            SkeletonRow()
                        }
                    }
                    .accessibilityHidden(true)
                }
                if layout.empty {
                    NoResults(text: SearchLayout.Copy.noResults(SearchText.jsTrim(store.query)))
                }
            }
            .padding(.horizontal, 16)
            .padding(.bottom, 32)
            .buttonStyle(RowPress())
        }
        .scrollEdgeEffectHidden(true, for: .top)
        .scrollEdgeEffectStyle(.soft, for: .bottom)
        .background(BooksInk.background.ignoresSafeArea())
        .scrollDismissesKeyboard(.interactively)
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
                    RowLabel(text: AttributedString(recent.label))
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
                withAnimation(.snappy) { store.expand(key) }
            } label: {
                HStack(spacing: 6) {
                    Text(SearchLayout.Copy.showMore(count))
                    Image(Icon.bold("CaretDown")).resizable().scaledToFit().frame(width: 10, height: 10)
                }
                .font(BooksInk.serif(.footnote))
                .foregroundStyle(BooksInk.muted)
                .frame(maxWidth: .infinity)
                .padding(.vertical, 12)
                .contentShape(Rectangle())
            }
        case .unavailable(let text):
            Text(text)
                .font(BooksInk.serif(.footnote))
                .foregroundStyle(BooksInk.muted)
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(.horizontal, 16)
                .padding(.vertical, 12)
        }
    }
}

/// A group's heading over its card: small, spaced serif capitals, as the
/// routine's stack labels and the palette's group headings are set.
private struct SectionHeading: View {
    let text: String

    var body: some View {
        Text(text.uppercased())
            .font(BooksInk.serif(.caption, bold: true))
            .tracking(1.2)
            .foregroundStyle(BooksInk.muted.opacity(0.75))
            .padding(.leading, 4)
            .padding(.top, 24)
            .padding(.bottom, 8)
            .accessibilityAddTraits(.isHeader)
    }
}

/// A group's rows on the homepage cards' glass (`DocCardView`).
private struct SearchCard<Content: View>: View {
    @ViewBuilder let content: Content

    private var shape: RoundedRectangle { RoundedRectangle(cornerRadius: 20, style: .continuous) }

    var body: some View {
        VStack(spacing: 0) { content }
            .background(DaylightInk.token("muted", alpha: 0.4), in: shape)
            .background(.ultraThinMaterial, in: shape)
            .clipShape(shape)
            .overlay(shape.strokeBorder(BooksInk.foreground.opacity(0.06)))
            .shadow(color: .black.opacity(0.07), radius: 7.5, y: 4)
    }
}

/// The hairline between two rows, from the text column on.
private struct RowDivider: View {
    var body: some View {
        Rectangle()
            .fill(BooksInk.foreground.opacity(0.08))
            .frame(height: 1 / UIScreen.main.scale)
            .padding(.leading, RowLayout<EmptyView, EmptyView>.textInset)
    }
}

/// A row darkens a little under the finger.
private struct RowPress: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .background(BooksInk.foreground.opacity(configuration.isPressed ? 0.07 : 0))
            .animation(.easeOut(duration: 0.12), value: configuration.isPressed)
    }
}

/// Every row's anatomy (`ICON_SLOT`): one picture column, one text column.
private struct RowLayout<Picture: View, Content: View>: View {
    static var slot: CGFloat { 30 }
    static var textInset: CGFloat { 16 + slot + 14 }

    var alignment: VerticalAlignment = .center
    /// A row that pushes a page here, rather than opening a tab or a sheet.
    var pushes = false
    @ViewBuilder let picture: Picture
    @ViewBuilder let text: Content

    var body: some View {
        HStack(alignment: alignment, spacing: 14) {
            picture.frame(minWidth: Self.slot)
            VStack(alignment: .leading, spacing: 3) { text }
                .frame(maxWidth: .infinity, alignment: .leading)
            if pushes {
                Image(Icon.bold("CaretRight"))
                    .resizable()
                    .scaledToFit()
                    .frame(width: 11, height: 11)
                    .foregroundStyle(BooksInk.muted.opacity(0.5))
            }
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 11)
        .frame(minHeight: 54)
        .foregroundStyle(BooksInk.foreground)
        .contentShape(Rectangle())
    }
}

/// A row's first line.
private struct RowLabel: View {
    let text: AttributedString

    var body: some View {
        Text(text)
            .font(BooksInk.serif(.callout))
            .foregroundStyle(BooksInk.foreground)
            .lineLimit(1)
    }
}

/// A row's second line, or a passage under it.
private struct RowDetail: View {
    let text: AttributedString
    var lines = 1

    var body: some View {
        Text(text)
            .font(BooksInk.serif(.footnote))
            .foregroundStyle(BooksInk.muted.opacity(0.85))
            .lineLimit(lines)
            .multilineTextAlignment(.leading)
    }
}

private struct SlotGlyph: View {
    let symbol: String

    var body: some View {
        // The palette's glyph: bold, 18px (`SlotGlyph`), centred in the slot.
        Image(symbol)
            .resizable()
            .scaledToFit()
            .frame(width: 18, height: 18)
            .foregroundStyle(BooksInk.muted.opacity(0.8))
            .frame(width: RowLayout<EmptyView, EmptyView>.slot, height: RowLayout<EmptyView, EmptyView>.slot)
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
                    .frame(width: RowLayout<EmptyView, EmptyView>.slot, height: RowLayout<EmptyView, EmptyView>.slot)
                    .clipShape(RoundedRectangle(cornerRadius: 7, style: .continuous))
            } text: {
                RowLabel(text: SearchMarks.text(destination.label, query: query))
                RowDetail(text: SearchMarks.text(page.description, query: query), lines: 2)
            }
        } else {
            RowLayout { SlotGlyph(symbol: destination.icon.symbol) } text: {
                RowLabel(text: SearchMarks.text(destination.label, query: query))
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
        RowLayout(alignment: result.excerpt == nil ? .center : .top) {
            picture
        } text: {
            RowLabel(text: SearchMarks.text(result.label, query: query))
            if let description = result.description, !description.isEmpty {
                HStack(spacing: 6) {
                    if let color = result.accentColor.flatMap(Self.color) {
                        Circle().fill(color).frame(width: 8, height: 8)
                    }
                    RowDetail(text: SearchMarks.text(description, query: query))
                }
            }
            if let excerpt = result.excerpt {
                RowDetail(text: excerptText(excerpt), lines: 2)
                    .padding(.top, 2)
            }
        }
    }

    @ViewBuilder
    private var picture: some View {
        let symbol = SearchLayout.symbol(for: result)
        let slot = RowLayout<EmptyView, EmptyView>.slot
        if let image = result.imageUrl, result.group == .books {
            // A cover is the slot's width (Owner, 2026-09-07).
            RemoteImage(url: CoverImages.url(for: image, width: 256), symbol: symbol)
                .frame(width: slot, height: slot * 1.5)
                .clipShape(RoundedRectangle(cornerRadius: 3))
                .shadow(color: .black.opacity(0.12), radius: 1.5, y: 1)
        } else if let image = result.imageUrl {
            RemoteImage(url: URL(string: image, relativeTo: URL(string: "https://www.chappyasel.com/"))?.absoluteURL,
                        symbol: symbol)
                .frame(width: slot * 1.5, height: slot)
                .clipShape(RoundedRectangle(cornerRadius: 4))
                .shadow(color: .black.opacity(0.12), radius: 1.5, y: 1)
        } else {
            SlotGlyph(symbol: symbol)
        }
    }

    /// A notes match opens with the palette's small "In notes" label.
    private func excerptText(_ excerpt: String) -> AttributedString {
        var text = AttributedString()
        if result.group == .books, result.matchKind == .body {
            var label = AttributedString(SearchLayout.Copy.inNotes.uppercased() + "  ")
            label.font = BooksInk.serif(.caption2, bold: true)
            label.kern = 0.9
            label.foregroundColor = BooksInk.muted.opacity(0.7)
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

/// The palette's "No results for" state.
private struct NoResults: View {
    let text: String

    var body: some View {
        VStack(spacing: 12) {
            Image(Icon.bold("MagnifyingGlass"))
                .resizable()
                .scaledToFit()
                .frame(width: 28, height: 28)
                .foregroundStyle(BooksInk.muted.opacity(0.4))
            Text(text)
                .font(BooksInk.serif(.callout))
                .foregroundStyle(BooksInk.muted)
                .multilineTextAlignment(.center)
        }
        .frame(maxWidth: .infinity)
        .padding(.top, 72)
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
        HStack(spacing: 14) {
            RoundedRectangle(cornerRadius: 6).frame(width: 30, height: 30)
            VStack(alignment: .leading, spacing: 7) {
                RoundedRectangle(cornerRadius: 3).frame(width: 150, height: 12)
                RoundedRectangle(cornerRadius: 3).frame(width: 210, height: 10).opacity(0.7)
            }
            Spacer(minLength: 0)
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 12)
        .foregroundStyle(BooksInk.muted.opacity(0.16))
        .phaseAnimator([0.5, 1]) { view, phase in view.opacity(phase) } animation: { _ in .easeInOut(duration: 0.8) }
    }
}
