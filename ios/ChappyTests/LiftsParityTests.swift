import Foundation
import Testing
@testable import Chappy

/// The native Lifts tab against the web dashboard. `lifts-manifest.json`
/// and `lifts-vectors.json` are written by `pnpm generate:lifts-parity`
/// from the site's own modules (`src/lib/weightlifting/parity`), from real
/// answers saved in `lifts-fixture.json`. The site's suite fails when they
/// drift from it; these tests fail when the app drifts from them.

private final class LiftsBundleToken {}

private func loadJSON(_ name: String) throws -> Data {
    let url = try #require(Bundle(for: LiftsBundleToken.self).url(forResource: name, withExtension: "json"))
    return try Data(contentsOf: url)
}

private let enUS = Locale(identifier: "en_US")

private func near(_ a: Double, _ b: Double, _ tolerance: Double = 1e-6) -> Bool {
    abs(a - b) <= tolerance * max(1, abs(a), abs(b))
}

private func date(_ iso: String) -> Date { LiftsDashboard.parseISO(iso)! }

/// The zone the vectors were made in.
private let pacific = TimeZone(identifier: "America/Los_Angeles")!
private let pacificCalendar: Calendar = {
    var calendar = Calendar(identifier: .gregorian)
    calendar.timeZone = pacific
    return calendar
}()

// MARK: - Fixture

private struct LiftsFixture: Decodable {
    let now: String
    let earlyNow: String
    let analytics: TrainingAnalytics
    let categoryVolume: [CategoryVolumeRow]
    let splits: TrainingSplits
    let stats: LiftsStats
    let topExercises: [TopExercise]
    let records: [PersonalRecord]
    let progression: [ProgressionRow]
    let calendar: [CalendarDay]
    let directory: [DirectoryEntry]
    let syncStatus: SyncStatus
}

// MARK: - Manifest

private struct LiftsManifest: Decodable {
    struct Dashboard: Decodable {
        struct Story: Decodable { let before, link, after, href: String }
        struct Section: Decodable { let id, title, icon: String }
        let title: String
        let story: Story
        let sections: [Section]
        let errorLabels: [String: String]
    }

    struct History: Decodable {
        let metrics, modes, summaryMetrics: [String]
        let defaultMetric, defaultMode, storagePrefix, allTimeLabel, pacificNote: String
        let metricLabels, modeLabels, modeSuffix, todRanges: [String: String]
        let monthLabels, dowLabels, dowColors, todLabels, todColors: [String]
    }

    struct Featured: Decodable {
        let labels: [String: String]
        let defaultExercises, baseNameLifts: [String]
    }

    struct Progression: Decodable {
        struct Range: Decodable { let label: String; let months: Int }
        struct Mode: Decodable { let label, value: String }
        let timeRanges: [Range]
        let chartModes: [Mode]
        let defaultMode: [String: String]
        let labels: [String: String]
        let addLimit: Int
    }

    struct CalendarWords: Decodable { let monthNames, dayHeaders: [String] }

    struct Directory: Decodable {
        struct Sort: Decodable { let key, label: String }
        let sorts: [Sort]
        let defaultSort: String
        let pageSize: Int
        let labels: [String: String]
    }

    struct URLParams: Decodable { let origin: String; let params, modes: [String] }

    struct Analytics: Decodable {
        struct Visit: Decodable { let event: String; let properties: [String: String] }
        let visit: Visit
    }

    let dashboard: Dashboard
    let categoryColors: [String: String]
    let history: History
    let featured: Featured
    let progression: Progression
    let calendar: CalendarWords
    let directory: Directory
    let url: URLParams
    let analytics: Analytics
}

// MARK: - Vectors

private struct LiftsVectors: Decodable {
    struct History: Decodable {
        struct Summary: Decodable {
            struct Item: Decodable { let metric, label, value: String; let unit, subline: String? }
            let mode: String
            let items: [Item]
        }

        struct Chart: Decodable {
            struct Bar: Decodable {
                struct Row: Decodable { let key, value: String }
                let label, axisLabel, total: String
                let value, projected: Double
                let segments: [Double]
                let topKey: String?
                let tooltip: [Row]
                let projectedTotal: String?
            }

            struct Legend: Decodable { let key, value: String }
            let metric, mode, totalLabel: String
            let bars: [Bar]
            let keys: [String]
            let legend: [Legend]
        }

