import Foundation

/// The shelf's address parameters (`searchParamsParsers` in
/// `src/app/books/lib/searchParams.ts`), read and written the way the site's
/// nuqs does, so a shelf shared from the app opens the same on the web and a
/// web link opens the same in the app.
struct ShelfParams: Equatable, Sendable {
    var tags: [String] = []
    var minRating: Int?
    var hasNotes: Bool?
    var hasSummary: Bool?
    var isReread: Bool?
    var abandoned: Bool?
    var q = ""
    var sort = "finished"
    var order: String?
    var size = "M"

    /// Every key, in the order the site writes them.
    static let keys = ["tags", "minRating", "hasNotes", "hasSummary", "isReread", "abandoned", "q", "sort", "order", "size"]

    var filters: ShelfFilters {
        ShelfFilters(
            tags: tags, minRating: minRating, hasNotes: hasNotes,
            hasSummary: hasSummary, isReread: isReread, abandoned: abandoned
        )
    }

    /// The sort the shelf shows (`resolveSort`): a legacy `finished-desc`
    /// still works, an explicit `order` wins over its suffix, and anything
    /// unknown falls back to the read date in its own direction.
    var resolvedSort: (field: ShelfSortField, ascending: Bool) {
        var fieldPart = sort
        var orderPart = order
        if fieldPart.contains("-") {
            let parts = fieldPart.split(separator: "-", omittingEmptySubsequences: false).map(String.init)
            fieldPart = parts[0]
            if orderPart == nil { orderPart = parts.count > 1 ? parts[1] : nil }
        }
        let field = ShelfSortField(rawValue: fieldPart) ?? .finished
        let ascending = orderPart == "asc" ? true : orderPart == "desc" ? false : field.defaultAscending
        return (field, ascending)
    }

    /// The values the site's own controls would leave in the address for
    /// this shelf: a picked field writes `sort`, and `order` only when it
    /// isn't the field's own direction (`BookSort`).
    init(
        filters: ShelfFilters, query: String, sortField: ShelfSortField, ascending: Bool, size: ShelfSize
    ) {
        tags = filters.tags
        minRating = filters.minRating
        hasNotes = filters.hasNotes
        hasSummary = filters.hasSummary
        isReread = filters.isReread
        abandoned = filters.abandoned
        q = query
        sort = sortField.rawValue
        order = ascending == sortField.defaultAscending ? nil : (ascending ? "asc" : "desc")
        self.size = size.rawValue
    }

    init() {}
}

enum ShelfURL {
    static let origin = "https://books.chappyasel.com"

    // MARK: Writing

    /// The query string nuqs writes (`serializeShelfParams`): defaults and
    /// nils left out, "?" first, or empty when nothing is left.
    static func search(_ params: ShelfParams) -> String {
        var pairs: [(String, String)] = []
        if !params.tags.isEmpty {
            pairs.append(("tags", params.tags.map { $0.replacingOccurrences(of: ",", with: "%2C") }.joined(separator: ",")))
        }
        if let minRating = params.minRating { pairs.append(("minRating", String(minRating))) }
        if let value = params.hasNotes { pairs.append(("hasNotes", String(value))) }
        if let value = params.hasSummary { pairs.append(("hasSummary", String(value))) }
        if let value = params.isReread { pairs.append(("isReread", String(value))) }
        if let value = params.abandoned { pairs.append(("abandoned", String(value))) }
        if !params.q.isEmpty { pairs.append(("q", params.q)) }
        if params.sort != "finished" { pairs.append(("sort", params.sort)) }
        if let order = params.order { pairs.append(("order", order)) }
        if params.size != "M" { pairs.append(("size", params.size)) }
        guard !pairs.isEmpty else { return "" }
        return "?" + pairs.map { "\($0.0)=\(encodeValue($0.1))" }.joined(separator: "&")
    }

    /// The shelf's link, as `shelfHref` builds it.
    static func href(_ params: ShelfParams) -> String { origin + "/" + search(params) }

    static func url(_ params: ShelfParams) -> URL {
        URL(string: href(params)) ?? URL(string: origin + "/")!
    }

