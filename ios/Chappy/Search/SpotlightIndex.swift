import CoreSpotlight
import CryptoKit
import UIKit
import UniformTypeIdentifiers

/// The shelf's books and the site's public writing (the Manual, Routine,
/// Systems, Musings and Projects, as Search's index holds them) in iOS
/// Spotlight. A tap on a result opens its page in the app
/// (`AppNavigation.open`). Book notes, the Weight Log and Dad's Journal stay
/// out of Spotlight.
@MainActor
enum SpotlightIndex {
    nonisolated static let booksDomain = "books"
    nonisolated static let siteDomain = "site"

    /// Raise it when what an item holds changes, so every phone rebuilds.
    nonisolated static let version = 1
    private static let digestKey = "spotlight-digest"
    /// The zoomed-out shelf's cover width, so Spotlight reuses its copies.
    private static let coverWidth = 128
    private nonisolated static let www = URL(string: "https://www.chappyasel.com/")!

    private static var running = false

    /// Rebuilds the app's items when the shelf or the public index changed
    /// since the last build. Runs after launch; offline, it waits for the next.
    static func refresh() async {
        guard CSSearchableIndex.isIndexingAvailable(), !running else { return }
        running = true
        defer { running = false }

        // On a new install the Books tab may already be fetching the shelf,
        // and `refresh` returns at once while that fetch runs: wait it out.
        let store = BooksStore.shared
        for _ in 0..<30 where store.books.isEmpty {
            if store.isLoading {
                try? await Task.sleep(for: .seconds(1))
            } else {
                await store.refresh()
                if store.books.isEmpty { return }
            }
        }
        let books = store.books
        guard !books.isEmpty, let index = try? await SearchStore.shared.loadIndex() else { return }

        let digest = digest(books: books, sourceDigest: index.sourceDigest)
        if UserDefaults.standard.string(forKey: digestKey) == digest { return }

        func items(covers: [String: Data], pictures: [String: Data]) -> [CSSearchableItem] {
            books.map { bookItem($0, thumbnail: covers[$0.id]) }
                + index.documents.compactMap { siteItem($0, thumbnail: $0.image.flatMap { pictures[$0] }) }
        }

        let spotlight = CSSearchableIndex.default()
        do {
            try await spotlight.deleteSearchableItems(withDomainIdentifiers: [booksDomain, siteDomain])
            // Text first: a new install's 340 covers take over a minute.
            try await spotlight.indexSearchableItems(items(covers: [:], pictures: [:]))
            let covers = await coverThumbnails(books)
            let pictures = await pictureThumbnails(index.documents)
            try await spotlight.indexSearchableItems(items(covers: covers, pictures: pictures))
            UserDefaults.standard.set(digest, forKey: digestKey)
        } catch {
            // The next launch tries again: the digest stays unwritten.
        }
    }

    // MARK: Items

    /// A book's item: its title, author and tags, under its page's address.
    nonisolated static func bookItem(_ book: ShelfBook, thumbnail: Data?) -> CSSearchableItem {
        let attributes = CSSearchableItemAttributeSet(contentType: .content)
        attributes.title = book.title
        attributes.displayName = book.title
        attributes.contentDescription = book.author
        attributes.creator = book.author
        attributes.keywords = [book.author] + book.tags
        attributes.thumbnailData = thumbnail
        return item(identifier: book.pageURL.absoluteString, domain: booksDomain, attributes: attributes)
    }

