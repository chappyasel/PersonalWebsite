import CoreGraphics

/// How an open iPhone Duo shares its screen between a list and the page
/// opened from it. Pure, so the tests can check every shape
/// (`docs/plans/iphone-duo.md`, "Widths").
enum BesideWidth {
    static let leastPage: CGFloat = 320

    /// The window's smaller side tells an open Duo from every other iPhone:
    /// 669 points, against 466 closed and at most 440 on an ordinary one. Two
    /// apps sharing the screen each get a narrower window, and keep the push.
    static func isOpen(_ window: CGSize) -> Bool { min(window.width, window.height) >= 600 }

    /// The row a list and its page share, clear of the side column.
    struct Row: Equatable {
        var window: CGSize
        var leading: CGFloat = 0
        var trailing: CGFloat = 0
        /// The fold's strip across the window, while the phone is held partly
        /// folded like a book.
        var strip: ClosedRange<CGFloat>?
        /// Two columns of covers fit in 240 points. A Lifts row holds a name
        /// and its numbers, and needs more.
        var leastList: CGFloat = 240

        var width: CGFloat { window.width - leading - trailing }
        var isWide: Bool { window.width > window.height }
        /// The most the list may take.
        var mostList: CGFloat { max(width - BesideWidth.leastPage, leastList) }
    }

    struct Split: Equatable {
        var list: CGFloat
        /// Kept clear between the two, for the fold.
        var gap: CGFloat = 0
    }

    /// `chosen` is the width the list was last dragged to, or nil. Wide, the
    /// edge starts on the fold. Tall, the page gets the wider side.
    static func split(_ row: Row, chosen: CGFloat?) -> Split {
        if row.isWide, let strip = row.strip {
            return Split(list: strip.lowerBound - row.leading, gap: strip.upperBound - strip.lowerBound)
        }
        let start = row.isWide ? row.window.width / 2 - row.leading : row.width * 0.4
        return Split(list: clamped(chosen ?? start, in: row).rounded())
    }

    static func clamped(_ list: CGFloat, in row: Row) -> CGFloat {
        min(max(list, row.leastList), row.mostList)
    }
}
