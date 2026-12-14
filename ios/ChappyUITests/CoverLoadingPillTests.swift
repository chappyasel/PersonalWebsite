import XCTest

/// The room cover's loading pill (`CoverLoadingPill`): a tap on the cover's
/// picture brings it up at once, before its 3 s timer, and it leaves with the
/// cover. The simulator's room never goes live, so the cover holds for its
/// full 10 s and hands over to the flat drawing, which this test rides.
final class CoverLoadingPillTests: XCTestCase {
    override func setUp() {
        continueAfterFailure = false
    }

    private func keep(_ app: XCUIApplication, _ name: String) {
        let shot = XCTAttachment(screenshot: app.screenshot())
        shot.name = name
        shot.lifetime = .keepAlways
        add(shot)
    }

    func testTapBringsPillAndCoverTakesItAway() throws {
        let app = XCUIApplication()
        app.launch()

        // The card goes up with the cover (`HomeCard.showBeforeRoom`).
        let title = app.buttons["homeCardTitle"]
        XCTAssertTrue(title.waitForExistence(timeout: 30))
        let coverUp = Date()
        let pill = app.descendants(matching: .any)["coverLoadingPill"]
        XCTAssertFalse(pill.exists, "no pill before its 3 s")

        // A tap in the sky, above the shelf and away from the card.
        app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.3)).tap()
        XCTAssertTrue(pill.waitForExistence(timeout: 1), "a tap on the cover brings the pill")
        let shownAfter = Date().timeIntervalSince(coverUp)
        XCTAssertLessThan(shownAfter, 2.8, "the tap, not the timer, brought it")
        keep(app, "1-tapped")

        // The cover lifts at its 10 s limit here, and the pill goes with it.
        let gone = NSPredicate(format: "exists == false")
        expectation(for: gone, evaluatedWith: pill)
        waitForExpectations(timeout: 15)
        keep(app, "2-cover-lifted")
    }
}
