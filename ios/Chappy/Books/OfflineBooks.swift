import Foundation
import Observation

/// A book's notes as `books.getById` sends them, kept on the phone.
struct OfflineBook: Codable, Sendable {
    let id: String
    let title: String
    let author: String
    let notes: String?
    let coverUrl: String?
}

/// Every book's notes, saved on the phone so a book reads without a
/// connection. A book page that can't load and has no saved copy of the web
/// page shows them natively (`OfflineBookView`).
///
/// The notes come one book at a time from `books.getById`, about 3 MB for
/// the whole shelf. They live in Application Support, out of iCloud backups,
/// so iOS doesn't clear them as it clears Caches. A copy older than three
/// days is fetched again, so edits in Notion reach the phone.
@MainActor
@Observable
final class OfflineBooks {
    static let shared = OfflineBooks()

    /// Books whose notes are on the phone.
    private(set) var savedCount = 0

    private var syncing = false
    private static let maxAge: TimeInterval = 3 * 24 * 60 * 60
    private static let parallel = 4

    private init() {
        savedCount = Self.savedIDs().count
    }

    private static var directory: URL {
        FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
            .appending(path: "offline-books", directoryHint: .isDirectory)
    }

    /// Book ids are the site's slugs; anything else would not name a file.
    private static func file(for id: String) -> URL? {
        guard !id.isEmpty, id.allSatisfy({ $0.isLetter || $0.isNumber || $0 == "-" || $0 == "_" }) else {
            return nil
        }
        return directory.appending(path: "\(id).json")
    }

    private static func savedIDs() -> Set<String> {
        let files = (try? FileManager.default.contentsOfDirectory(at: directory, includingPropertiesForKeys: nil)) ?? []
        return Set(files.filter { $0.pathExtension == "json" }.map { $0.deletingPathExtension().lastPathComponent })
    }

    func book(id: String) -> OfflineBook? {
        guard let file = Self.file(for: id), let data = try? Data(contentsOf: file) else { return nil }
        return try? JSONDecoder().decode(OfflineBook.self, from: data)
    }

    /// Saves the notes of every book on the shelf that has some, newest
    /// first, and drops books that left the shelf. Stops at the first
    /// network failure; the next launch carries on.
    func sync(_ shelf: [ShelfBook]) async {
        guard !syncing, !shelf.isEmpty else { return }
        syncing = true
        defer { syncing = false }

        let fm = FileManager.default
        var directory = Self.directory
        try? fm.createDirectory(at: directory, withIntermediateDirectories: true)
        var values = URLResourceValues()
        values.isExcludedFromBackup = true
        try? directory.setResourceValues(values)

        let wanted = shelf.filter(\.hasNotes)
        let wantedIDs = Set(wanted.map(\.id))
        for id in Self.savedIDs().subtracting(wantedIDs) {
            if let file = Self.file(for: id) { try? fm.removeItem(at: file) }
        }

        let now = Date()
        let due = wanted.map(\.id).filter { id in
            guard let file = Self.file(for: id) else { return false }
            let saved = (try? file.resourceValues(forKeys: [.contentModificationDateKey]))?.contentModificationDate
            return saved.map { now.timeIntervalSince($0) > Self.maxAge } ?? true
        }

        await withTaskGroup(of: OfflineBook?.self) { group in
            var next = due.makeIterator()
            var failed = false
            for _ in 0..<Self.parallel {
                guard let id = next.next() else { break }
                group.addTask { try? await BooksAPI.book(id) }
            }
            for await result in group {
                if let book = result {
                    save(book)
                } else {
                    // Offline or the site is down: let the running fetches
                    // finish and start no more.
                    failed = true
                }
                if !failed, let id = next.next() {
                    group.addTask { try? await BooksAPI.book(id) }
                }
            }
        }
        savedCount = Self.savedIDs().intersection(wantedIDs).count
    }

    private func save(_ book: OfflineBook) {
        guard let file = Self.file(for: book.id), let data = try? JSONEncoder().encode(book) else { return }
        try? data.write(to: file, options: .atomic)
    }
}
