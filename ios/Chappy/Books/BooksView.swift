import SwiftUI
import UIKit

/// The Books tab: the shelf of covers from books.chappyasel.com, searched,
/// sorted and filtered natively, with each book's page live on the stack.
struct BooksView: View {
    @State private var navigation = BooksNavigation.shared

    var body: some View {
        BesideStack("books", path: $navigation.path) { ShelfView() }
    }
}

/// The site's ink colors (`--foreground`, `--muted-foreground` in
/// `src/styles/globals.css`), light and dark.
enum BooksInk {
    static let foreground = dynamic(light: (65, 60, 57), dark: (214, 211, 209))
    static let muted = dynamic(light: (86, 81, 77), dark: (194, 191, 188))
    /// `SearchMark`: amber-500 or, dark, amber-300 at a quarter.
    static let mark = dynamic(light: (245, 158, 11), dark: (252, 211, 77)).opacity(0.25)
    static let background = Color("LaunchBackground")

    private static func dynamic(light: (Int, Int, Int), dark: (Int, Int, Int)) -> Color {
        Color(UIColor { traits in
            let c = traits.userInterfaceStyle == .dark ? dark : light
            return UIColor(red: CGFloat(c.0) / 255, green: CGFloat(c.1) / 255, blue: CGFloat(c.2) / 255, alpha: 1)
        })
    }

    /// The bar's large title: Georgia Bold at the large title's size.
    static var largeTitleFont: UIFont {
        let font = UIFont(name: "Georgia-Bold", size: 34) ?? .boldSystemFont(ofSize: 34)
        return UIFontMetrics(forTextStyle: .largeTitle).scaledFont(for: font)
    }

    /// The bar's small title: Georgia Bold at the headline's size.
    static var titleFont: UIFont {
        let font = UIFont(name: "Georgia-Bold", size: 17) ?? .boldSystemFont(ofSize: 17)
        return UIFontMetrics(forTextStyle: .headline).scaledFont(for: font)
    }

    /// Every bar title in the site's serif, large or small, so a header
    /// never turns sans as it folds (Owner, 2026-12-07: "We don't want that
    /// ever anywhere with any header").
    static func styleBars() {
        let ink = UIColor(foreground)
        UINavigationBar.appearance().largeTitleTextAttributes = [.font: largeTitleFont, .foregroundColor: ink]
        UINavigationBar.appearance().titleTextAttributes = [.font: titleFont, .foregroundColor: ink]
    }

    /// The app's type scale: iOS's text styles at their standard sizes, in
    /// the site's serif (Owner, 2026-12-07: "think about what a good standard
    /// text size is and how we can make sure that we're sticking true to
    /// that"). Text picks a role, never a point size, so it sits on the same
    /// scale as the system's own text and follows the phone's text size.
    /// `typeScale.test.ts` fails on a hard-coded size.
    static func serif(_ style: Font.TextStyle, bold: Bool = false) -> Font {
        .custom(bold ? "Georgia-Bold" : "Georgia", size: size(of: style), relativeTo: style)
    }

    /// A style's size at the default text size (Large), as iOS sets it.
    static func size(of style: Font.TextStyle) -> CGFloat {
        switch style {
        case .largeTitle: 34
        case .title: 28
        case .title2: 22
        case .title3: 20
        case .headline, .body: 17
        case .callout: 16
        case .subheadline: 15
        case .footnote: 13
        case .caption: 12
        case .caption2: 11
        default: 17
        }
    }
}

/// The shelf's search field, under the bar only while it's open: the bar's
/// magnifying glass opens it, and closing it takes it away again, so the
/// shelf rests with its title and covers and no field. The shelf scrolls
/// back to the top as it opens and closes.
private struct ShelfSearch: ViewModifier {
    @Binding var active: Bool
    @Binding var query: String

    func body(content: Content) -> some View {
        if active {
            content.searchable(
                text: $query,
                isPresented: $active,
                placement: .navigationBarDrawer(displayMode: .always),
                prompt: "Search titles, authors, and notes"
            )
        } else {
            content
        }
    }
}

private struct NoteSearchKey: Equatable {
    let query: String?
    let attempt: Int
}

