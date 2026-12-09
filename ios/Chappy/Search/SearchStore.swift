import Foundation
import Observation

/// One provider's answer for the query on screen (`SearchGroupState`).
struct SearchGroupState: Equatable, Sendable {
    enum Status: Equatable, Sendable { case idle, loading, success, error, skipped }

    var status: Status
    var results: [SearchResult]

    static let idle = SearchGroupState(status: .idle, results: [])
    static let loading = SearchGroupState(status: .loading, results: [])
}

/// One group of rows as the palette lists them on touch.
struct SearchSection: Identifiable, Equatable {
    enum Row: Identifiable, Equatable {
        case recent(RecentResult)
        case destination(SearchDestination.Ranked)
        case result(SearchResult)
        case more(key: String, group: SearchGroup, count: Int)
        case unavailable(String)

        var id: String {
            switch self {
            case .recent(let recent): "recent:\(recent.id)"
            case .destination(let ranked): ranked.destination.id
            case .result(let result): result.id
            case .more(let key, _, _): "expand:\(key)"
            case .unavailable(let text): "unavailable:\(text)"
            }
        }
    }

    let key: String
    let heading: String
    let rows: [Row]

    var id: String { key }
}

/// The palette's list, top to bottom: Recent (no query), Destinations, then
/// Book Notes, the public sections, Weightlifting, each previewing its first
/// rows with the rest behind "Show N more". Dad's Journal needs the site's
/// signed cookie, which the app never has, so it never shows.
enum SearchSections {
    struct Layout: Equatable {
        var sections: [SearchSection]
        /// Some provider is still searching: the palette's skeleton group.
        var loading: Bool
        /// The palette's "No results for" state.
        var empty: Bool
    }

    static func make(
        normalizedQuery query: String,
        recents: [RecentResult],
        groups: [SearchGroup: SearchGroupState],
        expanded: Set<String>
    ) -> Layout {
        var sections: [SearchSection] = []
        if query.isEmpty, !recents.isEmpty {
            sections.append(.init(key: "recent", heading: SearchLayout.Copy.recent, rows: recents.map { .recent($0) }))
        }
        let destinations = SearchDestination.shown(for: query)
        if !destinations.isEmpty {
            sections.append(.init(
                key: "destinations", heading: SearchLayout.Copy.destinations,
                rows: destinations.map { .destination($0) }
            ))
        }
        for (group, heading) in SearchLayout.asyncGroups where group != .dad {
            let state = groups[group] ?? .idle
            if state.results.isEmpty, state.status != .error { continue }
            if group == .publicWriting, !state.results.isEmpty {
                for sub in publicSubgroups(state.results) {
                    let key = "\(group.rawValue):\(sub.heading)"
                    sections.append(.init(
                        key: key, heading: sub.heading,
                        rows: preview(key, group, sub.results, expanded: expanded.contains(key))
                    ))
                }
                continue
            }
            var rows = preview(group.rawValue, group, state.results, expanded: expanded.contains(group.rawValue))
            if state.status == .error, state.results.isEmpty {
                rows.append(.unavailable(SearchLayout.Copy.unavailable(heading)))
            }
            sections.append(.init(key: group.rawValue, heading: heading, rows: rows))
        }

        let states = SearchLayout.asyncGroups.map { groups[$0.group] ?? .idle }
        let eligible = query.count >= SearchLayout.minAsyncQueryLength
        let settledZero = eligible
            && states.allSatisfy { $0.results.isEmpty && $0.status != .idle && $0.status != .loading }
        return Layout(
            sections: sections,
            loading: states.contains { $0.status == .loading },
            empty: !query.isEmpty && destinations.isEmpty && settledZero
        )
    }

    private static func preview(
        _ key: String, _ group: SearchGroup, _ results: [SearchResult], expanded: Bool
    ) -> [SearchSection.Row] {
        let shown = expanded ? results : Array(results.prefix(SearchLayout.groupPreview))
        let hidden = results.count - shown.count
        return shown.map { .result($0) } + (hidden > 0 ? [.more(key: key, group: group, count: hidden)] : [])
    }

