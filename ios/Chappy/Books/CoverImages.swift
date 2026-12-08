import SwiftUI
import UIKit

/// Book covers, fetched through the site's image resizer at the width the
/// shelf's `next/image` asks for on a phone, and kept on disk so the shelf
/// draws offline.
@MainActor
enum CoverImages {
    private static let memory = NSCache<NSURL, UIImage>()

    private static let session: URLSession = {
        let config = URLSessionConfiguration.default
        let directory = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0]
            .appending(path: "book-covers", directoryHint: .isDirectory)
        config.urlCache = URLCache(memoryCapacity: 8 << 20, diskCapacity: 200 << 20, directory: directory)
        // Covers rarely change: a saved copy is used however old it is.
        config.requestCachePolicy = .returnCacheDataElseLoad
        return URLSession(configuration: config)
    }()

    /// The resized cover for a book's `coverUrl`, `width` pixels wide.
    static func url(for cover: String?, width: Int) -> URL? {
        guard let cover, var source = URLComponents(string: cover) else { return nil }
        // `enhanceCoverUrl`: Google's clean, larger art without the page
        // curl. Parameters change in place, as URLSearchParams.set does, so
        // the address matches the site's and shares its resized copy.
        if source.host == "books.google.com" {
            var items = source.queryItems ?? []
            for (name, value) in [("zoom", "1"), ("fife", "w800")] {
                if let index = items.firstIndex(where: { $0.name == name }) {
                    items[index].value = value
                } else {
                    items.append(URLQueryItem(name: name, value: value))
                }
            }
            items.removeAll { $0.name == "edge" }
            source.queryItems = items
        }
        guard let full = source.string,
              let encoded = full.addingPercentEncoding(withAllowedCharacters: unreserved) else { return nil }
        return URL(string: "https://books.chappyasel.com/_next/image?url=\(encoded)&w=\(width)&q=75")
    }

    /// What `encodeURIComponent` leaves as is.
    private static let unreserved = CharacterSet(
        charactersIn: "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_.!~*'()"
    )

    static func cached(_ url: URL) -> UIImage? {
        memory.object(forKey: url as NSURL)
    }

    static func image(_ url: URL) async -> UIImage? {
        if let image = cached(url) { return image }
        var request = URLRequest(url: url)
        request.setValue("image/webp,image/*", forHTTPHeaderField: "Accept")
        guard let (data, response) = try? await session.data(for: request),
              (response as? HTTPURLResponse)?.statusCode ?? 200 == 200,
              let image = await UIImage(data: data)?.byPreparingForDisplay() else { return nil }
        memory.setObject(image, forKey: url as NSURL)
        return image
    }
}

/// A cover filling its frame, the jacket's sampled color behind it while it
/// loads, as the site's shelf draws it.
struct CoverArt: View {
    let book: ShelfBook
    let width: Int

    @State private var image: UIImage?

    var body: some View {
        let url = CoverImages.url(for: book.coverUrl, width: width)
        ZStack {
            CoverBackground(hex: book.coverColor)
            if let image = image ?? url.flatMap(CoverImages.cached) {
                Image(uiImage: image)
                    .resizable()
                    .scaledToFill()
            }
        }
        .task(id: url) {
            guard let url else { return }
            image = await CoverImages.image(url)
        }
    }
}

struct CoverBackground: View {
    let hex: String?

    var body: some View {
        if let rgb = CoverColor.parseHex(hex) {
            Color(red: rgb.r / 255, green: rgb.g / 255, blue: rgb.b / 255)
        } else {
            // The site's stone-500/20 to stone-700/20 ground.
            LinearGradient(
                colors: [Color(red: 0.47, green: 0.44, blue: 0.42).opacity(0.2),
                         Color(red: 0.27, green: 0.25, blue: 0.24).opacity(0.2)],
                startPoint: .top, endPoint: .bottom
            )
        }
    }
}
