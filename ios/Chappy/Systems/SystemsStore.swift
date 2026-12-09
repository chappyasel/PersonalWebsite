import Foundation
import Observation

/// The page's data: `/data/systems.json` from the live site, saved to
/// `Caches/systems.json` so the page draws at launch and offline. A first
/// launch with no connection draws the copy the app was built with
/// (project.yml bundles `public/data/systems.json`).
@MainActor
@Observable
final class SystemsStore {
    static let shared = SystemsStore()

    private(set) var data: SystemsData?
    private(set) var refreshing = false
    private var lastRefresh: Date?

    private static var cacheURL: URL {
        FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0]
            .appendingPathComponent("systems.json")
    }

    static var remoteURL: URL {
        URL(string: SystemsManifest.shared.page.origin + SystemsManifest.shared.page.data)!
    }

    private init() {
        let cached = (try? Data(contentsOf: Self.cacheURL)).flatMap(Self.decode)
        let bundled = Bundle.main.url(forResource: "systems", withExtension: "json")
            .flatMap { try? Data(contentsOf: $0) }
            .flatMap(Self.decode)
        data = Self.newer(cached, bundled)
    }

    /// The copy edited last, so an app update's bundled page beats an older
    /// saved one; either alone when the other is missing or unreadable.
    static func newer(_ cached: SystemsData?, _ bundled: SystemsData?) -> SystemsData? {
        guard let cached, let bundled else { return cached ?? bundled }
        return newerDate(cached.lastUpdated, bundled.lastUpdated) == .second ? bundled : cached
    }

    enum Pick { case first, second }

    /// Which of two `lastUpdated` stamps is later: the first (the saved
    /// copy) on a tie, or when only it parses.
    nonisolated static func newerDate(_ first: String, _ second: String) -> Pick {
        let saved = date(first), shipped = date(second)
        guard let saved, let shipped else { return saved == nil && shipped != nil ? .second : .first }
        return shipped > saved ? .second : .first
    }

    nonisolated private static func date(_ iso: String) -> Date? {
        let plain = ISO8601DateFormatter()
        let fractional = ISO8601DateFormatter()
        fractional.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return fractional.date(from: iso) ?? plain.date(from: iso)
    }

    static func decode(_ bytes: Data) -> SystemsData? {
        try? JSONDecoder().decode(SystemsData.self, from: bytes)
    }

    func refresh() async {
        guard !refreshing else { return }
        refreshing = true
        defer { refreshing = false }
        var request = URLRequest(url: Self.remoteURL)
        request.cachePolicy = .reloadRevalidatingCacheData
        request.timeoutInterval = 20
        guard let (bytes, response) = try? await URLSession.shared.data(for: request),
              (response as? HTTPURLResponse)?.statusCode == 200,
              let fresh = Self.decode(bytes) else { return }
        lastRefresh = Date()
        data = fresh
        try? bytes.write(to: Self.cacheURL, options: .atomic)
    }

    /// At most once every five minutes: tab shows and returns to the front.
    func refreshIfStale() async {
        if let lastRefresh, Date().timeIntervalSince(lastRefresh) < 300 { return }
        await refresh()
    }
}
