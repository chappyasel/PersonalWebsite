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

    /// Picks the next quote and counts it as seen.
    private func show(
        _ order: inout QuoteOrder, from quotes: [BookQuote], without failed: Set<String> = []
    ) -> BookQuote? {
        var random = SystemRandomNumberGenerator()
        guard let quote = order.next(from: quotes, without: failed, using: &random) else { return nil }
        order.saw(quote, of: quotes)
        return quote
    }

    @Test func everyQuoteShowsBeforeAnyRepeats() throws {
        let quotes = try quotes()
        var order = QuoteOrder()
        var keys: [String] = []
        for _ in quotes { keys.append(try #require(show(&order, from: quotes)).key) }
        #expect(Set(keys).count == quotes.count)
        #expect(show(&order, from: quotes) != nil)
        #expect(order.seen.count == 1)
    }

    @Test func aBookDoesntFollowItselfWhileAnotherIsLeft() {
        let quotes = ["a", "a", "a", "b", "b"].enumerated().map { quote($1, "\($0)") }
        for _ in 0..<50 {
            var order = QuoteOrder()
            let first = show(&order, from: quotes)
            #expect(first?.bookId != show(&order, from: quotes)?.bookId)
        }
    }

    @Test func noQuotesShowsNothing() {
        var order = QuoteOrder()
        #expect(show(&order, from: []) == nil)
    }

    private func quote(_ book: String, _ text: String, cover: String? = "https://example.com/cover.jpg") -> BookQuote {
        BookQuote(bookId: book, title: book, author: "", coverUrl: cover, text: text)
    }

    /// Offline, a saved cover's quote shows again and the rest stay due.
    @Test func aCoverThatFailsKeepsWhatWasSeen() {
        let quotes = [quote("a", "1"), quote("a", "2"), quote("b", "3")]
        var order = QuoteOrder()
        while order.seen.count < 2 { _ = show(&order, from: quotes, without: ["b"]) }
        let seen = order.seen
        #expect(show(&order, from: quotes, without: ["b"])?.bookId == "a")
        #expect(order.seen == seen)
        #expect(show(&order, from: quotes)?.bookId == "b")
        #expect(show(&order, from: quotes, without: ["a", "b"]) == nil)
    }

    /// Where one test's list and order are saved.
    private struct Saved {
        let name = "tent-quotes-\(UUID().uuidString)"
        var file: URL { FileManager.default.temporaryDirectory.appending(path: name) }
        var defaults: UserDefaults { UserDefaults(suiteName: name)! }

        func write(_ quotes: [BookQuote]) throws { try JSONEncoder().encode(quotes).write(to: file) }
        func read() throws -> [BookQuote] { try JSONDecoder().decode([BookQuote].self, from: Data(contentsOf: file)) }
    }

    @MainActor
    private func list(
        _ saved: Saved = Saved(), stay: Duration = .seconds(600),
        fetch: @escaping () async throws -> [BookQuote],
        cover: @escaping (BookQuote) async -> UIImage? = { _ in UIImage() }
    ) -> TentQuotes {
        TentQuotes(file: saved.file, defaults: saved.defaults, stay: stay, fetch: fetch, cover: cover)
    }

    /// The first try fails, and one after the connection is back finds a quote.
    @MainActor
    @Test func aFailedFetchIsTriedAgain() async {
        var online = false
        let quotes = list(fetch: {
            guard online else { throw URLError(.notConnectedToInternet) }
            return [self.quote("a", "1")]
        })
        #expect(await !quotes.ready())
        #expect(quotes.shown == nil)
        online = true
        #expect(await quotes.ready())
        #expect(quotes.shown?.quote.bookId == "a")
    }

    /// The saved list's covers have moved since.
    @MainActor
    @Test func aSavedListWithNoCoversIsFetchedAgain() async throws {
        let saved = Saved()
        try saved.write([quote("a", "1", cover: "https://example.com/old.jpg")])
        var online = false
        let quotes = list(saved, fetch: {
            guard online else { throw URLError(.notConnectedToInternet) }
            return [self.quote("a", "1", cover: "https://example.com/new.jpg")]
        }, cover: { $0.coverUrl == "https://example.com/new.jpg" ? UIImage() : nil })
        #expect(await !quotes.ready())
        online = true
        #expect(await quotes.ready())
        #expect(quotes.shown?.quote.coverUrl == "https://example.com/new.jpg")
    }

    /// A slow connection doesn't hold up a quote that is saved.
    @MainActor
    @Test func aSavedQuoteDoesntWaitForTheFetch() async throws {
        let saved = Saved()
        try saved.write([quote("a", "1")])
        var fetches = 0
        let quotes = list(saved, fetch: {
            fetches += 1
            return []
        })
        #expect(await quotes.ready())
        #expect(fetches == 0)
    }

    @MainActor
    @Test func aListWithoutCoversKeepsTheSavedOne() async throws {
        let saved = Saved()
        try saved.write([quote("a", "1", cover: "https://example.com/old.jpg")])
        let quotes = list(saved, fetch: { [self.quote("b", "2", cover: nil)] }, cover: { _ in nil })
        #expect(await !quotes.ready())
        #expect(try saved.read().map(\.bookId) == ["a"])
    }

    /// Standing the phone up while the first cover still loads.
    @MainActor
    @Test func twoCallersShareOneSearch() async throws {
        var covers = 0
        var fetches = 0
        let quotes = list(fetch: {
            fetches += 1
            return [self.quote("a", "1"), self.quote("b", "2"), self.quote("c", "3")]
        }, cover: { _ in
            covers += 1
            try? await Task.sleep(for: .milliseconds(200))
            return UIImage()
        })
        quotes.prepare()
        async let first = quotes.ready()
        async let second = quotes.ready()
        let found = await [first, second]
        #expect(found == [true, true])
        #expect(covers == 1)
        #expect(fetches == 1)
    }

    /// Its cover was loaded ahead of time, and the phone never stood.
    @MainActor
    @Test func aQuoteNobodySawStaysDue() async throws {
        let saved = Saved()
        let fetch = { [self.quote("a", "1"), self.quote("b", "2")] }
        let quotes = list(saved, fetch: fetch)
        #expect(await quotes.ready())
        #expect(quotes.order.seen.isEmpty)
        #expect(list(saved, fetch: fetch).order.seen.isEmpty)
        quotes.start()
        quotes.stop()
        let key = try #require(quotes.shown).quote.key
        #expect(quotes.order.seen == [key])
        #expect(list(saved, fetch: fetch).order.seen == [key])
    }

    /// Every cover in a list fetched a moment ago fails, then the site has new ones.
    @MainActor
    @Test func aFetchedListWithNoCoversIsFetchedAgain() async {
        var address = "https://example.com/old.jpg"
        let quotes = list(
            fetch: { [self.quote("a", "1", cover: address)] },
            cover: { $0.coverUrl == "https://example.com/new.jpg" ? UIImage() : nil }
        )
        #expect(await !quotes.ready())
        address = "https://example.com/new.jpg"
        #expect(await quotes.ready())
    }

    /// Picked up before the first quote's time is over.
    @MainActor
    @Test func theNextStandShowsAnotherQuote() async throws {
        let quotes = list(fetch: { [self.quote("a", "1"), self.quote("b", "2")] })
        #expect(await quotes.ready())
        let first = try #require(quotes.shown).quote
        quotes.start()
        quotes.stop()
        await quotes.moveOn()
        #expect(quotes.shown?.quote != first)
        #expect(quotes.order.seen == [first.key])
    }

    /// The phone locks and unlocks with the last quote of a round on show.
    @MainActor
    @Test func aQuoteCountsOnce() async {
        let quotes = list(fetch: { [self.quote("a", "1"), self.quote("b", "2")] })
        #expect(await quotes.ready())
        quotes.start()
        quotes.stop()
        await quotes.moveOn()
        for _ in 0..<2 {
            quotes.start()
            quotes.stop()
        }
        #expect(quotes.order.seen.count == 2)
    }

    /// Stood up again while the last one faded.
    @MainActor
    @Test func aQuoteOnShowStays() async throws {
        let quotes = list(fetch: { [self.quote("a", "1"), self.quote("b", "2")] })
        #expect(await quotes.ready())
        let first = try #require(quotes.shown).quote
        quotes.start()
        await quotes.moveOn()
        #expect(quotes.shown?.quote == first)
        quotes.stop()
    }

    /// Picked up while the second quote's cover loads.
    @MainActor
    @Test func aQuoteFoundAfterPutDownStaysDue() async throws {
        var covers = 0
        var arrive: CheckedContinuation<Void, Never>?
        let quotes = list(stay: .milliseconds(10), fetch: { [self.quote("a", "1"), self.quote("b", "2")] }, cover: { _ in
            covers += 1
            if covers == 2 { await withCheckedContinuation { arrive = $0 } }
            return UIImage()
        })
        #expect(await quotes.ready())
        let first = try #require(quotes.shown).quote
        quotes.start()
        while arrive == nil { try await Task.sleep(for: .milliseconds(5)) }
        quotes.stop()
        arrive?.resume()
        while quotes.shown?.quote == first { try await Task.sleep(for: .milliseconds(5)) }
        #expect(quotes.order.seen == [first.key])
        quotes.start()
        quotes.stop()
        #expect(quotes.order.seen.count == 2)
    }
}
