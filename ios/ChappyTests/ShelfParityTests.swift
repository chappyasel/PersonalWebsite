import Foundation
import Testing
import UIKit
@testable import Chappy

/// The native shelf against the web shelf. `manifest.json` and
/// `vectors.json` are written by `pnpm generate:books-parity` from the site's
/// own modules (`src/lib/books/parity`), and the site's test suite fails when
/// they drift from it. These tests fail when the app drifts from them.

private final class BundleToken {}

private func load(_ name: String) throws -> Data {
    let url = try #require(Bundle(for: BundleToken.self).url(forResource: name, withExtension: "json"))
    return try Data(contentsOf: url)
}

private let enUS = Locale(identifier: "en_US")

private func close(_ a: Double, _ b: Double) -> Bool { abs(a - b) <= 1e-6 * max(1, abs(a), abs(b)) }

// MARK: - Manifest

struct Manifest: Decodable {
    struct Sort: Decodable {
        struct Option: Decodable { let field, label, defaultOrder: String }
        let `default`: String
        let options: [Option]
        let orderLabels: [String: String]
    }

    struct Sizes: Decodable {
        let `default`: String
        let options: [String]
    }

    struct Filters: Decodable {
        struct Switch: Decodable { let param, label: String }
        struct Mode: Decodable { let mode, label: String }
        let title, clear, tags, minRating: String
        let minRatingStars: [Int]
        let switches: [Switch]
        let tagSortModes: [Mode]
        let defaultTagSortMode: String
        let tagOrder: [String]
    }

    struct URLParams: Decodable {
        struct Param: Decodable { let key: String }
        let origin: String
        let params: [Param]
    }

    struct Sections: Decodable {
        let runtimeBuckets, pageBuckets, colorFamilies: [String]
        let unknownColorLabel: String
    }

    struct Stats: Decodable {
        let metrics, modes, headlines: [String]
        let defaultMetric, defaultMode, allTimeLabel: String
        let metricLabels, statLabels, modeLabels, modeSuffix: [String: String]
        let monthLabels: [String]
    }

    struct Analytics: Decodable {
        struct Visit: Decodable { let event: String; let properties: [String: String] }
        struct Copied: Decodable { let event: String; let properties: [String] }
        let shelfVisit: Visit
        let linkCopied: Copied
    }

    let sort: Sort
    let sizes: Sizes
    let filters: Filters
    let url: URLParams
    let sections: Sections
    let stats: Stats
    let analytics: Analytics
}

@MainActor
struct ShelfManifestTests {
    let manifest: Manifest

    init() throws {
        manifest = try JSONDecoder().decode(Manifest.self, from: load("manifest"))
    }

