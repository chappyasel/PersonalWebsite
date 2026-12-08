import Foundation
import Testing
@testable import Chappy

/// The native Search tab against the site's Command palette.
/// `search-manifest.json` and `search-vectors.json` are written by
/// `pnpm generate:search-parity` from the palette's own modules
/// (`src/lib/universal-search/parity`), and the site's test suite fails when
/// they drift from it. These tests fail when the app drifts from them.

private final class SearchBundleToken {}

private func resource(_ name: String) throws -> Data {
    let url = try #require(Bundle(for: SearchBundleToken.self).url(forResource: name, withExtension: "json"))
    return try Data(contentsOf: url)
}

private func decode<T: Decodable>(_ type: T.Type, _ name: String) throws -> T {
    try JSONDecoder().decode(T.self, from: resource(name))
}

// MARK: - Files

struct SearchManifest: Decodable {
    struct Recents: Decodable { let key: String; let limit: Int }
    struct Source: Decodable { let prefix, heading: String }
    struct Destination: Decodable {
        let id, label, icon, href: String
        let aliases, keywords: [String]
        let promoted: Bool
        let page, description, tile: String?
    }

    let indexURL, serverURL: String
    let debounceMs, minAsyncQueryLength, groupPreview, publicIndexLimit: Int
    let recents: Recents
    let copy: [String: String]
    let asyncGroups: [String: String]
    let publicSources: [Source]
    let destinations: [Destination]
}

struct SearchVectors: Decodable {
    struct Normalize: Decodable { let text, normalized: String }
    struct RankedID: Decodable { let id: String; let matchKind: String?; let score: Int? }
    struct ServerRow: Decodable { let id, href: String }
    struct Section: Decodable {
        let key, heading: String
        let ids: [String]
        let more: Int
        let error: String?
    }
    struct Query: Decodable {
        let query, normalized: String
        let destinations: [RankedID]
        let `public`: [SearchResult]
        let serverRows: [ServerRow]?
        let sections: [Section]
        let empty: Bool
    }
    struct Capped: Decodable { let query: String; let limit: Int; let ids: [String] }
    struct Excerpt: Decodable { let text, query: String; let limit: Int; let excerpt: String }
    struct Highlight: Decodable { let text, query: String; let parts: [SearchHighlight.Part] }
    struct Href: Decodable { let href, resolved: String }
    struct Target: Decodable { let id, href: String }
    struct RecentStep: Decodable {
        struct Select: Decodable {
            let id, kind, group, label: String
            let href: String?
        }
        let select: Select
        let recents: [RecentResult]
        let stored: [String]
    }

    let normalize: [Normalize]
    let queries: [Query]
    let capped: [Capped]
    let excerpts: [Excerpt]
    let highlights: [Highlight]
    let hrefs: [Href]
    let targets: [Target]
    let recents: [RecentStep]
}

private func fixtureIndex() throws -> PublicSearchIndex {
    try PublicSearchIndex.parse(resource("search-fixture"))
}

private func serverFixture() throws -> [String: ServerSearchPayload] {
    try decode([String: ServerSearchPayload].self, "search-server-fixture")
}

// MARK: - Manifest

@MainActor
struct SearchManifestTests {
    let manifest: SearchManifest

    init() throws { manifest = try decode(SearchManifest.self, "search-manifest") }

    @Test func timingAndLimits() {
        #expect(SearchLayout.debounceMs == manifest.debounceMs)
        #expect(SearchLayout.debounce == .milliseconds(manifest.debounceMs))
        #expect(SearchLayout.minAsyncQueryLength == manifest.minAsyncQueryLength)
        #expect(SearchLayout.groupPreview == manifest.groupPreview)
        #expect(PublicSearchIndex.resultLimit == manifest.publicIndexLimit)
        #expect(SearchLayout.indexURL.absoluteString == manifest.indexURL)
        #expect(SearchLayout.serverURL.absoluteString == manifest.serverURL)
        #expect(RecentResults.key == manifest.recents.key)
        #expect(RecentResults.limit == manifest.recents.limit)
    }

