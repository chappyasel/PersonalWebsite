import Foundation

/// `books.getReadingAnalytics`: reading time and pages spread over the days
/// each book was read, bucketed by week, month and year.
struct ReadingAnalytics: Codable, Equatable, Sendable {
    struct Bucket: Codable, Equatable, Sendable {
        let period: String
        let wallClockHours: Double
        let contentHours: Double
        let pages: Double
        let books: Double
    }

    struct Totals: Codable, Equatable, Sendable {
        let books: Double
        let wallClockHours: Double
        let contentHours: Double
        let pages: Double
    }

    let weekly: [Bucket]
    let monthly: [Bucket]
    let yearly: [Bucket]
    let totals: Totals
    let excludedCount: Int
}

/// `books.getDailyReading`: one year's reading hours per day.
struct ReadingDay: Codable, Equatable, Sendable {
    let date: String
    let wallClockHours: Double
    let finishes: Int
}

/// The reading stats popover's numbers, ported from
/// `src/app/books/lib/readingStats.ts` and `src/lib/stats/yoy.ts`. Dates
/// are UTC days, as there. `ios/ChappyTests` checks it against the site's
/// answers in `src/lib/books/parity/vectors.json`.
enum ReadingStats {
    enum Metric: String, CaseIterable, Identifiable, Sendable {
        case pages, hours, books
        var id: String { rawValue }

        /// `METRIC_LABELS`
        var label: String {
            switch self {
            case .pages: "Pages"
            case .hours: "Hours"
            case .books: "Books"
            }
        }

        /// `STAT_LABELS`
        var statLabel: String {
            switch self {
            case .pages: "Pages"
            case .hours: "Listened"
            case .books: "Books"
            }
        }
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

    /// The headline numbers, in the order they show.
    static let headlines: [Metric] = [.books, .pages, .hours]
    static let defaultMetric = Metric.pages
    static let defaultMode = Mode.total
    static let allTimeLabel = "All Time"
    static let monthLabels = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]

    struct Point: Equatable, Sendable {
        let label: String
        let pages: Double
        let hours: Double
        let books: Double
        let days: Double
        let fraction: Double

        func value(_ metric: Metric) -> Double {
            switch metric {
            case .pages: pages
            case .hours: hours
            case .books: books
            }
        }
    }

    struct Delta: Equatable, Sendable {
        let pct: Double
        let label: String
        let prevYear: String
    }

    struct Pace: Equatable, Sendable {
        let books: Double
        let pages: Double
    }

    struct Summary: Equatable, Sendable {
        let years: [String]
        let books: Double
        let pages: Double
        let hours: Double
        let days: Double
        let points: [Point]
        let delta: Delta?
        let pace: Pace?

        func value(_ metric: Metric) -> Double {
            switch metric {
            case .pages: pages
            case .hours: hours
            case .books: books
            }
        }
    }

    struct Bar: Identifiable, Equatable, Sendable {
        let label: String
        let value: Double
        let projected: Double
        var id: String { label }
    }

    // MARK: Dates (UTC, as the site's Date.UTC math)

    private static let utc: Calendar = {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = TimeZone(identifier: "UTC")!
        return calendar
    }()

    private static let msPerDay = 86_400_000.0

    private static func utcMs(_ year: Int, _ month: Int, _ day: Int) -> Double {
        // Date.UTC normalises an out-of-range month or a day of 0.
        let date = utc.date(from: DateComponents(year: year, month: month + 1, day: 1))!
        return (date.timeIntervalSince1970 * 1000) + Double(day - 1) * msPerDay
    }

    private static func utcParts(_ date: Date) -> (year: Int, month: Int, day: Int) {
        let parts = utc.dateComponents([.year, .month, .day], from: date)
        return (parts.year!, parts.month! - 1, parts.day!)
    }

    private static func daysInMonth(_ year: Int, _ month: Int) -> Int {
        utc.range(of: .day, in: .month, for: utc.date(from: DateComponents(year: year, month: month + 1, day: 1))!)!.count
    }

    static func monthPeriod(_ year: String, _ monthIndex: Int) -> String {
        "\(year)-\(String(format: "%02d", monthIndex + 1))"
    }

