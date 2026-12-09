import XCTest

/// The Books shelf's Filters menu and its Tags submenu. Each step keeps a
/// screenshot for the Verify page.
final class BooksFiltersTests: XCTestCase {
    private var app: XCUIApplication!

    override func setUp() {
        continueAfterFailure = true
        app = XCUIApplication()
        app.launch()
        let tab = app.tabBars.buttons["Books"]
        XCTAssertTrue(tab.waitForExistence(timeout: 15))
        tab.tap()
        Thread.sleep(forTimeInterval: 3)
    }

    override func tearDown() {
        app.terminate()
    }

    private func keep(_ name: String) {
        let shot = XCTAttachment(screenshot: app.screenshot())
        shot.name = name
        shot.lifetime = .keepAlways
        add(shot)
    }

    func testTagsSubmenu() {
        let filters = app.buttons["Filters"].firstMatch
        XCTAssertTrue(filters.waitForExistence(timeout: 15), "no Filters button")
        filters.tap()
        Thread.sleep(forTimeInterval: 1)
        keep("0-filters")

        let tags = app.buttons["Tags"].firstMatch
        XCTAssertTrue(tags.waitForExistence(timeout: 5), "no Tags row")
        tags.tap()
        Thread.sleep(forTimeInterval: 1)
        keep("1-tags")

        // Turning a tag on keeps the submenu open and marks the row.
        let first = app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Business Strategy'")).firstMatch
        XCTAssertTrue(first.waitForExistence(timeout: 5), "no Business Strategy row")
        first.tap()
        Thread.sleep(forTimeInterval: 1)
        keep("2-tag-on")

        app.swipeUp(velocity: .slow)
        Thread.sleep(forTimeInterval: 1)
        keep("3-tags-scrolled")

        let order = app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Tag Order'")).firstMatch
        app.swipeDown(velocity: .fast)
        Thread.sleep(forTimeInterval: 0.5)
        if order.waitForExistence(timeout: 3) {
            order.tap()
            Thread.sleep(forTimeInterval: 1)
            keep("4-tag-order")
        }
    }
}
