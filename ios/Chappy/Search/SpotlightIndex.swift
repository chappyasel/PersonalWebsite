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
    nonisolated static let version = 2
    /// The zoomed-out shelf's cover width, so Spotlight reuses its copies.
    private static let coverWidth = 128
    private nonisolated static let www = URL(string: "https://www.chappyasel.com/")!

    private static var running = false

    /// Brings each domain up to date when its source changed since the last
    /// build. Runs after launch. A source that fails to load keeps its
    /// items, and the next launch tries again.
    static func refresh() async {
        guard CSSearchableIndex.isIndexingAvailable(), !running else { return }
        running = true
        defer { running = false }

        let books = await loadedBooks()
        if !books.isEmpty {
            await rebuild(
                domain: booksDomain,
                digest: booksDigest(books),
                items: { covers in books.map { bookItem($0, thumbnail: covers[$0.id]) } },
                thumbnails: { await coverThumbnails(books) }
            )
        }
        if let index = try? await SearchStore.shared.loadIndex() {
            await rebuild(
                domain: siteDomain,
                digest: siteDigest(index.sourceDigest),
                items: { pictures in
                    index.documents.compactMap { siteItem($0, thumbnail: $0.image.flatMap { pictures[$0] }) }
                },
                thumbnails: { await pictureThumbnails(index.documents) }
            )
        }
    }

    /// The shelf, fetched if this install has none saved. On a new install
    /// the Books tab may already be fetching it, and `refresh` returns at
    /// once while that fetch runs, so this waits it out.
    private static func loadedBooks() async -> [ShelfBook] {
        let store = BooksStore.shared
        for _ in 0..<30 where store.books.isEmpty {
            if store.isLoading {
                try? await Task.sleep(for: .seconds(1))
            } else {
                await store.refresh()
                break
            }
        }
        return store.books
    }

    /// Writes a domain's new items over the old ones, then deletes the ones
    /// that are gone, so a build cut short leaves results in place. The
    /// digest is cleared first and saved only once every thumbnail arrived,
    /// so an interrupted build or a failed cover runs again next launch.
    private static func rebuild(
        domain: String,
        digest: String,
        items: ([String: Data]) -> [CSSearchableItem],
        thumbnails: () async -> (images: [String: Data], complete: Bool)
    ) async {
        let defaults = UserDefaults.standard
        let digestKey = "spotlight-digest-\(domain)"
        let idsKey = "spotlight-ids-\(domain)"
        if defaults.string(forKey: digestKey) == digest { return }
        defaults.removeObject(forKey: digestKey)
        let previous = Set(defaults.stringArray(forKey: idsKey) ?? [])
        let spotlight = CSSearchableIndex.default()
        do {
            // A first build lists the text before the pictures load.
            if previous.isEmpty {
                let text = items([:])
                try await spotlight.indexSearchableItems(text)
                defaults.set(text.map(\.uniqueIdentifier), forKey: idsKey)
            }
            let (images, complete) = await thumbnails()
            let fresh = items(images)
            try await spotlight.indexSearchableItems(fresh)
            let ids = Set(fresh.map(\.uniqueIdentifier))
            let stale = previous.subtracting(ids)
            if !stale.isEmpty { try await spotlight.deleteSearchableItems(withIdentifiers: Array(stale)) }
            defaults.set(Array(ids), forKey: idsKey)
            if complete { defaults.set(digest, forKey: digestKey) }
        } catch {
            // The digest stays cleared, so the next launch tries again.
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

    nonisolated static func booksDigest(_ books: [ShelfBook]) -> String {
        let encoder = JSONEncoder()
        encoder.outputFormatting = .sortedKeys
        return hash(Data("\(version)\n".utf8) + ((try? encoder.encode(books)) ?? Data()))
    }

    nonisolated static func siteDigest(_ sourceDigest: String) -> String {
        hash(Data("\(version)\n\(sourceDigest)".utf8))
    }

    private nonisolated static func hash(_ data: Data) -> String {
        SHA256.hash(data: data).map { String(format: "%02x", $0) }.joined()
    }

    // MARK: Thumbnails

    /// Each book's cover as JPEG, four at a time. Covers come through
    /// `CoverImages`, so one the shelf already fetched is read from disk.
    private static func coverThumbnails(_ books: [ShelfBook]) async -> (images: [String: Data], complete: Bool) {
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
        return (out, out.count == wanted.count)
    }

    /// The Musings' and Projects' pictures, shrunk to a thumbnail, keyed by
    /// the address the index gives.
    private static func pictureThumbnails(_ documents: [PublicSearchIndex.Document]) async -> (images: [String: Data], complete: Bool) {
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
            return (out, out.count == images.count)
        }
    }
}