    /// Days elapsed in a year so far, its full length once past.
    static func effectiveDaysInYear(_ year: String, now: Date) -> Double {
        let yearNum = Int(year) ?? 0
        let yearStart = utcMs(yearNum, 0, 1)
        if yearNum == utcParts(now).year {
            return ((now.timeIntervalSince1970 * 1000 - yearStart) / msPerDay).rounded(.down) + 1
        }
        return ((utcMs(yearNum + 1, 0, 1) - yearStart) / msPerDay).rounded()
    }

    /// The year's pages against the year before (`computeYearOverYearDelta`).
    static func yearOverYear(_ analytics: ReadingAnalytics, year: String, now: Date) -> Delta? {
        let yearNum = Int(year) ?? 0
        let prevYear = String(yearNum - 1)
        let current = analytics.yearly.first { $0.period == year }?.pages ?? 0
        let today = utcParts(now)
        var previous = 0.0
        let label: String
        if yearNum == today.year {
            let monthFraction = Double(today.day) / Double(daysInMonth(today.year, today.month))
            for i in 0...today.month {
                guard let bucket = analytics.monthly.first(where: { $0.period == monthPeriod(prevYear, i) }) else { continue }
                previous += i < today.month ? bucket.pages : bucket.pages * monthFraction
            }
            label = "vs \(prevYear) to date"
        } else {
            previous = analytics.yearly.first { $0.period == prevYear }?.pages ?? 0
            label = "vs \(prevYear)"
        }
        if previous <= 0 || current <= 0 { return nil }
        return Delta(pct: (current - previous) / previous * 100, label: label, prevYear: prevYear)
    }

    /// `buildReadingStats`: "all", or a year as "YYYY".
    static func summary(_ analytics: ReadingAnalytics, scope: String, now: Date = Date()) -> Summary {
        let years = analytics.yearly.map(\.period)
        if scope == "all" {
            let points = analytics.yearly.map { bucket in
                let yearNum = Int(bucket.period) ?? 0
                let totalDays = ((utcMs(yearNum + 1, 0, 1) - utcMs(yearNum, 0, 1)) / msPerDay).rounded()
                let elapsed = effectiveDaysInYear(bucket.period, now: now)
                return Point(
                    label: bucket.period, pages: bucket.pages, hours: jsRound(bucket.wallClockHours * 10) / 10,
                    books: bucket.books, days: elapsed, fraction: elapsed / totalDays
                )
            }
            return Summary(
                years: years, books: analytics.totals.books, pages: analytics.totals.pages,
                hours: analytics.totals.wallClockHours, days: points.reduce(0) { $0 + $1.days },
                points: points, delta: nil, pace: nil
            )
        }

        let today = utcParts(now)
        let yearNum = Int(scope) ?? 0
        let isCurrentYear = yearNum == today.year
        let yearBucket = analytics.yearly.first { $0.period == scope }
        let points = monthLabels.enumerated().map { i, month in
            let bucket = analytics.monthly.first { $0.period == monthPeriod(scope, i) }
            let monthDays = Double(daysInMonth(yearNum, i))
            let effective = isCurrentYear && i == today.month ? Double(today.day) : monthDays
            return Point(
                label: month, pages: bucket?.pages ?? 0,
                hours: bucket.map { jsRound($0.wallClockHours * 10) / 10 } ?? 0,
                books: bucket?.books ?? 0, days: max(effective, 1), fraction: max(effective, 1) / monthDays
            )
        }
        let totalDaysInYear = ((utcMs(yearNum + 1, 0, 1) - utcMs(yearNum, 0, 1)) / msPerDay).rounded()
        let yearFraction = effectiveDaysInYear(scope, now: now) / totalDaysInYear
        var pace: Pace?
        if isCurrentYear, yearFraction < 1, let yearBucket {
            pace = Pace(
                books: jsRound(yearBucket.books / yearFraction),
                pages: jsRound(yearBucket.pages / yearFraction / 100) * 100
            )
        }
        return Summary(
            years: years, books: yearBucket?.books ?? 0, pages: yearBucket?.pages ?? 0,
            hours: yearBucket?.wallClockHours ?? 0, days: effectiveDaysInYear(scope, now: now),
            points: points, delta: yearOverYear(analytics, year: scope, now: now), pace: pace
        )
    }

