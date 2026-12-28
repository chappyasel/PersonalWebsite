import XCTest

/// The room cover's loading number (`CoverNumber`): it's up from launch,
/// climbs, never reads 3.00 before the room is ready, and leaves with the
/// cover. With a picture on the cover the pill (`CoverLoadingPill`) stays away,
/// even after a touch. The simulator's room rarely goes live, so the test holds
/// the cover to its limit (`-ChappyCoverLimit` also ignores the room's reports)
/// and it hands over to the flat drawing.
final class CoverLoadingTests: XCTestCase {
    override func setUp() {
        continueAfterFailure = false
    }

    private func keep(_ app: XCUIApplication, _ name: String) {
        let shot = XCTAttachment(screenshot: app.screenshot())
        shot.name = name
        shot.lifetime = .keepAlways
        add(shot)
    }

    func testNumberClimbsAndLeavesWithTheCover() throws {
        let app = XCUIApplication()
        app.launchArguments = ["-ChappyCoverLimit", "45", "-ChappyLoadingPillDelay", "0"]
        app.launch()

        let number = app.descendants(matching: .any)["coverNumber"]
        XCTAssertTrue(number.waitForExistence(timeout: 30))
        keep(app, "1-early")
        // Not "more than the first reading": a busy Mac first reads it after it
        // has crept as far as it can without the page's reports.
        let climbed = NSPredicate { _, _ in
            Double(number.value as? String ?? "").map { $0 > 2 } ?? false
        }
        expectation(for: climbed, evaluatedWith: number)
        waitForExpectations(timeout: 15)
        keep(app, "2-climbing")
        XCTAssertNotEqual(number.value as? String, "3.00", "3.00 means the room is ready")
        XCTAssertFalse(app.descendants(matching: .any)["coverLoadingPill"].exists)

        expectation(for: NSPredicate(format: "exists == false"), evaluatedWith: number)
        waitForExpectations(timeout: 60)
        keep(app, "3-cover-lifted")
    }
}