private struct MenuChoice: Equatable {
    let field: ShelfSortField
    let ascending: Bool
    let filters: ShelfFilters
    let size: ShelfSize
    let zoomOut: Bool
    let hideHeaders: Bool
}

/// The shelf's place through a change of width, as an iPhone Duo folds: the
/// columns change, and the same offset would show other books. It holds what
/// was on screen at each width, since iOS reports the covers of the new width
/// before it reports the width.
@MainActor
final class ShelfPlace {
    private var seen: [CGFloat: String] = [:]
    /// The book to scroll back to while the new width settles.
    private(set) var held: String?
    private var shown: String?
    /// The book the last fold went back to. It stays the place until the shelf
    /// is scrolled: the first book of its row is often another, and each fold
    /// would drift by a row.
    private var kept: String?

    /// `books` are those on screen, in no order, and `first` is the first of
    /// them, or nil with the shelf at its top.
    func saw(_ first: String?, of books: [String], at width: CGFloat) {
        guard held == nil else { return }
        if let kept, books.contains(kept) { return }
        kept = nil
        seen[width] = first
    }

    /// The shelf was scrolled.
    func moved() {
        guard held == nil else { return }
        kept = nil
    }

    /// The shelf was scrolled, or asked for the top, before a fold settled: that is the
    /// place now, and the shelf stops going back to the old one.
    func released() {
        held = nil
        kept = nil
        seen = [:]
    }

    /// The width changed. A second change before the first settles keeps the
    /// book the first one held. `opened` is the book whose page is beside the
    /// shelf: when it opens, it's the one to keep in view.
    func widthChanged(from old: CGFloat, for opened: String? = nil) -> String? {
        if let opened, opened != shown { held = opened }
        shown = opened
        if held == nil { held = seen[old] }
        return held
    }

    func settled(at width: CGFloat) {
        seen = held.map { [width: $0] } ?? [:]
        kept = held
        held = nil
    }
}

/// Which reading stats the sheet opens on: all time, or one year.
private struct StatsScope: Identifiable {
    let id: String
}

private struct ShelfView: View {
    @State private var store = BooksStore.shared
    @State private var navigation = BooksNavigation.shared
    @State private var taps = 0
    @State private var noteAttempt = 0
    @State private var statsScope: StatsScope?
    @State private var isVisible = false
    @State private var searching = false
    /// An iPhone Duo closed or open wide has the bar's buttons in a column
    /// down one side.
    @State private var barOnSide = false
    @Environment(\.beside) private var beside
    @State private var place = ShelfPlace()
    @State private var settling: Task<Void, Never>?
    @Environment(\.scenePhase) private var scenePhase
    @State private var showingTags = false
    private static let top = "shelf-top"

    /// The site's name for the shelf when the large title has room for it
    /// (16pt margins), else its short form.
    private static func title(width: CGFloat) -> String {
        let full = "Chappy\u{2019}s Book Notes"
        let needed = (full as NSString).size(withAttributes: [.font: BooksInk.largeTitleFont]).width
        return needed <= width - 32 ? full : "Book Notes"
    }

