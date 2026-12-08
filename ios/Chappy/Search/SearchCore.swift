import Foundation

/// The Command palette's search, ported from `src/lib/universal-search`:
/// normalizing (`ranking.ts`), ranking, the public index's excerpts and
/// per-source cut (`public-index.ts`), the site's URLs (`urls.ts`), Recent
/// results (`recents.ts`) and how the palette marks the query
/// (`highlightParts` in `presentation.ts`). `SearchParityTests` checks each against vectors the
/// site's own modules wrote (`src/lib/universal-search/parity`).
enum SearchText {
    /// `normalizeSearchText`: compatibility-decomposed, accents and
    /// apostrophes dropped, lowercased, then only ASCII letters and digits in
    /// words one space apart.
    static func normalize(_ value: String) -> String {
        var kept = String.UnicodeScalarView()
        for scalar in value.decomposedStringWithCompatibilityMapping.unicodeScalars {
            if (0x300...0x36F).contains(scalar.value) { continue }
            if scalar == "\u{2019}" || scalar == "'" || scalar == "`" { continue }
            kept.append(scalar)
        }
        var out = String.UnicodeScalarView()
        var gap = false
        for scalar in String(kept).lowercased().unicodeScalars {
            if ("a"..."z").contains(scalar) || ("0"..."9").contains(scalar) {
                if gap, !out.isEmpty { out.append(" ") }
                gap = false
                out.append(scalar)
            } else {
                gap = true
            }
        }
        return String(out)
    }

    /// JavaScript's whitespace (`\s` and `String.prototype.trim`).
    static let jsSpace = "\\t\\n\\x{0B}\\f\\r \\x{00A0}\\x{1680}\\x{2000}-\\x{200A}\\x{2028}\\x{2029}\\x{202F}\\x{205F}\\x{3000}\\x{FEFF}"

    private static let spaceScalars: Set<UInt32> = Set(
        [0x09, 0x0A, 0x0B, 0x0C, 0x0D, 0x20, 0xA0, 0x1680, 0x2028, 0x2029, 0x202F, 0x205F, 0x3000, 0xFEFF]
            + Array(0x2000...0x200A)
    )

    static func isJSSpace(_ scalar: Unicode.Scalar) -> Bool { spaceScalars.contains(scalar.value) }

    static func jsTrim(_ value: String) -> String {
        let scalars = Array(value.unicodeScalars)
        guard let start = scalars.firstIndex(where: { !isJSSpace($0) }),
              let end = scalars.lastIndex(where: { !isJSSpace($0) }) else { return "" }
        var out = String.UnicodeScalarView()
        out.append(contentsOf: scalars[start...end])
        return String(out)
    }
}

enum SearchMatchKind: String, Codable, Sendable {
    case exact, prefix, tokenPrefix = "token-prefix", substring, alias, metadata, body
}

/// `rankSearchCandidates`: the label first (exact, prefix, a word's prefix,
/// anywhere), then aliases, metadata and body; equal scores keep their order.
enum SearchRanking {
    struct Match: Hashable, Sendable {
        let kind: SearchMatchKind
        let score: Int
    }

    static func label(_ label: String, _ query: String) -> Match? {
        if label == query { return Match(kind: .exact, score: 1000) }
        if label.hasPrefix(query) { return Match(kind: .prefix, score: 900) }
        if label.split(separator: " ", omittingEmptySubsequences: false).contains(where: { $0.hasPrefix(query) }) {
            return Match(kind: .tokenPrefix, score: 850)
        }
        if label.contains(query) { return Match(kind: .substring, score: 800) }
        return nil
    }

    /// `fieldsNormalized`: the candidates' text is already normalized (the
    /// public index is, once, when it loads), so it isn't again per query.
    static func rank<Candidate>(
        _ rawQuery: String,
        _ candidates: [Candidate],
        fieldsNormalized: Bool = false,
        label: (Candidate) -> String,
        aliases: (Candidate) -> [String] = { _ in [] },
        metadata: (Candidate) -> [String] = { _ in [] },
        body: (Candidate) -> String = { _ in "" }
    ) -> [(candidate: Candidate, match: Match)] {
        let query = SearchText.normalize(rawQuery)
        guard !query.isEmpty else { return [] }
        let normal: (String) -> String = fieldsNormalized ? { $0 } : SearchText.normalize
        let ranked: [(Int, Candidate, Match)] = candidates.enumerated().compactMap { index, candidate in
            let match = Self.label(normal(label(candidate)), query)
                ?? (aliases(candidate).contains { normal($0).contains(query) } ? Match(kind: .alias, score: 700)
                    : metadata(candidate).contains { normal($0).contains(query) } ? Match(kind: .metadata, score: 600)
                    : normal(body(candidate)).contains(query) ? Match(kind: .body, score: 400)
                    : nil)
            return match.map { (index, candidate, $0) }
        }
        return ranked
            .sorted { $0.2.score != $1.2.score ? $0.2.score > $1.2.score : $0.0 < $1.0 }
            .map { ($0.1, $0.2) }
    }
}

