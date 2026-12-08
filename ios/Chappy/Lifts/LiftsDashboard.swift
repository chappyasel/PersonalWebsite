import Foundation

/// The dashboard's words and small rules outside its three charts, ported
/// from `src/app/weightlifting/lib/dashboard.ts`, `yearCalendar.ts`,
/// `exerciseDirectory.ts`, `featuredLifts.ts`, `searchParams.ts` and
/// `utils.ts`. `ios/ChappyTests/LiftsParityTests.swift` checks it against
/// `src/lib/weightlifting/parity/lifts-vectors.json`.
enum LiftsDashboard {
    static let title = "Chappy's Weightlifting"

    enum Story {
        static let before = "Every workout and every set since 2017 – all logged in "
        static let link = "an app I originally built in high school"
        static let after = "! I'm a competitive natural bodybuilder and nerding out over the data is half the fun: everything on this page comes straight from that log and learnings over the years!"
        static let href = URL(string: "https://apps.apple.com/us/app/id1266077653")!
    }

    enum Section: String, CaseIterable, Identifiable {
        case history, featured, progression, calendar, exercises
        var id: String { rawValue }

        var title: String {
            switch self {
            case .history: "Training History"
            case .featured: "Featured Lifts"
            case .progression: "Strength Progression"
            case .calendar: "All Workouts"
            case .exercises: "All Exercises"
            }
        }

        /// The site's Phosphor icon for the header.
        var icon: String {
            switch self {
            case .history: "ChartBar"
            case .featured: "Trophy"
            case .progression: "ChartLineUp"
            case .calendar: "CalendarDots"
            case .exercises: "Barbell"
            }
        }

        /// The error card's "Couldn't load …".
        var errorLabel: String {
            switch self {
            case .history: "training history"
            case .featured: "personal records"
            case .progression: "strength progression"
            case .calendar: "workout calendar"
            case .exercises: "exercises"
            }
        }
    }

    // MARK: utils.ts

    static let categoryColors: [String: String] = [
        "Abs / Core": "#F44336", "Back": "#3F51B5", "Biceps": "#8E24AA", "Cardio": "#E91E63",
        "Chest": "#039BE5", "Legs": "#DAC400", "Olympic": "#009688", "Shoulders": "#EF6C00",
        "Triceps": "#4CAF50", "Other": "#6885AB",
    ]

    static func categoryColor(_ category: String) -> String { categoryColors[category] ?? "#6885AB" }

    // MARK: searchParams.ts, featuredLifts.ts

    static let defaultExercises = [
        "Flat Barbell Bench Press", "Incline Barbell Bench Press", "Close-grip Bench Press",
        "70 Degree Incline Press", "Barbell Overhead Press", "Back Squats", "Deadlifts",
        "Normal Lat Pulldowns", "Incline bench Bent Rows", "Barbell Conventional Curls",
        "Barbell Preacher Curls", "One-arm Overhead Extensions",
    ]

    static let baseNameLifts = ["Deadlifts"]

    // MARK: Featured Lifts

    enum FeaturedLabels {
        static let exercise = "Exercise"
        static let oneRM = "Est. 1RM"
        static let empty = "No records found."
    }

    static func featured(_ records: [PersonalRecord], selected: [String]) -> [PersonalRecord] {
        records.enumerated()
            .filter { selected.contains($0.element.exerciseName) }
            .sorted { a, b in
                a.element.bestOneRM != b.element.bestOneRM ? a.element.bestOneRM > b.element.bestOneRM : a.offset < b.offset
            }
            .map(\.element)
    }

    static func featuredText(_ r: PersonalRecord) -> (instances: String, oneRM: String, set: String) {
        (
            "\(r.instanceCount) instance\(r.instanceCount != 1 ? "s" : "")",
            "\(ReadingStats.jsString(ReadingStats.jsRound(r.bestOneRM))) lbs",
            "\(ReadingStats.jsString(r.reps))x\(ReadingStats.jsString(ReadingStats.jsRound(r.weight)))"
        )
    }

    // MARK: Sync

    /// `formatRelativeTime`
    static func relativeTime(_ date: Date, now: Date) -> String {
        let minutes = Int(((now.timeIntervalSince1970 - date.timeIntervalSince1970) / 60).rounded(.down))
        if minutes < 1 { return "just now" }
        if minutes < 60 { return "\(minutes)m ago" }
        let hours = minutes / 60
        if hours < 24 { return "\(hours)h ago" }
        let days = hours / 24
        if days < 365 { return "\(days)d ago" }
        return "\(days / 365)y ago"
    }

