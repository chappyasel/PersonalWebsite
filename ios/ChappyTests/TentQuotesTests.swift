import Foundation
import Testing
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
}