    var body: some View {
        GeometryReader { geometry in
            let title = Self.title(width: geometry.size.width)
            ScrollViewReader { proxy in
                ScrollView {
                    VStack(alignment: .leading, spacing: 16) {
                        // iOS drops the large title with the bar on the side,
                        // closed always and open only sometimes, so the page
                        // draws its own.
                        if barOnSide || beside.page != nil {
                            Text(title)
                                .font(Font(BooksInk.largeTitleFont))
                                .foregroundStyle(BooksInk.foreground)
                                .accessibilityAddTraits(.isHeader)
                        }
                        content(viewport: geometry.size, insets: geometry.safeAreaInsets)
                    }
                    .padding(.horizontal)
                    .padding(.top, 8)
                    .id(Self.top)
                }
                .onChange(of: navigation.scrollToTopRequests) {
                    stopSettling()
                    withAnimation { proxy.scrollTo(Self.top, anchor: .top) }
                }
                .onScrollTargetVisibilityChange(idType: String.self, threshold: 0.5) { ids in
                    place.saw(firstRow(of: ids), of: ids, at: geometry.size.width)
                }
                .onScrollPhaseChange { _, phase in
                    // Only a finger: the shelf's own scroll back is a phase too.
                    if phase == .tracking || phase == .interacting { stopSettling() }
                    if phase != .idle { place.moved() }
                }
                .onChange(of: geometry.size.width) { old, new in
                    // A filter can leave the open book off the shelf.
                    let opened = beside.page.flatMap { BooksLink.bookID($0.url) }.flatMap { hasRow($0) ? $0 : nil }
                    guard let book = place.widthChanged(from: old, for: opened) else { return }
                    settling?.cancel()
                    settling = Task {
                        // Covers above the place are laid out as they come,
                        // so the first scroll can stop short.
                        for wait in [0, 60, 300] {
                            try? await Task.sleep(for: .milliseconds(wait))
                            guard !Task.isCancelled else { return }
                            proxy.scrollTo(book, anchor: book == opened ? .center : .top)
                        }
                        place.settled(at: new)
                    }
                }
                // No fade under the bar's buttons (Owner, 2026-12-08); covers
                // blur softly into the tab bar at the bottom.
                .scrollEdgeEffectHidden(true, for: .top)
                .scrollEdgeEffectStyle(.soft, for: .bottom)
                .followsTabBar()
            }
            .navigationTitle(title)
            .navigationBarTitleDisplayMode(barOnSide || beside.page != nil ? .inline : .large)
        }
        .onGeometryChange(for: Bool.self) {
            $0.safeAreaInsets.leading > 0 || $0.safeAreaInsets.trailing > 0
        } action: { barOnSide = $0 }
        .modifier(ShelfSearch(active: $searching, query: $store.query))
        .simultaneousGesture(pinch)
        .background(BooksInk.background.ignoresSafeArea())
        .toolbar {
            // The page beside the shelf has the bar.
            if !barOnSide, beside.page == nil {
                ToolbarItem(placement: .topBarLeading) { statsButton }
            }
            // The large title scrolls away and nothing takes its place: the
            // tab bar already says where you are (Owner, 2026-12-08).
            ToolbarItem(placement: .principal) { Color.clear.frame(width: 1, height: 1) }
            if beside.page == nil {
                if barOnSide {
                    // iOS moves only separate items into the column. The tab
                    // bar's Search stands at its foot, so the shelf's own
                    // would be a second one, and Reading Stats is under More
                    // (Owner, 2026-12-29).
                    if !store.zoomOut {
                        ToolbarItem(placement: .topBarTrailing) { filtersMenu }
                    }
                    ToolbarItem(placement: .topBarTrailing) { sortMenu }
                    ToolbarItem(placement: .topBarTrailing) { viewMenu }
                } else {
                    // One group, packed closer than the bar's default spacing.
                    ToolbarItem(placement: .topBarTrailing) {
                        HStack(spacing: 2) {
                            Button { searching = true } label: {
                                Label("Search", image: Icon.bold("MagnifyingGlass"))
                            }
                            if !store.zoomOut {
                                filtersMenu
                            }
                            sortMenu
                            viewMenu
                        }
                    }
                }
            }
        }
        .sheet(isPresented: $showingTags) { TagFilterSheet(store: store) }
        .sheet(item: $statsScope) { scope in
            ReadingStatsSheet(initialScope: scope.id)
        }
        .refreshable { await store.refresh() }
        .task { await store.refreshIfStale() }
        .task(id: NoteSearchKey(query: store.noteQuery, attempt: noteAttempt)) {
            await store.searchNotes(store.noteQuery)
        }
        .onChange(of: store.query) { _, query in
            // The full view has no search, as on the site: typing leaves it.
            if !query.isEmpty, store.zoomOut { withAnimation { store.zoomOut = false } }
        }
        .onAppear {
            isVisible = true
            ShelfAnalytics.shelfShown()
        }
        .onDisappear { isVisible = false }
        .onChange(of: scenePhase) { _, phase in
            if phase == .active {
                if isVisible { ShelfAnalytics.shelfShown() }
                Task { await store.refreshIfStale() }
            } else if phase == .background {
                ShelfAnalytics.visitEnded()
            }
        }
        .sensoryFeedback(.impact(weight: .light), trigger: taps)
        .sensoryFeedback(.selection, trigger: MenuChoice(
            field: store.sortField, ascending: store.ascending, filters: store.filters,
            size: store.size, zoomOut: store.zoomOut, hideHeaders: store.hideHeaders
        ))
    }

