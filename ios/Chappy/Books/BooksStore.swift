import Foundation
import Observation

/// The Books tab's data: every book from `books.getAll`, saved in Caches so
/// the shelf draws at once and offline, and the search, sort and filters
/// that lay it out. Derived sections are rebuilt when an input changes, not
/// on every draw: the color sort walks a path through each color family.
@MainActor
@Observable
final class BooksStore {
    static let shared = BooksStore()

    private(set) var books: [ShelfBook] = []
    private(set) var isLoading = false
    private(set) var loadFailed = false
    private var fetchedAt: Date?

    var query = "" { didSet { if query != oldValue { rebuild() } } }
    var sortField: ShelfSortField = .finished { didSet { if sortField != oldValue { rebuild() } } }
    var ascending = false { didSet { if ascending != oldValue { rebuild() } } }
    var filters = ShelfFilters() { didSet { if filters != oldValue { rebuild() } } }
    /// Cover size, kept per device (the site keeps it in `?size=`).
    var size: ShelfSize = ShelfSize(rawValue: UserDefaults.standard.string(forKey: BooksStore.sizeKey) ?? "") ?? .default {
        didSet { UserDefaults.standard.set(size.rawValue, forKey: Self.sizeKey) }
    }
    /// The full view: every book at once, whatever the filters and search
    /// say, abandoned ones aside (the site's `ZoomOutButton`).
    var zoomOut = false { didSet { if zoomOut != oldValue { rebuild() } } }
    /// One seamless grid while zoomed out (`SectionHeadersToggle`). It
    /// survives leaving and re-entering the full view.
    var hideHeaders = false { didSet { if hideHeaders != oldValue { rebuild() } } }
    var tagSortMode = TagSortMode.default

    /// Title and author matches, in sections.
    private(set) var sections: [ShelfSection] = []
    /// Books whose notes mention the search and that the covers don't show.
    private(set) var noteRows: [NoteRow] = []
    /// The server's tags and counts for the filter list, or the shelf's own
    /// count of them until it answers.
    private(set) var tagStats = ShelfTagStats(tags: [], counts: [:])
    private var serverTagStats: ShelfTagStats?

    /// The notes search answer for `noteAnswerQuery`, kept while the next
    /// query loads so the rows dim instead of vanishing.
    private var noteMatches: [NoteMatch]?
    private var noteAnswerQuery: String?
    private var noteCache: [String: [NoteMatch]] = [:]
    private(set) var noteSearchFailed = false

    private var shelf: [ShelfBook] = []

