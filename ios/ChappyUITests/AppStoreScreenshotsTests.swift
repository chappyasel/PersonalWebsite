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
        // The book opens in the native reader from its saved notes, the
        // offline view: the simulator leaves a live book page black.
        app.launchArguments = [
            "-ChappyOffline", "YES",
            "-ChappyBooksURL", "https://books.chappyasel.com/the-evolution-of-cooperation",
        ]
        app.launch()
        XCTAssertTrue(app.tabBars.buttons["Books"].waitForExistence(timeout: 20))

        // The room doesn't draw on a simulator, so Home isn't in the
        // listing. Wait for the notes to save (10 s after launch, then
        // about 20 s).
        Thread.sleep(forTimeInterval: 45)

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
        XCTAssertTrue(title.waitForExistence(timeout: 20), "the saved book didn't open")
        Thread.sleep(forTimeInterval: 4)
        keep(app, "2-book")
        let back = app.navigationBars.buttons.element(boundBy: 0)
        if back.exists { back.tap() }
        Thread.sleep(forTimeInterval: 6)
        keep(app, "1-shelf")

        // Reading stats, from the shelf's chart button.
        let stats = app.buttons["Reading Stats"].firstMatch
        XCTAssertTrue(stats.waitForExistence(timeout: 10), "the shelf's Reading Stats button didn't show")
        if stats.exists {
            stats.tap()
            // A failed check attaches nothing, so no wrong screen reaches the listing.
            let opened = app.staticTexts["All Time"].waitForExistence(timeout: 10)
            XCTAssertTrue(opened, "the Reading Stats sheet didn't open")
            Thread.sleep(forTimeInterval: 3)
            if opened { keep(app, "5-stats") }
            // A tap on the dimmed shelf above the sheet closes it.
            app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.12)).tap()
            Thread.sleep(forTimeInterval: 2)
        }

        // Search across books, notes and the site.
        app.tabBars.buttons["Search"].tap()
        let field = app.searchFields.firstMatch
        XCTAssertTrue(field.waitForExistence(timeout: 15), "Search's field didn't show")
        if field.exists {
            field.tap()
            // "think" matches six books and no read twice (a second read is
            // its own row, so "habits" lists 7 Habits twice).
            field.typeText("think")
            let result = app.staticTexts.matching(NSPredicate(format: "label CONTAINS 'Think Again'")).firstMatch
            let found = result.waitForExistence(timeout: 15)
            XCTAssertTrue(found, "Search showed no results for \"think\"")
            Thread.sleep(forTimeInterval: 1)
            // The keyboard's Search key puts it away and leaves the results.
            let submit = app.keyboards.buttons["search"]
            if submit.exists { submit.tap() } else { app.swipeDown(velocity: .slow) }
            Thread.sleep(forTimeInterval: 2)
            if found { keep(app, "6-search") }
        }
    }
}
