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

    private static func query<In: Encodable, Out: Decodable>(_ path: String, _ input: In) async throws -> Out {
        let body = try JSONEncoder().encode(Input(json: input))
        var components = URLComponents(string: "\(base)/api/trpc/\(path)")!
        components.queryItems = [URLQueryItem(name: "input", value: String(decoding: body, as: UTF8.self))]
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

    private struct NotesInput: Encodable { let query: String }

    static func searchNotes(_ text: String) async throws -> [NoteMatch] {
        try await query("books.searchNotes", NotesInput(query: text))
    }
}