    @Test func sortMenuMatchesTheSite() {
        #expect(manifest.sort.default == ShelfSortField.finished.rawValue)
        #expect(manifest.sort.options.map(\.field) == ShelfSortField.allCases.map(\.rawValue))
        #expect(manifest.sort.options.map(\.label) == ShelfSortField.allCases.map(\.label))
        #expect(manifest.sort.options.map(\.defaultOrder)
            == ShelfSortField.allCases.map { $0.defaultAscending ? "asc" : "desc" })
        #expect(manifest.sort.orderLabels["asc"] == ShelfSortField.orderLabel(ascending: true))
        #expect(manifest.sort.orderLabels["desc"] == ShelfSortField.orderLabel(ascending: false))
    }

    @Test func sizesMatchTheSite() {
        #expect(manifest.sizes.options == ShelfSize.allCases.map(\.rawValue))
        #expect(manifest.sizes.default == ShelfSize.default.rawValue)
    }

    @Test func filtersMatchTheSite() {
        #expect(manifest.filters.title == ShelfFilterWords.title)
        #expect(manifest.filters.clear == ShelfFilterWords.clear)
        #expect(manifest.filters.tags == ShelfFilterWords.tags)
        #expect(manifest.filters.minRating == ShelfFilterWords.minRating)
        #expect(manifest.filters.minRatingStars == ShelfFilterWords.minRatingStars)
        #expect(manifest.filters.switches.map(\.param) == ShelfSwitch.allCases.map(\.rawValue))
        #expect(manifest.filters.switches.map(\.label) == ShelfSwitch.allCases.map(\.label))
        #expect(manifest.filters.tagSortModes.map(\.mode) == TagSortMode.allCases.map(\.rawValue))
        #expect(manifest.filters.tagSortModes.map(\.label) == TagSortMode.allCases.map(\.label))
        #expect(manifest.filters.defaultTagSortMode == BooksStore.shared.tagSortMode.rawValue)
        #expect(manifest.filters.tagOrder == ShelfLayout.tagOrder)
    }

    @Test func addressMatchesTheSite() {
        #expect(manifest.url.origin == ShelfURL.origin)
        #expect(manifest.url.params.map(\.key) == ShelfParams.keys)
    }

    @Test func sectionLabelsMatchTheSite() {
        #expect(manifest.sections.runtimeBuckets == ShelfLayout.runtimeBuckets)
        #expect(manifest.sections.pageBuckets == ShelfLayout.pageBuckets)
        #expect(manifest.sections.colorFamilies == CoverColor.families)
        #expect(manifest.sections.unknownColorLabel == CoverColor.unknownLabel)
    }

    @Test func statsControlsMatchTheSite() {
        let stats = manifest.stats
        #expect(stats.metrics == ReadingStats.Metric.allCases.map(\.rawValue))
        #expect(stats.modes == ReadingStats.Mode.allCases.map(\.rawValue))
        #expect(stats.headlines == ReadingStats.headlines.map(\.rawValue))
        #expect(stats.defaultMetric == ReadingStats.defaultMetric.rawValue)
        #expect(stats.defaultMode == ReadingStats.defaultMode.rawValue)
        #expect(stats.allTimeLabel == ReadingStats.allTimeLabel)
        #expect(stats.monthLabels == ReadingStats.monthLabels)
        for metric in ReadingStats.Metric.allCases {
            #expect(stats.metricLabels[metric.rawValue] == metric.label)
            #expect(stats.statLabels[metric.rawValue] == metric.statLabel)
        }
        for mode in ReadingStats.Mode.allCases {
            #expect(stats.modeLabels[mode.rawValue] == mode.label)
            #expect(stats.modeSuffix[mode.rawValue] == mode.suffix)
        }
    }

    @Test func analyticsEventsMatchTheSite() throws {
        #expect(manifest.analytics.shelfVisit.event == ShelfAnalytics.shelfVisitEvent)
        #expect(manifest.analytics.shelfVisit.properties == ShelfAnalytics.shelfVisitProperties)
        #expect(manifest.analytics.linkCopied.event == ShelfAnalytics.linkCopiedEvent)
        let payload = ShelfAnalytics.payload(
            event: ShelfAnalytics.linkCopiedEvent,
            properties: ["book_id": "dune", "book_title": "Dune"],
            distinctID: "test", now: Date(timeIntervalSince1970: 0)
        )
        let properties = try #require(payload["properties"] as? [String: Any])
        #expect(Set(manifest.analytics.linkCopied.properties).isSubset(of: Set(properties.keys)))
        #expect(properties["$current_url"] as? String == "https://books.chappyasel.com/")
        #expect(properties["$process_person_profile"] as? Bool == false)
        #expect(payload["event"] as? String == "book_link_copied")
    }

    @Test func readsTheWebViewsPostHogID() throws {
        let value = #"{"distinct_id":"019a-web","$device_id":"019a-web"}"#
            .addingPercentEncoding(withAllowedCharacters: .alphanumerics)!
        let cookie = try #require(HTTPCookie(properties: [
            .name: "ph_\(ShelfAnalytics.projectKey)_posthog", .value: value,
            .domain: ".chappyasel.com", .path: "/",
        ]))
        #expect(ShelfAnalytics.webDistinctID([cookie]) == "019a-web")
        #expect(ShelfAnalytics.webDistinctID([]) == nil)
    }
}

// MARK: - Vectors

struct JSONParams: Decodable {
    var tags: [String]?
    var minRating: Int?
    var hasNotes: Bool?
    var hasSummary: Bool?
    var isReread: Bool?
    var abandoned: Bool?
    var q: String?
    var sort: String?
    var order: String?
    var size: String?
    var sortField: String?
    var sortOrder: String?

