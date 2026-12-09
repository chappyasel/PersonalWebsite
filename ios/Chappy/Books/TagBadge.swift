import UIKit

/// A tag's badge colours, as the site's `TagBadge` pill draws them
/// (`src/lib/books/tagColors.ts`).
enum TagBadge {
    /// Hue, saturation and lightness, each as the site writes it (0-360, 0-100, 0-100).
    struct HSL: Equatable {
        var hue, saturation, lightness: Double

        var color: UIColor {
            let s = saturation / 100, l = lightness / 100
            let c = (1 - abs(2 * l - 1)) * s
            let x = c * (1 - abs((hue / 60).truncatingRemainder(dividingBy: 2) - 1))
            let m = l - c / 2
            let (r, g, b): (Double, Double, Double) = switch hue {
            case ..<60: (c, x, 0)
            case ..<120: (x, c, 0)
            case ..<180: (0, c, x)
            case ..<240: (0, x, c)
            case ..<300: (x, 0, c)
            default: (c, 0, x)
            }
            return UIColor(red: r + m, green: g + m, blue: b + m, alpha: 1)
        }
    }

    /// The badge's background and glyph in one theme (`getTagBadgeHsl`).
    static func colors(_ tag: String, dark: Bool) -> (bg: HSL, fg: HSL) {
        guard let hue = hues[tag] else {
            // A tag the curated list lacks is neutral gray in both themes.
            return (HSL(hue: 0, saturation: 0, lightness: 93), HSL(hue: 0, saturation: 0, lightness: 43))
        }
        // `--badge-*` in globals.css (`BADGE_THEMES`); History is gray.
        let saturation = gray.contains(tag) ? 0.0 : 82.0
        return (
            HSL(hue: hue, saturation: saturation, lightness: dark ? 20 : 87),
            HSL(hue: hue, saturation: saturation, lightness: dark ? 87 : 28)
        )
    }

    private static let gray: Set = ["History (Pre-WWII)", "History (Post-WWII)", "Biographies"]

    private static let hues: [String: Double] = [
        "Business Strategy": 120, "Business Operations": 120, "Entrepreneurship": 120,
        "Innovation": 120, "Leadership": 120, "Management": 120,
        "Information Technology": 165, "Emerging Technology": 165, "AI": 165, "Futurism": 165,
        "Pure Science": 210, "Applied Science": 210, "Stats & data": 210, "Physical Health": 210,
        "Clinical Psychology": 255, "Cognitive Psychology": 255, "Habits & Biases": 255,
        "Personal Growth": 300, "Productivity": 300, "Personal Finance": 300,
        "Interpersonal": 345, "Philosophy": 345, "Happiness & Success": 345,
        "Sociology": 30, "Politics": 30, "Macroeconomics": 30, "Microeconomics": 30,
        "Contemporary Issues": 30,
        "History (Pre-WWII)": 0, "History (Post-WWII)": 0, "Biographies": 0,
        "Classical Literature": 60, "Contemporary Literature": 60, "Science Fiction": 60,
    ]
}
