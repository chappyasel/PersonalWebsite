import Foundation

/// The site's public books procedures, called as `WeightLogAPI` calls tRPC:
/// `GET /api/trpc/<path>?input=<superjson>`, answered with
/// `{"result":{"data":{"json":…}}}`. No token: these are public.
enum BooksAPI {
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

    private struct Input<T: Encodable>: Encodable { let json: T }

    private struct NoInput: Encodable {}

    private static func query<In: Encodable, Out: Decodable>(_ path: String, _ input: In) async throws -> Out {
        var components = URLComponents(string: "\(base)/api/trpc/\(path)")!
        if !(input is NoInput) {
            let body = try JSONEncoder().encode(Input(json: input))
            components.queryItems = [URLQueryItem(name: "input", value: String(decoding: body, as: UTF8.self))]
        }
        var request = URLRequest(url: components.url!)
        request.timeoutInterval = 20
        let data: Data
        let response: URLResponse
        do {
            (data, response) = try await URLSession.shared.data(for: request)
        } catch {
            throw Failure.offline
        }
        guard (response as? HTTPURLResponse)?.statusCode == 200,
              let envelope = try? JSONDecoder().decode(Envelope<Out>.self, from: data) else {
            throw Failure.unreadable
        }
        return envelope.result.data.json
    }

    private struct ShelfInput: Encodable {
        let sortField = "finished"
        let sortOrder = "desc"
        let limit = 500
    }

    /// Every book, as the site's shelf fetches it before filtering.
    static func shelf() async throws -> [ShelfBook] {
        try await query("books.getAll", ShelfInput())
    }

    private struct BookInput: Encodable { let bookId: String }

    /// A book with its full notes, for reading offline (`OfflineBooks`).
    static func book(_ id: String) async throws -> OfflineBook {
        try await query("books.getById", BookInput(bookId: id))
    }

    /// Lines from finished books' notes, for a standing iPhone Duo (`TentQuotes`).
    static func quotes() async throws -> [BookQuote] {
        try await query("books.getQuotes", NoInput())
    }

    private struct NotesInput: Encodable { let query: String }

    static func searchNotes(_ text: String) async throws -> [NoteMatch] {
        try await query("books.searchNotes", NotesInput(query: text))
    }

    private struct Stats: Decodable { let categoryBreakdown: [String: Int] }

    /// The filter list's tags and counts, as the site's sidebar asks for
    /// them (`books.getTags`, `books.getStats`).
    static func tagStats() async throws -> ShelfTagStats {
        async let tags: [String] = query("books.getTags", NoInput())
        async let stats: Stats = query("books.getStats", NoInput())
        return try await ShelfTagStats(tags: tags, counts: stats.categoryBreakdown)
    }

    static func readingAnalytics() async throws -> ReadingAnalytics {
        try await query("books.getReadingAnalytics", NoInput())
    }

    private struct YearInput: Encodable { let year: Int }

    static func dailyReading(year: Int) async throws -> [ReadingDay] {
        try await query("books.getDailyReading", YearInput(year: year))
    }
}