// MARK: - Results

enum SearchGroup: String, Codable, Sendable {
    case destinations, books, publicWriting = "public-writing", weightlifting, dad, actions
}

/// One result, as `/api/search` sends it and the public index makes it
/// (`SearchResult` in `types.ts`).
struct SearchResult: Codable, Hashable, Identifiable, Sendable {
    enum Kind: String, Codable, Sendable { case destination, content, action }

    let id: String
    let kind: Kind
    let group: SearchGroup
    let label: String
    var href: String?
    var description: String?
    var excerpt: String?
    var imageUrl: String?
    var accentColor: String?
    let matchKind: SearchMatchKind
    let score: Double
}

// MARK: - The site's addresses

/// `urls.ts` for the production site, where the app always is.
enum SearchURLs {
    enum Site: String, Codable, Sendable { case home, books, manual, routine, weightlifting }

    private static let subdomainSites: [Site] = [.books, .weightlifting]
    private static let sectionSites: [Site] = [.books, .manual, .routine, .weightlifting]

    private static func base(_ site: Site) -> URL {
        if subdomainSites.contains(site) { return URL(string: "https://\(site.rawValue).chappyasel.com/")! }
        let path = site == .home ? "/" : "/\(site.rawValue)/"
        return URL(string: "https://www.chappyasel.com\(path)")!
    }

    /// `resolveDestinationTarget`.
    static func destination(_ site: Site, path: String? = nil, hash: String? = nil) -> String {
        let relative = String((path ?? "/").drop(while: { $0 == "/" }))
        var url = URL(string: relative, relativeTo: base(site))?.absoluteURL ?? base(site)
        if relative.isEmpty, url.path != "/", url.absoluteString.hasSuffix("/") {
            url = URL(string: String(url.absoluteString.dropLast()))!
        }
        var text = url.absoluteString
        if let hash, !hash.isEmpty { text += "#" + fragmentEncoded(hash) }
        return text
    }

    /// The WHATWG fragment percent-encode set: controls, space, `"`, `<`,
    /// `>`, `` ` `` and anything past ASCII.
    private static func fragmentEncoded(_ value: String) -> String {
        var out = ""
        for byte in value.utf8 {
            if byte <= 0x20 || byte >= 0x7F || byte == 0x22 || byte == 0x3C || byte == 0x3E || byte == 0x60 {
                out += String(format: "%%%02X", byte)
            } else {
                out.unicodeScalars.append(Unicode.Scalar(byte))
            }
        }
        return out
    }

    /// `resolveSearchResultHref`: a saved or indexed link moved to its
    /// section's own address style.
    static func resolveResultHref(_ href: String) -> String {
        guard let parts = URLComponents(string: href),
              let scheme = parts.scheme?.lowercased(), scheme == "http" || scheme == "https",
              let host = parts.host?.lowercased(), !host.isEmpty else { return href }
        let pathname = parts.percentEncodedPath.isEmpty ? "/" : parts.percentEncodedPath
        let subdomain = sectionSites.first {
            host == "\($0.rawValue).localhost" || host == "\($0.rawValue).chappyasel.com"
        }
        let onMainHost = ["www.chappyasel.com", "chappyasel.com", "localhost"].contains(host)
        let site = subdomain ?? (onMainHost
            ? subdomainSites.first { pathname == "/\($0.rawValue)" || pathname.hasPrefix("/\($0.rawValue)/") }
            : nil)
        guard let site else { return href }
        let prefix = "/\(site.rawValue)"
        let path = pathname == prefix || pathname.hasPrefix(prefix + "/")
            ? String(pathname.dropFirst(prefix.count)) : pathname
        var resolved = destination(site, path: path)
        if let query = parts.percentEncodedQuery, !query.isEmpty { resolved += "?" + query }
        if let fragment = parts.percentEncodedFragment, !fragment.isEmpty { resolved += "#" + fragment }
        return resolved
    }
}

// MARK: - The public index

/// `/data/universal-search-index.json`: the Manual, Routine, Systems,
/// Musings and Projects, searched on the phone (`public-index.ts`).
struct PublicSearchIndex: Decodable, Sendable {
    struct Target: Decodable, Sendable {
        let kind: String
        let site: SearchURLs.Site?
        let path: String?
        let hash: String?
        let url: String?
    }

    struct Document: Decodable, Sendable {
        let id: String
        let source: String
        let label: String
        let target: Target
        let metadata: [String]
        let body: String
        let image: String?
    }

    /// Each document's text normalized once, when the index loads.
    struct Normalized: Sendable {
        let label: String
        let metadata: [String]
        let body: String
    }