    /// `publicWritingSubgroups`: the public index under the site's section
    /// names, in the palette's order, anything unknown under "Site".
    static func publicSubgroups(_ results: [SearchResult]) -> [(heading: String, results: [SearchResult])] {
        var groups = SearchLayout.publicSources.map { (heading: $0.heading, results: [SearchResult]()) }
        var other: [SearchResult] = []
        for result in results {
            if let at = SearchLayout.publicSources.firstIndex(where: { result.id.hasPrefix($0.prefix) }) {
                groups[at].results.append(result)
            } else {
                other.append(result)
            }
        }
        groups.append((SearchLayout.heading(.publicWriting), other))
        return groups.filter { !$0.results.isEmpty }
    }
}

/// `/api/search`'s answer: books and weightlifting, ranked on the server.
struct ServerSearchPayload: Decodable, Sendable {
    struct Group: Decodable, Sendable {
        let status: String
        let results: [SearchResult]
    }

    let groups: [String: Group]

    /// `isServerSearchPayload`: all three groups, each with a known status.
    var isValid: Bool {
        ["books", "weightlifting", "dad"].allSatisfy { name in
            groups[name].map { ["success", "error", "skipped"].contains($0.status) } ?? false
        }
    }

    func state(_ group: SearchGroup) -> SearchGroupState {
        guard let incoming = groups[group.rawValue] else { return .init(status: .error, results: []) }
        switch incoming.status {
        case "success": return .init(status: .success, results: incoming.results)
        case "skipped": return .init(status: .skipped, results: [])
        default: return .init(status: .error, results: [])
        }
    }
}

/// The Search tab's state: the query, what each provider answered for it,
/// and Recent results. It searches as `useProgressiveSearch` does: after a
/// 140 ms pause, from two characters, the public index on the phone and the
/// server for books and weightlifting at once, with answers kept per query
/// for the session.
@MainActor
@Observable
final class SearchStore {
    static let shared = SearchStore()

    var query = "" {
        didSet {
            if SearchText.normalize(query) != SearchText.normalize(oldValue) { schedule() }
        }
    }

    private(set) var recents: [RecentResult]
    private var searchedQuery = ""
    private var groups: [SearchGroup: SearchGroupState] = [:]
    private var expanded: (query: String, keys: Set<String>) = ("", [])
    private var cache: [String: [SearchGroup: [SearchResult]]] = [:]
    private var task: Task<Void, Never>?
    private var indexTask: Task<PublicSearchIndex, Error>?
    private let store: RecentResults