    /// A public document's item, under the section's name, with its whole
    /// text searchable as the Search tab searches it. Several documents can
    /// open one anchor, so the identifier is the address, a space, then the
    /// document's id (`link(fromIdentifier:)`).
    nonisolated static func siteItem(_ document: PublicSearchIndex.Document, thumbnail: Data?) -> CSSearchableItem? {
        let href = SearchURLs.resolveResultHref(PublicSearchIndex.href(document.target))
        guard let url = URL(string: href, relativeTo: www)?.absoluteURL else { return nil }
        let heading = SearchLayout.publicSources.first { document.id.hasPrefix($0.prefix) }?.heading
        let attributes = CSSearchableItemAttributeSet(contentType: .content)
        attributes.title = document.label
        attributes.displayName = document.label
        attributes.contentDescription = ([heading].compactMap { $0 } + document.metadata.filter { !$0.isEmpty })
            .joined(separator: " · ")
        attributes.keywords = document.metadata.filter { !$0.isEmpty }
        attributes.textContent = document.body
        attributes.thumbnailData = thumbnail
        return item(identifier: "\(url.absoluteString) \(document.id)", domain: siteDomain, attributes: attributes)
    }

    /// The page a tapped item opens. An address carries no spaces, so it ends
    /// at the first one.
    nonisolated static func link(fromIdentifier identifier: String) -> URL? {
        guard let address = identifier.split(separator: " ", maxSplits: 1).first else { return nil }
        guard let url = URL(string: String(address)), url.scheme == "https" else { return nil }
        return url
    }

    private nonisolated static func item(
        identifier: String, domain: String, attributes: CSSearchableItemAttributeSet
    ) -> CSSearchableItem {
        let item = CSSearchableItem(uniqueIdentifier: identifier, domainIdentifier: domain, attributeSet: attributes)
        // Items expire after 30 days by default, and a rebuild runs only
        // when something changed.
        item.expirationDate = .distantFuture
        return item
    }

    nonisolated static func digest(books: [ShelfBook], sourceDigest: String) -> String {
        let encoder = JSONEncoder()
        encoder.outputFormatting = .sortedKeys
        var hash = SHA256()
        hash.update(data: Data("\(version)\n\(sourceDigest)\n".utf8))
        hash.update(data: (try? encoder.encode(books)) ?? Data())
        return hash.finalize().map { String(format: "%02x", $0) }.joined()
    }

    // MARK: Thumbnails

    /// Each book's cover as JPEG, four at a time. Covers come through
    /// `CoverImages`, so one the shelf already fetched is read from disk.
    private static func coverThumbnails(_ books: [ShelfBook]) async -> [String: Data] {
        let wanted = books.compactMap { book in
            CoverImages.url(for: book.coverUrl, width: coverWidth).map { (book.id, $0) }
        }
        var out: [String: Data] = [:]
        for start in stride(from: 0, to: wanted.count, by: 4) {
            await withTaskGroup(of: (String, Data?).self) { group in
                for (id, url) in wanted[start..<min(start + 4, wanted.count)] {
                    group.addTask {
                        guard let image = await CoverImages.image(url) else { return (id, nil) }
                        return (id, image.jpegData(compressionQuality: 0.8))
                    }
                }
                for await (id, data) in group { out[id] = data }
            }
        }
        return out
    }

    /// The Musings' and Projects' pictures, shrunk to a thumbnail, keyed by
    /// the address the index gives.
    private static func pictureThumbnails(_ documents: [PublicSearchIndex.Document]) async -> [String: Data] {
        let images = Set(documents.compactMap(\.image))
        return await withTaskGroup(of: (String, Data?).self) { group in
            for image in images {
                group.addTask {
                    guard let url = URL(string: image, relativeTo: www)?.absoluteURL,
                          let (data, response) = try? await URLSession.shared.data(from: url),
                          (response as? HTTPURLResponse)?.statusCode == 200,
                          let picture = UIImage(data: data) else { return (image, nil) }
                    let width: CGFloat = 256
                    let size = CGSize(width: width, height: width * picture.size.height / max(picture.size.width, 1))
                    let small = await picture.byPreparingThumbnail(ofSize: size)
                    return (image, small?.jpegData(compressionQuality: 0.8))
                }
            }
            var out: [String: Data] = [:]
            for await (image, data) in group { out[image] = data }
            return out
        }
    }
}