    /// `readingChartData`: a bar per point, with the in-progress remainder
    /// projected in total mode.
    static func chart(_ summary: Summary, metric: Metric, mode: Mode) -> [Bar] {
        summary.points.map { p in
            let divisor = mode == .total ? 1 : mode == .week ? p.days / 7 : p.days
            let value = p.value(metric) / divisor
            let projected = mode == .total && p.fraction < 1 && value > 0 ? value * (1 - p.fraction) / p.fraction : 0
            return Bar(label: p.label, value: value, projected: projected)
        }
    }

    // MARK: Words

    static func headline(_ summary: Summary, metric: Metric, mode: Mode, locale: Locale = .current) -> (value: String, label: String) {
        let divisor = mode == .total ? 1 : mode == .week ? summary.days / 7 : summary.days
        return (
            formatMetric(metric, mode: mode, value: summary.value(metric) / max(divisor, 1), locale: locale),
            metric.statLabel + mode.suffix
        )
    }

    static func formatNumber(_ value: Double, locale: Locale = .current) -> String {
        if value >= 100 { return grouped(jsRound(value), locale: locale) }
        if value >= 1 { return toFixed(value, 1) }
        return toFixed(value, 2)
    }

    static func formatMetric(_ metric: Metric, mode: Mode, value: Double, locale: Locale = .current) -> String {
        let formatted = mode == .total && metric != .hours
            ? grouped(jsRound(value), locale: locale)
            : formatNumber(value, locale: locale)
        return metric == .hours ? formatted + "h" : formatted
    }

    static func axisTick(_ value: Double) -> String {
        if value >= 1000 { return toFixed(value / 1000, 1) + "k" }
        return jsString(value)
    }

    static func axisLabel(scope: String, label: String) -> String {
        scope == "all" ? "'" + label.dropFirst(2) : String(label.prefix(1))
    }

    static func scopeTitle(_ scope: String) -> String { scope == "all" ? allTimeLabel : scope }

    static func deltaText(_ summary: Summary) -> String? {
        guard let delta = summary.delta else { return nil }
        return "\(delta.pct >= 0 ? "▲" : "▼") \(toFixed(abs(delta.pct), 0))% pages \(delta.label)"
    }

    static func paceParts(_ summary: Summary, locale: Locale = .current) -> (String, String)? {
        guard let pace = summary.pace else { return nil }
        return ("On pace for ~\(jsString(pace.books)) books", "~\(grouped(pace.pages, locale: locale)) pages")
    }

    /// Year stepping: oldest ‹ … › newest › All Time. Nil where the step is
    /// disabled (`stepReadingScope`).
    static func step(_ years: [String], scope: String, forward: Bool) -> String? {
        let index = scope == "all" ? -1 : (years.firstIndex(of: scope) ?? -1)
        if !forward {
            let canStep = scope == "all" ? !years.isEmpty : index != 0
            guard canStep else { return nil }
            if scope == "all" || index == -1 { return years.last }
            return years[index - 1]
        }
        if scope == "all" { return nil }
        if index == -1 || index == years.count - 1 { return "all" }
        return years[index + 1]
    }

    /// `hoursToOpacity`: the heatmap's single-hue ramp.
    static func rampOpacity(_ hours: Double) -> Double {
        if hours <= 0 { return 0 }
        if hours < 0.5 { return 0.25 }
        if hours < 1 { return 0.45 }
        if hours < 2 { return 0.65 }
        if hours < 3 { return 0.82 }
        return 1
    }

    static func dayOpacity(_ hours: Double) -> Double { hours > 0 ? rampOpacity(hours) : 0.07 }

    // MARK: Heatmap

    struct Heatmap: Equatable, Sendable {
        /// Column-major, seven a week from Monday: a date, or nil for
        /// padding and days still to come.
        let cells: [String?]
        let monthCols: [(label: String, col: Int)]
        let weeks: Int