    /// `new Date(iso)` for the server's ISO strings, with or without
    /// fractional seconds.
    static func parseISO(_ text: String) -> Date? {
        let full = ISO8601DateFormatter()
        full.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        if let date = full.date(from: text) { return date }
        let plain = ISO8601DateFormatter()
        plain.formatOptions = [.withInternetDateTime]
        return plain.date(from: text)
    }

    private static func formatter(_ format: String, _ zone: TimeZone) -> DateFormatter {
        let f = DateFormatter()
        f.locale = Locale(identifier: "en_US_POSIX")
        f.timeZone = zone
        f.dateFormat = format
        return f
    }

    /// `syncStatusText`: the line under the title and its details. Nil
    /// when nothing has synced.
    static func syncText(
        _ data: SyncStatus, now: Date = Date(), timeZone: TimeZone = .current
    ) -> (line: String, failed: Bool, details: [String])? {
        guard let syncedText = data.phoneSyncedAt ?? data.dataReceivedAt,
              let synced = parseISO(syncedText) else { return nil }
        let failed = data.latest?.status == "failed"
        var details = ["Phone synced " + formatter("MMM d, yyyy, h:mm a", timeZone).string(from: synced)]
        if let text = data.latestWorkoutAt, let date = parseISO(text) {
            details.append("Last workout " + formatter("MMM d, yyyy", timeZone).string(from: date))
        }
        if let text = data.dataReceivedAt, let date = parseISO(text) {
            details.append("Ingested \(relativeTime(date, now: now)) · \(data.lastSuccess?.triggeredBy ?? "undefined")")
        }
        if failed { details.append("Last sync attempt failed") }
        return ("Synced " + relativeTime(synced, now: now), failed, details)
    }

    // MARK: All Workouts

