import Foundation

/// The site's public `weightlifting.*` answers the dashboard draws from,
/// decoded from tRPC's `json` (superjson's Dates arrive as ISO strings).

/// `getTrainingAnalytics`: weekly, monthly and yearly buckets plus totals.
struct TrainingAnalytics: Codable, Equatable, Sendable {
    struct Bucket: Codable, Equatable, Sendable {
        let period: String
        let workouts: Double
        let volume: Double
        let hours: Double
        let sets: Double
    }

    struct Totals: Codable, Equatable, Sendable {
        let workouts: Double
        let volume: Double
        let hours: Double
        let sets: Double
    }

    let weekly: [Bucket]
    let monthly: [Bucket]
    let yearly: [Bucket]
    let totals: Totals
}

/// `getCategoryVolume`: a month's volume in one category.
struct CategoryVolumeRow: Codable, Equatable, Sendable {
    let period: String
    let category: String
    let volume: Double
}

/// `getTrainingSplits`: hours by weekday and workouts by time of day.
struct TrainingSplits: Codable, Equatable, Sendable {
    struct Dow: Codable, Equatable, Sendable {
        let period: String
        let dow: Int
        let hours: Double
    }

    struct Time: Codable, Equatable, Sendable {
        let period: String
        let bucket: String
        let workouts: Double
    }

    let hoursByDow: [Dow]
    let workoutsByTime: [Time]
}

/// `getStats`
struct LiftsStats: Codable, Equatable, Sendable {
    let totalWorkouts: Double
    let totalSets: Double
    let totalVolume: Double
    let totalDurationSeconds: Double
    let earliestWorkout: String?
}

/// `getTopExercises {minSets: 10}`: the picker's lifts, strongest first.
struct TopExercise: Codable, Equatable, Sendable, Identifiable {
    let displayName: String
    let name: String
    let category: String
    let setCount: Double
    let bestOneRM: Double
    var id: String { displayName }
}

/// `getPersonalRecords`: each lift's best est. 1RM and the set behind it.
struct PersonalRecord: Codable, Equatable, Sendable, Identifiable {
    let exerciseName: String
    let category: String
    let bestOneRM: Double
    let reps: Double
    let weight: Double
    let instanceCount: Int
    let slug: String?
    var id: String { exerciseName }
}

/// `getSyncStatus`
struct SyncStatus: Codable, Equatable, Sendable {
    struct Attempt: Codable, Equatable, Sendable {
        let status: String?
        let triggeredBy: String?
    }

    let latest: Attempt?
    let lastSuccess: Attempt?
    let dataReceivedAt: String?
    let latestWorkoutAt: String?
    let phoneSyncedAt: String?
}

/// `getCalendarData {year}`: a workout day's sets per category.
struct CalendarDay: Codable, Equatable, Sendable {
    let date: String
    let categories: [String: Int]
}

/// `getStrengthProgression {exercises}`: a lift's best est. 1RM per workout.
struct ProgressionRow: Codable, Equatable, Sendable {
    let date: String
    let exercise: String
    let bestOneRM: Double
}

/// `getExerciseDirectory`: every exercise type, for All Exercises.
struct DirectoryEntry: Codable, Equatable, Sendable, Identifiable {
    let displayName: String
    let category: String
    let instanceCount: Int
    /// "2026-11-19T08:23", a Pacific reporting time in UTC fields.
    let lastPerformed: String
    let slug: String
    var id: String { displayName }
}

/// Everything the dashboard needs for its first draw, saved between launches.
struct LiftsSnapshot: Codable, Equatable, Sendable {
    var analytics: TrainingAnalytics
    var categoryVolume: [CategoryVolumeRow]
    var splits: TrainingSplits
    var stats: LiftsStats
    var topExercises: [TopExercise]
    var records: [PersonalRecord]
    var syncStatus: SyncStatus
    var directory: [DirectoryEntry]
    /// Keyed by the year as a string, so the file stays plain JSON.
    var calendars: [String: [CalendarDay]]
    /// The rows for `progressionFor`, the selection they were asked for.
    var progression: [ProgressionRow]
    var progressionFor: [String]
}