    /// The book open beside the shelf.
    private var openBook: String? { beside.page.flatMap { BooksLink.bookID($0.url) } }

    private func stopSettling() {
        guard place.held != nil else { return }
        settling?.cancel()
        place.released()
    }

    @ViewBuilder private func content(viewport: CGSize, insets: EdgeInsets) -> some View {
        if store.books.isEmpty {
            if store.loadFailed {
                ContentUnavailableView {
                    Label("The shelf failed to load.", systemImage: "books.vertical")
                } actions: {
                    Button("Try Again") { Task { await store.refresh() } }
                }
                .padding(.top, 80)
            } else {
                ProgressView().frame(maxWidth: .infinity).padding(.top, 80)
            }
        } else if store.sections.isEmpty && !store.showsNoteMatches {
            ContentUnavailableView {
                Label("No books match your filters", systemImage: "book")
            } description: {
                Text("Try adjusting filters to see more results")
            } actions: {
                Button("Clear all filters", systemImage: "xmark") { store.clearFilters() }
            }
            .padding(.top, 80)
        } else {
            LazyVStack(alignment: .leading, spacing: store.zoomOut ? 16 : 32) {
                ForEach(store.sections) { section in
                    VStack(alignment: .leading, spacing: store.zoomOut ? 8 : 16) {
                        if !(store.zoomOut && store.hideHeaders) { heading(section) }
                        LazyVGrid(
                            columns: columns(viewport: viewport, insets: insets),
                            alignment: store.zoomOut && !folds(viewport) ? .center : .leading,
                            spacing: store.zoomOut ? ShelfZoom.gap : 16
                        ) {
                            ForEach(section.books) { book in
                                Button {
                                    taps += 1
                                    navigation.pick(book.pageURL)
                                } label: {
                                    ShelfCover(book: book, size: store.size, zoomOut: store.zoomOut,
                                               isOpen: book.id == openBook)
                                }
                                .buttonStyle(PressedScale())
                                .bookMenu(book) { navigation.pick(book.pageURL) }
                            }
                        }
                        .scrollTargetLayout()
                    }
                }
                if store.showsNoteMatches {
                    noteMatches
                }
            }
            .padding(.bottom, 32)
            .animation(.spring(response: 0.35, dampingFraction: 0.85), value: store.size)
            .animation(.spring(response: 0.35, dampingFraction: 0.85), value: store.zoomOut)
        }
    }

    private func hasRow(_ id: String) -> Bool {
        store.sections.contains { $0.books.contains { $0.id == id } }
            || store.showsNoteMatches && store.noteRows.contains { $0.id == id }
    }

    /// The first cover on screen, or the first note match under the covers, or
    /// nil while the shelf's first row is one of them: the shelf then stays at
    /// its top.
    private func firstRow(of ids: [String]) -> String? {
        let onScreen = Set(ids)
        let notes = store.showsNoteMatches ? store.noteRows.map(\.id) : []
        let rows = store.sections.lazy.flatMap(\.books).map(\.id)
        let first = rows.first(where: onScreen.contains) ?? notes.first(where: onScreen.contains)
        return first == (rows.first ?? notes.first) ? nil : first
    }

    /// An iPhone Duo open wide folds down the middle of the screen.
    private func folds(_ viewport: CGSize) -> Bool {
        barOnSide && viewport.width > ShelfFold.openWidth
    }