    static let calendarDayHeaders = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]
    private static let monthNamesFull = [
        "January", "February", "March", "April", "May", "June",
        "July", "August", "September", "October", "November", "December",
    ]

    struct DayCell: Hashable {
        /// 0 for a blank that pads the grid to whole weeks
        let day: Int
        let date: String
    }

    private static let utc: Calendar = {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = TimeZone(identifier: "UTC")!
        return calendar
    }()

    /// `monthCells`: Monday first. `month` is 0-based.
    static func monthCells(year: Int, month: Int) -> [DayCell] {
        let first = utc.date(from: DateComponents(year: year, month: month + 1, day: 1))!
        let weekday = utc.component(.weekday, from: first) // 1 = Sunday
        let offset = (weekday - 1 + 6) % 7
        let days = utc.range(of: .day, in: .month, for: first)!.count
        var cells = Array(repeating: DayCell(day: 0, date: ""), count: offset)
        for d in 1...days {
            cells.append(DayCell(day: d, date: String(format: "%04d-%02d-%02d", year, month + 1, d)))
        }
        while cells.count % 7 != 0 { cells.append(DayCell(day: 0, date: "")) }
        return cells
    }

    /// `calendarYearBounds`: the first workout's year through this year.
    static func calendarBounds(earliest: String?, now: Date = Date(), calendar: Calendar = StrengthProgression.local) -> (min: Int, max: Int) {
        let max = calendar.component(.year, from: now)
        guard let earliest else { return (max, max) }
        // `new Date("YYYY-MM-DD")` is UTC midnight; getFullYear reads it locally.
        let ms = StrengthProgression.dayMs(earliest)
        return (calendar.component(.year, from: Date(timeIntervalSince1970: ms / 1000)), max)
    }

    /// `dayBreakdown`: alphabetical, as the bar stacks them.
    static func breakdown(_ categories: [String: Int]?) -> [(category: String, count: Int)] {
        (categories ?? [:])
            .sorted { TrainingHistory.jsLocaleCompare($0.key, $1.key) < 0 }
            .map { (category: $0.key, count: $0.value) }
    }

    /// "March 5: Chest 4, Triceps 2"
    static func dayLabel(_ date: String, _ categories: [String: Int]?) -> String? {
        let rows = breakdown(categories)
        guard !rows.isEmpty, let month = Int(date.dropFirst(5).prefix(2)), let day = Int(date.dropFirst(8).prefix(2))
        else { return nil }
        return "\(monthNamesFull[month - 1]) \(day): " + rows.map { "\($0.category) \($0.count)" }.joined(separator: ", ")
    }

    // MARK: All Exercises

    enum DirectorySort: String, CaseIterable, Identifiable {
        case recent, instances, name
        var id: String { rawValue }

        var label: String {
            switch self {
            case .recent: "Most recent"
            case .instances: "Most instances"
            case .name: "Name"
            }
        }
    }

    enum DirectoryLabels {
        static let search = "Search exercises"
        static let allCategories = "All categories"
        static let category = "Exercise category"
        static let sort = "Sort exercises"
        static let showMore = "Show more exercises"
        static let noMatches = "No exercises match your search."
        static let empty = "No exercises logged yet."
    }

    static let directoryPageSize = 25

    private static let enUS = Locale(identifier: "en_US")

    /// `localeCompare(…, "en-US")`
    static func compareNames(_ a: String, _ b: String) -> Int {
        switch a.compare(b, locale: enUS) {
        case .orderedAscending: -1
        case .orderedDescending: 1
        case .orderedSame: 0
        }
    }

    /// `filterExerciseDirectory`
    static func filterDirectory(_ entries: [DirectoryEntry], query: String, category: String, sort: DirectorySort) -> [DirectoryEntry] {
        let terms = query.lowercased(with: enUS)
            .split(whereSeparator: { $0.isWhitespace })
            .map(String.init)
        return entries.enumerated()
            .filter { _, entry in
                (category == "all" || entry.category == category)
                    && terms.allSatisfy { "\(entry.displayName) \(entry.category)".lowercased(with: enUS).contains($0) }
            }
            .sorted { a, b in
                let x = a.element, y = b.element
                let name = compareNames(x.displayName, y.displayName)
                let recent = y.lastPerformed < x.lastPerformed ? -1 : y.lastPerformed > x.lastPerformed ? 1 : 0
                var result: Int
                switch sort {
                case .instances:
                    let diff = y.instanceCount - x.instanceCount
                    result = diff != 0 ? diff : recent != 0 ? recent : name
                case .name: result = name
                case .recent: result = recent != 0 ? recent : name
                }
                return result != 0 ? result < 0 : a.offset < b.offset
            }
            .map(\.element)
    }

    /// `exerciseLastUsed`: "Nov 19, 2026", read in UTC as stored.
    static func lastUsed(_ ts: String) -> String {
        guard let date = parseISO(ts + ":00Z") else { return ts }
        return formatter("MMM d, yyyy", TimeZone(identifier: "UTC")!).string(from: date)
    }

    static func countLabel(_ count: Int) -> String { "\(count) \(count == 1 ? "exercise" : "exercises")" }

    static func instancesLabel(_ count: Int) -> String {
        "\(ReadingStats.grouped(Double(count), locale: enUS)) \(count == 1 ? "instance" : "instances")"
    }

    static func directoryCategories(_ entries: [DirectoryEntry]) -> [String] {
        // Array.sort() with no comparator orders by UTF-16 code units.
        Array(Set(entries.map(\.category))).sorted { Array($0.utf16).lexicographicallyPrecedes(Array($1.utf16)) }
    }

    // MARK: Address

    static let origin = "https://www.chappyasel.com/weightlifting"

    struct Params: Equatable {
        var exercises = LiftsDashboard.defaultExercises
        var mode: StrengthProgression.Mode?
        var range = 0
        var year: Int?
    }

    /// `loadDashboardParams`; `year` is nil when absent or unreadable.
    static func params(fromQuery query: String?) -> Params {
        let pairs = ShelfURL.searchParams(query ?? "")
        func first(_ key: String) -> String? { pairs.first { $0.0 == key }?.1 }
        var params = Params()
        if let raw = first("exercises") {
            params.exercises = raw.isEmpty
                ? []
                : raw.components(separatedBy: ",").map { $0.replacingOccurrences(of: "%2C", with: ",") }
        }
        params.mode = first("mode").flatMap { StrengthProgression.Mode(rawValue: $0) }
        params.range = first("range").flatMap(ShelfURL.parseInt) ?? 0
        params.year = first("year").flatMap(ShelfURL.parseInt)
        return params
    }

    /// Whether a query names any dashboard parameter.
    static func hasParams(_ query: String?) -> Bool {
        let keys = ["exercises", "mode", "range", "year"]
        return ShelfURL.searchParams(query ?? "").contains { keys.contains($0.0) }
    }

    /// `serializeDashboardParams`: defaults and nils left out, keys in order.
    static func search(_ params: Params, thisYear: Int) -> String {
        var parts: [String] = []
        if params.exercises != defaultExercises {
            parts.append("exercises=" + params.exercises.map {
                ShelfURL.encodeValue($0.replacingOccurrences(of: ",", with: "%2C"))
            }.joined(separator: ","))
        }
        if let mode = params.mode { parts.append("mode=\(mode.rawValue)") }
        if params.range != 0 { parts.append("range=\(params.range)") }
        if let year = params.year, year != thisYear { parts.append("year=\(year)") }
        return parts.isEmpty ? "" : "?" + parts.joined(separator: "&")
    }
}
