import Foundation

/// The site sections the app shows as tabs, and how a URL maps onto one.
enum SiteTab: String, CaseIterable, Identifiable, Sendable {
    case home, books, lifts, systems, musings

    /// The tab bar's site tabs, in order. Musings opens from More.
    static let bottomTabs: [SiteTab] = [.home, .books, .lifts, .systems]

    var id: String { rawValue }

    var title: String {
        switch self {
        case .home: "Home"
        case .books: "Books"
        case .musings: "Musings"
        case .lifts: "Lifts"
        case .systems: "Systems"
        }
    }

    var symbol: String {
        switch self {
        case .home: "house"
        case .books: "books.vertical"
        case .musings: "text.book.closed"
        case .lifts: "dumbbell"
        case .systems: "square.3.layers.3d"
        }
    }

    var rootURL: URL {
        switch self {
        case .home: URL(string: "https://www.chappyasel.com/")!
        case .books: URL(string: "https://books.chappyasel.com/")!
        case .musings: URL(string: "https://www.chappyasel.com/musings")!
        case .lifts: URL(string: "https://www.chappyasel.com/weightlifting")!
        case .systems: URL(string: "https://www.chappyasel.com/systems")!
        }
    }

    /// The tab a link belongs to, or nil when it leaves the site.
    static func owning(_ url: URL) -> SiteTab? {
        guard let host = url.host?.lowercased(), isSiteHost(host) else { return nil }
        if host.hasPrefix("books.") { return .books }
        if host.hasPrefix("weightlifting.") { return .lifts }
        if host.hasPrefix("manual.") || host.hasPrefix("routine.") { return .systems }
        // The whole first segment: /weightliftingapp isn't Lifts.
        switch url.path.lowercased().split(separator: "/").first {
        case "books": return .books
        case "musings": return .musings
        case "weightlifting": return .lifts
        // Personal Systems is the three documents, as the homepage's
        // section shows them (Owner, 2026-12-08).
        case "systems", "manual", "routine": return .systems
        default: return .home
        }
    }

    /// The manual or the routine: Systems' two other documents.
    static func isSystemsCompanion(_ url: URL) -> Bool {
        guard owning(url) == .systems, let host = url.host?.lowercased() else { return false }
        if host.hasPrefix("manual.") || host.hasPrefix("routine.") { return true }
        let first = url.path.lowercased().split(separator: "/").first
        return first == "manual" || first == "routine"
    }

    /// Paths that boot the room (`RoomHomePage`).
    private static let roomPaths: Set<String> = ["", "/", "/about", "/projects", "/talks", "/golf"]

    /// One of the room's pages, which the Home tab shows.
    static func isRoom(_ url: URL) -> Bool {
        (url.host == "www.chappyasel.com" || url.host == "chappyasel.com") && roomPaths.contains(url.path)
    }

    /// The tab a tapped link should switch to, or nil to open it where it was
    /// tapped. A page with no tab of its own stays there, so it never takes
    /// the Home tab off the room.
    static func destination(_ url: URL) -> SiteTab? {
        guard let tab = owning(url) else { return nil }
        return tab == .home && !isRoom(url) ? nil : tab
    }

    static func isSiteHost(_ host: String) -> Bool {
        host == "chappyasel.com" || host.hasSuffix(".chappyasel.com")
    }
}

enum SiteAPI {
    static let widgetURL = URL(string: "https://www.chappyasel.com/api/trpc/app.widget")!
}
