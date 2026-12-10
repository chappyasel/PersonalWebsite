import XCTest

/// Every book's notes are saved on the phone (`OfflineBooks`), and a book
/// that can't load opens them natively. The first launch saves them and
/// Settings counts them; the second opens a book with `-ChappyOffline`,
/// which skips the page as a phone without a connection fails to load it.
final class OfflineReadingTests: XCTestCase {
    private func keep(_ app: XCUIApplication, _ name: String) {
        let shot = XCTAttachment(screenshot: app.screenshot())
        shot.name = name
        shot.lifetime = .keepAlways
        add(shot)
    }

    func testBooksReadOffline() {
        continueAfterFailure = true
        let app = XCUIApplication()
        app.launch()
        XCTAssertTrue(app.tabBars.buttons["Search"].waitForExistence(timeout: 15))

        // The shelf loads, and the notes save behind it.
        app.tabBars.buttons["Books"].tap()
        app.tabBars.buttons["Search"].tap()
        let settings = app.buttons.matching(NSPredicate(format: "label CONTAINS 'Settings'")).firstMatch
        XCTAssertTrue(settings.waitForExistence(timeout: 10))
        settings.tap()
        let saved = app.staticTexts.matching(NSPredicate(format: "label MATCHES '[1-9][0-9]* books'")).firstMatch
        XCTAssertTrue(saved.waitForExistence(timeout: 120), "Settings never counted saved books")
        Thread.sleep(forTimeInterval: 1)
        keep(app, "settings-offline-count")
        app.terminate()

        let offline = XCUIApplication()
        offline.launchArguments = [
            "-ChappyOffline", "YES",
            "-ChappyBooksURL", "https://books.chappyasel.com/the-evolution-of-cooperation",
        ]
        offline.launch()
        // `-ChappyBooksURL` opens the book when the Books tab first shows.
        XCTAssertTrue(offline.tabBars.buttons["Books"].waitForExistence(timeout: 15))
        offline.tabBars.buttons["Books"].tap()
        let banner = offline.staticTexts["Offline. These are the notes saved on this phone."]
        XCTAssertTrue(banner.waitForExistence(timeout: 20), "the book didn't open its saved notes")
        XCTAssertTrue(offline.staticTexts["The Evolution of Cooperation"].exists)
        Thread.sleep(forTimeInterval: 1.5)
        keep(offline, "offline-book-top")
        offline.swipeUp(velocity: .slow)
        offline.swipeUp(velocity: .slow)
        Thread.sleep(forTimeInterval: 1)
        keep(offline, "offline-book-toggles")
    }
}
