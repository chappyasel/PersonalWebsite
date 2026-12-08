import Foundation

/// Strength Progression's logic, ported from
/// `src/app/weightlifting/lib/strengthProgression.ts`: the range and mode
/// controls, the All, PR and Aggregate series, the asymptotic fit, and the
/// picker's rules. `ios/ChappyTests/LiftsParityTests.swift` checks it
/// against `src/lib/weightlifting/parity/lifts-vectors.json`.
enum StrengthProgression {
    enum Mode: String, CaseIterable, Identifiable, Sendable {
        case all, pr, aggregate
        var id: String { rawValue }

        /// `CHART_MODES`
        var label: String {
            switch self {
            case .all: "All"
            case .pr: "PR"
            case .aggregate: "Aggregate"
            }
        }
    }

    /// `TIME_RANGES`: label and months back, 0 for all.
    static let timeRanges: [(label: String, months: Int)] = [
        ("All", 0), ("5Y", 60), ("2Y", 24), ("1Y", 12), ("6M", 6),
    ]

    /// With no `?mode=`: PR on a phone.
    static let phoneDefaultMode = Mode.pr

    static let addLimit = 20

    enum Labels {
        static let add = "Add"
        static let searchPlaceholder = "Search exercises..."
        static let noMatches = "No exercises found"
        static let emptySelection = "Select exercises to view progression"
        static let noData = "No data for selected exercises"
        static let axis = "Est. 1RM (lbs)"
        static let aggregateAxis = "Total Est. 1RM (lbs)"
        static let prAxis = "PRs / month"
        static let total = "Total 1RM"
        static let prCount = "PRs this month"
        static let trendline = "Trendline"
        static let target = "Target"
    }

    static func exerciseCountLabel(_ count: Int) -> String { "\(count) exercises" }

    /// `shortenName`: the pills' names.
    static func shortenName(_ name: String) -> String {
        var s = name
        for (pattern, anchoredStart) in [("Flat Barbell ", true), ("Barbell ", true), (" Press", false), ("Back ", true)] {
            if anchoredStart, s.hasPrefix(pattern) {
                s = String(s.dropFirst(pattern.count))
            } else if !anchoredStart, s.hasSuffix(pattern) {
                s = String(s.dropLast(pattern.count))
            }
        }
        return s
    }

    private static let monthNames = ReadingStats.monthLabels

    /// "Mar 4 '26"
    static func shortDate(_ date: String) -> String {
        let p = date.split(separator: "-").map(String.init)
        guard p.count == 3, let m = Int(p[1]), let d = Int(p[2]) else { return date }
        return "\(monthNames[m - 1]) \(d) '\(p[0].suffix(2))"
    }

    /// "Mar 4, 2026"
    static func fullDate(_ date: String) -> String {
        let p = date.split(separator: "-").map(String.init)
        guard p.count == 3, let m = Int(p[1]), let d = Int(p[2]) else { return date }
        return "\(monthNames[m - 1]) \(d), \(p[0])"
    }

    // MARK: Fit

    struct Fit: Equatable, Sendable {
        let a: Double
        let b: Double
        let c: Double

        func value(at x: Double) -> Double { a - b * exp(-c * x) }
    }