    @Test func words() {
        let copy = manifest.copy
        #expect(SearchLayout.Copy.placeholder == copy["placeholder"])
        #expect(SearchLayout.Copy.recent == copy["recent"])
        #expect(SearchLayout.Copy.destinations == copy["destinations"])
        #expect(SearchLayout.Copy.inNotes == copy["inNotes"])
        #expect(SearchLayout.Copy.showMore(7) == copy["showMore7"])
        #expect(SearchLayout.Copy.unavailable("Book Notes") == copy["unavailableBookNotes"])
        #expect(SearchLayout.Copy.noResults("q") == copy["noResultsQ"])
    }

    @Test func groups() {
        #expect(SearchLayout.asyncGroups.count == manifest.asyncGroups.count)
        for (group, heading) in SearchLayout.asyncGroups {
            #expect(manifest.asyncGroups[group.rawValue] == heading)
        }
        #expect(SearchLayout.publicSources.map(\.prefix) == manifest.publicSources.map(\.prefix))
        #expect(SearchLayout.publicSources.map(\.heading) == manifest.publicSources.map(\.heading))
    }

    @Test func destinations() {
        #expect(SearchDestination.all.map(\.id) == manifest.destinations.map(\.id))
        for (app, site) in zip(SearchDestination.all, manifest.destinations) {
            #expect(app.label == site.label, "\(site.id)")
            #expect(app.aliases == site.aliases, "\(site.id)")
            #expect(app.keywords == site.keywords, "\(site.id)")
            #expect(app.icon.rawValue == site.icon, "\(site.id)")
            #expect(app.promoted == site.promoted, "\(site.id)")
            #expect(app.href == site.href, "\(site.id)")
            #expect(app.page?.key == site.page, "\(site.id)")
            #expect(app.page?.description == site.description, "\(site.id)")
            #expect(app.tile == site.tile, "\(site.id)")
        }
    }
}

// MARK: - Vectors

@MainActor
struct SearchVectorTests {
    let vectors: SearchVectors

    init() throws { vectors = try decode(SearchVectors.self, "search-vectors") }

    @Test func normalizing() {
        for case_ in vectors.normalize {
            #expect(SearchText.normalize(case_.text) == case_.normalized, "\(case_.text)")
        }
    }

    @Test func destinationRanking() {
        for query in vectors.queries {
            #expect(SearchText.normalize(query.query) == query.normalized)
            let shown = SearchDestination.shown(for: query.normalized)
            #expect(shown.map(\.destination.id) == query.destinations.map(\.id), "\(query.query)")
            #expect(shown.map { $0.match?.kind.rawValue } == query.destinations.map(\.matchKind), "\(query.query)")
            #expect(shown.map { $0.match?.score } == query.destinations.map(\.score), "\(query.query)")
        }
    }

    @Test func publicIndex() throws {
        let index = try fixtureIndex()
        for query in vectors.queries {
            let results = query.normalized.count >= 2 ? index.search(query.normalized) : []
            #expect(results.map(\.id) == query.public.map(\.id), "\(query.query)")
            for (app, site) in zip(results, query.public) {
                #expect(app == site, "\(query.query): \(site.id)")
            }
        }
    }

    @Test func perSourceCut() throws {
        let index = try fixtureIndex()
        for case_ in vectors.capped {
            let ids = index.search(SearchText.normalize(case_.query), limit: case_.limit).map(\.id)
            #expect(ids == case_.ids, "\(case_.query) \(case_.limit)")
        }
    }

    @Test func documentTargets() throws {
        let index = try fixtureIndex()
        #expect(index.documents.map(\.id) == vectors.targets.map(\.id))
        for (document, target) in zip(index.documents, vectors.targets) {
            #expect(PublicSearchIndex.href(document.target) == target.href, "\(target.id)")
        }
    }

