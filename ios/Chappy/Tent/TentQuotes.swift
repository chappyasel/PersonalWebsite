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

    mutating func next(from quotes: [BookQuote], using random: inout some RandomNumberGenerator) -> BookQuote? {
        guard !quotes.isEmpty else { return nil }
        var left = quotes.filter { !seen.contains($0.key) }
        if left.isEmpty {
            seen = []
            left = quotes
        }
        let others = left.filter { $0.bookId != lastBook }
        guard let pick = (others.isEmpty ? left : others).randomElement(using: &random) else { return nil }
        seen.insert(pick.key)
        lastBook = pick.bookId
        return pick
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

    private(set) var shown: Shown?

    @ObservationIgnored private var quotes: [BookQuote] = []
    @ObservationIgnored private var order = QuoteOrder()
    @ObservationIgnored private var fetchedAt: Date?
    @ObservationIgnored private var turning: Task<Void, Never>?

    private static let orderKey = "tent-quote-order"
    private static let stale: TimeInterval = 24 * 60 * 60
    /// The cover's width in pixels, one the site already resizes to.
    static let coverPixels = 640

    /// How long one quote stays.
    private static var stay: Duration {
        #if DEBUG
        if let seconds = argument("ChappyTentSeconds").flatMap(Double.init) { return .seconds(seconds) }
        #endif
        return .seconds(4 * 60)
    }

    private init() {
        #if DEBUG
        // A test hands in its own quotes, so the longest one can be checked.
        if let json = Self.argument("ChappyTentQuotes"),
           let given = try? JSONDecoder().decode([BookQuote].self, from: Data(json.utf8)) {
            quotes = given
            fetchedAt = .distantFuture
            return
        }
        #endif
        if let data = try? Data(contentsOf: Self.file), let saved = try? JSONDecoder().decode([BookQuote].self, from: data) {
            quotes = saved
        }
        if let data = UserDefaults.standard.data(forKey: Self.orderKey),
           let saved = try? JSONDecoder().decode(QuoteOrder.self, from: data) {
            order = saved
        }
    }

    private static var file: URL {
        let directory = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
        try? FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        return directory.appending(path: "book-quotes.json")
    }

    /// Fetches the list once a day and has the next cover ready. Called when a
    /// hinge is found, so an ordinary iPhone never asks for it.
    func prepare() {
        Task {
            await refresh()
            if shown == nil { await turn() }
        }
    }

    private func refresh() async {
        if let fetchedAt, Date().timeIntervalSince(fetchedAt) < Self.stale { return }
        guard let fresh = try? await BooksAPI.quotes(), !fresh.isEmpty else { return }
        quotes = fresh.filter { $0.coverUrl != nil }
        fetchedAt = Date()
        if let data = try? JSONEncoder().encode(quotes) { try? data.write(to: Self.file, options: .atomic) }
    }

    /// Moves on every few minutes until `stop`.
    func start() {
        guard turning == nil else { return }
        turning = Task { [weak self] in
            await self?.refresh()
            if self?.shown == nil { await self?.turn() }
            while !Task.isCancelled {
                try? await Task.sleep(for: Self.stay)
                guard !Task.isCancelled else { return }
                await self?.turn()
            }
        }
    }

    func stop() {
        turning?.cancel()
        turning = nil
    }

    /// The next quote whose cover arrives. Offline that is one whose cover was
    /// saved, and with none of those the quote on show stays.
    private func turn() async {
        var random = SystemRandomNumberGenerator()
        var left = quotes
        while !left.isEmpty {
            var ahead = order
            guard let quote = ahead.next(from: left, using: &random) else { return }
            if let url = CoverImages.url(for: quote.coverUrl, width: Self.coverPixels),
               let cover = await CoverImages.image(url) {
                guard !Task.isCancelled else { return }
                shown = Shown(quote: quote, cover: cover)
                order = ahead
                if let data = try? JSONEncoder().encode(order) { UserDefaults.standard.set(data, forKey: Self.orderKey) }
                return
            }
            // Its book's other quotes have the same cover.
            left.removeAll { $0.bookId == quote.bookId }
        }
    }

    #if DEBUG
    /// From the process, since `UserDefaults` drops an argument that starts
    /// like a list.
    static func argument(_ name: String) -> String? {
        let arguments = ProcessInfo.processInfo.arguments
        guard let at = arguments.firstIndex(of: "-\(name)"), at + 1 < arguments.count else { return nil }
        return arguments[at + 1]
    }
    #endif
}