    /// `fitAsymptotic`: Nelder-Mead over a - b·e^(-cx), bounded, step for
    /// step as the site's.
    static func fitAsymptotic(xs: [Double], ys: [Double]) -> Fit? {
        if xs.count < 3 { return nil }
        let maxY = ys.max()!
        let minY = ys.min()!
        let range = maxY - minY
        typealias P = (Double, Double, Double)

        func ssr(_ p: P) -> Double {
            var sum = 0.0
            for i in 0..<xs.count {
                let diff = p.0 - p.1 * exp(-p.2 * xs[i]) - ys[i]
                sum += diff * diff
            }
            return sum
        }

        func clamp(_ p: P) -> P {
            (
                max(maxY, min(maxY * 1.5, p.0)),
                max(0, min(3000, p.1)),
                max(1e-6, min(0.01, p.2))
            )
        }

        let initial: P = (maxY * 1.1, range > 0 ? range * 1.5 : 1500, 0.001)
        var simplex: [P] = [
            clamp(initial),
            clamp((initial.0 * 1.05, initial.1, initial.2)),
            clamp((initial.0, initial.1 * 1.1, initial.2)),
            clamp((initial.0, initial.1, initial.2 * 1.5)),
        ]
        func sortSimplex() {
            simplex = simplex.enumerated().sorted { a, b in
                let fa = ssr(a.element), fb = ssr(b.element)
                return fa != fb ? fa < fb : a.offset < b.offset
            }.map(\.element)
        }
        let alpha = 1.0, gamma = 2.0, rho = 0.5, sigma = 0.5

        for _ in 0..<500 {
            sortSimplex()
            let best = simplex[0], worst = simplex[3], secondWorst = simplex[2]
            if ssr(best) < 1 || abs(ssr(worst) - ssr(best)) < 0.01 { break }

            var c: P = (0, 0, 0)
            for i in 0..<3 {
                c.0 += simplex[i].0
                c.1 += simplex[i].1
                c.2 += simplex[i].2
            }
            c.0 /= 3
            c.1 /= 3
            c.2 /= 3

            let reflected = clamp((
                c.0 + alpha * (c.0 - worst.0), c.1 + alpha * (c.1 - worst.1), c.2 + alpha * (c.2 - worst.2)
            ))
            if ssr(reflected) < ssr(secondWorst), ssr(reflected) >= ssr(best) {
                simplex[3] = reflected
                continue
            }
            if ssr(reflected) < ssr(best) {
                let expanded = clamp((
                    c.0 + gamma * (reflected.0 - c.0), c.1 + gamma * (reflected.1 - c.1), c.2 + gamma * (reflected.2 - c.2)
                ))
                simplex[3] = ssr(expanded) < ssr(reflected) ? expanded : reflected
                continue
            }
            let contracted = clamp((
                c.0 + rho * (worst.0 - c.0), c.1 + rho * (worst.1 - c.1), c.2 + rho * (worst.2 - c.2)
            ))
            if ssr(contracted) < ssr(worst) {
                simplex[3] = contracted
                continue
            }
            for i in 1..<4 {
                simplex[i] = clamp((
                    best.0 + sigma * (simplex[i].0 - best.0),
                    best.1 + sigma * (simplex[i].1 - best.1),
                    best.2 + sigma * (simplex[i].2 - best.2)
                ))
            }
        }
        sortSimplex()
        let p = simplex[0]
        return Fit(a: p.0, b: p.1, c: p.2)
    }

    // MARK: Dates

    private static let utc: Calendar = {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = TimeZone(identifier: "UTC")!
        return calendar
    }()

    /// The phone's zone on the Gregorian calendar, as JS's local `Date`
    /// reads it: a Buddhist or Japanese calendar setting would otherwise
    /// ask for workouts in 2569.
    static var local: Calendar {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = .current
        return calendar
    }

    /// `new Date("YYYY-MM-DD")`: UTC midnight, in ms.
    static func dayMs(_ date: String) -> Double {
        let p = date.split(separator: "-").compactMap { Int($0) }
        guard p.count == 3, let d = utc.date(from: DateComponents(year: p[0], month: p[1], day: p[2])) else { return 0 }
        return d.timeIntervalSince1970 * 1000
    }

    static func daysBetween(_ a: String, _ b: String) -> Double {
        (dayMs(b) - dayMs(a)) / 86_400_000
    }

    /// `toISOString().slice(0, 10)`
    static func isoDay(_ date: Date) -> String {
        let p = utc.dateComponents([.year, .month, .day], from: date)
        return String(format: "%04d-%02d-%02d", p.year!, p.month!, p.day!)
    }

    /// `rangeCutoff`: months back from `now` in local time, as `setMonth`
    /// does (overflowing a short month forward), as a UTC day.
    static func rangeCutoff(_ months: Int, now: Date, calendar: Calendar = .current) -> String {
        if months <= 0 { return "" }
        var parts = calendar.dateComponents([.year, .month, .day, .hour, .minute, .second, .nanosecond], from: now)
        parts.month = parts.month! - months
        guard let cutoff = calendar.date(from: parts) else { return "" }
        return isoDay(cutoff)
    }

    // MARK: Series

    struct AggregatePoint: Equatable, Sendable, Identifiable {
        let date: String
        /// Nil on the trendline's lone endpoint past the data
        let total: Double?
        let prCount: Int
        var trendTotal: Double?
        var id: String { date }
    }

    struct DatedTotal: Equatable, Sendable {
        let date: String
        let total: Double
    }

    struct Trendline: Equatable, Sendable {
        let fit: Fit
        let julyPoints: [DatedTotal]
        let target: DatedTotal
        let currentTotal: Double
        let ratePerYear: Double
        let firstDate: String
    }

    struct LinePoint: Equatable, Sendable, Identifiable {
        let date: String
        let values: [String: Double]
        var id: String { date }
    }

