import Foundation

/// Training History's numbers, ported from
/// `src/app/weightlifting/lib/trainingHistory.ts` and `src/lib/stats/yoy.ts`.
/// Dates are UTC days, as there. `ios/ChappyTests/LiftsParityTests.swift`
/// checks it against `src/lib/weightlifting/parity/lifts-vectors.json`.
enum TrainingHistory {
    enum Metric: String, CaseIterable, Identifiable, Sendable {
        case volume, hours, workouts
        var id: String { rawValue }
        var label: String { TrainingHistory.metricLabels[rawValue]! }
    }

    enum Mode: String, CaseIterable, Identifiable, Sendable {
        case total, week, day
        var id: String { rawValue }

        /// `MODE_LABELS`
        var label: String {
            switch self {
            case .total: "Total"
            case .week: "/wk"
            case .day: "/day"
            }
        }

        /// `MODE_SUFFIX`
        var suffix: String {
            switch self {
            case .total: ""
            case .week: "/wk"
            case .day: "/day"
            }
        }
    }

    /// The four header stats, in the grid's order.
    static let summaryMetrics = ["workouts", "sets", "volume", "hours"]
    static let metricLabels = ["volume": "Volume", "hours": "Hours", "workouts": "Workouts", "sets": "Sets"]
    static let defaultMetric = Metric.workouts
    static let defaultMode = Mode.total
    /// The site keeps the toggles in localStorage under this prefix; the app
    /// keeps them in UserDefaults under the same keys.
    static let storagePrefix = "weightlifting-stats-v2-"
    static let allTimeLabel = "All Time"
    static let pacificNote = "Workout start times in Pacific time."
    static let monthLabels = ReadingStats.monthLabels
    static let dowLabels = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]
    static let todLabels = ["Early Morning", "Morning", "Mid-Day", "Evening", "Dusk"]
    static let todColors = ["#4c5d9e", "#5994cf", "#f2c14e", "#e8703d", "#8e3f5c"]
    static let todRanges = [
        "Early Morning": "1 – 7 AM",
        "Morning": "7 – 11 AM",
        "Mid-Day": "11 AM – 4 PM",
        "Evening": "4 – 8 PM",
        "Dusk": "8 PM – 1 AM",
    ]

    /// `dowColor`: Mon to Sun, light to dark.
    static func dowColor(_ index: Int) -> String { "hsl(210, 55%, \(78 - index * 8)%)" }

    static func todColor(_ index: Int) -> String {
        index >= 0 && index < todColors.count ? todColors[index] : todColors[0]
    }

    // MARK: Splits

    /// period ("2023" or "2023-04") → key → value
    typealias SplitIndex = [String: [String: Double]]

    struct Indexes: Equatable, Sendable {
        /// Alphabetical stacking order, the app's canonical category order
        let categories: [String]
        let volume: SplitIndex
        let hours: SplitIndex
        let workouts: SplitIndex

        func split(_ metric: Metric) -> SplitIndex {
            switch metric {
            case .volume: volume
            case .hours: hours
            case .workouts: workouts
            }
        }
    }

    private static func index<T>(_ rows: [T], period: (T) -> String, key: (T) -> String, value: (T) -> Double) -> SplitIndex {
        var map: SplitIndex = [:]
        for row in rows {
            let p = period(row)
            // Every month under both its own key and its year's
            for bucket in [p, String(p.prefix(4))] {
                map[bucket, default: [:]][key(row), default: 0] += value(row)
            }
        }
        return map
    }

    static func indexes(categoryVolume: [CategoryVolumeRow], splits: TrainingSplits?) -> Indexes {
        let categories: [String] = Array(Set(categoryVolume.map(\.category))).sorted { jsLocaleCompare($0, $1) < 0 }
        let volume: SplitIndex = index(
            categoryVolume, period: { $0.period }, key: { $0.category }, value: { $0.volume }
        )
        let hours: SplitIndex = index(
            splits?.hoursByDow ?? [], period: { $0.period }, key: { dowLabels[$0.dow - 1] }, value: { $0.hours }
        )
        let workouts: SplitIndex = index(
            splits?.workoutsByTime ?? [], period: { $0.period }, key: { $0.bucket }, value: { $0.workouts }
        )
        return Indexes(categories: categories, volume: volume, hours: hours, workouts: workouts)
    }

    /// `localeCompare` for category names: case-insensitive, as ICU orders them.
    static func jsLocaleCompare(_ a: String, _ b: String) -> Int {
        switch a.compare(b, options: [.caseInsensitive], locale: Locale(identifier: "en_US")) {
        case .orderedAscending: -1
        case .orderedDescending: 1
        case .orderedSame: 0
        }
    }

    /// Which keys the metric stacks by, in stacking order.
    static func stackKeys(_ metric: Metric, categories: [String]) -> [String] {
        switch metric {
        case .volume: categories
        case .hours: dowLabels
        case .workouts: todLabels
        }
    }

    /// A stack key's color as the site writes it: hex, or `hsl(…)` for weekdays.
    static func stackColor(_ metric: Metric, _ key: String) -> String {
        switch metric {
        case .volume: LiftsDashboard.categoryColor(key)
        case .hours: dowColor(dowLabels.firstIndex(of: key) ?? -1)
        case .workouts: todColor(todLabels.firstIndex(of: key) ?? -1)
        }
    }

    // MARK: Stats

    struct Point: Equatable, Sendable {
        let label: String
        let period: String
        let volume: Double
        let hours: Double
        let workouts: Double
        let days: Double
        let fraction: Double

        func value(_ metric: Metric) -> Double {
            switch metric {
            case .volume: volume
            case .hours: hours
            case .workouts: workouts
            }
        }
    }

    struct Delta: Equatable, Sendable {
        let pct: Double
        let label: String
        let prevYear: String
    }

    struct Pace: Equatable, Sendable {
        let workouts: Double
        let volume: Double
    }

    struct Stats: Equatable, Sendable {
        let years: [String]
        let workouts: Double
        let sets: Double
        let volume: Double
        let hours: Double
        let days: Double
        let points: [Point]
        let delta: Delta?
        let pace: Pace?

        func value(_ metric: String) -> Double {
            switch metric {
            case "workouts": workouts
            case "sets": sets
            case "volume": volume
            default: hours
            }
        }
    }

    private static let utc: Calendar = {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = TimeZone(identifier: "UTC")!
        return calendar
    }()

    private static let msPerDay = 86_400_000.0

    private static func utcMs(_ year: Int, _ month: Int, _ day: Int) -> Double {
        let date = utc.date(from: DateComponents(year: year, month: month + 1, day: 1))!
        return date.timeIntervalSince1970 * 1000 + Double(day - 1) * msPerDay
    }

    private static func utcParts(_ date: Date) -> (year: Int, month: Int, day: Int) {
        let parts = utc.dateComponents([.year, .month, .day], from: date)
        return (parts.year!, parts.month! - 1, parts.day!)
    }

    private static func daysInMonth(_ year: Int, _ month: Int) -> Int {
        utc.range(of: .day, in: .month, for: utc.date(from: DateComponents(year: year, month: month + 1, day: 1))!)!.count
    }

    /// `computeYearOverYearDelta` on volume.
    static func yearOverYear(_ analytics: TrainingAnalytics, year: String, now: Date) -> Delta? {
        let yearNum = Int(year) ?? 0
        let prevYear = String(yearNum - 1)
        let current = analytics.yearly.first { $0.period == year }?.volume ?? 0
        let today = utcParts(now)
        var previous = 0.0
        let label: String
        if yearNum == today.year {
            let monthFraction = Double(today.day) / Double(daysInMonth(today.year, today.month))
            for i in 0...today.month {
                guard let bucket = analytics.monthly.first(where: {
                    $0.period == ReadingStats.monthPeriod(prevYear, i)
                }) else { continue }
                previous += i < today.month ? bucket.volume : bucket.volume * monthFraction
            }
            label = "vs \(prevYear) to date"
        } else {
            previous = analytics.yearly.first { $0.period == prevYear }?.volume ?? 0
            label = "vs \(prevYear)"
        }
        if previous <= 0 || current <= 0 { return nil }
        return Delta(pct: (current - previous) / previous * 100, label: label, prevYear: prevYear)
    }

    /// `buildTrainingStats`: "all", or a year as "YYYY".
    static func stats(_ analytics: TrainingAnalytics, scope: String, now: Date = Date()) -> Stats {
        let years = analytics.yearly.map(\.period)
        let jsRound = ReadingStats.jsRound
        if scope == "all" {
            let points = analytics.yearly.map { bucket in
                let yearNum = Int(bucket.period) ?? 0
                let totalDays = ((utcMs(yearNum + 1, 0, 1) - utcMs(yearNum, 0, 1)) / msPerDay).rounded()
                let elapsed = ReadingStats.effectiveDaysInYear(bucket.period, now: now)
                return Point(
                    label: bucket.period, period: bucket.period, volume: bucket.volume,
                    hours: jsRound(bucket.hours * 10) / 10, workouts: bucket.workouts,
                    days: elapsed, fraction: elapsed / totalDays
                )
            }
            // Elapsed days anchor at the first training week
            var days = points.reduce(0) { $0 + $1.days }
            if let firstWeek = analytics.weekly.first?.period,
               let start = utc.date(from: DateComponents(
                   year: Int(firstWeek.prefix(4)), month: Int(firstWeek.dropFirst(5).prefix(2)),
                   day: Int(firstWeek.suffix(2))
               )) {
                let elapsed = ((now.timeIntervalSince1970 - start.timeIntervalSince1970) * 1000 / msPerDay).rounded(.down) + 1
                days = max(1, elapsed)
            }
            return Stats(
                years: years, workouts: analytics.totals.workouts, sets: analytics.totals.sets,
                volume: analytics.totals.volume, hours: analytics.totals.hours, days: days,
                points: points, delta: nil, pace: nil
            )
        }
        let today = utcParts(now)
        let yearNum = Int(scope) ?? 0
        let isCurrentYear = yearNum == today.year
        let yearBucket = analytics.yearly.first { $0.period == scope }
        let points = monthLabels.enumerated().map { i, month in
            let period = ReadingStats.monthPeriod(scope, i)
            let bucket = analytics.monthly.first { $0.period == period }
            let monthDays = Double(daysInMonth(yearNum, i))
            let effective = isCurrentYear && i == today.month ? Double(today.day) : monthDays
            return Point(
                label: month, period: period, volume: bucket?.volume ?? 0,
                hours: bucket.map { jsRound($0.hours * 10) / 10 } ?? 0,
                workouts: bucket?.workouts ?? 0,
                days: max(effective, 1), fraction: max(effective, 1) / monthDays
            )
        }
        let totalDaysInYear = ((utcMs(yearNum + 1, 0, 1) - utcMs(yearNum, 0, 1)) / msPerDay).rounded()
        let yearFraction = ReadingStats.effectiveDaysInYear(scope, now: now) / totalDaysInYear
        var pace: Pace?
        if isCurrentYear, yearFraction < 1, let yearBucket {
            pace = Pace(
                workouts: jsRound(yearBucket.workouts / yearFraction),
                volume: jsRound(yearBucket.volume / yearFraction / 100_000) * 100_000
            )
        }
        return Stats(
            years: years, workouts: yearBucket?.workouts ?? 0, sets: yearBucket?.sets ?? 0,
            volume: yearBucket?.volume ?? 0, hours: yearBucket?.hours ?? 0,
            days: ReadingStats.effectiveDaysInYear(scope, now: now),
            points: points, delta: yearOverYear(analytics, year: scope, now: now), pace: pace
        )
    }

    static func divisor(_ mode: Mode, days: Double) -> Double {
        mode == .total ? 1 : mode == .week ? days / 7 : days
    }

    // MARK: Chart

    struct Segment: Equatable, Sendable {
        let key: String
        let value: Double
    }

    struct Bar: Identifiable, Equatable, Sendable {
        let label: String
        let value: Double
        let projected: Double
        let segments: [Segment]
        var id: String { label }

        /// `topSegmentKey`: the segment that gets the rounded cap.
        var topKey: String? {
            if projected > 0 { return nil }
            return segments.last(where: { $0.value > 0 })?.key
        }
    }

    /// `trainingChartData`
    static func chart(_ stats: Stats, indexes: Indexes, metric: Metric, mode: Mode) -> [Bar] {
        let keys = stackKeys(metric, categories: indexes.categories)
        let split = indexes.split(metric)
        return stats.points.map { p in
            let d = divisor(mode, days: p.days)
            let periodSegments = split[p.period]
            var sum = 0.0
            let segments = keys.map { key in
                let value = (periodSegments?[key] ?? 0) / d
                sum += value
                return Segment(key: key, value: value)
            }
            // Volume totals come from the workout-grain analytics; the hour
            // and workout splits' totals are their segment sums
            let value = metric == .volume ? p.value(metric) / d : sum
            let projected = mode == .total && p.fraction < 1 && value > 0 ? value * (1 - p.fraction) / p.fraction : 0
            return Bar(label: p.label, value: value, projected: projected, segments: segments)
        }
    }

    /// `trainingTooltipRows`: volume by size, the others in their order.
    static func tooltipRows(_ bar: Bar, metric: Metric) -> [Segment] {
        let shown = bar.segments.filter { $0.value > 0 }
        guard metric == .volume else { return shown }
        // A stable sort, as the site's Array.sort is.
        return shown.enumerated().sorted { a, b in
            a.element.value != b.element.value ? a.element.value > b.element.value : a.offset < b.offset
        }.map(\.element)
    }

    /// `trainingLegend`: keys that appear (volume drops those under 2%),
    /// with their raw totals for the scope.
    static func legend(_ stats: Stats, indexes: Indexes, metric: Metric) -> (keys: [String], totals: [String: Double]) {
        let keys = stackKeys(metric, categories: indexes.categories)
        let split = indexes.split(metric)
        var totals: [String: Double] = [:]
        var sum = 0.0
        for p in stats.points {
            let segments = split[p.period]
            for key in keys {
                let v = segments?[key] ?? 0
                totals[key, default: 0] += v
                sum += v
            }
        }
        if sum == 0 { return ([], totals) }
        let floor = metric == .volume ? 0.02 : 0
        return (keys.filter { (totals[$0] ?? 0) / sum > floor }, totals)
    }

    static func legendValue(_ stats: Stats, total: Double, metric: Metric, mode: Mode, locale: Locale = .current) -> String {
        formatMetric(metric.rawValue, mode: mode, value: total / divisor(mode, days: max(stats.days, 1)), locale: locale)
    }

    // MARK: Words

    static func formatNumber(_ value: Double, locale: Locale = .current) -> String {
        if value >= 100 { return ReadingStats.grouped(ReadingStats.jsRound(value), locale: locale) }
        if value >= 1 { return ReadingStats.toFixed(value, 1) }
        return ReadingStats.toFixed(value, 2)
    }

    /// Compact volume: 56.2M, 120k, 850
    static func volumeShort(_ value: Double, locale: Locale = .current) -> String {
        if value >= 1_000_000 { return ReadingStats.toFixed(value / 1_000_000, 1) + "M" }
        if value >= 1000 { return ReadingStats.jsString(ReadingStats.jsRound(value / 1000)) + "k" }
        return formatNumber(value, locale: locale)
    }

    /// `formatMetricValue`, for "workouts", "sets", "volume" or "hours".
    static func formatMetric(_ metric: String, mode: Mode, value: Double, locale: Locale = .current) -> String {
        if metric == "volume" { return volumeShort(value, locale: locale) }
        if metric == "hours" { return formatNumber(value, locale: locale) + "h" }
        return mode == .total ? ReadingStats.grouped(ReadingStats.jsRound(value), locale: locale) : formatNumber(value, locale: locale)
    }

    static func axisTick(_ value: Double) -> String {
        if value >= 1_000_000 { return ReadingStats.toFixed(value / 1_000_000, 1) + "M" }
        if value >= 1000 { return ReadingStats.toFixed(value / 1000, 1) + "k" }
        return ReadingStats.jsString(value)
    }

    static func axisLabel(scope: String, label: String) -> String {
        scope == "all" ? "'" + label.dropFirst(2) : String(label.prefix(1))
    }

    static func totalLabel(_ metric: Metric, mode: Mode) -> String { metric.label + mode.suffix }

    struct SummaryItem: Equatable, Sendable, Identifiable {
        let metric: String
        let label: String
        let value: String
        let unit: String?
        let subline: String?
        var id: String { metric }
    }

    /// `trainingSummary`
    static func summary(
        _ stats: Stats, scope: String, mode: Mode, firstWeek: String?,
        now: Date = Date(), locale: Locale = .current
    ) -> [SummaryItem] {
        let sublines: [String: String?] = [
            "workouts": scope == "all"
                ? workoutsPerWeekLine(stats.workouts, earliest: firstWeek, now: now)
                : stats.workouts > 0 ? ReadingStats.toFixed(stats.workouts / (max(stats.days, 1) / 7), 1) + " a week" : nil,
            "sets": setsPerWorkoutLine(stats.sets, workouts: stats.workouts),
            "volume": eiffelTowersLine(stats.volume),
            "hours": daysInGymLine(stats.hours * 3600),
        ]
        let d = divisor(mode, days: max(stats.days, 1))
        return summaryMetrics.map { m in
            SummaryItem(
                metric: m,
                label: (m == "sets" && mode == .total ? "Total Sets" : metricLabels[m]!) + mode.suffix,
                value: formatMetric(m, mode: mode, value: stats.value(m) / d, locale: locale),
                unit: m == "volume" ? "lbs" : nil,
                subline: mode == .total ? (sublines[m] ?? nil) : nil
            )
        }
    }

    static func deltaText(_ stats: Stats) -> String? {
        guard let delta = stats.delta else { return nil }
        return "\(delta.pct >= 0 ? "▲" : "▼") \(ReadingStats.toFixed(abs(delta.pct), 0))% volume \(delta.label)"
    }

    static func paceText(_ stats: Stats) -> String? {
        guard let pace = stats.pace else { return nil }
        return "On pace for ~\(ReadingStats.jsString(pace.workouts)) workouts · ~\(ReadingStats.toFixed(pace.volume / 1_000_000, 1))M lbs"
    }

    static func scopeTitle(_ scope: String) -> String { scope == "all" ? allTimeLabel : scope }

    /// `stepTrainingScope`: the same stepping as the books stats.
    static func step(_ years: [String], scope: String, forward: Bool) -> String? {
        ReadingStats.step(years, scope: scope, forward: forward)
    }

    static func forwardLabel(_ years: [String], scope: String) -> String {
        scope != "all" && years.firstIndex(of: scope) == years.count - 1 ? "All time" : "Next year"
    }

    // MARK: statTranslations.ts

    private static let eiffelTowerLbs = 10_100_000 * 2.20462
    private static let daysPerYear = 365.2425

    static func workoutsPerWeekLine(_ total: Double, earliest: String?, now: Date) -> String? {
        guard let earliest, total > 0,
              let start = utc.date(from: DateComponents(
                  year: Int(earliest.prefix(4)), month: Int(earliest.dropFirst(5).prefix(2)),
                  day: Int(earliest.dropFirst(8).prefix(2))
              )) else { return nil }
        let days = (now.timeIntervalSince1970 - start.timeIntervalSince1970) / 86_400
        if days < daysPerYear { return nil }
        let perWeek = total / (days / 7)
        let years = Int((days / daysPerYear).rounded(.down))
        return "\(ReadingStats.toFixed(perWeek, 1)) a week for \(years) year\(years == 1 ? "" : "s")"
    }

    static func setsPerWorkoutLine(_ sets: Double, workouts: Double) -> String? {
        if workouts <= 0 || sets <= 0 { return nil }
        return "\(ReadingStats.jsString(ReadingStats.jsRound(sets / workouts))) per workout"
    }

    static func eiffelTowersLine(_ volume: Double) -> String? {
        let towers = volume / eiffelTowerLbs
        if towers < 0.1 { return nil }
        return "≈ \(ReadingStats.toFixed(towers, 1)) Eiffel Towers"
    }

    static func daysInGymLine(_ seconds: Double) -> String? {
        let days = Int(ReadingStats.jsRound(seconds / 86_400))
        if days < 1 { return nil }
        return "≈ \(days) full day\(days == 1 ? "" : "s") in the gym"
    }
}
