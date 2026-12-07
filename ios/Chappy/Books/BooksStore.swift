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

    /// Title and author matches, in sections.
    private(set) var sections: [ShelfSection] = []
    /// Books whose notes mention the search and that the covers don't show.
    private(set) var noteRows: [NoteRow] = []
    private(set) var tags: [String] = []

    /// The notes search answer for `noteAnswerQuery`, kept while the next
    /// query loads so the rows dim instead of vanishing.
    private var noteMatches: [NoteMatch]?
    private var noteAnswerQuery: String?
    private var noteCache: [String: [NoteMatch]] = [:]
    private(set) var noteSearchFailed = false

    private var shelf: [ShelfBook] = []

    private init() {
        if let data = try? Data(contentsOf: Self.cacheFile),
           let cached = try? JSONDecoder().decode([ShelfBook].self, from: data) {
            books = cached
        }
        rebuild()
    }

    // MARK: Loading

    private static var cacheFile: URL {
        FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0]
            .appending(path: "books-shelf.json")
    }

    func refresh() async {
        guard !isLoading else { return }
        isLoading = true
        defer { isLoading = false }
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
        } catch {
            loadFailed = true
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
    var noteQuery: String? { ShelfLayout.noteQuery(query) }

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

    func book(id: String) -> ShelfBook? { books.first { $0.id == id } }

    private func rebuild() {
        shelf = ShelfLayout.shelf(books, filters: filters)
        let shown = shelf.filter { ShelfLayout.matches($0, query: query) }
        let sorted = ShelfLayout.sorted(shown, by: sortField, ascending: ascending)
        sections = ShelfLayout.sections(sorted, by: sortField, ascending: ascending)
        tags = ShelfLayout.tags(in: books)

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
