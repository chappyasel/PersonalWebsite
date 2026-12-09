import XCTest

/// An edge swipe back from a Systems document to the cards, held halfway so
/// a recording shows the bar's buttons mid-transition.
final class SwipeBackTests: XCTestCase {
    func testSwipeBackFromSystems() {
        let app = XCUIApplication()
        app.launch()
        let tab = app.tabBars.buttons["Systems"]
        XCTAssertTrue(tab.waitForExistence(timeout: 15))
        tab.tap()
        let card = app.buttons.matching(NSPredicate(format: "label CONTAINS 'seven layers I use'")).firstMatch
        XCTAssertTrue(card.waitForExistence(timeout: 15))
        card.tap()
        XCTAssertTrue(app.staticTexts["Personal Systems"].firstMatch.waitForExistence(timeout: 15))
        Thread.sleep(forTimeInterval: 3)
        for _ in 0..<2 {
            app.coordinate(withNormalizedOffset: CGVector(dx: 0.005, dy: 0.5)).press(
                forDuration: 0.01, thenDragTo: app.coordinate(withNormalizedOffset: CGVector(dx: 0.4, dy: 0.5)),
                withVelocity: .slow, thenHoldForDuration: 3)
            Thread.sleep(forTimeInterval: 3)
            if !app.navigationBars.buttons.firstMatch.exists { card.tap(); Thread.sleep(forTimeInterval: 3) }
        }
    }
}