        struct Delta: Decodable { let pct: Double; let label, prevYear: String }

        struct Scope: Decodable {
            let scope, title, forwardLabel: String
            let back, forward, deltaText, paceText: String?
            let years: [String]
            let days: Double
            let delta: Delta?
            let summaries: [Summary]
            let charts: [Chart]
        }

        struct Format: Decodable { let value: Double; let metric, mode, text: String }
        struct Short: Decodable { let value: Double; let text: String }
        struct Step: Decodable { let years: [String]; let scope: String; let back, forward: String? }

        let categories: [String]
        let scopes: [Scope]
        let formats: [Format]
        let volumeShort: [Short]
        let axisTicks: [Short]
        let steps: [Step]
    }

    struct Progression: Decodable {
        struct Point: Decodable {
            let date: String
            let total: Double?
            let prCount: Int?
            let trendTotal: Double?
            let values: [String: Double]?
        }

        struct Dated: Decodable { let date: String; let total: Double }
        struct Stat: Decodable { let label, value: String }

        struct Trend: Decodable {
            let a, b, c, currentTotal, ratePerYear: Double
            let julyPoints: [Dated]
            let target: Dated?
            let firstDate: String
            let stats: [Stat]
        }

        struct Case: Decodable {
            let name, mode, now, cutoff: String
            let range: Int
            let selected: [String]
            let points: [Point]
            let trendline: Trend?
        }

        struct FitCase: Decodable {
            struct Fit: Decodable { let a, b, c: Double }
            let xs, ys: [Double]
            let fit: Fit?
        }

        struct Pair: Decodable { let name, short: String }
        struct DateText: Decodable { let date, short, full: String }
        struct Years: Decodable { let dates: [String]; let years: [Int] }
        struct Count: Decodable { let n: Int; let text: String }
        struct Category: Decodable { let exercise, category: String }

        let cases: [Case]
        let empty: Int
        let fits: [FitCase]
        let shortNames: [Pair]
        let dates: [DateText]
        let yearLines: [Years]
        let countLabels: [Count]
        let explainers: [Count]
        let categories: [Category]
    }

    struct Picker: Decodable {
        struct Toggle: Decodable { let selected: [String]; let name: String; let result: [String] }
        struct Add: Decodable { let selected: [String]; let search: String; let result: [String] }
        let toggles: [Toggle]
        let adds: [Add]
    }

    struct CalendarCase: Decodable {
        struct Month: Decodable { let year, month: Int; let cells: [Int] }
        struct Bounds: Decodable { let earliest: String?; let min, max: Int }
        struct Day: Decodable {
            struct Row: Decodable { let category: String; let count: Int }
            let date: String
            let breakdown: [Row]
            let label: String?
        }

        let months: [Month]
        let bounds: [Bounds]
        let days: [Day]
    }

    struct Featured: Decodable {
        struct Row: Decodable { let name, category, instances, oneRM, set: String; let slug: String? }
        let selected: [String]
        let rows: [Row]
    }

    struct Sync: Decodable {
        struct Result: Decodable { let line: String; let failed: Bool; let details: [String] }
        let name, now: String
        let data: SyncStatus
        let result: Result?
    }

    struct Directory: Decodable {
        struct Filter: Decodable { let query, category, sort: String; let result: [String] }
        struct LastUsed: Decodable { let ts, text: String }
        struct Count: Decodable { let n: Int; let count, instances: String }
        let categories: [String]
        let filters: [Filter]
        let lastUsed: [LastUsed]
        let counts: [Count]
    }

    struct URLCase: Decodable {
        struct Values: Decodable { let exercises: [String]?; let mode: String?; let range, year: Int? }
        struct Encode: Decodable { let values: Values; let query: String }
        struct Decode: Decodable {
            let query: String
            let exercises: [String]
            let mode: String?
            let range: Int
            let year: Int?
        }

        let encode: [Encode]
        let decode: [Decode]
    }

    let history: History
    let progression: Progression
    let picker: Picker
    let calendar: CalendarCase
    let featured: [Featured]
    let sync: [Sync]
    let directory: Directory
    let url: URLCase
}

@MainActor
struct LiftsParityTests {
    private let manifest: LiftsManifest
    private let vectors: LiftsVectors
    private let fixture: LiftsFixture