    /// nuqs's `encodeQueryValue`: the few characters an address bar would
    /// misread are escaped, a space becomes "+", and the rest stays as typed.
    static func encodeValue(_ value: String) -> String {
        var out = ""
        for scalar in value.unicodeScalars {
            switch scalar {
            case "%": out += "%25"
            case "+": out += "%2B"
            case " ": out += "+"
            case "#": out += "%23"
            case "&": out += "%26"
            case "\"": out += "%22"
            case "'": out += "%27"
            case "`": out += "%60"
            case "<": out += "%3C"
            case ">": out += "%3E"
            default:
                if scalar.value < 0x20 {
                    out += String(format: "%%%02X", scalar.value)
                } else {
                    out.unicodeScalars.append(scalar)
                }
            }
        }
        return out
    }

    // MARK: Reading

    /// The address's shelf parameters, defaults filled in (`loadShelfParams`).
    static func params(fromQuery query: String?) -> ShelfParams {
        let pairs = searchParams(query ?? "")
        func first(_ key: String) -> String? { pairs.first { $0.0 == key }?.1 }
        var params = ShelfParams()
        if let raw = first("tags") {
            params.tags = raw.isEmpty
                ? []
                : raw.components(separatedBy: ",").map { $0.replacingOccurrences(of: "%2C", with: ",") }
        }
        params.minRating = first("minRating").flatMap(parseInt)
        params.hasNotes = first("hasNotes").map(parseBool)
        params.hasSummary = first("hasSummary").map(parseBool)
        params.isReread = first("isReread").map(parseBool)
        params.abandoned = first("abandoned").map(parseBool)
        params.q = first("q") ?? ""
        params.sort = first("sort") ?? "finished"
        params.order = first("order")
        params.size = first("size") ?? "M"
        return params
    }

    /// Whether the address names any shelf parameter at all.
    static func hasShelfParams(_ query: String?) -> Bool {
        searchParams(query ?? "").contains { ShelfParams.keys.contains($0.0) }
    }

    /// `parseAsBoolean`: "true" in any case is true, anything else false.
    static func parseBool(_ value: String) -> Bool { value.lowercased() == "true" }

    /// JavaScript's `parseInt` with no radix: leading space, a sign, then
    /// decimal digits (or hex after "0x"), nil when there are none.
    static func parseInt(_ value: String) -> Int? {
        var chars = Substring(value).drop { $0.isWhitespace }
        var sign = 1
        if chars.first == "-" || chars.first == "+" {
            if chars.first == "-" { sign = -1 }
            chars = chars.dropFirst()
        }
        var radix = 10
        if chars.lowercased().hasPrefix("0x") {
            radix = 16
            chars = chars.dropFirst(2)
        }
        let digits = chars.prefix { $0.isASCII && $0.isHexDigit && Int(String($0), radix: radix) != nil }
        guard !digits.isEmpty, let number = Int(digits, radix: radix) else { return nil }
        return sign * number
    }

    /// `URLSearchParams` reading a query: pairs split on "&" and the first
    /// "=", "+" read as a space, then percent-decoded as UTF-8.
    static func searchParams(_ query: String) -> [(String, String)] {
        var text = Substring(query)
        if text.first == "?" { text = text.dropFirst() }
        return text.split(separator: "&", omittingEmptySubsequences: true).map { part in
            let pieces = part.split(separator: "=", maxSplits: 1, omittingEmptySubsequences: false)
            let name = decode(pieces[0])
            let value = pieces.count > 1 ? decode(pieces[1]) : ""
            return (name, value)
        }
    }

    private static func decode(_ text: Substring) -> String {
        var bytes: [UInt8] = []
        let utf8 = Array(text.utf8)
        var i = 0
        while i < utf8.count {
            let byte = utf8[i]
            if byte == UInt8(ascii: "+") {
                bytes.append(UInt8(ascii: " "))
            } else if byte == UInt8(ascii: "%"), i + 2 < utf8.count,
                      let high = hexValue(utf8[i + 1]), let low = hexValue(utf8[i + 2]) {
                bytes.append(high << 4 | low)
                i += 2
            } else {
                bytes.append(byte)
            }
            i += 1
        }
        return String(decoding: bytes, as: UTF8.self)
    }

    private static func hexValue(_ byte: UInt8) -> UInt8? {
        switch byte {
        case UInt8(ascii: "0")...UInt8(ascii: "9"): byte - UInt8(ascii: "0")
        case UInt8(ascii: "a")...UInt8(ascii: "f"): byte - UInt8(ascii: "a") + 10
        case UInt8(ascii: "A")...UInt8(ascii: "F"): byte - UInt8(ascii: "A") + 10
        default: nil
        }
    }
}