    init(defaults: UserDefaults = .standard) {
        store = RecentResults(defaults: defaults)
        recents = store.read()
        #if DEBUG
        // Debug builds launched with `-ChappySearchQuery <text>` start with
        // that query, for simulator checks.
        let arguments = UserDefaults.standard.volatileDomain(forName: UserDefaults.argumentDomain)
        if let value = arguments["ChappySearchQuery"] as? String {
            query = value
            schedule()
        }
        // `-ChappySearchTab YES` opens on the Search tab. It's set after the
        // tab view first draws, or the tab view still shows Home.
        if arguments["ChappySearchTab"] != nil {
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) {
                AppNavigation.shared.selection = .search
            }
        }
        #endif
    }

    var normalizedQuery: String { SearchText.normalize(query) }

    var layout: SearchSections.Layout {
        let normalized = normalizedQuery
        let current = normalized.count >= SearchLayout.minAsyncQueryLength && searchedQuery == normalized
        return SearchSections.make(
            normalizedQuery: normalized,
            recents: recents,
            groups: current ? groups : [:],
            expanded: expanded.query == normalized ? expanded.keys : []
        )
    }

    /// "Show N more": the group's other rows, for this query only.
    func expand(_ key: String) {
        let normalized = normalizedQuery
        var keys = expanded.query == normalized ? expanded.keys : []
        keys.insert(key)
        expanded = (normalized, keys)
    }

    // MARK: Picking

    func picked(_ result: SearchResult, href: String) {
        recents = store.record(id: result.id, kind: result.kind, group: result.group, label: result.label, href: href)
    }

    func picked(_ destination: SearchDestination) {
        recents = store.record(
            id: destination.id, kind: .destination, group: .destinations,
            label: destination.label, href: destination.href
        )
    }

    func picked(_ recent: RecentResult, href: String) {
        recents = store.record(id: recent.id, kind: recent.kind, group: .destinations, label: recent.label, href: href)
    }

    // MARK: Searching

    private func schedule() {
        task?.cancel()
        let normalized = normalizedQuery
        guard normalized.count >= SearchLayout.minAsyncQueryLength else {
            searchedQuery = ""
            groups = [:]
            return
        }
        let cached = cache[normalized] ?? [:]
        task = Task { [weak self] in
            try? await Task.sleep(for: SearchLayout.debounce)
            guard let self, !Task.isCancelled else { return }
            searchedQuery = normalized
            groups = [
                .books: cached[.books].map { .init(status: .success, results: $0) } ?? .loading,
                .publicWriting: cached[.publicWriting].map { .init(status: .success, results: $0) } ?? .loading,
                .weightlifting: cached[.weightlifting].map { .init(status: .success, results: $0) } ?? .loading,
                .dad: .loading,
            ]
            await withTaskGroup(of: Void.self) { group in
                if cached[.publicWriting] == nil {
                    group.addTask { await self.searchPublic(normalized) }
                }
                group.addTask { await self.searchServer(normalized, cached: cached) }
            }
        }
    }

    private func isCurrent(_ normalized: String) -> Bool {
        !Task.isCancelled && searchedQuery == normalized && normalizedQuery == normalized
    }

    private func searchPublic(_ normalized: String) async {
        do {
            let index = try await loadIndex()
            let results = await Task.detached(priority: .userInitiated) { index.search(normalized) }.value
            guard isCurrent(normalized) else { return }
            cache[normalized, default: [:]][.publicWriting] = results
            groups[.publicWriting] = .init(status: .success, results: results)
        } catch {
            guard isCurrent(normalized) else { return }
            groups[.publicWriting] = .init(status: .error, results: [])
        }
    }

    private func searchServer(_ normalized: String, cached: [SearchGroup: [SearchResult]]) async {
        var parts = URLComponents(url: SearchLayout.serverURL, resolvingAgainstBaseURL: false)!
        parts.queryItems = [URLQueryItem(name: "q", value: normalized)]
        var request = URLRequest(url: parts.url!, cachePolicy: .reloadIgnoringLocalCacheData)
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        do {
            let (data, response) = try await URLSession.shared.data(for: request)
            guard (response as? HTTPURLResponse)?.statusCode == 200 else { throw URLError(.badServerResponse) }
            let payload = try JSONDecoder().decode(ServerSearchPayload.self, from: data)
            guard payload.isValid else { throw URLError(.cannotParseResponse) }
            guard isCurrent(normalized) else { return }
            for group in [SearchGroup.books, .weightlifting] {
                let incoming = payload.state(group)
                // A provider's timeout keeps results already found for this query.
                if incoming.status == .error, let kept = cached[group] {
                    groups[group] = .init(status: .success, results: kept)
                    continue
                }
                if incoming.status == .success { cache[normalized, default: [:]][group] = incoming.results }
                groups[group] = incoming
            }
            groups[.dad] = .init(status: .skipped, results: [])
        } catch {
            guard isCurrent(normalized) else { return }
            for group in [SearchGroup.books, .weightlifting] where groups[group]?.status != .success {
                groups[group] = .init(status: .error, results: [])
            }
            groups[.dad] = .init(status: .error, results: [])
        }
    }

    /// The index, fetched once per launch under the site's cache headers; a
    /// failed fetch is tried again on the next query. Spotlight shares it.
    func loadIndex() async throws -> PublicSearchIndex {
        if let indexTask { return try await indexTask.value }
        let task = Task.detached(priority: .userInitiated) { () throws -> PublicSearchIndex in
            let (data, response) = try await URLSession.shared.data(from: SearchLayout.indexURL)
            guard (response as? HTTPURLResponse)?.statusCode == 200 else { throw URLError(.badServerResponse) }
            return try PublicSearchIndex.parse(data)
        }
        indexTask = task
        do {
            return try await task.value
        } catch {
            indexTask = nil
            throw error
        }
    }
}
