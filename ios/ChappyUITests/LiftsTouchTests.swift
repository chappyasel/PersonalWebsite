import XCTest

/// The Lifts tab's touch features (`docs/plans/ios-native-lifts.md`, Q3):
/// the sync details, the Add sheet, a calendar day's long press, plus the
/// exercise pills and a legend chip. Each step keeps a screenshot, which
/// the Verify page shows (`xcresulttool export attachments`).
final class LiftsTouchTests: XCTestCase {
    private static let dashboard = "https://www.chappyasel.com/weightlifting"

    override func setUp() {
        continueAfterFailure = false
    }

    /// The next launch hung waiting for the app to idle when the last test
    /// left the Add sheet's keyboard up, and the runner was killed.
    override func tearDown() {
        XCUIApplication().terminate()
    }

    private func launch(section: String? = nil) -> XCUIApplication {
        let app = XCUIApplication()
        app.launchArguments = ["-ChappyLiftsURL", Self.dashboard]
        if let section { app.launchArguments += ["-ChappyLiftsSection", section] }
        app.launch()
        XCTAssertTrue(app.staticTexts["Chappy's Weightlifting"].firstMatch.waitForExistence(timeout: 20))
        Thread.sleep(forTimeInterval: 2.5)
        return app
    }

    private func keep(_ app: XCUIApplication, _ name: String) {
        let shot = XCTAttachment(screenshot: app.screenshot())
        shot.name = name
        shot.lifetime = .keepAlways
        add(shot)
    }

    func testSyncDetails() {
        let app = launch()
        let sync = app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Synced'")).firstMatch
        XCTAssertTrue(sync.waitForExistence(timeout: 10))
        sync.tap()
        XCTAssertTrue(app.staticTexts.matching(NSPredicate(format: "label BEGINSWITH 'Phone synced'")).firstMatch.waitForExistence(timeout: 5))
        keep(app, "sync-details")
    }

    func testLegendChip() {
        let app = launch(section: "history")
        let chip = app.buttons.matching(NSPredicate(format: "label CONTAINS 'Evening'")).firstMatch
        XCTAssertTrue(chip.waitForExistence(timeout: 10))
        chip.tap()
        Thread.sleep(forTimeInterval: 0.5)
        keep(app, "legend-evening")
    }

    func testAddSheet() {
        let app = launch(section: "progression")
        let pills = app.buttons.matching(NSPredicate(format: "label CONTAINS '12 exercises'")).firstMatch
        XCTAssertTrue(pills.waitForExistence(timeout: 10))
        pills.tap()
        Thread.sleep(forTimeInterval: 0.6)
        keep(app, "pills")
        app.buttons.matching(NSPredicate(format: "label ENDSWITH 'Add'")).firstMatch.tap()
        let search = app.searchFields.firstMatch
        XCTAssertTrue(search.waitForExistence(timeout: 5))
        Thread.sleep(forTimeInterval: 0.8)
        keep(app, "add-sheet")
        search.tap()
        search.typeText("curl")
        Thread.sleep(forTimeInterval: 0.8)
        keep(app, "add-search-curl")
    }

    func testCalendarDayLongPress() {
        let app = launch(section: "calendar")
        let day = app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'January' AND label CONTAINS ':'")).firstMatch
        XCTAssertTrue(day.waitForExistence(timeout: 15))
        day.press(forDuration: 1.2)
        XCTAssertTrue(app.buttons.matching(NSPredicate(format: "label CONTAINS 'Open'")).firstMatch.waitForExistence(timeout: 5))
        Thread.sleep(forTimeInterval: 0.6)
        keep(app, "day-menu")
    }
}