    enum Series: Equatable, Sendable {
        case aggregate(points: [AggregatePoint], trendline: Trendline?)
        case lines(points: [LinePoint], keys: [String])

        var dates: [String] {
            switch self {
            case .aggregate(let points, _): points.map(\.date)
            case .lines(let points, _): points.map(\.date)
            }
        }

        var isEmpty: Bool { dates.isEmpty }
    }

    /// `buildProgressionSeries`
    static func series(
        _ rows: [ProgressionRow], selected: [String], range: Int, mode: Mode,
        now: Date = Date(), calendar: Calendar = StrengthProgression.local
    ) -> Series {
        if rows.isEmpty { return mode == .aggregate ? .aggregate(points: [], trendline: nil) : .lines(points: [], keys: []) }
        let cutoff = rangeCutoff(range, now: now, calendar: calendar)
        let today = isoDay(now)
        let filtered = range > 0 ? rows.filter { $0.date >= cutoff } : rows
        let jsRound = ReadingStats.jsRound

        if mode == .aggregate {
            return aggregate(rows, range: range, cutoff: cutoff, today: today, now: now, calendar: calendar)
        }

        var lineRows = filtered
        var lastBest: [String: Double]?
        if mode == .pr {
            var prData: [ProgressionRow] = []
            var best: [String: Double] = [:]
            for row in stableSortedByDate(filtered) where row.bestOneRM > (best[row.exercise] ?? 0) {
                best[row.exercise] = row.bestOneRM
                prData.append(row)
            }
            lineRows = prData
            lastBest = best
        }

        let dates = Array(Set(lineRows.map(\.date))).sorted()
        var points: [LinePoint] = dates.map { date in
            var values: [String: Double] = [:]
            for exercise in selected {
                if let entry = lineRows.first(where: { $0.date == date && $0.exercise == exercise }) {
                    values[exercise] = jsRound(entry.bestOneRM)
                }
            }
            return LinePoint(date: date, values: values)
        }

        if let last = points.last, last.date < today {
            var values: [String: Double] = [:]
            for exercise in selected {
                if let lastBest {
                    if let best = lastBest[exercise], best != 0 { values[exercise] = jsRound(best) }
                    continue
                }
                if let value = points.last(where: { $0.values[exercise] != nil })?.values[exercise] {
                    values[exercise] = value
                }
            }
            points.append(LinePoint(date: today, values: values))
        }
        return .lines(points: points, keys: selected)
    }

    private static func stableSortedByDate(_ rows: [ProgressionRow]) -> [ProgressionRow] {
        rows.enumerated().sorted { a, b in
            a.element.date != b.element.date ? a.element.date < b.element.date : a.offset < b.offset
        }.map(\.element)
    }

