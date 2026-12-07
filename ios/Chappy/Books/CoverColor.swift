import Foundation

/// The shelf's color sort and the cover badge palette, ported from
/// `src/lib/books/coverColor.ts` and `src/lib/books/cardPalette.ts`. Keep the
/// constants in step with those files.
enum CoverColor {
    struct RGB { var r, g, b: Double }
    struct HSL { var h, s, l: Double }
    struct Lab { var L, a, b: Double }
    struct Point { let lab: Lab; let hue: Double }

    static let families = [
        "Red", "Brown", "Orange", "Yellow", "Green", "Teal", "Blue", "Purple", "Pink",
        "Black", "Gray", "White",
    ]
    private static let neutralFamilies: Set<String> = ["Black", "Gray", "White"]
    static let unknownLabel = "Other"

    static func parseHex(_ hex: String?) -> RGB? {
        guard let hex else { return nil }
        let trimmed = hex.trimmingCharacters(in: .whitespaces)
        guard trimmed.count == 7, trimmed.hasPrefix("#"),
              let value = Int(trimmed.dropFirst(), radix: 16) else { return nil }
        return RGB(r: Double((value >> 16) & 255), g: Double((value >> 8) & 255), b: Double(value & 255))
    }

    static func hsl(_ c: RGB) -> HSL {
        let rn = c.r / 255, gn = c.g / 255, bn = c.b / 255
        let maxV = max(rn, gn, bn), minV = min(rn, gn, bn)
        let d = maxV - minV
        let l = (maxV + minV) / 2
        var h = 0.0
        if d > 0 {
            if maxV == rn { h = ((gn - bn) / d).truncatingRemainder(dividingBy: 6) }
            else if maxV == gn { h = (bn - rn) / d + 2 }
            else { h = (rn - gn) / d + 4 }
            h *= 60
            if h < 0 { h += 360 }
        }
        let s = d == 0 ? 0 : d / (1 - abs(2 * l - 1))
        return HSL(h: h, s: s, l: l)
    }

    private static func linear(_ channel: Double) -> Double {
        let n = channel / 255
        return n <= 0.04045 ? n / 12.92 : pow((n + 0.055) / 1.055, 2.4)
    }

    private static func round4(_ value: Double) -> Double { (value * 10_000).rounded() / 10_000 }