    enum Invalid: Error { case format, document(String) }

    private enum CodingKeys: String, CodingKey { case version, sourceDigest, documents }

    static let version = 1
    static let sources = ["manual", "routine", "systems", "musing", "project"]
    /// `PUBLIC_INDEX_RESULT_LIMIT`.
    static let resultLimit = 60

    let version: Int
    let sourceDigest: String
    let documents: [Document]
    private(set) var normalized: [Normalized] = []

    /// `parsePublicSearchIndex`'s checks: the format, each document's
    /// source and target, and no YouTube anywhere.
    static func parse(_ data: Data) throws -> PublicSearchIndex {
        var index = try JSONDecoder().decode(PublicSearchIndex.self, from: data)
        guard index.version == version,
              index.sourceDigest.range(of: "^[a-f0-9]{64}$", options: .regularExpression) != nil
        else { throw Invalid.format }
        var ids = Set<String>()
        for document in index.documents {
            guard document.id.hasPrefix("public:"), sources.contains(document.source),
                  !document.label.isEmpty, ids.insert(document.id).inserted
            else { throw Invalid.document(document.id) }
            switch document.target.kind {
            case "url":
                guard let url = document.target.url.flatMap(URL.init(string:)),
                      url.scheme == "http" || url.scheme == "https", !isYouTube(url)
                else { throw Invalid.document(document.id) }
            case "site":
                guard let site = document.target.site, [.home, .manual, .routine].contains(site),
                      document.target.path.map({ $0.hasPrefix("/") && !$0.hasPrefix("//") }) ?? true
                else { throw Invalid.document(document.id) }
            default:
                throw Invalid.document(document.id)
            }
            if let image = document.image {
                let relative = image.hasPrefix("/") && !image.hasPrefix("//")
                let remote = image.hasPrefix("https://") && !(URL(string: image).map(isYouTube) ?? false)
                guard relative || remote else { throw Invalid.document(document.id) }
            }
        }
        index.normalized = index.documents.map {
            Normalized(
                label: SearchText.normalize($0.label),
                metadata: $0.metadata.map(SearchText.normalize),
                body: SearchText.normalize($0.body)
            )
        }
        return index
    }

    static func isYouTube(_ url: URL) -> Bool {
        guard let host = url.host?.lowercased() else { return false }
        return ["youtu.be", "youtube.com", "youtube-nocookie.com"].contains {
            host == $0 || host.hasSuffix(".\($0)")
        }
    }

    /// Where a document opens (`resolveTarget`).
    static func href(_ target: Target) -> String {
        if target.kind == "url" { return target.url ?? "" }
        return SearchURLs.destination(target.site ?? .home, path: target.path, hash: target.hash)
    }

    /// `searchLoadedPublicIndex`.
    func search(_ rawQuery: String, limit: Int = resultLimit) -> [SearchResult] {
        let ranked = SearchRanking.rank(
            rawQuery, Array(zip(documents, normalized)), fieldsNormalized: true,
            label: { $0.1.label }, metadata: { $0.1.metadata }, body: { $0.1.body }
        )
        let capped = Self.capWithSourceReserve(
            ranked, limit: limit, reserve: SearchLayout.groupPreview, source: { $0.candidate.0.source }
        )
        return capped.map { row, match in
            let document = row.0
            return SearchResult(
                id: document.id,
                kind: .content,
                group: .publicWriting,
                label: document.label,
                href: Self.href(document.target),
                description: document.metadata.filter { !$0.isEmpty }.joined(separator: " · "),
                excerpt: match.kind == .body ? SearchExcerpt.make(document.body, query: rawQuery) : nil,
                imageUrl: document.image,
                matchKind: match.kind,
                score: Double(match.score)
            )
        }
    }

    /// `capWithSourceReserve`: the first `reserve` rows of every source,
    /// then the best of the rest, up to `limit`, in ranked order.
    static func capWithSourceReserve<Row>(
        _ ranked: [Row], limit: Int, reserve: Int, source: (Row) -> String
    ) -> [Row] {
        guard ranked.count > limit else { return ranked }
        var perSource: [String: Int] = [:]
        var kept = Set<Int>()
        for (index, row) in ranked.enumerated() {
            let count = perSource[source(row), default: 0]
            if count < reserve, kept.count < limit {
                perSource[source(row)] = count + 1
                kept.insert(index)
            }
        }
        var index = 0
        while index < ranked.count, kept.count < limit {
            kept.insert(index)
            index += 1
        }
        return ranked.enumerated().filter { kept.contains($0.offset) }.map(\.element)
    }
}

/// `createPlainTextExcerpt`: the body as plain text, cut to `limit` code
/// points around the first match, a third of the way in.
enum SearchExcerpt {
    private static func regex(_ pattern: String) -> NSRegularExpression {
        try! NSRegularExpression(pattern: pattern, options: [.caseInsensitive])
    }

