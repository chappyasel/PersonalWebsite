import XCTest

/// The App Store listing's screenshots, on a 6.9" iPhone (17 Pro Max,
/// 1320 × 2868). Skipped unless the run sets `CHAPPY_SCREENSHOTS=1`
/// (`TEST_RUNNER_CHAPPY_SCREENSHOTS=1` on xcodebuild), since the room needs
/// time to load and the shots are only wanted for a new listing.
final class AppStoreScreenshotsTests: XCTestCase {
    private func keep(_ app: XCUIApplication, _ name: String) {
        let shot = XCTAttachment(screenshot: app.screenshot())
        shot.name = name
        shot.lifetime = .keepAlways
        add(shot)
    }

    func testListingScreenshots() throws {
        try XCTSkipUnless(ProcessInfo.processInfo.environment["CHAPPY_SCREENSHOTS"] == "1",
                          "set CHAPPY_SCREENSHOTS=1 for the listing's screenshots")
        continueAfterFailure = true
        let app = XCUIApplication()
        app.launchArguments = ["-ChappyBooksURL", "https://books.chappyasel.com/the-evolution-of-cooperation"]
        app.launch()
        XCTAssertTrue(app.tabBars.buttons["Books"].waitForExistence(timeout: 20))

        // Home: the room, once it has drawn (software WebGL on a simulator
        // is slow; a blank shot here is left out of the listing).
        Thread.sleep(forTimeInterval: 60)
        keep(app, "1-home")

        // Systems: the three cards.
        app.tabBars.buttons["Systems"].tap()
        Thread.sleep(forTimeInterval: 6)
        keep(app, "4-systems")

        // Lifts: records and charts.
        app.tabBars.buttons["Lifts"].tap()
        Thread.sleep(forTimeInterval: 6)
        keep(app, "3-lifts")

        // Books opens the launch argument's book over the shelf: its notes,
        // then back to the shelf.
        app.tabBars.buttons["Books"].tap()
        let title = app.staticTexts["The Evolution of Cooperation"].firstMatch
        XCTAssertTrue(title.waitForExistence(timeout: 45), "the book page didn't load")
        Thread.sleep(forTimeInterval: 4)
        keep(app, "2-book")
        let back = app.navigationBars.buttons.element(boundBy: 0)
        if back.exists { back.tap() }
        Thread.sleep(forTimeInterval: 6)
        keep(app, "0-shelf")
    }
}