        static func == (a: Heatmap, b: Heatmap) -> Bool {
            a.cells == b.cells && a.weeks == b.weeks
                && a.monthCols.map(\.label) == b.monthCols.map(\.label)
                && a.monthCols.map(\.col) == b.monthCols.map(\.col)
        }
    }

    /// `yearHeatmapGrid`
    static func heatmap(year: String, now: Date = Date()) -> Heatmap {
        let yearNum = Int(year) ?? 0
        let yearStart = utcMs(yearNum, 0, 1)
        let daysInYear = Int(((utcMs(yearNum + 1, 0, 1) - yearStart) / msPerDay).rounded())
        let weekday = utc.component(.weekday, from: Date(timeIntervalSince1970: yearStart / 1000)) // 1 = Sunday
        let startOffset = (weekday - 1 + 6) % 7
        let totalCells = Int((Double(startOffset + daysInYear) / 7).rounded(.up)) * 7
        let nowMs = now.timeIntervalSince1970 * 1000
        let formatter = DateFormatter()
        formatter.calendar = utc
        formatter.timeZone = utc.timeZone
        formatter.locale = Locale(identifier: "en_US_POSIX")
        formatter.dateFormat = "yyyy-MM-dd"
        let cells: [String?] = (0..<totalCells).map { i in
            let dayIndex = i - startOffset
            guard dayIndex >= 0, dayIndex < daysInYear else { return nil }
            let dayMs = yearStart + Double(dayIndex) * msPerDay
            guard dayMs <= nowMs else { return nil }
            return formatter.string(from: Date(timeIntervalSince1970: dayMs / 1000))
        }
        let monthCols = monthLabels.enumerated().map { m, label in
            let firstDay = Int(((utcMs(yearNum, m, 1) - yearStart) / msPerDay).rounded())
            return (label: label, col: (startOffset + firstDay) / 7)
        }
        return Heatmap(cells: cells, monthCols: monthCols, weeks: totalCells / 7)
    }

    // MARK: JavaScript number formatting

    /// `Math.round`: halves go up.
    static func jsRound(_ value: Double) -> Double { (value + 0.5).rounded(.down) }

    /// `Number.prototype.toFixed`, which rounds the exact binary value and
    /// takes the larger neighbour on a tie.
    static func toFixed(_ value: Double, _ digits: Int) -> String {
        let negative = value < 0
        let exact = String(format: "%.40f", abs(value))
        let parts = exact.split(separator: ".", maxSplits: 1).map(String.init)
        var integer = Array(parts[0])
        let fraction = Array(parts.count > 1 ? parts[1] : "")
        var kept = Array(fraction.prefix(digits))
        while kept.count < digits { kept.append("0") }
        let next = fraction.count > digits ? fraction[digits] : "0"
        if let n = next.wholeNumberValue, n >= 5 {
            var all = integer + kept
            var i = all.count - 1
            var carry = true
            while carry, i >= 0 {
                if all[i] == "9" { all[i] = "0"; i -= 1 } else { all[i] = Character(String(all[i].wholeNumberValue! + 1)); carry = false }
            }
            if carry { all.insert("1", at: 0) }
            integer = Array(all.prefix(all.count - digits))
            kept = Array(all.suffix(digits))
        }
        var out = String(integer)
        if digits > 0 { out += "." + String(kept) }
        let isZero = out.allSatisfy { $0 == "0" || $0 == "." }
        return negative && !isZero ? "-" + out : out
    }

    /// `String(number)` for the values here: whole numbers without ".0".
    static func jsString(_ value: Double) -> String {
        if value == value.rounded(), abs(value) < 1e15 { return String(Int(value)) }
        return String(value)
    }

    /// `toLocaleString` on a whole number.
    static func grouped(_ value: Double, locale: Locale) -> String {
        let formatter = NumberFormatter()
        formatter.locale = locale
        formatter.numberStyle = .decimal
        formatter.maximumFractionDigits = 0
        return formatter.string(from: NSNumber(value: value)) ?? jsString(value)
    }
}