    var filters: ShelfFilters {
        ShelfFilters(
            tags: tags ?? [], minRating: minRating, hasNotes: hasNotes,
            hasSummary: hasSummary, isReread: isReread, abandoned: abandoned
        )
    }

    /// The site's serializer skips a key it isn't given, as it skips a default.
    var params: ShelfParams {
        var params = ShelfParams()
        params.tags = tags ?? []
        params.minRating = minRating
        params.hasNotes = hasNotes
        params.hasSummary = hasSummary
        params.isReread = isReread
        params.abandoned = abandoned
        params.q = q ?? ""
        params.sort = sort ?? "finished"
        params.order = order
        params.size = size ?? "M"
        return params
    }
}

struct Vectors: Decodable {
    struct ShelfCase: Decodable { let name: String; let params: JSONParams; let zoomOut: Bool; let ids: [String] }
    struct SearchCase: Decodable { let query: String; let zoomOut: Bool; let ids: [String] }
    struct SortCase: Decodable { let field, order: String; let ids: [String] }
    struct Section: Decodable { let key: String; let countLabel: String?; let ids: [String] }
    struct SectionCase: Decodable { let field, order: String; let sections: [Section] }

    struct Tags: Decodable {
        struct Server: Decodable { let tags: [String]; let categoryBreakdown: [String: Int] }
        struct Item: Decodable { let tag: String; let countLabel: String? }
        struct Mode: Decodable { let mode: String; let tags: [Item] }
        let server: Server
        let modes: [Mode]
        let icons: [String: String]
        let badges: [String: Badge]
        struct Badge: Decodable { let light, dark: Colors }
        struct Colors: Decodable { let bg, fg: [Double] }
    }

    struct URLVectors: Decodable {
        struct Encode: Decodable { let values: JSONParams; let search, href: String }
        struct Decode: Decodable { let search: String; let params: JSONParams }
        struct Shelf: Decodable { let search: String; let zoomOut: Bool; let sections: [Section] }
        let encode: [Encode]
        let decode: [Decode]
        let shelves: [Shelf]
    }

    struct Color: Decodable { let hex: String?; let label, wash, foreground, tone: String }

    struct Stats: Decodable {
        struct Point: Decodable { let label: String; let pages, hours, books, days, fraction: Double }
        struct Delta: Decodable { let pct: Double; let label, prevYear: String }
        struct Pace: Decodable { let books, pages: Double }
        struct Summary: Decodable {
            let years: [String]
            let books, pages, hours, days: Double
            let points: [Point]
            let delta: Delta?
            let pace: Pace?
        }
        struct Headline: Decodable { let metric, value, label: String }
        struct Bar: Decodable { let label: String; let value, projected: Double }
        struct Chart: Decodable { let metric: String; let bars: [Bar] }
        struct Mode: Decodable { let mode: String; let headlines: [Headline]; let charts: [Chart] }
        struct Scope: Decodable {
            let scope, title: String
            let back, forward: String?
            let stats: Summary
            let delta: String?
            let pace: [String]?
            let axisLabels: [String]
            let modes: [Mode]
        }
        struct Format: Decodable {
            struct Value: Decodable { let value: Double; let text: String }
            let metric, mode: String
            let values: [Value]
        }
        struct Tick: Decodable { let value: Double; let text: String }
        struct Opacity: Decodable { let hours, ramp, day: Double }
        struct Heatmap: Decodable {
            struct Month: Decodable { let label: String; let col: Int }
            let year: String
            let cells: [String?]
            let monthCols: [Month]
            let weeks: Int
        }
        let analytics: ReadingAnalytics
        let scopes: [Scope]
        let formats: [Format]
        let axisTicks: [Tick]
        let opacity: [Opacity]
        let heatmaps: [Heatmap]
    }

    let now: String
    let shelf: [ShelfCase]
    let search: [SearchCase]
    let sort: [SortCase]
    let sections: [SectionCase]
    let tags: Tags
    let url: URLVectors
    let color: [Color]
    let stats: Stats
}

