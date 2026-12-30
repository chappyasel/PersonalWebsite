import Foundation
import Testing
import UIKit
@testable import Chappy

struct TentQuotesTests {
    private final class Here {}

    /// The site's own list (`src/lib/books/quotes.test.ts` writes it).
    private func quotes() throws -> [BookQuote] {
        let url = try #require(Bundle(for: Here.self).url(forResource: "quotes", withExtension: "json"))
        return try JSONDecoder().decode([BookQuote].self, from: Data(contentsOf: url))
    }

    @Test func theSitesQuotesDecode() throws {
        let quotes = try quotes()
        #expect(!quotes.isEmpty)
        #expect(Set(quotes.map(\.key)).count == quotes.count)
    }

    @Test func everyQuoteShowsBeforeAnyRepeats() throws {
        let quotes = try quotes()
        var order = QuoteOrder()
        var random = SystemRandomNumberGenerator()
        var keys: [String] = []
        for _ in quotes { keys.append(try #require(order.next(from: quotes, using: &random)).key) }
        #expect(Set(keys).count == quotes.count)
        #expect(order.next(from: quotes, using: &random) != nil)
    }

    @Test func aBookDoesntFollowItselfWhileAnotherIsLeft() {
        let quotes = ["a", "a", "a", "b", "b"].enumerated().map {
            BookQuote(bookId: $1, title: $1, author: "", coverUrl: nil, text: "\($0)")
        }
        for _ in 0..<50 {
            var order = QuoteOrder()
            var random = SystemRandomNumberGenerator()
            let first = order.next(from: quotes, using: &random)
            let second = order.next(from: quotes, using: &random)
            #expect(first?.bookId != second?.bookId)
        }
    }

    @Test func noQuotesShowsNothing() {
        var order = QuoteOrder()
        var random = SystemRandomNumberGenerator()
        #expect(order.next(from: [], using: &random) == nil)
    }

    private func quote(_ book: String, _ text: String) -> BookQuote {
        BookQuote(bookId: book, title: book, author: "", coverUrl: "https://example.com/\(book).jpg", text: text)
    }

    /// Offline, a saved cover's quote shows again and the rest stay due.
    @Test func aCoverThatFailsKeepsWhatWasSeen() {
        let quotes = [quote("a", "1"), quote("a", "2"), quote("b", "3")]
        var order = QuoteOrder()
        var random = SystemRandomNumberGenerator()
        while order.seen.count < 2 { _ = order.next(from: quotes, without: ["b"], using: &random) }
        let seen = order.seen
        #expect(order.next(from: quotes, without: ["b"], using: &random)?.bookId == "a")
        #expect(order.seen == seen)
        #expect(order.next(from: quotes, using: &random)?.bookId == "b")
        #expect(order.next(from: quotes, without: ["a", "b"], using: &random) == nil)
    }

    @MainActor
    private func list(
        fetch: @escaping () async throws -> [BookQuote], cover: @escaping (BookQuote) async -> UIImage?
    ) throws -> TentQuotes {
        let name = "tent-quotes-\(UUID().uuidString)"
        return TentQuotes(
            file: FileManager.default.temporaryDirectory.appending(path: name),
            defaults: try #require(UserDefaults(suiteName: name)), fetch: fetch, cover: cover
        )
    }

    /// The first try fails, and one after the connection is back finds a quote.
    @MainActor
    @Test func aFailedFetchIsTriedAgain() async throws {
        var online = false
        let quotes = try list {
            guard online else { throw URLError(.notConnectedToInternet) }
            return [self.quote("a", "1")]
        } cover: { _ in UIImage() }
        #expect(await !quotes.ready())
        #expect(quotes.shown == nil)
        online = true
        #expect(await quotes.ready())
        #expect(quotes.shown?.quote.bookId == "a")
    }

    /// Standing the phone up while the first cover still loads.
    @MainActor
    @Test func twoCallersShareOneSearch() async throws {
        var covers = 0
        let quotes = try list { [self.quote("a", "1"), self.quote("b", "2"), self.quote("c", "3")] } cover: { _ in
            covers += 1
            try? await Task.sleep(for: .milliseconds(200))
            return UIImage()
        }
        quotes.prepare()
        async let first = quotes.ready()
        async let second = quotes.ready()
        let found = await [first, second]
        #expect(found == [true, true])
        #expect(covers == 1)
        #expect(quotes.order.seen == [try #require(quotes.shown).quote.key])
    }
}
