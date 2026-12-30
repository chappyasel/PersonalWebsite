import Foundation
import Observation
import UIKit

/// A line from a book's notes (`books.getQuotes`, `src/lib/books/quotes.ts`).
struct BookQuote: Codable, Hashable {
    let bookId: String
    let title: String
    let author: String
    let coverUrl: String?
    let text: String

    var key: String { "\(bookId)|\(text)" }
}

/// The order quotes show in: every one before any repeats, and never two in a
/// row from one book when another book is left.
struct QuoteOrder: Codable, Equatable {
    private(set) var seen: Set<String> = []
    private(set) var lastBook: String?

    /// `failed` holds the books whose cover didn't load. When only their quotes
    /// are unseen, one already seen shows again and the unseen ones stay due.
    func next(
        from quotes: [BookQuote], without failed: Set<String> = [], using random: inout some RandomNumberGenerator
    ) -> BookQuote? {
        let ready = quotes.filter { !failed.contains($0.bookId) }
        let unseen = ready.filter { !seen.contains($0.key) }
        let left = unseen.isEmpty ? ready : unseen
        let others = left.filter { $0.bookId != lastBook }
        return (others.isEmpty ? left : others).randomElement(using: &random)
    }

    /// A quote is on show. After the last one, they all come round again.
    mutating func saw(_ quote: BookQuote, of quotes: [BookQuote]) {
        if quotes.allSatisfy({ seen.contains($0.key) }) { seen = [] }
        seen.insert(quote.key)
        lastBook = quote.bookId
    }
}

/// The quote on a standing iPhone Duo, and the one that follows it.
@MainActor
@Observable
final class TentQuotes {
    static let shared = TentQuotes()

    struct Shown: Equatable {
        let quote: BookQuote
        let cover: UIImage
    }

    private(set) var shown: Shown? {
        didSet { counted = false }
    }

    @ObservationIgnored private var quotes: [BookQuote] = []
    @ObservationIgnored private(set) var order = QuoteOrder()
    @ObservationIgnored private var counted = false
    @ObservationIgnored private var fetchedAt: Date?
    @ObservationIgnored private var turning: Task<Void, Never>?
    @ObservationIgnored private var finding: Task<Void, Never>?

    @ObservationIgnored private let file: URL
    @ObservationIgnored private let defaults: UserDefaults
    @ObservationIgnored private let stay: Duration
    @ObservationIgnored private let fetch: () async throws -> [BookQuote]
    @ObservationIgnored private let cover: (BookQuote) async -> UIImage?

    private static let orderKey = "tent-quote-order"
    private static let stale: TimeInterval = 24 * 60 * 60
    /// The cover's width in pixels, one the site already resizes to.
    static let coverPixels = 640

    /// How long one quote stays.
    nonisolated static var usualStay: Duration {
        #if DEBUG
        if let seconds = argument("ChappyTentSeconds").flatMap(Double.init) { return .seconds(seconds) }
        #endif
        return .seconds(4 * 60)
    }

    /// A test hands in its own list, covers and places to save.
    init(
        file: URL = TentQuotes.file, defaults: UserDefaults = .standard, stay: Duration = TentQuotes.usualStay,
        fetch: @escaping () async throws -> [BookQuote] = { try await BooksAPI.quotes() },
        cover: @escaping (BookQuote) async -> UIImage? = TentQuotes.savedCover
    ) {
        self.file = file
        self.defaults = defaults
        self.stay = stay
        self.fetch = fetch
        self.cover = cover
        #if DEBUG
        // A test hands in its own quotes, so the longest one can be checked.
        if let json = Self.argument("ChappyTentQuotes"),
           let given = try? JSONDecoder().decode([BookQuote].self, from: Data(json.utf8)) {
            quotes = given
            fetchedAt = .distantFuture
            return
        }
        #endif
        if let data = try? Data(contentsOf: file), let saved = try? JSONDecoder().decode([BookQuote].self, from: data) {
            quotes = saved
        }
        if let data = defaults.data(forKey: Self.orderKey),
           let saved = try? JSONDecoder().decode(QuoteOrder.self, from: data) {
            order = saved
        }
    }