    /// Covers as wide as the size allows, or, zoomed out, small enough to
    /// put every book on one screen when they fit.
    private func columns(viewport: CGSize, insets: EdgeInsets) -> [GridItem] {
        let fold = (viewport.width + insets.trailing - insets.leading) / 2 - 16
        guard store.zoomOut else {
            if folds(viewport) {
                let fit = ShelfFold.columns(
                    minimum: store.size.minimumWidth, width: viewport.width - 32, fold: fold
                )
                return Array(repeating: GridItem(.fixed(fit.width), spacing: ShelfFold.gap), count: fit.count)
            }
            // Beside a page, one Medium cover would fill a narrow shelf.
            if beside.page != nil, viewport.width < 350 {
                return Array(repeating: GridItem(.flexible(), spacing: 16), count: 2)
            }
            return [GridItem(.adaptive(minimum: store.size.minimumWidth), spacing: 16)]
        }
        let count = store.sections.reduce(0) { $0 + $1.books.count }
        let width = ShelfZoom.coverWidth(
            count: count,
            width: viewport.width - 32,
            height: viewport.height - (store.hideHeaders ? 24 : 72)
        )
        if folds(viewport) {
            let fit = ShelfFold.columns(maximum: width, width: viewport.width - 32, fold: fold)
            return Array(repeating: GridItem(.fixed(fit.width), spacing: ShelfZoom.gap), count: fit.count)
        }
        return [GridItem(.adaptive(minimum: width, maximum: width), spacing: ShelfZoom.gap)]
    }

    /// A section header with its count, "2025 (54)". Read-date years open
    /// that year's reading stats, as the site's year headers do.
    @ViewBuilder private func heading(_ section: ShelfSection) -> some View {
        if store.sortField == .finished, Int(section.id) != nil {
            Button {
                statsScope = StatsScope(id: section.id)
            } label: {
                SectionHeading(text: section.id, count: section.countLabel, compact: store.zoomOut)
            }
            .buttonStyle(.plain)
            .accessibilityHint("Shows reading stats for \(section.id)")
        } else {
            SectionHeading(text: section.id, count: section.countLabel, compact: store.zoomOut)
        }
    }

    /// Pinching in steps down a size and then to the full view; pinching
    /// out steps back, as Photos does with its grid.
    private var pinch: some Gesture {
        MagnifyGesture(minimumScaleDelta: 0.05).onEnded { value in
            let scale = value.magnification
            withAnimation(.spring(response: 0.35, dampingFraction: 0.85)) {
                if scale < 0.8 {
                    switch (store.zoomOut, store.size) {
                    case (true, _): break
                    case (false, .L): store.size = .M
                    case (false, .M): store.size = .S
                    case (false, .S): store.zoomOut = true
                    }
                } else if scale > 1.25 {
                    switch (store.zoomOut, store.size) {
                    case (true, _): store.zoomOut = false
                    case (false, .S): store.size = .M
                    case (false, .M): store.size = .L
                    case (false, .L): break
                    }
                }
            }
        }
    }

    // MARK: Notes matches

    @ViewBuilder private var noteMatches: some View {
        VStack(alignment: .leading, spacing: 8) {
            SectionHeading(text: "Mentioned in Notes")
            if store.noteSearchFailed && store.noteRows.isEmpty {
                HStack(spacing: 12) {
                    Text("The notes search failed.")
                    Button("Try Again") { noteAttempt += 1 }
                }
                .font(BooksInk.serif(.subheadline))
                .foregroundStyle(BooksInk.muted)
            } else if store.noteRows.isEmpty {
                Text("Searching notes")
                    .font(BooksInk.serif(.subheadline))
                    .foregroundStyle(BooksInk.muted)
            } else {
                LazyVStack(alignment: .leading, spacing: 0) {
                    ForEach(store.noteRows) { row in
                        Button {
                            taps += 1
                            navigation.pick(noteURL(row))
                        } label: {
                            NoteMatchRow(row: row)
                        }
                        .buttonStyle(PressedScale())
                        .bookMenu(row.book) { navigation.pick(noteURL(row)) }
                    }
                }
                .scrollTargetLayout()
                .padding(.horizontal, -8)
                .opacity(store.isSearchingNotes ? 0.5 : 1)
                .animation(.easeInOut(duration: 0.15), value: store.isSearchingNotes)
            }
        }
    }

    /// Opens the book at the passage, with the search marked there
    /// (`noteMatchHref`).
    private func noteURL(_ row: NoteRow) -> URL {
        let highlight = store.query.trimmingCharacters(in: .whitespacesAndNewlines)
        return BooksLink.bookURL(
            row.book.id,
            query: highlight.isEmpty ? [] : [URLQueryItem(name: "hl", value: highlight)],
            anchor: row.anchor
        )
    }

    // MARK: Menus