    private init() {
        // Builds before offline reading kept the shelf in Caches.
        let legacy = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0]
            .appending(path: "books-shelf.json")
        if !FileManager.default.fileExists(atPath: Self.cacheFile.path),
           FileManager.default.fileExists(atPath: legacy.path) {
            try? FileManager.default.moveItem(at: legacy, to: Self.cacheFile)
        }
        // A fresh install has no saved shelf yet, so it starts on the one the
        // app shipped with (`pnpm ios:books-shelf`) and refreshes on open.
        let saved = (try? Data(contentsOf: Self.cacheFile))
            ?? Bundle.main.url(forResource: "BundledShelf", withExtension: "json").flatMap { try? Data(contentsOf: $0) }
        if let saved, let cached = try? JSONDecoder().decode([ShelfBook].self, from: saved) {
            books = cached
        }
        if let data = try? Data(contentsOf: Self.tagsFile),
           let cached = try? JSONDecoder().decode(ShelfTagStats.self, from: data) {
            serverTagStats = cached
        }
        rebuild()
    }

    private static let sizeKey = "books-shelf-size"

    // MARK: Loading

    /// In Application Support beside the saved notes (`OfflineBooks`): iOS
    /// may clear Caches, and the shelf is the way to the notes offline.
    private static var cacheFile: URL {
        let directory = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
        try? FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        return directory.appending(path: "books-shelf.json")
    }

    private static var tagsFile: URL {
        FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0]
            .appending(path: "books-tags.json")
    }

    func refresh() async {
        guard !isLoading else { return }
        isLoading = true
        defer { isLoading = false }
        async let tags = try? BooksAPI.tagStats()
        do {
            let fresh = try await BooksAPI.shelf()
            loadFailed = false
            fetchedAt = Date()
            if fresh != books {
                books = fresh
                rebuild()
            }
            if let data = try? JSONEncoder().encode(fresh) {
                try? data.write(to: Self.cacheFile, options: .atomic)
            }
            Task { await OfflineBooks.shared.sync(fresh) }
        } catch {
            loadFailed = true
        }
        if let fresh = await tags, fresh != serverTagStats {
            serverTagStats = fresh
            rebuild()
            if let data = try? JSONEncoder().encode(fresh) {
                try? data.write(to: Self.tagsFile, options: .atomic)
            }
        }
    }

    /// Fetches again when the last answer is over five minutes old, the
    /// site's own shelf staleness.
    func refreshIfStale() async {
        if let fetchedAt, Date().timeIntervalSince(fetchedAt) < 300 { return }
        await refresh()
    }

    // MARK: Notes search

    /// What the notes search sends for the current text, or nil when the box
    /// holds too little.
    var noteQuery: String? { zoomOut ? nil : ShelfLayout.noteQuery(query) }

    /// The server hasn't answered for the current text yet.
    var isSearchingNotes: Bool {
        noteQuery != nil && !noteSearchFailed && noteAnswerQuery != noteQuery
    }

    /// Debounced by the caller's task: a new keystroke cancels the sleep.
    func searchNotes(_ text: String?) async {
        noteSearchFailed = false
        guard let text else {
            noteMatches = nil
            noteAnswerQuery = nil
            rebuild()
            return
        }
        if let cached = noteCache[text] {
            noteMatches = cached
            noteAnswerQuery = text
            rebuild()
            return
        }
        try? await Task.sleep(for: .milliseconds(300))
        guard !Task.isCancelled else { return }
        do {
            let matches = try await BooksAPI.searchNotes(text)
            guard !Task.isCancelled else { return }
            noteCache[text] = matches
            noteMatches = matches
            noteAnswerQuery = text
        } catch {
            guard !Task.isCancelled else { return }
            noteSearchFailed = true
        }
        rebuild()
    }

    /// The notes heading shows while a search is under way, has rows, or failed.
    var showsNoteMatches: Bool {
        noteQuery != nil && (isSearchingNotes || !noteRows.isEmpty || noteSearchFailed)
    }

    // MARK: Layout

    func clearFilters() {
        filters = ShelfFilters()
        query = ""
    }

    func pickSort(_ field: ShelfSortField) {
        sortField = field
        ascending = field.defaultAscending
    }

    /// The filter list's tags in the picked order, each with its count label.
    var filterTags: [(tag: String, count: String?)] {
        ShelfLayout.filterTags(tagStats.tags, mode: tagSortMode, counts: tagStats.counts)
            .map { ($0, ShelfLayout.tagCountLabel(tagStats.counts[$0] ?? 0)) }
    }

    /// The shelf's address parameters as the site would write them.
    var params: ShelfParams {
        ShelfParams(filters: filters, query: query, sortField: sortField, ascending: ascending, size: size)
    }

    /// A link that opens this shelf, on the web or in the app.
    var shareURL: URL { ShelfURL.url(params) }

    /// Shows the shelf a link describes: every parameter it carries, the
    /// rest back to the site's defaults. The size stays when the link has none.
    func apply(_ params: ShelfParams, hasSize: Bool) {
        filters = params.filters
        query = params.q
        let sort = params.resolvedSort
        sortField = sort.field
        ascending = sort.ascending
        if hasSize { size = ShelfSize(rawValue: params.size) ?? .default }
        zoomOut = false
    }

    func book(id: String) -> ShelfBook? { books.first { $0.id == id } }

    private func rebuild() {
        let now = Date()
        shelf = ShelfLayout.shelf(books, filters: filters, zoomOut: zoomOut)
        let shown = ShelfLayout.search(shelf, query: query, zoomOut: zoomOut)
        let sorted = ShelfLayout.sorted(shown, by: sortField, ascending: ascending, now: now)
        if zoomOut && hideHeaders {
            sections = sorted.isEmpty ? [] : [ShelfSection(id: "all", books: sorted)]
        } else {
            sections = ShelfLayout.sections(sorted, by: sortField, ascending: ascending, now: now)
        }
        tagStats = serverTagStats ?? ShelfTagStats.counted(books)

        // A book the covers already show isn't repeated as a row, and the
        // filters narrow the notes matches too.
        if noteQuery != nil, let noteMatches {
            let shownIDs = Set(shown.map(\.id))
            let onShelf = Dictionary(shelf.map { ($0.id, $0) }, uniquingKeysWith: { first, _ in first })
            noteRows = noteMatches.compactMap { match in
                guard let book = onShelf[match.bookId], !shownIDs.contains(book.id) else { return nil }
                return NoteRow(book: book, excerpt: match.excerpt, anchor: match.anchor)
            }
        } else {
            noteRows = []
        }
    }
}
