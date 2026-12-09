import XCTest

/// The shelf's reading stats as a glass card sized to its content: the
/// year stepper is its heading, there's no title or Done button, and a tap
/// outside dismisses it (Owner, 2026-12-08).
final class ReadingStatsTests: XCTestCase {
    private var app: XCUIApplication!

    override func setUp() {
        continueAfterFailure = true
        app = XCUIApplication()
        app.launch()
        let tab = app.tabBars.buttons["Books"]
        XCTAssertTrue(tab.waitForExistence(timeout: 15))
        tab.tap()
    }

    private func keep(_ name: String) {
        let shot = XCTAttachment(screenshot: app.screenshot())
        shot.name = name
        shot.lifetime = .keepAlways
        add(shot)
    }

    func testCardOpensStepsAndDismisses() {
        let open = app.buttons["Reading Stats"].firstMatch
        XCTAssertTrue(open.waitForExistence(timeout: 15))
        open.tap()
        let heading = app.staticTexts["All Time"].firstMatch
        XCTAssertTrue(heading.waitForExistence(timeout: 15), "no All Time heading")
        Thread.sleep(forTimeInterval: 1.5)
        keep("stats-all-time")
        XCTAssertFalse(app.buttons["Done"].exists, "the card still has a Done button")
        XCTAssertFalse(app.navigationBars["Reading Stats"].exists, "the card still has a title")
        // As tall as its content: the heading sits well down the screen.
        XCTAssertGreaterThan(heading.frame.minY, app.frame.height * 0.35, "the card fills the screen")

        app.buttons["Previous Year"].firstMatch.tap()
        Thread.sleep(forTimeInterval: 2.5)
        keep("stats-year")
        let year = app.staticTexts.matching(NSPredicate(format: "label MATCHES '20[0-9][0-9]'")).firstMatch
        let change = app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'View '")).firstMatch
        if year.exists, change.exists {
            XCTAssertFalse(year.frame.intersects(change.frame), "the change overlaps the year")
        }

        app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.08)).tap()
        Thread.sleep(forTimeInterval: 1.5)
        XCTAssertFalse(app.buttons["Previous Year"].exists, "a tap outside didn't dismiss the card")
        keep("stats-dismissed")
    }
}