    private var statsButton: some View {
        Button { statsScope = StatsScope(id: "all") } label: {
            Label("Reading Stats", image: Icon.bold("ChartBar"))
        }
    }

    private var sortMenu: some View {
        Menu {
            Picker("Sort By", selection: Binding(get: { store.sortField }, set: { store.pickSort($0) })) {
                ForEach(ShelfSortField.allCases) { field in
                    Label(field.label, image: field.icon).tag(field)
                }
            }
            .pickerStyle(.inline)
            Picker("Order", selection: $store.ascending) {
                Label(ShelfSortField.orderLabel(ascending: true), image: Icon.bold("SortAscending")).tag(true)
                Label(ShelfSortField.orderLabel(ascending: false), image: Icon.bold("SortDescending")).tag(false)
            }
            .pickerStyle(.inline)
        } label: {
            Label("Sort", image: Icon.bold(store.ascending ? "SortAscending" : "SortDescending"))
        }
    }

    /// Cover size, the full view, and sharing the shelf as it looks.
    private var viewMenu: some View {
        Menu {
            if !store.zoomOut {
                Picker("Book Size", selection: $store.size) {
                    ForEach(ShelfSize.allCases) { size in
                        Label(size.label, image: size.icon).tag(size)
                    }
                }
                .pickerStyle(.inline)
            }
            Section {
                Button {
                    withAnimation(.spring(response: 0.35, dampingFraction: 0.85)) { store.zoomOut.toggle() }
                } label: {
                    Label(
                        store.zoomOut ? "Exit Full View" : "View Entire Bookshelf",
                        image: Icon.bold(store.zoomOut ? "ArrowsIn" : "ArrowsOut")
                    )
                }
                if store.zoomOut {
                    Toggle(isOn: $store.hideHeaders) {
                        Label("One Seamless Grid", image: Icon.bold("SquaresFour"))
                    }
                }
            }
            if barOnSide {
                Section { statsButton }
            }
            Section {
                ShareLink(item: store.shareURL) {
                    Label("Share Shelf", image: Icon.bold("Export"))
                }
                Button { UIPasteboard.general.url = store.shareURL } label: {
                    Label("Copy Shelf Link", image: Icon.bold("Link"))
                }
            }
        } label: {
            Label("View", image: Icon.bold("DotsThree"))
        }
    }

    private var filtersMenu: some View {
        Menu {
            // The tags open as their own sheet, where each badge fits
            // beside its count (`TagFilterSheet`). A menu draws its chevron
            // only on a submenu, so the row ends in the ellipsis Apple uses
            // for an item that opens another view.
            Button { showingTags = true } label: {
                Label("\(ShelfFilterWords.tags)\u{2026}", image: Icon.bold("Tag"))
                if !store.filters.tags.isEmpty { Text(store.filters.tags.joined(separator: ", ")) }
            }
            ForEach(ShelfSwitch.allCases) { toggle in
                Toggle(isOn: Binding(
                    get: { store.filters.isOn(toggle) },
                    set: { store.filters.set(toggle, $0) }
                )) {
                    Label(toggle.label, image: toggle.icon)
                }
            }
            Picker(selection: $store.filters.minRating) {
                Text("Any").tag(Int?.none)
                ForEach(ShelfFilterWords.minRatingStars, id: \.self) { stars in
                    Text(stars == 1 ? "1 Star" : "\(stars) Stars").tag(Int?.some(stars))
                }
            } label: {
                Label(ShelfFilterWords.minRating, image: Icon.bold("Star"))
            }
            .pickerStyle(.menu)
            if store.filters.isActive {
                Section {
                    Button { store.filters = ShelfFilters() } label: {
                        Label(ShelfFilterWords.clear, image: Icon.bold("X"))
                    }
                }
            }
        } label: {
            // The site's filter drawer icon (`FilterDrawer`), filled while
            // filters are on (a selected control state, AGENTS.md).
            Label(ShelfFilterWords.title, image: store.filters.isActive
                  ? Icon.fill("SlidersHorizontal") : Icon.bold("SlidersHorizontal"))
        }
    }
}