    @Test func layout() throws {
        let index = try fixtureIndex()
        let server = try serverFixture()
        let none = ServerSearchPayload(groups: [
            "books": .init(status: "success", results: []),
            "weightlifting": .init(status: "success", results: []),
            "dad": .init(status: "skipped", results: []),
        ])
        for query in vectors.queries {
            var groups: [SearchGroup: SearchGroupState] = [:]
            if query.normalized.count >= 2 {
                let payload = server[query.normalized] ?? none
                groups[.books] = payload.state(.books)
                groups[.weightlifting] = payload.state(.weightlifting)
                groups[.dad] = payload.state(.dad)
                groups[.publicWriting] = .init(status: .success, results: index.search(query.normalized))
            }
            let layout = SearchSections.make(
                normalizedQuery: query.normalized, recents: [], groups: groups, expanded: []
            )
            #expect(layout.empty == query.empty, "\(query.query)")
            #expect(!layout.loading)
            #expect(layout.sections.map(\.key) == query.sections.map(\.key), "\(query.query)")
            for (app, site) in zip(layout.sections, query.sections) {
                #expect(app.heading == site.heading, "\(query.query) \(site.key)")
                let ids = app.rows.compactMap { row -> String? in
                    switch row {
                    case .destination(let ranked): ranked.destination.id
                    case .result(let result): result.id
                    default: nil
                    }
                }
                #expect(ids == site.ids, "\(query.query) \(site.key)")
                let more = app.rows.compactMap { row -> Int? in
                    if case .more(_, _, let count) = row { return count }
                    return nil
                }
                #expect(more == (site.more > 0 ? [site.more] : []), "\(query.query) \(site.key)")
                let errors = app.rows.compactMap { row -> String? in
                    if case .unavailable(let text) = row { return text }
                    return nil
                }
                #expect(errors == (site.error.map { [$0] } ?? []), "\(query.query) \(site.key)")
            }
            if let rows = query.serverRows, let payload = server[query.normalized] {
                let app = ["books", "weightlifting"].flatMap { payload.groups[$0]?.results ?? [] }
                #expect(app.map(\.id) == rows.map(\.id))
                #expect(app.map { SearchURLs.resolveResultHref($0.href ?? "") } == rows.map(\.href))
            }
        }
    }

    @Test func expandingShowsEveryRow() throws {
        let server = try serverFixture()
        let payload = try #require(server["bench"])
        let groups: [SearchGroup: SearchGroupState] = [
            .books: payload.state(.books), .weightlifting: payload.state(.weightlifting),
            .dad: payload.state(.dad), .publicWriting: .init(status: .success, results: []),
        ]
        let folded = SearchSections.make(normalizedQuery: "bench", recents: [], groups: groups, expanded: [])
        let open = SearchSections.make(normalizedQuery: "bench", recents: [], groups: groups, expanded: ["weightlifting"])
        #expect(folded.sections.first?.rows.count == SearchLayout.groupPreview + 1)
        #expect(open.sections.first?.rows.count == payload.groups["weightlifting"]?.results.count)
    }

    @Test func excerpts() {
        for case_ in vectors.excerpts {
            #expect(SearchExcerpt.make(case_.text, query: case_.query, limit: case_.limit) == case_.excerpt,
                    "\(case_.query)")
        }
    }

    @Test func highlights() {
        for case_ in vectors.highlights {
            #expect(SearchHighlight.parts(case_.text, query: case_.query) == case_.parts,
                    "\(case_.text) / \(case_.query)")
        }
    }

    @Test func resultLinks() {
        for case_ in vectors.hrefs {
            #expect(SearchURLs.resolveResultHref(case_.href) == case_.resolved, "\(case_.href)")
        }
    }

    @Test func recentResults() throws {
        let suite = "search-parity-\(UUID().uuidString)"
        let defaults = try #require(UserDefaults(suiteName: suite))
        defer { defaults.removePersistentDomain(forName: suite) }
        let recents = RecentResults(defaults: defaults)
        for (at, step) in vectors.recents.enumerated() {
            let select = step.select
            let kept = recents.record(
                id: select.id,
                kind: try #require(SearchResult.Kind(rawValue: select.kind)),
                group: try #require(SearchGroup(rawValue: select.group)),
                label: select.label, href: select.href, at: Double(1000 + at)
            )
            #expect(kept == step.recents, "\(select.id)")
            #expect(recents.read().map(\.id) == step.stored, "\(select.id)")
        }
    }

    @Test func emptyQueryShowsRecentsThenPromotedDestinations() {
        let recent = RecentResult(id: "book:bold", kind: .content, label: "Bold",
                                  href: "https://books.chappyasel.com/bold", selectedAt: 1)
        let layout = SearchSections.make(normalizedQuery: "", recents: [recent], groups: [:], expanded: [])
        #expect(layout.sections.map(\.heading) == [SearchLayout.Copy.recent, SearchLayout.Copy.destinations])
        #expect(layout.sections.last?.rows.count == SearchDestination.all.filter(\.promoted).count)
        #expect(!layout.empty && !layout.loading)
    }
}
