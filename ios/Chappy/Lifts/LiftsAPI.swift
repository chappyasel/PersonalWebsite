import Foundation

/// The site's public weightlifting procedures, called in one tRPC batch:
/// `GET /api/trpc/a,b,c?batch=1&input={"1":{"json":…}}`, answered with one
/// `{"result":{"data":{"json":…}}}` per procedure, in order. No token.
enum LiftsAPI {
    static let base = "https://www.chappyasel.com"

    enum Failure: Error {
        case offline
        case unreadable
    }

    private struct Envelope<T: Decodable>: Decodable {
        struct Result: Decodable {
            struct Box: Decodable { let json: T }
            let data: Box
        }
        let result: Result
    }

    /// One call in a batch: its path, its input (nil for none), and how
    /// to read its answer.
    private struct Call {
        let path: String
        let input: Any?
    }

    private static func batch(_ calls: [Call]) async throws -> [Data] {
        let paths = calls.map { "weightlifting.\($0.path)" }.joined(separator: ",")
        var inputs: [String: Any] = [:]
        for (index, call) in calls.enumerated() {
            if let input = call.input { inputs[String(index)] = ["json": input] }
        }
        var components = URLComponents(string: "\(base)/api/trpc/\(paths)")!
        let body = try JSONSerialization.data(withJSONObject: inputs, options: [.sortedKeys])
        components.queryItems = [
            URLQueryItem(name: "batch", value: "1"),
            URLQueryItem(name: "input", value: String(decoding: body, as: UTF8.self)),
        ]
        var request = URLRequest(url: components.url!)
        request.timeoutInterval = 30
        let data: Data
        let response: URLResponse
        do {
            (data, response) = try await URLSession.shared.data(for: request)
        } catch {
            throw Failure.offline
        }
        guard (response as? HTTPURLResponse)?.statusCode == 200,
              let answers = try? JSONSerialization.jsonObject(with: data) as? [Any],
              answers.count == calls.count else {
            throw Failure.unreadable
        }
        return try answers.map { try JSONSerialization.data(withJSONObject: $0) }
    }

    private static func decode<T: Decodable>(_ data: Data, as _: T.Type = T.self) throws -> T {
        guard let envelope = try? JSONDecoder().decode(Envelope<T>.self, from: data) else {
            throw Failure.unreadable
        }
        return envelope.result.data.json
    }

    /// The dashboard's first draw: every section's data in one request, as
    /// the site's page prefetches it.
    static func dashboard(year: Int, exercises: [String]) async throws -> LiftsSnapshot {
        let asksProgression = !exercises.isEmpty && exercises.count <= 20
        var calls = [
            Call(path: "getTrainingAnalytics", input: nil),
            Call(path: "getCategoryVolume", input: nil),
            Call(path: "getTrainingSplits", input: nil),
            Call(path: "getStats", input: nil),
            Call(path: "getTopExercises", input: ["minSets": 10]),
            Call(path: "getPersonalRecords", input: nil),
            Call(path: "getSyncStatus", input: nil),
            Call(path: "getExerciseDirectory", input: nil),
            Call(path: "getCalendarData", input: ["year": year]),
        ]
        if asksProgression {
            calls.append(Call(path: "getStrengthProgression", input: ["exercises": exercises]))
        }
        let answers = try await batch(calls)
        return try LiftsSnapshot(
            analytics: decode(answers[0]),
            categoryVolume: decode(answers[1]),
            splits: decode(answers[2]),
            stats: decode(answers[3]),
            topExercises: decode(answers[4]),
            records: decode(answers[5]),
            syncStatus: decode(answers[6]),
            directory: decode(answers[7]),
            calendars: [String(year): decode(answers[8])],
            progression: asksProgression ? decode(answers[9]) : [],
            progressionFor: asksProgression ? exercises : []
        )
    }

    static func calendar(year: Int) async throws -> [CalendarDay] {
        try await decode(batch([Call(path: "getCalendarData", input: ["year": year])])[0])
    }

    static func progression(_ exercises: [String]) async throws -> [ProgressionRow] {
        try await decode(batch([Call(path: "getStrengthProgression", input: ["exercises": exercises])])[0])
    }
}