private struct SectionHeading: View {
    let text: String
    var count: String?
    var compact = false

    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: 4) {
            Text(text)
                .font(BooksInk.serif(compact ? .headline : .title2, bold: true))
                .foregroundStyle(BooksInk.foreground)
            if let count {
                Text(count)
                    .font(BooksInk.serif(compact ? .caption : .subheadline))
                    .foregroundStyle(BooksInk.muted)
            }
        }
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(.isHeader)
    }
}

private extension View {
    /// A long press on a book: Open, Share and Copy Link over its cover, the
    /// menu a long press on a link gives in the web tabs. Covers are buttons
    /// on the web shelf, so this is the only place books get it.
    func bookMenu(_ book: ShelfBook, open: @escaping () -> Void) -> some View {
        contextMenu {
            Button(action: open) { Label("Open", image: Icon.bold("ArrowUpRight")) }
            ShareLink(item: book.pageURL) { Label("Share…", image: Icon.bold("Export")) }
            Button {
                UIPasteboard.general.url = book.pageURL
                ShelfAnalytics.linkCopied(book)
            } label: {
                Label("Copy Link", image: Icon.bold("Link"))
            }
        } preview: {
            Color.clear
                .frame(width: 240, height: 360)
                .overlay { CoverArt(book: book, width: 640) }
                .clipped()
        }
    }
}

/// The site's card press (`cardPressedScale`).
private struct PressedScale: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .scaleEffect(configuration.isPressed ? 0.975 : 1)
            .animation(.spring(response: 0.25, dampingFraction: 0.7), value: configuration.isPressed)
    }
}

/// One cover as the shelf shows it on a phone: the jacket, rounded, with the
/// site's status badges at its top corner. The title overlay is a hover
/// effect on the site, so a touch screen never shows it. Zoomed out, the
/// site drops every overlay (its XS card), and so does this.
private struct ShelfCover: View {
    let book: ShelfBook
    var size: ShelfSize = .M
    var zoomOut = false
    /// Its page is beside the shelf.
    var isOpen = false
    @Environment(\.colorScheme) private var colorScheme

    var body: some View {
        let shape = RoundedRectangle(cornerRadius: zoomOut ? 3 : size == .S ? 8 : 12, style: .continuous)
        Color.clear
            .aspectRatio(2 / 3, contentMode: .fit)
            .overlay {
                CoverArt(book: book, width: zoomOut ? 128 : size == .L ? 1080 : 640)
                if book.coverUrl == nil, !zoomOut { placeholder }
            }
            .clipShape(shape)
            .overlay {
                if colorScheme == .dark { shape.strokeBorder(.white.opacity(0.14), lineWidth: zoomOut ? 0.5 : 1) }
            }
            .overlay(alignment: .topLeading) {
                if !zoomOut { badges.padding(size == .S ? 6 : 10) }
            }
            .shadow(color: .black.opacity(zoomOut ? 0.08 : 0.12), radius: zoomOut ? 2 : 10, y: zoomOut ? 1 : 5)
            .overlay {
                if isOpen {
                    RoundedRectangle(cornerRadius: (zoomOut ? 3 : size == .S ? 8 : 12) + 5, style: .continuous)
                        .strokeBorder(BooksInk.foreground, lineWidth: 3)
                        .padding(-5)
                }
            }
            .contentShape(shape)
            .accessibilityElement(children: .ignore)
            .accessibilityLabel("\(book.title) by \(book.author)")
            .accessibilityAddTraits(isOpen ? [.isButton, .isSelected] : .isButton)
    }

    private var placeholder: some View {
        VStack(spacing: 4) {
            Text(book.title)
                .font(BooksInk.serif(.subheadline, bold: true))
                .foregroundStyle(BooksInk.foreground)
                .lineLimit(3)
            Text(book.author)
                .font(BooksInk.serif(.caption))
                .lineLimit(2)
            if let year = book.publicationYear {
                Text(String(year)).font(BooksInk.serif(.caption))
            }
        }
        .foregroundStyle(BooksInk.muted)
        .multilineTextAlignment(.center)
        .padding(16)
    }

    @ViewBuilder private var badges: some View {
        let items = badgeItems
        if !items.isEmpty {
            let palette = CoverColor.palette(book.coverColor)
            VStack(alignment: .leading, spacing: 4) {
                ForEach(items, id: \.text) { item in
                    BadgeView(symbol: item.symbol, text: item.text, palette: palette, textStyle: badgeStyle)
                }
            }
        }
    }

