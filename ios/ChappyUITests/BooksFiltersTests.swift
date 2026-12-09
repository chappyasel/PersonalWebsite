import XCTest

/// The Books shelf's Filters menu and its tag list. Each step keeps a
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

        // The shelf keeps its filters between launches; start with none.
        let clear = app.buttons["Clear Tags"].firstMatch
        if clear.exists {
            clear.tap()
            Thread.sleep(forTimeInterval: 1)
        }

        // Turning a tag on keeps the list open and checks the row.
        let first = app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Business Strategy'")).firstMatch
        XCTAssertTrue(first.waitForExistence(timeout: 5), "no Business Strategy row")
        first.tap()
        Thread.sleep(forTimeInterval: 1)
        XCTAssertTrue(first.exists, "the tag list closed after a tap")
        XCTAssertTrue(first.isSelected, "the tapped tag isn't checked")
        XCTAssertFalse(first.label.contains("ph."), "VoiceOver reads an icon's asset name: \(first.label)")
        keep("2-tag-on")

        // Drag the list from below the first row, so the gesture can't land as a tap.
        first.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 3))
            .press(forDuration: 0.1, thenDragTo: first.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: -2)))
        Thread.sleep(forTimeInterval: 1)
        keep("3-tags-scrolled")

        let order = app.buttons["Tag Order"].firstMatch
        XCTAssertTrue(order.waitForExistence(timeout: 3), "no Tag Order control")
        order.tap()
        Thread.sleep(forTimeInterval: 1)
        keep("4-tag-order")
    }
}