    init() throws {
        manifest = try JSONDecoder().decode(LiftsManifest.self, from: loadJSON("lifts-manifest"))
        vectors = try JSONDecoder().decode(LiftsVectors.self, from: loadJSON("lifts-vectors"))
        fixture = try JSONDecoder().decode(LiftsFixture.self, from: loadJSON("lifts-fixture"))
    }

    // MARK: Words

    @Test func dashboardWords() {
        let d = manifest.dashboard
        #expect(LiftsDashboard.title == d.title)
        #expect(LiftsDashboard.Story.before == d.story.before)
        #expect(LiftsDashboard.Story.link == d.story.link)
        #expect(LiftsDashboard.Story.after == d.story.after)
        #expect(LiftsDashboard.Story.href.absoluteString == d.story.href)
        #expect(LiftsDashboard.Section.allCases.map(\.rawValue) == d.sections.map(\.id))
        #expect(LiftsDashboard.Section.allCases.map(\.title) == d.sections.map(\.title))
        #expect(LiftsDashboard.Section.allCases.map(\.icon) == d.sections.map(\.icon))
        for section in LiftsDashboard.Section.allCases {
            #expect(section.errorLabel == d.errorLabels[section.rawValue])
        }
        #expect(LiftsDashboard.categoryColors == manifest.categoryColors)
        #expect(LiftsDashboard.defaultExercises == manifest.featured.defaultExercises)
        #expect(LiftsDashboard.baseNameLifts == manifest.featured.baseNameLifts)
        #expect(LiftsDashboard.FeaturedLabels.exercise == manifest.featured.labels["exercise"])
        #expect(LiftsDashboard.FeaturedLabels.oneRM == manifest.featured.labels["oneRM"])
        #expect(LiftsDashboard.FeaturedLabels.empty == manifest.featured.labels["empty"])
        #expect(LiftsDashboard.calendarDayHeaders == manifest.calendar.dayHeaders)
        #expect(ReadingStats.monthLabels == manifest.calendar.monthNames)
        #expect(LiftsDashboard.origin == manifest.url.origin)
        #expect(StrengthProgression.Mode.allCases.map(\.rawValue) == manifest.url.modes)
        #expect(LiftsAnalytics.visitEvent == manifest.analytics.visit.event)
        #expect(LiftsAnalytics.visitProperties == manifest.analytics.visit.properties)
    }

    @Test func historyWords() {
        let h = manifest.history
        #expect(TrainingHistory.Metric.allCases.map(\.rawValue) == h.metrics)
        #expect(TrainingHistory.Mode.allCases.map(\.rawValue) == h.modes)
        #expect(TrainingHistory.summaryMetrics == h.summaryMetrics)
        #expect(TrainingHistory.defaultMetric.rawValue == h.defaultMetric)
        #expect(TrainingHistory.defaultMode.rawValue == h.defaultMode)
        #expect(TrainingHistory.storagePrefix == h.storagePrefix)
        #expect(TrainingHistory.allTimeLabel == h.allTimeLabel)
        #expect(TrainingHistory.pacificNote == h.pacificNote)
        #expect(TrainingHistory.metricLabels == h.metricLabels)
        for mode in TrainingHistory.Mode.allCases {
            #expect(mode.label == h.modeLabels[mode.rawValue])
            #expect(mode.suffix == h.modeSuffix[mode.rawValue])
        }
        #expect(TrainingHistory.todRanges == h.todRanges)
        #expect(TrainingHistory.dowLabels == h.dowLabels)
        #expect(TrainingHistory.todLabels == h.todLabels)
        #expect((0..<7).map(TrainingHistory.dowColor) == h.dowColors)
        #expect((0..<5).map(TrainingHistory.todColor) == h.todColors)
    }

    @Test func progressionWords() {
        let p = manifest.progression
        #expect(StrengthProgression.timeRanges.map(\.label) == p.timeRanges.map(\.label))
        #expect(StrengthProgression.timeRanges.map(\.months) == p.timeRanges.map(\.months))
        #expect(StrengthProgression.Mode.allCases.map(\.label) == p.chartModes.map(\.label))
        #expect(StrengthProgression.phoneDefaultMode.rawValue == p.defaultMode["phone"])
        #expect(StrengthProgression.addLimit == p.addLimit)
        let labels = StrengthProgression.Labels.self
        let mine: [String: String] = [
            "add": labels.add, "searchPlaceholder": labels.searchPlaceholder, "noMatches": labels.noMatches,
            "emptySelection": labels.emptySelection, "noData": labels.noData, "axis": labels.axis,
            "aggregateAxis": labels.aggregateAxis, "prAxis": labels.prAxis, "total": labels.total,
            "prCount": labels.prCount, "trendline": labels.trendline, "target": labels.target,
        ]
        #expect(mine == p.labels)
    }