    static func oklab(_ c: RGB) -> Lab {
        let lr = linear(c.r), lg = linear(c.g), lb = linear(c.b)
        let l = cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb)
        let m = cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb)
        let s = cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb)
        return Lab(
            L: round4(0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s),
            a: round4(1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s),
            b: round4(0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s)
        )
    }

    static func distance(_ p: Lab, _ q: Lab) -> Double {
        let dL = p.L - q.L, da = p.a - q.a, db = p.b - q.b
        return (dL * dL + da * da + db * db).squareRoot()
    }

    // MARK: Families

    private static let redWrapHue = 338.0

    static func family(_ c: HSL) -> String {
        if c.l < 0.12 { return "Black" }
        if c.l >= 0.9 { return "White" }
        if c.l >= 0.85, c.s < 0.3 { return "White" }
        if c.s < 0.12 {
            if c.l < 0.25 { return "Black" }
            if c.l < 0.8 { return "Gray" }
            return "White"
        }
        let h = c.h
        if h >= 10, h < 50, c.l < 0.36 || c.s < 0.5 || (c.l < 0.42 && c.s < 0.6) { return "Brown" }
        if h < 12 || h >= redWrapHue { return "Red" }
        if h < 42 { return "Orange" }
        if h < 68 { return "Yellow" }
        if h < 165 { return "Green" }
        if h < 195 { return "Teal" }
        if h < 255 { return "Blue" }
        if h < 300 { return "Purple" }
        return "Pink"
    }

    /// Section header for the color sort.
    static func label(_ hex: String?) -> String {
        parseHex(hex).map { family(hsl($0)) } ?? unknownLabel
    }

    static func labelPrecedes(_ a: String, _ b: String, ascending: Bool) -> Bool {
        if a == unknownLabel { return false }
        if b == unknownLabel { return true }
        let diff = (families.firstIndex(of: a) ?? 0) - (families.firstIndex(of: b) ?? 0)
        return ascending ? diff < 0 : diff > 0
    }

    // MARK: Rainbow order

    /// Open path from `start` to `end` through every point, short in OKLab:
    /// nearest neighbour, then 2-opt and or-opt.
    static func smoothPath(_ points: [Lab], start: Int, end endIn: Int) -> [Int] {
        let n = points.count
        if n == 0 { return [] }
        if n == 1 { return [0] }
        var end = endIn
        if start == end {
            var best = -1.0
            for i in 0..<n where i != start {
                let d = distance(points[start], points[i])
                if d > best { best = d; end = i }
            }
        }
        var dist = [Double](repeating: 0, count: n * n)
        for i in 0..<n {
            for j in (i + 1)..<n {
                let d = distance(points[i], points[j])
                dist[i * n + j] = d
                dist[j * n + i] = d
            }
        }
        func D(_ i: Int, _ j: Int) -> Double { dist[i * n + j] }

        var remaining = Set((0..<n).filter { $0 != start && $0 != end })
        var path = [start]
        var current = start
        while !remaining.isEmpty {
            var next = -1
            var best = Double.infinity
            for candidate in remaining {
                let d = D(current, candidate)
                if d < best || (d == best && candidate < next) {
                    best = d
                    next = candidate
                }
            }
            remaining.remove(next)
            path.append(next)
            current = next
        }
        path.append(end)

        let epsilon = 1e-9
        var improved = true
        var passes = 0
        while improved, passes < 200 {
            passes += 1
            improved = false
            if n >= 4 {
                for i in 1..<(n - 2) {
                    for j in (i + 1)..<(n - 1) {
                        let gain = D(path[i - 1], path[i]) + D(path[j], path[j + 1])
                            - D(path[i - 1], path[j]) - D(path[i], path[j + 1])
                        if gain > epsilon {
                            path[i...j].reverse()
                            improved = true
                        }
                    }
                }
            }
            for len in 1...3 {
                var i = 1
                while i + len - 1 < n - 1 {
                    let before = path[i - 1], first = path[i]
                    let last = path[i + len - 1], after = path[i + len]
                    let removeGain = D(before, first) + D(last, after) - D(before, after)
                    var bestGain = epsilon
                    var bestAt = -1
                    var bestReversed = false
                    for k in 0..<(n - 1) {
                        if k >= i - 1 && k < i + len { continue }
                        let p = path[k], q = path[k + 1]
                        let base = D(p, q)
                        let forward = D(p, first) + D(last, q) - base
                        let reversed = D(p, last) + D(first, q) - base
                        if removeGain - forward > bestGain {
                            bestGain = removeGain - forward
                            bestAt = k
                            bestReversed = false
                        }
                        if removeGain - reversed > bestGain {
                            bestGain = removeGain - reversed
                            bestAt = k
                            bestReversed = true
                        }
                    }
                    if bestAt >= 0 {
                        var run = Array(path[i..<(i + len)])
                        path.removeSubrange(i..<(i + len))
                        if bestReversed { run.reverse() }
                        let insertAt = bestAt < i ? bestAt + 1 : bestAt + 1 - len
                        path.insert(contentsOf: run, at: insertAt)
                        improved = true
                    }
                    i += 1
                }
            }
        }
        return path
    }

    /// Books as a rainbow, family by family, each family along a smooth path.
    /// Books without a color trail the run in either direction.
    static func order<T: CoverColored>(_ items: [T], ascending: Bool) -> [T] {

        var byFamily: [String: [(item: T, point: Point)]] = [:]
        var unknown: [T] = []
        for item in items {
            guard let rgb = parseHex(item.coverColor) else {
                unknown.append(item)
                continue
            }
            let color = hsl(rgb)
            let fam = family(color)
            let hue = fam == "Red" && color.h >= redWrapHue ? color.h - 360 : color.h
            byFamily[fam, default: []].append((item, Point(lab: oklab(rgb), hue: hue)))
        }

        var run: [T] = []
        var previousEnd: Lab?
        for fam in families {
            guard let bucket = byFamily[fam], !bucket.isEmpty else { continue }
            let labs = bucket.map(\.point.lab)
            var start = 0
            var end = 0
            if neutralFamilies.contains(fam) {
                for (i, entry) in bucket.enumerated() {
                    if entry.point.lab.L < bucket[start].point.lab.L { start = i }
                    if entry.point.lab.L > bucket[end].point.lab.L { end = i }
                }
            } else {
                let chromas = bucket.map { hypot($0.point.lab.a, $0.point.lab.b) }
                let median = chromas.sorted()[chromas.count / 2]
                var anchors = bucket.indices.filter { chromas[$0] >= median * 0.5 }
                if anchors.count < 2 { anchors = Array(bucket.indices) }
                end = anchors[0]
                for i in anchors where bucket[i].point.hue > bucket[end].point.hue { end = i }
                let entries = anchors.filter { $0 != end }
                start = entries.first ?? end
                if let previousEnd {
                    var best = Double.infinity
                    for i in entries {
                        let d = distance(previousEnd, bucket[i].point.lab)
                        if d < best { best = d; start = i }
                    }
                } else {
                    for i in entries where bucket[i].point.hue < bucket[start].point.hue { start = i }
                }
                if start == end, bucket.count > 1 { start = end == 0 ? 1 : 0 }
            }
            let path = smoothPath(labs, start: start, end: end)
            run.append(contentsOf: path.map { bucket[$0].item })
            previousEnd = labs[path[path.count - 1]]
        }
        if !ascending { run.reverse() }
        return run + unknown
    }

    // MARK: Badge palette

    /// The wash and ink a cover's badges use (`bookCardPalette`).
    struct Palette {
        let wash: RGB
        let foreground: RGB
        let isLight: Bool
    }

    private static func luminance(_ c: RGB) -> Double {
        0.2126 * linear(c.r) + 0.7152 * linear(c.g) + 0.0722 * linear(c.b)
    }

    private static func atLightness(_ c: HSL, _ lightness: Double) -> RGB {
        let amplitude = c.s * min(lightness, 1 - lightness)
        func channel(_ offset: Double) -> Double {
            let k = (offset + c.h / 30).truncatingRemainder(dividingBy: 12)
            return 255 * (lightness - amplitude * max(-1, min(k - 3, 9 - k, 1)))
        }
        return RGB(r: channel(0), g: channel(8), b: channel(4))
    }

    static func palette(_ hex: String?) -> Palette {
        let color = parseHex(hex) ?? RGB(r: 41, g: 37, b: 36)
        let light = luminance(color) > 0.28
        let original = hsl(color)
        var lightness = original.l
        var wash = color
        for _ in 0..<24 {
            let brightness = luminance(wash)
            if light ? brightness >= 0.44 : brightness <= 0.075 { break }
            lightness = light ? lightness + (1 - lightness) * 0.08 : lightness * 0.92
            wash = atLightness(original, lightness)
        }
        let ink = light ? RGB(r: 0x24, g: 0x23, b: 0x1f) : RGB(r: 0xfa, g: 0xf8, b: 0xf3)
        return Palette(wash: wash, foreground: ink, isLight: light)
    }
}

protocol CoverColored {
    var coverColor: String? { get }
}

extension ShelfBook: CoverColored {}
