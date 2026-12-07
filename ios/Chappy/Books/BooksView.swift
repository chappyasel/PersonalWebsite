import SwiftUI
import UIKit

/// The Books tab: the shelf of covers from books.chappyasel.com, searched,
/// sorted and filtered natively, with each book's page live on the stack.
struct BooksView: View {
    @State private var navigation = BooksNavigation.shared

    init() {
        // Large titles in the books site's serif. Only the Books tab uses a
        // large title, so the app-wide proxy changes nothing else.
        let font = UIFont(name: "Georgia-Bold", size: 34) ?? .boldSystemFont(ofSize: 34)
        UINavigationBar.appearance().largeTitleTextAttributes = [
            .font: UIFontMetrics(forTextStyle: .largeTitle).scaledFont(for: font),
            .foregroundColor: UIColor(BooksInk.foreground),
        ]
    }

    var body: some View {
        NavigationStack(path: $navigation.path) {
            ShelfView()
                .navigationDestination(for: BooksPage.self) { BookPageView(page: $0) }
        }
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

    static func serif(_ size: CGFloat, bold: Bool = false, relativeTo style: Font.TextStyle) -> Font {
        .custom(bold ? "Georgia-Bold" : "Georgia", size: size, relativeTo: style)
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
}

private struct ShelfView: View {
    @State private var store = BooksStore.shared
    @State private var navigation = BooksNavigation.shared
    @State private var taps = 0
    @State private var noteAttempt = 0
    @Environment(\.scenePhase) private var scenePhase
    private static let top = "shelf-top"

    var body: some View {
        ScrollViewReader { proxy in
            ScrollView {
                content
                    .padding(.horizontal)
                    .padding(.top, 8)
                    .id(Self.top)
            }
            .onChange(of: navigation.scrollToTopRequests) {
                withAnimation { proxy.scrollTo(Self.top, anchor: .top) }
            }
        }
        .background(BooksInk.background.ignoresSafeArea())
        .navigationTitle("Books")
        .navigationBarTitleDisplayMode(.large)
        .searchable(
            text: $store.query,
            placement: .navigationBarDrawer(displayMode: .automatic),
            prompt: "Search titles, authors, and notes"
        )
        .toolbar {
            ToolbarItemGroup(placement: .topBarTrailing) {
                filtersMenu
                sortMenu
            }
        }
        .refreshable { await store.refresh() }
        .task {
            BookPageBrowser.prepareSpare()
            await store.refreshIfStale()
        }
        .task(id: NoteSearchKey(query: store.noteQuery, attempt: noteAttempt)) {
            await store.searchNotes(store.noteQuery)
        }
        .onChange(of: scenePhase) { _, phase in
            if phase == .active { Task { await store.refreshIfStale() } }
        }
        .sensoryFeedback(.impact(weight: .light), trigger: taps)
        .sensoryFeedback(.selection, trigger: MenuChoice(field: store.sortField, ascending: store.ascending, filters: store.filters))
    }

    @ViewBuilder private var content: some View {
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
            LazyVStack(alignment: .leading, spacing: 32) {
                ForEach(store.sections) { section in
                    VStack(alignment: .leading, spacing: 16) {
                        SectionHeading(text: section.id)
                        LazyVGrid(columns: [GridItem(.adaptive(minimum: 150), spacing: 16)], spacing: 16) {
                            ForEach(section.books) { book in
                                Button {
                                    taps += 1
                                    navigation.push(book.pageURL)
                                } label: {
                                    ShelfCover(book: book)
                                }
                                .buttonStyle(PressedScale())
                                .bookMenu(book) { navigation.push(book.pageURL) }
                            }
                        }
                    }
                }
                if store.showsNoteMatches {
                    noteMatches
                }
            }
            .padding(.bottom, 32)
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
                .font(BooksInk.serif(14, relativeTo: .subheadline))
                .foregroundStyle(BooksInk.muted)
            } else if store.noteRows.isEmpty {
                Text("Searching notes")
                    .font(BooksInk.serif(14, relativeTo: .subheadline))
                    .foregroundStyle(BooksInk.muted)
            } else {
                LazyVStack(alignment: .leading, spacing: 0) {
                    ForEach(store.noteRows) { row in
                        Button {
                            taps += 1
                            navigation.push(noteURL(row))
                        } label: {
                            NoteMatchRow(row: row)
                        }
                        .buttonStyle(PressedScale())
                        .bookMenu(row.book) { navigation.push(noteURL(row)) }
                    }
                }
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

    private var sortMenu: some View {
        Menu {
            Picker("Sort By", selection: Binding(get: { store.sortField }, set: { store.pickSort($0) })) {
                ForEach(ShelfSortField.allCases) { field in
                    Label(field.label, systemImage: field.symbol).tag(field)
                }
            }
            .pickerStyle(.inline)
            Picker("Order", selection: $store.ascending) {
                Label("Ascending", systemImage: "arrow.up").tag(true)
                Label("Descending", systemImage: "arrow.down").tag(false)
            }
            .pickerStyle(.inline)
        } label: {
            Label("Sort", systemImage: "arrow.up.arrow.down")
        }
    }

    private var filtersMenu: some View {
        Menu {
            Menu {
                ForEach(store.tags, id: \.self) { tag in
                    Toggle(tag, isOn: Binding(
                        get: { store.filters.tags.contains(tag) },
                        set: { on in
                            if on { store.filters.tags.insert(tag) } else { store.filters.tags.remove(tag) }
                        }
                    ))
                    .menuActionDismissBehavior(.disabled)
                }
            } label: {
                Label("Tags", systemImage: "tag")
            }
            Toggle(isOn: $store.filters.hasNotes) { Label("Has Notes", systemImage: "note.text") }
            Toggle(isOn: $store.filters.hasSummary) { Label("Is Summarized", systemImage: "text.alignleft") }
            Toggle(isOn: $store.filters.rereads) { Label("Re-reads", systemImage: "arrow.triangle.2.circlepath") }
            Toggle(isOn: $store.filters.showAbandoned) { Label("Show Abandoned", systemImage: "bookmark") }
            Picker(selection: $store.filters.minRating) {
                Text("Any").tag(Int?.none)
                ForEach(1...5, id: \.self) { stars in
                    Text(stars == 1 ? "1 Star" : "\(stars) Stars").tag(Int?.some(stars))
                }
            } label: {
                Label("Min Rating", systemImage: "star")
            }
            .pickerStyle(.menu)
            if store.filters.isActive {
                Section {
                    Button("Clear", systemImage: "xmark") { store.filters = ShelfFilters() }
                }
            }
        } label: {
            Label(
                "Filters",
                systemImage: store.filters.isActive
                    ? "line.3.horizontal.decrease.circle.fill"
                    : "line.3.horizontal.decrease.circle"
            )
        }
    }
}

private struct SectionHeading: View {
    let text: String

    var body: some View {
        Text(text)
            .font(BooksInk.serif(24, bold: true, relativeTo: .title2))
            .foregroundStyle(BooksInk.foreground)
            .accessibilityAddTraits(.isHeader)
    }
}

private extension View {
    /// A long press on a book: Open, Share and Copy Link over its cover, the
    /// menu a long press on a link gives in the web tabs. Covers are buttons
    /// on the web shelf, so this is the only place books get it.
    func bookMenu(_ book: ShelfBook, open: @escaping () -> Void) -> some View {
        contextMenu {
            Button("Open", systemImage: "arrow.up.forward.app", action: open)
            ShareLink("Share…", item: book.pageURL)
            Button("Copy Link", systemImage: "link") { UIPasteboard.general.url = book.pageURL }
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
/// effect on the site, so a touch screen never shows it.
private struct ShelfCover: View {
    let book: ShelfBook
    @Environment(\.colorScheme) private var colorScheme

    var body: some View {
        let shape = RoundedRectangle(cornerRadius: 12, style: .continuous)
        Color.clear
            .aspectRatio(2 / 3, contentMode: .fit)
            .overlay {
                CoverArt(book: book, width: 640)
                if book.coverUrl == nil { placeholder }
            }
            .clipShape(shape)
            .overlay {
                if colorScheme == .dark { shape.strokeBorder(.white.opacity(0.14), lineWidth: 1) }
            }
            .overlay(alignment: .topLeading) { badges.padding(10) }
            .shadow(color: .black.opacity(0.12), radius: 10, y: 5)
            .contentShape(shape)
            .accessibilityElement(children: .ignore)
            .accessibilityLabel("\(book.title) by \(book.author)")
            .accessibilityAddTraits(.isButton)
    }

    private var placeholder: some View {
        VStack(spacing: 4) {
            Text(book.title)
                .font(BooksInk.serif(14, bold: true, relativeTo: .subheadline))
                .foregroundStyle(BooksInk.foreground)
                .lineLimit(3)
            Text(book.author)
                .font(BooksInk.serif(12, relativeTo: .caption))
                .lineLimit(2)
            if let year = book.publicationYear {
                Text(String(year)).font(BooksInk.serif(12, relativeTo: .caption))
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
                    BadgeView(symbol: item.symbol, text: item.text, palette: palette)
                }
            }
        }
    }

    private var badgeItems: [(symbol: String, text: String)] {
        var items: [(String, String)] = []
        if book.isReading { items.append(("book", "Reading")) }
        if book.isAbandoned {
            items.append(("bookmark", book.abandonedPercent.map { "Abandoned \($0)%" } ?? "Abandoned"))
        }
        if book.readNumber > 1 {
            let n = book.readNumber
            items.append(("arrow.triangle.2.circlepath", n == 2 ? "2nd Read" : n == 3 ? "3rd Read" : "\(n)th Read"))
        }
        if !book.hasNotes { items.append(("doc.text", "No Notes")) }
        return items.map { (symbol: $0.0, text: $0.1) }
    }
}

/// A status badge in the cover's own tint (`BookCard.module.css` `.badge`).
private struct BadgeView: View {
    let symbol: String
    let text: String
    let palette: CoverColor.Palette

    var body: some View {
        let wash = color(palette.wash)
        let ink = color(palette.foreground)
        HStack(spacing: 4) {
            Image(systemName: symbol)
                .imageScale(.small)
                .opacity(0.75)
            Text(text)
        }
        .font(BooksInk.serif(11, relativeTo: .caption2))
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
                    .font(BooksInk.serif(16, bold: true, relativeTo: .body))
                    .foregroundStyle(BooksInk.foreground)
                    .lineLimit(1)
                Text(byline)
                    .font(BooksInk.serif(14, relativeTo: .subheadline))
                    .foregroundStyle(BooksInk.muted)
                    .lineLimit(1)
                Text(excerpt)
                    .font(BooksInk.serif(14, relativeTo: .subheadline))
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