    private static let steps: [(NSRegularExpression, String)] = [
        (regex("&(?:lt|#0*60|#x0*3c);"), "<"),
        (regex("&(?:gt|#0*62|#x0*3e);"), ">"),
        (regex("<script\\b[^>]*>[\\s\\S]*?</script>"), " "),
        (regex("<style\\b[^>]*>[\\s\\S]*?</style>"), " "),
        (regex("<[^>]*>"), " "),
        (regex("[\(SearchText.jsSpace)]+"), " "),
    ]

    static func plainText(_ value: String) -> String {
        var text = value
        for (pattern, replacement) in steps {
            text = pattern.stringByReplacingMatches(
                in: text, range: NSRange(text.startIndex..., in: text),
                withTemplate: NSRegularExpression.escapedTemplate(for: replacement)
            )
        }
        return SearchText.jsTrim(text)
    }

    static func make(_ value: String, query rawQuery: String, limit: Int = 220) -> String {
        let text = plainText(value)
        let points = Array(text.unicodeScalars)
        if points.count <= limit { return text }

        let query = Array(SearchText.jsTrim(rawQuery).lowercased().utf16)
        let haystack = Array(text.lowercased().utf16)
        let matchIndex = indexOf(query, in: haystack)
        let matchPoint = matchIndex < 0 ? 0
            : String(decoding: Array(text.utf16).prefix(matchIndex), as: UTF16.self).unicodeScalars.count
        let budget = max(0, limit - 2)
        let start = max(0, matchPoint - budget / 3)
        let end = min(points.count, start + budget)
        var out = String.UnicodeScalarView()
        out.append(contentsOf: points[start..<end])
        return (start > 0 ? "…" : "") + String(out) + (end < points.count ? "…" : "")
    }

    private static func indexOf(_ needle: [UInt16], in haystack: [UInt16]) -> Int {
        if needle.isEmpty { return 0 }
        guard haystack.count >= needle.count else { return -1 }
        for start in 0...(haystack.count - needle.count)
        where haystack[start] == needle[0] && Array(haystack[start..<(start + needle.count)]) == needle {
            return start
        }
        return -1
    }
}

/// `highlightParts`: where the palette marks the query in a row's text.
enum SearchHighlight {
    struct Part: Equatable, Decodable, Sendable {
        let text: String
        let match: Bool
    }

    /// The query wherever it occurs, ignoring case; failing that, its words
    /// of two letters or more. Empty pieces are dropped.
    static func parts(_ text: String, query: String) -> [Part] {
        let trimmed = SearchText.jsTrim(query)
        let units = Array(text.utf16)
        var parts = trimmed.isEmpty ? nil : split(units, by: [Array(trimmed.utf16)])
        if parts != nil, parts!.count == 1, trimmed.unicodeScalars.contains(where: SearchText.isJSSpace) {
            let words = trimmed.unicodeScalars
                .split(whereSeparator: SearchText.isJSSpace)
                .map { Array(String($0).utf16) }
                .filter { $0.count >= 2 }
            if !words.isEmpty { parts = split(units, by: words) }
        }
        let pieces = parts ?? [(units[...], false)]
        return pieces
            .filter { !$0.0.isEmpty }
            .map { Part(text: String(decoding: $0.0, as: UTF16.self), match: $0.1) }
    }

    /// `String.prototype.split` with a capturing, case-insensitive
    /// alternation of literals: the text between matches and each match.
    private static func split(_ text: [UInt16], by terms: [[UInt16]]) -> [(ArraySlice<UInt16>, Bool)] {
        let folded = text.map(fold)
        let foldedTerms = terms.map { $0.map(fold) }
        var out: [(ArraySlice<UInt16>, Bool)] = []
        var last = 0
        var at = 0
        while at < text.count {
            let hit = foldedTerms.first { term in
                at + term.count <= folded.count && folded[at..<(at + term.count)].elementsEqual(term)
            }
            if let hit {
                out.append((text[last..<at], false))
                out.append((text[at..<(at + hit.count)], true))
                at += hit.count
                last = at
            } else {
                at += 1
            }
        }
        out.append((text[last...], false))
        return out
    }

    /// The `i` flag without `u`: a code unit compares as its uppercase when
    /// that is one code unit and doesn't turn a non-ASCII unit into ASCII.
    private static func fold(_ unit: UInt16) -> UInt16 {
        if unit < 0x80 {
            return (0x61...0x7A).contains(unit) ? unit - 0x20 : unit
        }
        guard let scalar = Unicode.Scalar(unit) else { return unit }
        let upper = Array(String(Character(scalar)).uppercased().utf16)
        guard upper.count == 1, upper[0] >= 0x80 else { return unit }
        return upper[0]
    }
}