struct Fixture: Decodable {
    let now: String
    let books: [ShelfBook]
}

@MainActor
struct ShelfVectorTests {
    let vectors: Vectors
    let books: [ShelfBook]
    let now: Date

    init() throws {
        vectors = try JSONDecoder().decode(Vectors.self, from: load("vectors"))
        let fixture = try JSONDecoder().decode(Fixture.self, from: load("fixture"))
        books = fixture.books
        now = try #require(ShelfLayout.parseISO(vectors.now))
    }

    private func ids(_ list: [ShelfBook]) -> [String] { list.map(\.id) }

    private func field(_ raw: String) throws -> ShelfSortField { try #require(ShelfSortField(rawValue: raw)) }

    private var everyBook: [ShelfBook] {
        ShelfLayout.shelf(books, filters: ShelfFilters(abandoned: true))
    }

    @Test func narrowsLikeTheSite() {
        for item in vectors.shelf {
            #expect(
                ids(ShelfLayout.shelf(books, filters: item.params.filters, zoomOut: item.zoomOut)) == item.ids,
                "\(item.name), zoomed out: \(item.zoomOut)"
            )
        }
    }

    @Test func searchesLikeTheSite() {
        for item in vectors.search {
            #expect(
                ids(ShelfLayout.search(everyBook, query: item.query, zoomOut: item.zoomOut)) == item.ids,
                "\"\(item.query)\", zoomed out: \(item.zoomOut)"
            )
        }
    }

    @Test func sortsLikeTheSite() throws {
        for item in vectors.sort {
            let sorted = ShelfLayout.sorted(
                everyBook, by: try field(item.field), ascending: item.order == "asc", now: now, locale: enUS
            )
            #expect(ids(sorted) == item.ids, "\(item.field) \(item.order)")
        }
    }

    @Test func groupsAndCountsLikeTheSite() throws {
        for item in vectors.sections {
            let sortField = try field(item.field)
            let ascending = item.order == "asc"
            let sorted = ShelfLayout.sorted(everyBook, by: sortField, ascending: ascending, now: now, locale: enUS)
            let sections = ShelfLayout.sections(sorted, by: sortField, ascending: ascending, now: now, locale: enUS)
            #expect(sections.map(\.id) == item.sections.map(\.key), "\(item.field) \(item.order)")
            #expect(sections.map(\.countLabel) == item.sections.compactMap(\.countLabel), "\(item.field) \(item.order)")
            #expect(sections.map { ids($0.books) } == item.sections.map(\.ids), "\(item.field) \(item.order)")
        }
    }

    @Test func listsTagsLikeTheSite() throws {
        let server = vectors.tags.server
        for item in vectors.tags.modes {
            let mode = try #require(TagSortMode(rawValue: item.mode))
            let tags = ShelfLayout.filterTags(server.tags, mode: mode, counts: server.categoryBreakdown)
            #expect(tags == item.tags.map(\.tag), "\(item.mode)")
            #expect(
                tags.map { ShelfLayout.tagCountLabel(server.categoryBreakdown[$0] ?? 0) } == item.tags.map(\.countLabel),
                "\(item.mode)"
            )
        }
        // Offline, the app counts the shelf as the server's query does.
        #expect(ShelfTagStats.counted(books).counts == server.categoryBreakdown)
        // Each tag's row carries its badge's icon, and the catalog has it.
        for (tag, icon) in vectors.tags.icons {
            #expect(ShelfLayout.tagIcon(tag) == icon, "\(tag)")
            #expect(UIImage(named: Icon.bold(icon)) != nil, "no asset for \(icon)")
        }
        // And its badge's colours in both themes.
        let hsl = { (c: TagBadge.HSL) in [c.hue, c.saturation, c.lightness] }
        for (tag, badge) in vectors.tags.badges {
            for (dark, want) in [(false, badge.light), (true, badge.dark)] {
                let got = TagBadge.colors(tag, dark: dark)
                #expect(hsl(got.bg) == want.bg && hsl(got.fg) == want.fg, "\(tag) dark: \(dark)")
            }
        }
    }

    @Test func writesAddressesLikeTheSite() {
        for item in vectors.url.encode {
            #expect(ShelfURL.search(item.values.params) == item.search)
            #expect(ShelfURL.href(item.values.params) == item.href)
        }
    }

    @Test func readsAddressesLikeTheSite() {
        for item in vectors.url.decode {
            let params = ShelfURL.params(fromQuery: item.search)
            let expected = item.params
            #expect(params.tags == expected.tags, "\(item.search)")
            #expect(params.minRating == expected.minRating, "\(item.search)")
            #expect(params.hasNotes == expected.hasNotes, "\(item.search)")
            #expect(params.hasSummary == expected.hasSummary, "\(item.search)")
            #expect(params.isReread == expected.isReread, "\(item.search)")
            #expect(params.abandoned == expected.abandoned, "\(item.search)")
            #expect(params.q == expected.q, "\(item.search)")
            #expect(params.sort == expected.sort, "\(item.search)")
            #expect(params.order == expected.order, "\(item.search)")
            #expect(params.size == expected.size, "\(item.search)")
            let sort = params.resolvedSort
            #expect(sort.field.rawValue == expected.sortField, "\(item.search)")
            #expect((sort.ascending ? "asc" : "desc") == expected.sortOrder, "\(item.search)")
        }
    }

    @Test func linkedShelvesLookLikeTheSite() {
        for item in vectors.url.shelves {
            let params = ShelfURL.params(fromQuery: item.search)
            let sort = params.resolvedSort
            let shelf = ShelfLayout.shelf(books, filters: params.filters, zoomOut: item.zoomOut)
            let shown = ShelfLayout.search(shelf, query: params.q, zoomOut: item.zoomOut)
            let sorted = ShelfLayout.sorted(shown, by: sort.field, ascending: sort.ascending, now: now, locale: enUS)
            let sections = ShelfLayout.sections(sorted, by: sort.field, ascending: sort.ascending, now: now, locale: enUS)
            #expect(sections.map(\.id) == item.sections.map(\.key), "\(item.search)")
            #expect(sections.map { ids($0.books) } == item.sections.map(\.ids), "\(item.search)")
        }
    }

    /// The app's controls write what the site's would: a picked field's own
    /// direction leaves `order` out, as `BookSort` does.
    @Test func shelfStateBecomesTheSitesParameters() {
        let picked = ShelfParams(
            filters: ShelfFilters(tags: ["AI"]), query: "", sortField: .title, ascending: true, size: .M
        )
        #expect(ShelfURL.search(picked) == "?tags=AI&sort=title")
        let flipped = ShelfParams(filters: ShelfFilters(), query: "", sortField: .finished, ascending: true, size: .L)
        #expect(ShelfURL.search(flipped) == "?order=asc&size=L")
        let round = ShelfURL.params(fromQuery: ShelfURL.search(picked))
        #expect(round.filters == ShelfFilters(tags: ["AI"]))
        #expect(round.resolvedSort.field == .title)
        #expect(round.resolvedSort.ascending)
    }

    @Test func colorsLikeTheSite() {
        func hex(_ c: CoverColor.RGB) -> String {
            "#" + [c.r, c.g, c.b].map { String(format: "%02x", Int((min(255, max(0, $0)) + 0.5).rounded(.down))) }.joined()
        }
        for item in vectors.color {
            #expect(CoverColor.label(item.hex) == item.label, "\(item.hex ?? "nil")")
            let palette = CoverColor.palette(item.hex)
            #expect(hex(palette.wash) == item.wash, "\(item.hex ?? "nil")")
            #expect(hex(palette.foreground) == item.foreground, "\(item.hex ?? "nil")")
            #expect((palette.isLight ? "light" : "dark") == item.tone, "\(item.hex ?? "nil")")
        }
    }

    // MARK: Reading stats

    @Test func readingStatsMatchTheSite() throws {
        let analytics = vectors.stats.analytics
        for item in vectors.stats.scopes {
            let summary = ReadingStats.summary(analytics, scope: item.scope, now: now)
            let expected = item.stats
            #expect(summary.years == expected.years)
            #expect(close(summary.books, expected.books), "\(item.scope) books")
            #expect(close(summary.pages, expected.pages), "\(item.scope) pages")
            #expect(close(summary.hours, expected.hours), "\(item.scope) hours")
            #expect(close(summary.days, expected.days), "\(item.scope) days")
            #expect(summary.points.map(\.label) == expected.points.map(\.label))
            for (a, b) in zip(summary.points, expected.points) {
                #expect(close(a.pages, b.pages) && close(a.hours, b.hours) && close(a.books, b.books)
                    && close(a.days, b.days) && close(a.fraction, b.fraction), "\(item.scope) \(a.label)")
            }
            #expect((summary.delta == nil) == (expected.delta == nil), "\(item.scope) delta")
            if let a = summary.delta, let b = expected.delta {
                #expect(close(a.pct, b.pct) && a.label == b.label && a.prevYear == b.prevYear, "\(item.scope) delta")
            }
            #expect((summary.pace == nil) == (expected.pace == nil), "\(item.scope) pace")
            if let a = summary.pace, let b = expected.pace {
                #expect(close(a.books, b.books) && close(a.pages, b.pages), "\(item.scope) pace")
            }
            #expect(ReadingStats.scopeTitle(item.scope) == item.title)
            #expect(ReadingStats.step(summary.years, scope: item.scope, forward: false) == item.back, "\(item.scope) back")
            #expect(ReadingStats.step(summary.years, scope: item.scope, forward: true) == item.forward, "\(item.scope) forward")
            #expect(ReadingStats.deltaText(summary) == item.delta, "\(item.scope) delta text")
            let pace = ReadingStats.paceParts(summary, locale: enUS)
            #expect(pace.map { [$0.0, $0.1] } == item.pace, "\(item.scope) pace text")
            #expect(summary.points.map { ReadingStats.axisLabel(scope: item.scope, label: $0.label) } == item.axisLabels)

            for modeCase in item.modes {
                let mode = try #require(ReadingStats.Mode(rawValue: modeCase.mode))
                for headline in modeCase.headlines {
                    let metric = try #require(ReadingStats.Metric(rawValue: headline.metric))
                    let ours = ReadingStats.headline(summary, metric: metric, mode: mode, locale: enUS)
                    #expect(ours.value == headline.value, "\(item.scope) \(mode) \(metric)")
                    #expect(ours.label == headline.label, "\(item.scope) \(mode) \(metric)")
                }
                for chart in modeCase.charts {
                    let metric = try #require(ReadingStats.Metric(rawValue: chart.metric))
                    let bars = ReadingStats.chart(summary, metric: metric, mode: mode)
                    #expect(bars.map(\.label) == chart.bars.map(\.label))
                    for (a, b) in zip(bars, chart.bars) {
                        #expect(close(a.value, b.value) && close(a.projected, b.projected),
                                "\(item.scope) \(mode) \(metric) \(a.label)")
                    }
                }
            }
        }
    }

    @Test func formatsNumbersLikeTheSite() throws {
        for format in vectors.stats.formats {
            let metric = try #require(ReadingStats.Metric(rawValue: format.metric))
            let mode = try #require(ReadingStats.Mode(rawValue: format.mode))
            for value in format.values {
                #expect(ReadingStats.formatMetric(metric, mode: mode, value: value.value, locale: enUS) == value.text,
                        "\(metric) \(mode) \(value.value)")
            }
        }
        for tick in vectors.stats.axisTicks {
            #expect(ReadingStats.axisTick(tick.value) == tick.text)
        }
        for item in vectors.stats.opacity {
            #expect(ReadingStats.rampOpacity(item.hours) == item.ramp)
            #expect(ReadingStats.dayOpacity(item.hours) == item.day)
        }
    }

    @Test func laysOutHeatmapsLikeTheSite() {
        for item in vectors.stats.heatmaps {
            let grid = ReadingStats.heatmap(year: item.year, now: now)
            #expect(grid.weeks == item.weeks, "\(item.year)")
            #expect(grid.cells == item.cells, "\(item.year)")
            #expect(grid.monthCols.map(\.label) == item.monthCols.map(\.label))
            #expect(grid.monthCols.map(\.col) == item.monthCols.map(\.col), "\(item.year)")
        }
    }
}