    /// The site grows badge text with the cover (10, 11, 12 px); on the type
    /// scale that's the two caption sizes, 11 and 12.
    private var badgeStyle: Font.TextStyle {
        size == .L ? .caption : .caption2
    }

    private var badgeItems: [(symbol: String, text: String)] {
        var items: [(String, String)] = []
        // The site's badge icons (`BookCard`).
        if book.isReading { items.append((Icon.bold("BookOpen"), "Reading")) }
        if book.isAbandoned {
            items.append((Icon.bold("BookmarkSimple"), book.abandonedPercent.map { "Abandoned \($0)%" } ?? "Abandoned"))
        }
        if book.readNumber > 1 {
            let n = book.readNumber
            items.append((Icon.bold("ArrowsClockwise"), n == 2 ? "2nd Read" : n == 3 ? "3rd Read" : "\(n)th Read"))
        }
        if !book.hasNotes { items.append((Icon.bold("FileText"), "No Notes")) }
        return items.map { (symbol: $0.0, text: $0.1) }
    }
}

/// A status badge in the cover's own tint (`BookCard.module.css` `.badge`).
private struct BadgeView: View {
    let symbol: String
    let text: String
    let palette: CoverColor.Palette
    var textStyle: Font.TextStyle = .caption2
    @ScaledMetric(relativeTo: .caption2) private var glyph: CGFloat = 11

    var body: some View {
        let wash = color(palette.wash)
        let ink = color(palette.foreground)
        HStack(spacing: 4) {
            Image(symbol)
                .resizable()
                .scaledToFit()
                .frame(width: glyph, height: glyph)
                .opacity(0.75)
            Text(text)
        }
        .font(BooksInk.serif(textStyle))
        .foregroundStyle(ink)
        .padding(.horizontal, 7)
        .padding(.vertical, 3)
        .background(wash.opacity(0.94), in: Capsule())
        .overlay(Capsule().strokeBorder(mix(palette.foreground, palette.wash, 0.14), lineWidth: 1))
    }

    private func color(_ c: CoverColor.RGB) -> Color {
        Color(red: c.r / 255, green: c.g / 255, blue: c.b / 255)
    }

    private func mix(_ a: CoverColor.RGB, _ b: CoverColor.RGB, _ amount: Double) -> Color {
        color(.init(r: a.r * amount + b.r * (1 - amount),
                    g: a.g * amount + b.g * (1 - amount),
                    b: a.b * amount + b.b * (1 - amount)))
    }
}

/// A notes match: a small cover, title over author and year, and the
/// passage with the search marked (`BookNoteMatches.tsx`).
private struct NoteMatchRow: View {
    let row: NoteRow

    var body: some View {
        HStack(alignment: .top, spacing: 16) {
            Color.clear
                .frame(width: 56, height: 84)
                .overlay { CoverArt(book: row.book, width: 256) }
                .clipShape(RoundedRectangle(cornerRadius: 3))
                .shadow(color: .black.opacity(0.1), radius: 1.5, y: 1)
                .padding(.top, 2)
            VStack(alignment: .leading, spacing: 2) {
                Text(row.book.title)
                    .font(BooksInk.serif(.body, bold: true))
                    .foregroundStyle(BooksInk.foreground)
                    .lineLimit(1)
                Text(byline)
                    .font(BooksInk.serif(.subheadline))
                    .foregroundStyle(BooksInk.muted)
                    .lineLimit(1)
                Text(excerpt)
                    .font(BooksInk.serif(.subheadline))
                    .foregroundStyle(BooksInk.muted)
                    .lineLimit(2)
                    .padding(.top, 4)
            }
            Spacer(minLength: 0)
        }
        .padding(8)
        .contentShape(Rectangle())
        .multilineTextAlignment(.leading)
    }

    private var byline: String {
        row.book.publicationYear.map { "\(row.book.author) · \($0)" } ?? row.book.author
    }

    private var excerpt: AttributedString {
        row.excerpt.reduce(into: AttributedString()) { text, segment in
            var part = AttributedString(segment.text)
            if segment.match { part.backgroundColor = BooksInk.mark }
            text += part
        }
    }
}
