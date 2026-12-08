import Foundation
import Observation

/// The Lifts tab's data and controls. The last answers are saved to
/// `Caches/lifts-dashboard.json`, so the tab draws at launch and offline,
/// then refreshes in one request (`LiftsAPI.dashboard`).
@MainActor
@Observable
final class LiftsStore {
    static let shared = LiftsStore()

    /// The progression endpoint takes at most this many exercises.
    static let selectionLimit = 20

    enum Load: Equatable {
        case idle, loading, failed
    }

    private(set) var snapshot: LiftsSnapshot?
    private(set) var load: Load = .idle
    private(set) var progressionLoad: Load = .idle
    private(set) var calendarLoad: Load = .idle

    // MARK: Controls

    /// Training History: "all" or a year. Not kept, as on the site.
    var scope = "all"
    var metric: TrainingHistory.Metric {
        didSet { UserDefaults.standard.set(metric.rawValue, forKey: TrainingHistory.storagePrefix + "metric") }
    }
    var mode: TrainingHistory.Mode {
        didSet { UserDefaults.standard.set(mode.rawValue, forKey: TrainingHistory.storagePrefix + "mode") }
    }

    /// Strength Progression and Featured Lifts (`?exercises=`).
    var selected = LiftsDashboard.defaultExercises {
        didSet { if selected != oldValue { Task { await loadProgression() } } }
    }
    /// `?mode=`; nil is the phone's default, PR.
    var chartModeChoice: StrengthProgression.Mode?
    var chartMode: StrengthProgression.Mode { chartModeChoice ?? StrengthProgression.phoneDefaultMode }
    /// `?range=`, months back, 0 for all.
    var range = 0

    /// All Workouts (`?year=`).
    var year: Int {
        didSet { if year != oldValue { Task { await loadCalendar() } } }
    }

    /// All Exercises
    var directoryQuery = ""
    var directoryCategory = "all"
    var directorySort = LiftsDashboard.DirectorySort.recent
    var directoryVisible = LiftsDashboard.directoryPageSize

    private init() {
        let defaults = UserDefaults.standard
        metric = defaults.string(forKey: TrainingHistory.storagePrefix + "metric")
            .flatMap(TrainingHistory.Metric.init(rawValue:)) ?? TrainingHistory.defaultMetric
        mode = defaults.string(forKey: TrainingHistory.storagePrefix + "mode")
            .flatMap(TrainingHistory.Mode.init(rawValue:)) ?? TrainingHistory.defaultMode
        year = StrengthProgression.local.component(.year, from: Date())
        snapshot = Self.readCache()
    }

    // MARK: Loading

    private var refreshing: Task<Void, Never>?

    /// Fetches everything the page shows. Keeps what's drawn on failure.
    func refresh() async {
        if let refreshing { return await refreshing.value }
        let task = Task { await fetch() }
        refreshing = task
        await task.value
        refreshing = nil
    }

    private func fetch() async {
        load = .loading
        do {
            var fresh = try await LiftsAPI.dashboard(year: year, exercises: selected)
            // Keep other years' calendars already fetched this launch
            if let old = snapshot {
                for (key, days) in old.calendars where fresh.calendars[key] == nil { fresh.calendars[key] = days }
            }
            snapshot = fresh
            load = .idle
            save()
        } catch {
            load = .failed
        }
    }

    func loadProgression() async {
        guard snapshot != nil else { return }
        let asked = selected
        guard !asked.isEmpty, asked.count <= Self.selectionLimit else {
            snapshot?.progression = []
            snapshot?.progressionFor = asked
            return
        }
        if snapshot?.progressionFor == asked { return }
        progressionLoad = .loading
        do {
            let rows = try await LiftsAPI.progression(asked)
            guard selected == asked else { return }
            snapshot?.progression = rows
            snapshot?.progressionFor = asked
            progressionLoad = .idle
            save()
        } catch {
            if selected == asked { progressionLoad = .failed }
        }
    }

    func loadCalendar() async {
        let asked = year
        if snapshot?.calendars[String(asked)] != nil, calendarLoad != .failed { return }
        calendarLoad = .loading
        do {
            let days = try await LiftsAPI.calendar(year: asked)
            snapshot?.calendars[String(asked)] = days
            save()
            if year == asked { calendarLoad = .idle }
        } catch {
            if year == asked { calendarLoad = .failed }
        }
    }

    // MARK: Derived

    var calendarDays: [String: [String: Int]]? {
        guard let days = snapshot?.calendars[String(year)] else { return nil }
        return Dictionary(days.map { ($0.date, $0.categories) }, uniquingKeysWith: { a, _ in a })
    }

    /// The rows for the current selection, or nil while they load.
    var progressionRows: [ProgressionRow]? {
        guard let snapshot, snapshot.progressionFor == selected else { return nil }
        return snapshot.progression
    }

    func toggle(_ exercise: String) {
        selected = StrengthProgression.toggle(selected, exercise, exercises: snapshot?.topExercises ?? [])
    }

    /// The exercise page's display name for a slug, for Back's title.
    func displayName(slug: String) -> String? {
        snapshot?.directory.first { $0.slug == slug }?.displayName
    }

    /// Sets the controls a dashboard link carries (`?exercises=…`). The
    /// site leaves defaults out of its addresses, so a link with any
    /// parameter sets every control, a missing one to its default.
    /// `LiftsNavigation.open` leaves the controls alone for a bare link.
    func apply(_ params: LiftsDashboard.Params) {
        selected = params.exercises
        chartModeChoice = params.mode
        range = params.range
        year = params.year ?? StrengthProgression.local.component(.year, from: Date())
    }

    // MARK: Cache

    /// Saves the snapshot, keeping the default selection's progression
    /// rows: a launch starts on the defaults, so those are the rows an
    /// offline launch needs, whatever was picked last.
    private func save() {
        guard var copy = snapshot else { return }
        let defaults = LiftsDashboard.defaultExercises
        if copy.progressionFor != defaults, let saved = Self.readCache(), saved.progressionFor == defaults {
            copy.progression = saved.progression
            copy.progressionFor = defaults
        }
        Self.writeCache(copy)
    }

    private static var cacheURL: URL {
        FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0]
            .appendingPathComponent("lifts-dashboard.json")
    }

    private static func readCache() -> LiftsSnapshot? {
        guard let data = try? Data(contentsOf: cacheURL) else { return nil }
        return try? JSONDecoder().decode(LiftsSnapshot.self, from: data)
    }

    private static func writeCache(_ snapshot: LiftsSnapshot) {
        guard let data = try? JSONEncoder().encode(snapshot) else { return }
        try? data.write(to: cacheURL, options: .atomic)
    }
}
