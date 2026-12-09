import CoreSpotlight
import Foundation
import Testing
@testable import Chappy

/// What Spotlight holds for a book and a public document, and the page a
/// tapped result opens.
struct SpotlightIndexTests {
    private func book(id: String = "dune", tags: [String] = ["Fiction"]) throws -> ShelfBook {
        let json = """
        {"id":"\(id)","title":"Dune","author":"Frank Herbert","publicationYear":1965,
         "started":null,"finished":"2024-03-01T00:00:00.000Z","abandoned":null,"abandonedAtMin":null,
         "rating":5,"audioLengthMin":null,"pageCount":600,"tags":\(String(data: try JSONEncoder().encode(tags), encoding: .utf8)!),
         "hasNotes":true,"hasSummary":false,"readNumber":1,"coverUrl":null,"coverColor":null}
        """
        return try JSONDecoder().decode(ShelfBook.self, from: Data(json.utf8))
    }

    private func document(id: String, target: String, metadata: [String] = []) throws -> PublicSearchIndex.Document {
        let json = """
        {"id":"\(id)","source":"routine","label":"Cold plunge","target":\(target),
         "metadata":\(String(data: try JSONEncoder().encode(metadata), encoding: .utf8)!),"body":"Three minutes at 39 degrees."}
        """
        return try JSONDecoder().decode(PublicSearchIndex.Document.self, from: Data(json.utf8))
    }

    @Test func bookOpensItsPage() throws {
        let item = SpotlightIndex.bookItem(try book(), thumbnail: nil)
        #expect(item.domainIdentifier == SpotlightIndex.booksDomain)
        #expect(item.attributeSet.title == "Dune")
        #expect(item.attributeSet.contentDescription == "Frank Herbert")
        #expect(item.attributeSet.keywords == ["Frank Herbert", "Fiction"])
        #expect(item.expirationDate == .distantFuture)
        let url = try #require(SpotlightIndex.link(fromIdentifier: item.uniqueIdentifier))
        #expect(url == BooksLink.bookURL("dune"))
    }

    @Test func documentsSharingAnAnchorKeepSeparateItems() throws {
        let target = #"{"kind":"site","site":"routine","hash":"morning"}"#
        let first = try #require(SpotlightIndex.siteItem(try document(id: "public:routine:a", target: target), thumbnail: nil))
        let second = try #require(SpotlightIndex.siteItem(try document(id: "public:routine:b", target: target), thumbnail: nil))
        #expect(first.uniqueIdentifier != second.uniqueIdentifier)
        let url = try #require(SpotlightIndex.link(fromIdentifier: first.uniqueIdentifier))
        #expect(url == SpotlightIndex.link(fromIdentifier: second.uniqueIdentifier))
        #expect(url.absoluteString == SearchURLs.resolveResultHref(SearchURLs.destination(.routine, hash: "morning")))
    }

    @Test func documentNamesItsSection() throws {
        let item = try #require(SpotlightIndex.siteItem(
            try document(id: "public:routine:a", target: #"{"kind":"site","site":"routine","hash":"morning"}"#,
                         metadata: ["Morning", ""]),
            thumbnail: nil
        ))
        #expect(item.domainIdentifier == SpotlightIndex.siteDomain)
        #expect(item.attributeSet.contentDescription == "Routine · Morning")
        #expect(item.attributeSet.textContent == "Three minutes at 39 degrees.")
    }

    @Test func digestsMoveWithTheirSource() throws {
        let one = SpotlightIndex.booksDigest([try book()])
        #expect(one == SpotlightIndex.booksDigest([try book()]))
        #expect(one != SpotlightIndex.booksDigest([try book(tags: ["Sci-Fi"])]))
        #expect(SpotlightIndex.siteDigest("a") == SpotlightIndex.siteDigest("a"))
        #expect(SpotlightIndex.siteDigest("a") != SpotlightIndex.siteDigest("b"))
    }

    @Test func onlySiteAddressesOpen() {
        #expect(SpotlightIndex.link(fromIdentifier: "javascript:alert(1) x") == nil)
        #expect(SpotlightIndex.link(fromIdentifier: "") == nil)
    }
}