    private static func aggregate(
        _ rows: [ProgressionRow], range: Int, cutoff: String, today: String, now: Date, calendar: Calendar
    ) -> Series {
        let jsRound = ReadingStats.jsRound
        var currentBest: [String: Double] = [:]
        /// Insertion order, as Object.values sums them.
        var order: [String] = []
        var prDates: [String] = []
        var allPoints: [DatedTotal] = []
        for row in stableSortedByDate(rows) where row.bestOneRM > (currentBest[row.exercise] ?? 0) {
            if currentBest[row.exercise] == nil { order.append(row.exercise) }
            currentBest[row.exercise] = row.bestOneRM
            let total = order.reduce(0.0) { $0 + currentBest[$1]! }
            allPoints.append(DatedTotal(date: row.date, total: jsRound(total)))
            prDates.append(row.date)
        }

        var prCountByMonth: [String: Int] = [:]
        for date in prDates { prCountByMonth[String(date.prefix(7)), default: 0] += 1 }

        let inRange = range > 0 ? allPoints.filter { $0.date >= cutoff } : allPoints
        var byMonth: [String: AggregatePoint] = [:]
        for p in inRange {
            let month = String(p.date.prefix(7))
            byMonth[month] = AggregatePoint(date: "\(month)-15", total: p.total, prCount: prCountByMonth[month] ?? 0)
        }
        var points = byMonth.values.sorted { $0.date < $1.date }

        if let last = points.last, last.date.prefix(7) != today.prefix(7) {
            points.append(AggregatePoint(date: today, total: last.total, prCount: 0))
        }

        guard let first = allPoints.first, let latest = allPoints.last else {
            return .aggregate(points: points, trendline: nil)
        }
        let firstDate = first.date
        let currentYear = calendar.component(.year, from: now)
        var julyPoints: [DatedTotal] = []
        let firstYear = Int(firstDate.prefix(4)) ?? currentYear
        if firstYear <= currentYear {
            for year in firstYear...currentYear {
                let july = "\(year)-07-01"
                if july > today { continue }
                var lastTotal: Double?
                for p in allPoints {
                    if p.date <= july { lastTotal = p.total } else { break }
                }
                if let lastTotal { julyPoints.append(DatedTotal(date: july, total: lastTotal)) }
            }
        }
        guard julyPoints.count >= 3,
              let fit = fitAsymptotic(
                  xs: julyPoints.map { daysBetween(firstDate, $0.date) },
                  ys: julyPoints.map(\.total)
              ) else {
            return .aggregate(points: points, trendline: nil)
        }
        let curve = { (date: String) in jsRound(fit.value(at: daysBetween(firstDate, date))) }
        let nextJulyYear = calendar.component(.month, from: now) - 1 >= 6 ? currentYear + 1 : currentYear
        let nextJuly = "\(nextJulyYear)-07-01"
        let target = DatedTotal(date: nextJuly, total: curve(nextJuly))
        let currentX = daysBetween(firstDate, today)
        let rate = fit.b * fit.c * exp(-fit.c * currentX) * 365

        for i in points.indices { points[i].trendTotal = curve(points[i].date) }
        let lastDate = points.last?.date ?? today
        if nextJuly > lastDate {
            points.append(AggregatePoint(date: nextJuly, total: nil, prCount: 0, trendTotal: curve(nextJuly)))
        }
        return .aggregate(points: points, trendline: Trendline(
            fit: fit, julyPoints: julyPoints, target: target,
            currentTotal: latest.total, ratePerYear: rate, firstDate: firstDate
        ))
    }

    /// `aggregateStats`: the line over the Aggregate chart.
    static func aggregateStats(_ t: Trendline, locale: Locale = .current) -> [(label: String, value: String)] {
        [
            ("Current", "\(ReadingStats.grouped(t.currentTotal, locale: locale)) lbs"),
            ("Projected max", "\(ReadingStats.grouped(ReadingStats.jsRound(t.fit.a), locale: locale)) lbs"),
            ("Progress", "\(ReadingStats.toFixed(t.currentTotal / t.fit.a * 100, 1))%"),
            ("Rate", "\(ReadingStats.jsString(ReadingStats.jsRound(t.ratePerYear))) lbs/year"),
        ]
    }

    static func explainer(_ count: Int) -> String {
        "To track overall progress, I've selected PRs across \(count) featured lift\(count == 1 ? "" : "s") spanning every muscle group, sum each lift's top 1RM equivalent, and fit an asymptotic curve to see where I'm converging!"
    }

    /// `yearLineYears`: Jan 1 lines from the year after the first point
    /// through the year after the last.
    static func yearLines(_ dates: [String]) -> [Int] {
        let sorted = dates.sorted()
        guard let first = sorted.first.flatMap({ Int($0.prefix(4)) }),
              let last = sorted.last.flatMap({ Int($0.prefix(4)) }) else { return [] }
        return first + 1 <= last + 1 ? Array((first + 1)...(last + 1)) : []
    }

    // MARK: Picker

    /// `toggleSelectedExercise`: adding a base-name lift replaces its
    /// variations, so no set counts twice.
    static func toggle(_ selected: [String], _ name: String, exercises: [TopExercise]) -> [String] {
        if selected.contains(name) { return selected.filter { $0 != name } }
        func isVariation(of lift: String, _ displayName: String) -> Bool {
            LiftsDashboard.baseNameLifts.contains(lift) && displayName != lift
                && exercises.contains { $0.displayName == displayName && $0.name == lift }
        }
        return selected.filter { !isVariation(of: name, $0) } + [name]
    }

    /// `addableExercises`: unselected, matching, strongest first, 20 at most.
    static func addable(_ exercises: [TopExercise], selected: [String], search: String) -> [TopExercise] {
        let needle = search.lowercased()
        return Array(exercises
            .filter { !selected.contains($0.displayName) }
            .filter { !(LiftsDashboard.baseNameLifts.contains($0.name) && selected.contains($0.name)) }
            .filter { needle.isEmpty || $0.displayName.lowercased().contains(needle) }
            .prefix(addLimit))
    }

    static func category(of exercise: String, exercises: [TopExercise]) -> String {
        exercises.first { $0.displayName == exercise }?.category ?? "Other"
    }
}
