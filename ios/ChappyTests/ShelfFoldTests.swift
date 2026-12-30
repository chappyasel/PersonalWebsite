import Testing
@testable import Chappy

/// The shelf on an iPhone Duo open wide: the row is 835 points, and the
/// screen folds 459.5 points along it.
struct ShelfFoldTests {
    @Test(arguments: [(ShelfSize.S, 7), (.M, 5), (.L, 3)])
    func aGapFallsOnTheFold(size: ShelfSize, count: Int) {
        let fold = 459.5, width = 835.0
        let fit = ShelfFold.columns(minimum: size.minimumWidth, width: width, fold: fold)
        #expect(fit.count == count)
        let step = fit.width + ShelfFold.gap
        #expect(Double(fit.count) * step - ShelfFold.gap <= width)
        for column in 0..<fit.count {
            let left = Double(column) * step
            #expect(left > fold || left + fit.width < fold, "column \(column)")
        }
    }

    /// With the bar on the left, the longer half is after the fold.
    @Test func theBarMayStandOnTheLeft() {
        let fit = ShelfFold.columns(minimum: 150, width: 835, fold: 375.5)
        #expect(fit.count == 4)
        #expect(fit.width > 150)
    }

    /// The full view, whose covers never grow past what fits every book.
    @Test(arguments: [18.0, 47, 100])
    func aGapFallsOnTheFoldInTheFullView(maximum: Double) {
        let fold = 459.5, width = 835.0
        let fit = ShelfFold.columns(maximum: maximum, width: width, fold: fold)
        #expect(fit.width <= maximum)
        let step = fit.width + ShelfZoom.gap
        #expect(Double(fit.count) * step - ShelfZoom.gap <= width)
        for column in 0..<fit.count {
            let left = Double(column) * step
            #expect(left > fold || left + fit.width < fold, "column \(column)")
        }
    }
}
