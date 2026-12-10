import Foundation
import Observation

/// A book's notes as `books.getById` sends them, kept on the phone.
struct OfflineBook: Codable, Sendable {
    let id: String
    let title: String
    let author: String
    let notes: String?
    let coverUrl: String?
    /// The shelf says the book has notes, but none are saved on the phone yet.
    var notesNotSaved: Bool? = nil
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

    /// Settings' Offline Reading switch, on unless turned off. Off deletes
    /// the saved notes and saves no more.
    var isEnabled: Bool = UserDefaults.standard.object(forKey: OfflineBooks.settingKey) as? Bool ?? true {
        didSet {
            UserDefaults.standard.set(isEnabled, forKey: Self.settingKey)
            if isEnabled {
                Task { await sync(BooksStore.shared.books) }
            } else {
                // A pass in flight saves nothing more, even if the switch
                // comes back on before it ends.
                generation += 1
                pending = nil
                try? FileManager.default.removeItem(at: Self.directory)
                savedCount = 0
            }
        }
    }
    private static let settingKey = "offlineReading"
    /// Moves on each time the switch turns off.
    private var generation = 0

    private var syncing = false
    /// A shelf that arrived during a sync, for one more pass after it.
    private var pending: [ShelfBook]?
    private static let maxAge: TimeInterval = 3 * 24 * 60 * 60
    private static let parallel = 4

    private init() {
        // Switched off: a deletion that failed last time is tried again.
        if !isEnabled { try? FileManager.default.removeItem(at: Self.directory) }
        savedCount = isEnabled ? Self.savedIDs().count : 0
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
        guard isEnabled, let file = Self.file(for: id), let data = try? Data(contentsOf: file) else { return nil }
        return try? JSONDecoder().decode(OfflineBook.self, from: data)
    }

    /// Saves the notes of every book on the shelf that has some, newest
    /// first, and drops books that left the shelf. Stops at the first
    /// network failure; the next launch carries on.
    func sync(_ shelf: [ShelfBook]) async {
        guard isEnabled, !shelf.isEmpty else { return }
        guard !syncing else {
            pending = shelf
            return
        }
        syncing = true
        var next: [ShelfBook]? = shelf
        while let current = next {
            pending = nil
            await pass(current)
            next = pending
        }
        syncing = false
    }

    private func pass(_ shelf: [ShelfBook]) async {
        let started = generation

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

        await withTaskGroup(of: Fetch.self) { group in
            var next = due.makeIterator()
            var offline = false
            for _ in 0..<Self.parallel {
                guard let id = next.next() else { break }
                group.addTask { await Self.fetch(id) }
            }
            for await result in group {
                // Turned off mid-pass: save nothing more.
                if generation != started { offline = true }
                switch result {
                case .saved(let book): if generation == started { save(book) }
                // One book that fails is skipped; the next pass tries it again.
                case .failed: break
                // No connection: let the running fetches finish and start no more.
                case .offline: offline = true
                }
                if !offline, let id = next.next() {
                    group.addTask { await Self.fetch(id) }
                }
            }
        }
        savedCount = isEnabled ? Self.savedIDs().intersection(wantedIDs).count : 0
    }

    private enum Fetch: Sendable {
        case saved(OfflineBook)
        case failed
        case offline
    }

    private nonisolated static func fetch(_ id: String) async -> Fetch {
        do {
            return .saved(try await BooksAPI.book(id))
        } catch BooksAPI.Failure.offline {
            return .offline
        } catch {
            return .failed
        }
    }

    private func save(_ book: OfflineBook) {
        guard let file = Self.file(for: book.id), let data = try? JSONEncoder().encode(book) else { return }
        try? data.write(to: file, options: .atomic)
        // The notes' pictures go to the covers' disk cache, where the
        // reader looks first (`NoteImage`).
        let images = NoteBlocks.parse(book.notes ?? "").compactMap { block -> URL? in
            if case .image(_, let url) = block { return url }
            return nil
        }
        if !images.isEmpty {
            let started = generation
            Task {
                for url in images where generation == started {
                    _ = await CoverImages.image(url)
                }
            }
        }
    }
}