    @Test func directoryWords() {
        let d = manifest.directory
        #expect(LiftsDashboard.DirectorySort.allCases.map(\.rawValue) == d.sorts.map(\.key))
        #expect(LiftsDashboard.DirectorySort.allCases.map(\.label) == d.sorts.map(\.label))
        #expect(d.defaultSort == "recent")
        #expect(LiftsDashboard.directoryPageSize == d.pageSize)
        let l = LiftsDashboard.DirectoryLabels.self
        let mine: [String: String] = [
            "search": l.search, "allCategories": l.allCategories, "category": l.category, "sort": l.sort,
            "showMore": l.showMore, "noMatches": l.noMatches, "empty": l.empty,
        ]
        #expect(mine == d.labels)
    }

    // MARK: Training History

    @Test func trainingHistory() throws {
        let now = date(fixture.now)
        let indexes = TrainingHistory.indexes(categoryVolume: fixture.categoryVolume, splits: fixture.splits)
        #expect(indexes.categories == vectors.history.categories)
        let firstWeek = fixture.analytics.weekly.first?.period
        for v in vectors.history.scopes {
            let stats = TrainingHistory.stats(fixture.analytics, scope: v.scope, now: now)
            #expect(TrainingHistory.scopeTitle(v.scope) == v.title, "\(v.scope)")
            #expect(stats.years == v.years, "\(v.scope)")
            #expect(near(stats.days, v.days), "\(v.scope) days")
            #expect(TrainingHistory.step(stats.years, scope: v.scope, forward: false) == v.back, "\(v.scope)")
            #expect(TrainingHistory.step(stats.years, scope: v.scope, forward: true) == v.forward, "\(v.scope)")
            #expect(TrainingHistory.forwardLabel(stats.years, scope: v.scope) == v.forwardLabel, "\(v.scope)")
            #expect(stats.delta?.label == v.delta?.label, "\(v.scope) delta")
            #expect(stats.delta?.prevYear == v.delta?.prevYear, "\(v.scope) delta")
            if let a = stats.delta, let b = v.delta { #expect(near(a.pct, b.pct), "\(v.scope) pct") }
            #expect(TrainingHistory.deltaText(stats) == v.deltaText, "\(v.scope)")
            #expect(TrainingHistory.paceText(stats) == v.paceText, "\(v.scope)")
            for summary in v.summaries {
                let mode = try #require(TrainingHistory.Mode(rawValue: summary.mode))
                let items = TrainingHistory.summary(stats, scope: v.scope, mode: mode, firstWeek: firstWeek, now: now, locale: enUS)
                #expect(items.map(\.metric) == summary.items.map(\.metric))
                #expect(items.map(\.label) == summary.items.map(\.label), "\(v.scope) \(summary.mode)")
                #expect(items.map(\.value) == summary.items.map(\.value), "\(v.scope) \(summary.mode)")
                #expect(items.map(\.unit) == summary.items.map(\.unit), "\(v.scope) \(summary.mode)")
                #expect(items.map(\.subline) == summary.items.map(\.subline), "\(v.scope) \(summary.mode)")
            }
            for chart in v.charts {
                let metric = try #require(TrainingHistory.Metric(rawValue: chart.metric))
                let mode = try #require(TrainingHistory.Mode(rawValue: chart.mode))
                let where_ = "\(v.scope) \(chart.metric) \(chart.mode)"
                #expect(TrainingHistory.totalLabel(metric, mode: mode) == chart.totalLabel)
                let bars = TrainingHistory.chart(stats, indexes: indexes, metric: metric, mode: mode)
                #expect(bars.map(\.label) == chart.bars.map(\.label), "\(where_)")
                #expect((bars.first?.segments.map(\.key) ?? []) == chart.keys, "\(where_)")
                for (bar, want) in zip(bars, chart.bars) {
                    #expect(TrainingHistory.axisLabel(scope: v.scope, label: bar.label) == want.axisLabel)
                    #expect(near(bar.value, want.value), "\(where_) \(bar.label) value")
                    #expect(near(bar.projected, want.projected), "\(where_) \(bar.label) projected")
                    #expect(bar.segments.count == want.segments.count)
                    for (s, w) in zip(bar.segments, want.segments) {
                        #expect(near(s.value, w), "\(where_) \(bar.label) \(s.key)")
                    }
                    #expect(bar.topKey == want.topKey, "\(where_) \(bar.label)")
                    let rows = TrainingHistory.tooltipRows(bar, metric: metric)
                    #expect(rows.map(\.key) == want.tooltip.map(\.key), "\(where_) \(bar.label)")
                    #expect(
                        rows.map { TrainingHistory.formatMetric(metric.rawValue, mode: mode, value: $0.value, locale: enUS) }
                            == want.tooltip.map(\.value),
                        "\(where_) \(bar.label)"
                    )
                    #expect(TrainingHistory.formatMetric(metric.rawValue, mode: mode, value: bar.value, locale: enUS) == want.total)
                    let projected = bar.projected > 0
                        ? TrainingHistory.formatMetric(metric.rawValue, mode: mode, value: bar.value + bar.projected, locale: enUS)
                        : nil
                    #expect(projected == want.projectedTotal, "\(where_) \(bar.label)")
                }
                let legend = TrainingHistory.legend(stats, indexes: indexes, metric: metric)
                #expect(legend.keys == chart.legend.map(\.key), "\(where_)")
                #expect(
                    legend.keys.map {
                        TrainingHistory.legendValue(stats, total: legend.totals[$0] ?? 0, metric: metric, mode: mode, locale: enUS)
                    } == chart.legend.map(\.value),
                    "\(where_)"
                )
            }
        }
    }

    @Test func historyFormats() {
        for f in vectors.history.formats {
            let mode = TrainingHistory.Mode(rawValue: f.mode)!
            #expect(TrainingHistory.formatMetric(f.metric, mode: mode, value: f.value, locale: enUS) == f.text, "\(f.metric) \(f.mode) \(f.value)")
        }
        for s in vectors.history.volumeShort {
            #expect(TrainingHistory.volumeShort(s.value, locale: enUS) == s.text, "\(s.value)")
        }
        for t in vectors.history.axisTicks {
            #expect(TrainingHistory.axisTick(t.value) == t.text, "\(t.value)")
        }
        for s in vectors.history.steps {
            #expect(TrainingHistory.step(s.years, scope: s.scope, forward: false) == s.back)
            #expect(TrainingHistory.step(s.years, scope: s.scope, forward: true) == s.forward)
        }
    }

    // MARK: Strength Progression

    @Test func progressionSeries() throws {
        for c in vectors.progression.cases {
            let now = date(c.now)
            let today = StrengthProgression.isoDay(now)
            let rows = fixture.progression.filter { c.selected.contains($0.exercise) && $0.date <= today }
            let mode = try #require(StrengthProgression.Mode(rawValue: c.mode))
            #expect(StrengthProgression.rangeCutoff(c.range, now: now, calendar: pacificCalendar) == c.cutoff, "\(c.name)")
            let series = StrengthProgression.series(rows, selected: c.selected, range: c.range, mode: mode, now: now, calendar: pacificCalendar)
            switch series {
            case .aggregate(let points, let trendline):
                #expect(c.mode == "aggregate", "\(c.name)")
                #expect(points.map(\.date) == c.points.map(\.date), "\(c.name) dates")
                for (p, w) in zip(points, c.points) {
                    #expect(p.total.map { near($0, w.total ?? .nan) } ?? (w.total == nil), "\(c.name) \(p.date) total")
                    #expect(p.prCount == w.prCount, "\(c.name) \(p.date) prs")
                    #expect(p.trendTotal.map { near($0, w.trendTotal ?? .nan) } ?? (w.trendTotal == nil), "\(c.name) \(p.date) trend")
                }
                #expect((trendline == nil) == (c.trendline == nil), "\(c.name) trendline")
                if let t = trendline, let w = c.trendline {
                    #expect(near(t.fit.a, w.a, 1e-4), "\(c.name) a")
                    #expect(near(t.fit.b, w.b, 1e-4), "\(c.name) b")
                    #expect(near(t.fit.c, w.c, 1e-4), "\(c.name) c")
                    #expect(t.julyPoints.map(\.date) == w.julyPoints.map(\.date), "\(c.name)")
                    #expect(t.julyPoints.map(\.total) == w.julyPoints.map(\.total), "\(c.name)")
                    #expect(t.target.date == w.target?.date, "\(c.name)")
                    #expect(t.target.total == w.target?.total, "\(c.name)")
                    #expect(near(t.currentTotal, w.currentTotal), "\(c.name)")
                    #expect(near(t.ratePerYear, w.ratePerYear, 1e-4), "\(c.name)")
                    #expect(t.firstDate == w.firstDate, "\(c.name)")
                    let stats = StrengthProgression.aggregateStats(t, locale: enUS)
                    #expect(stats.map(\.label) == w.stats.map(\.label), "\(c.name)")
                    #expect(stats.map(\.value) == w.stats.map(\.value), "\(c.name)")
                }
            case .lines(let points, _):
                #expect(c.mode != "aggregate", "\(c.name)")
                #expect(points.map(\.date) == c.points.map(\.date), "\(c.name) dates")
                for (p, w) in zip(points, c.points) {
                    #expect(p.values == (w.values ?? [:]), "\(c.name) \(p.date)")
                }
            }
        }
        let empty = StrengthProgression.series([], selected: ["Deadlifts"], range: 0, mode: .aggregate)
        #expect(empty.dates.count == vectors.progression.empty)
    }

    @Test func progressionHelpers() {
        let p = vectors.progression
        for f in p.fits {
            let fit = StrengthProgression.fitAsymptotic(xs: f.xs, ys: f.ys)
            #expect((fit == nil) == (f.fit == nil), "\(f.ys)")
            if let fit, let w = f.fit {
                #expect(near(fit.a, w.a, 1e-4), "\(f.ys) a")
                #expect(near(fit.b, w.b, 1e-4), "\(f.ys) b")
                #expect(near(fit.c, w.c, 1e-4), "\(f.ys) c")
            }
        }
        for s in p.shortNames { #expect(StrengthProgression.shortenName(s.name) == s.short) }
        for d in p.dates {
            #expect(StrengthProgression.shortDate(d.date) == d.short)
            #expect(StrengthProgression.fullDate(d.date) == d.full)
        }
        for y in p.yearLines { #expect(StrengthProgression.yearLines(y.dates) == y.years) }
        for c in p.countLabels { #expect(StrengthProgression.exerciseCountLabel(c.n) == c.text) }
        for e in p.explainers { #expect(StrengthProgression.explainer(e.n) == e.text) }
        for c in p.categories {
            #expect(StrengthProgression.category(of: c.exercise, exercises: fixture.topExercises) == c.category)
        }
    }

    @Test func picker() {
        for t in vectors.picker.toggles {
            #expect(StrengthProgression.toggle(t.selected, t.name, exercises: fixture.topExercises) == t.result, "\(t.name)")
        }
        for a in vectors.picker.adds {
            #expect(
                StrengthProgression.addable(fixture.topExercises, selected: a.selected, search: a.search).map(\.displayName)
                    == a.result,
                "\(a.search)"
            )
        }
    }

    // MARK: Dashboard

    @Test func calendar() {
        for m in vectors.calendar.months {
            #expect(LiftsDashboard.monthCells(year: m.year, month: m.month).map(\.day) == m.cells, "\(m.year)-\(m.month)")
        }
        for b in vectors.calendar.bounds {
            let bounds = LiftsDashboard.calendarBounds(earliest: b.earliest, now: date(fixture.now), calendar: pacificCalendar)
            #expect(bounds.min == b.min)
            #expect(bounds.max == b.max)
        }
        let byDate = Dictionary(fixture.calendar.map { ($0.date, $0.categories) }, uniquingKeysWith: { a, _ in a })
        for d in vectors.calendar.days {
            let rows = LiftsDashboard.breakdown(byDate[d.date])
            #expect(rows.map(\.category) == d.breakdown.map(\.category), "\(d.date)")
            #expect(rows.map(\.count) == d.breakdown.map(\.count), "\(d.date)")
            #expect(LiftsDashboard.dayLabel(d.date, byDate[d.date]) == d.label, "\(d.date)")
        }
    }

    @Test func featured() {
        for f in vectors.featured {
            let rows = LiftsDashboard.featured(fixture.records, selected: f.selected)
            #expect(rows.map(\.exerciseName) == f.rows.map(\.name), "\(f.selected)")
            #expect(rows.map(\.slug) == f.rows.map(\.slug))
            #expect(rows.map(\.category) == f.rows.map(\.category))
            let text = rows.map(LiftsDashboard.featuredText)
            #expect(text.map(\.instances) == f.rows.map(\.instances))
            #expect(text.map(\.oneRM) == f.rows.map(\.oneRM))
            #expect(text.map(\.set) == f.rows.map(\.set))
        }
    }

    @Test func sync() {
        for s in vectors.sync {
            let result = LiftsDashboard.syncText(s.data, now: date(s.now), timeZone: pacific)
            #expect(result?.line == s.result?.line, "\(s.name)")
            #expect(result?.failed == s.result?.failed, "\(s.name)")
            #expect(result?.details == s.result?.details, "\(s.name)")
        }
    }

    @Test func directory() throws {
        let d = vectors.directory
        #expect(LiftsDashboard.directoryCategories(fixture.directory) == d.categories)
        for f in d.filters {
            let sort = try #require(LiftsDashboard.DirectorySort(rawValue: f.sort))
            let result = LiftsDashboard.filterDirectory(fixture.directory, query: f.query, category: f.category, sort: sort)
            #expect(result.map(\.displayName) == f.result, "\(f.query) \(f.category) \(f.sort)")
        }
        for l in d.lastUsed { #expect(LiftsDashboard.lastUsed(l.ts) == l.text, "\(l.ts)") }
        for c in d.counts {
            #expect(LiftsDashboard.countLabel(c.n) == c.count)
            #expect(LiftsDashboard.instancesLabel(c.n) == c.instances)
        }
    }

    @Test func address() {
        let thisYear = Calendar.current.component(.year, from: Date())
        for e in vectors.url.encode {
            var params = LiftsDashboard.Params()
            if let exercises = e.values.exercises { params.exercises = exercises }
            params.mode = e.values.mode.flatMap(StrengthProgression.Mode.init(rawValue:))
            if let range = e.values.range { params.range = range }
            params.year = e.values.year
            #expect(LiftsDashboard.search(params, thisYear: thisYear) == e.query, "\(e.values)")
        }
        for d in vectors.url.decode {
            let params = LiftsDashboard.params(fromQuery: d.query)
            #expect(params.exercises == d.exercises, "\(d.query)")
            #expect(params.mode?.rawValue == d.mode, "\(d.query)")
            #expect(params.range == d.range, "\(d.query)")
            #expect(params.year == d.year, "\(d.query)")
        }
    }

    /// The links Lifts routes: the dashboard on either host, its pages
    /// moved to www, and nothing else.
    @Test func links() {
        func kind(_ text: String) -> String {
            switch LiftsLink(URL(string: text)!) {
            case .dashboard?: "dashboard"
            case .page(let url)?: url.absoluteString
            case nil: "none"
            }
        }
        #expect(kind("https://www.chappyasel.com/weightlifting") == "dashboard")
        #expect(kind("https://www.chappyasel.com/weightlifting?exercises=Deadlifts") == "dashboard")
        #expect(kind("https://weightlifting.chappyasel.com/") == "dashboard")
        #expect(kind("https://www.chappyasel.com/weightlifting/back-squats") == "https://www.chappyasel.com/weightlifting/back-squats")
        #expect(kind("https://weightlifting.chappyasel.com/workout/2026-11-19") == "https://www.chappyasel.com/weightlifting/workout/2026-11-19")
        #expect(kind("https://www.chappyasel.com/weightliftingapp") == "none")
        #expect(kind("https://books.chappyasel.com/") == "none")
        #expect(LiftsLink.slug(URL(string: "https://www.chappyasel.com/weightlifting/back-squats")!) == "back-squats")
        #expect(LiftsLink.slug(URL(string: "https://www.chappyasel.com/weightlifting/workout/2026-11-19")!) == nil)
    }

    /// The saved snapshot reads back as written.
    @Test func snapshotRoundTrip() throws {
        let snapshot = LiftsSnapshot(
            analytics: fixture.analytics, categoryVolume: fixture.categoryVolume, splits: fixture.splits,
            stats: fixture.stats, topExercises: fixture.topExercises, records: fixture.records,
            syncStatus: fixture.syncStatus, directory: fixture.directory,
            calendars: ["2026": fixture.calendar], progression: fixture.progression,
            progressionFor: LiftsDashboard.defaultExercises
        )
        let data = try JSONEncoder().encode(snapshot)
        #expect(try JSONDecoder().decode(LiftsSnapshot.self, from: data) == snapshot)
    }
}
