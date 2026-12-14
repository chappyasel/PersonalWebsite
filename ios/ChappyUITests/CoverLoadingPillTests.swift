import XCTest

/// The room cover's loading pill (`CoverLoadingPill`): a tap on the cover's
/// picture brings it up at once, before its 3 s timer, and it leaves with the
/// cover. The simulator's room rarely goes live, so the cover holds for its
/// limit and hands over to the flat drawing. A tap over the web view takes
/// XCUITest 10 s or more to land, so the test holds the cover to 60 s
/// (`-ChappyCoverLimit` also ignores the room's reports, which on a busy Mac
/// can come before the tap) and keeps the pill's own timer past it.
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
        app.launchArguments = ["-ChappyCoverLimit", "60", "-ChappyLoadingPillDelay", "600"]
        app.launch()

        // The card goes up with the cover (`HomeCard.showBeforeRoom`).
        let title = app.buttons["homeCardTitle"]
        XCTAssertTrue(title.waitForExistence(timeout: 30))
        let pill = app.descendants(matching: .any)["coverLoadingPill"]
        XCTAssertFalse(pill.exists, "no pill before a tap")

        // A tap in empty sky: under the cover the page is live, and a tap on
        // the portrait would open it and lift the cover.
        app.coordinate(withNormalizedOffset: CGVector(dx: 0.85, dy: 0.17)).tap()
        XCTAssertTrue(pill.waitForExistence(timeout: 2), "a tap on the cover brings the pill")
        keep(app, "1-tapped")

        // The cover lifts at its limit here, and the pill goes with it.
        let gone = NSPredicate(format: "exists == false")
        expectation(for: gone, evaluatedWith: pill)
        waitForExpectations(timeout: 60)
        keep(app, "2-cover-lifted")
    }
}