    static func savedCover(_ quote: BookQuote) async -> UIImage? {
        guard let url = CoverImages.url(for: quote.coverUrl, width: coverPixels) else { return nil }
        return await CoverImages.image(url)
    }

    nonisolated static var file: URL {
        let directory = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
        try? FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        return directory.appending(path: "book-quotes.json")
    }

    /// Has the next cover ready and fetches the list once a day. Called when a
    /// hinge is found, so an ordinary iPhone never asks for it.
    func prepare() {
        Task {
            _ = await ready()
            await refresh()
        }
    }

    /// True when a new list came. `age` is how old the last one has to be.
    @discardableResult
    private func refresh(after age: TimeInterval = stale) async -> Bool {
        if let fetchedAt, Date().timeIntervalSince(fetchedAt) < age { return false }
        guard let fresh = try? await fetch().filter({ $0.coverUrl != nil }), !fresh.isEmpty else { return false }
        quotes = fresh
        fetchedAt = Date()
        if let data = try? JSONEncoder().encode(quotes) { try? data.write(to: file, options: .atomic) }
        return true
    }

    /// Finds a first quote, and says whether there is one to show.
    func ready() async -> Bool {
        if shown == nil { await turn() }
        return shown != nil
    }

    /// The quote goes on show, and moves on every few minutes until `stop`.
    func start() {
        guard turning == nil else { return }
        turning = Task { [weak self, stay] in
            while !Task.isCancelled {
                try? await Task.sleep(for: stay)
                guard !Task.isCancelled else { return }
                await self?.refresh()
                guard !Task.isCancelled else { return }
                await self?.turn()
            }
        }
        saw()
    }

    func stop() {
        turning?.cancel()
        turning = nil
    }

    /// The quote is off the screen, so the next stand gets a new one.
    func moveOn() async {
        guard turning == nil else { return }
        await turn()
    }

    /// Only a quote on a standing phone counts as seen. One found ahead of time,
    /// or as the phone was picked up, is still due. It counts once, however often
    /// the app leaves and comes back.
    private func saw() {
        guard let shown, !counted else { return }
        counted = true
        order.saw(shown.quote, of: quotes)
        if let data = try? JSONEncoder().encode(order) { defaults.set(data, forKey: Self.orderKey) }
    }

    /// One search at a time. A caller that arrives during one waits for its
    /// quote, since two would each pick from the same order. The saved list
    /// comes first, so a slow connection doesn't hold up a quote it has. When
    /// none of its covers load, a new list is worth asking for at any age.
    private func turn() async {
        if let finding { return await finding.value }
        let search = Task {
            if await !find(), await refresh(after: 0) { await find() }
            finding = nil
        }
        finding = search
        await search.value
    }

    /// The next quote whose cover arrives. Offline that is one whose cover was
    /// saved, and with none of those the quote on show stays.
    @discardableResult
    private func find() async -> Bool {
        var random = SystemRandomNumberGenerator()
        // `failed` is about this list's covers, and a new list can arrive meanwhile.
        let quotes = quotes
        var failed: Set<String> = []
        while true {
            guard let quote = order.next(from: quotes, without: failed, using: &random) else { return false }
            if let cover = await cover(quote) {
                shown = Shown(quote: quote, cover: cover)
                if turning != nil { saw() }
                return true
            }
            // Its book's other quotes have the same cover.
            failed.insert(quote.bookId)
        }
    }

    #if DEBUG
    /// From the process, since `UserDefaults` drops an argument that starts
    /// like a list.
    nonisolated static func argument(_ name: String) -> String? {
        let arguments = ProcessInfo.processInfo.arguments
        guard let at = arguments.firstIndex(of: "-\(name)"), at + 1 < arguments.count else { return nil }
        return arguments[at + 1]
    }
    #endif
}
