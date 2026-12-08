import XCTest

/// Search lives in two places only: the Search tab, and the Books bar's
/// magnifying glass, whose field shows only while it's open (Owner,
/// 2026-12-08: "a few too many places to search"). No other tab draws a
/// field of its own.
final class SearchFieldTests: XCTestCase {
    private var app: XCUIApplication!

    override func setUp() {
        continueAfterFailure = true
        app = XCUIApplication()
        app.launch()
        XCTAssertTrue(app.tabBars.buttons["Systems"].waitForExistence(timeout: 15))
    }

    private func keep(_ name: String) {
        let shot = XCTAttachment(screenshot: app.screenshot())
        shot.name = name
        shot.lifetime = .keepAlways
        add(shot)
    }

    private func show(_ tab: String) {
        app.tabBars.buttons[tab].tap()
        Thread.sleep(forTimeInterval: 4)
    }

    func testOnlySearchAndOpenedBooksSearchHaveFields() {
        for tab in ["Systems", "Lifts", "Books"] {
            show(tab)
            keep("\(tab.lowercased())-top")
            XCTAssertEqual(app.searchFields.count, 0, "\(tab) shows a search field at rest")
            // Scrolled, the bar shows its buttons over a soft blur, no title.
            app.swipeUp(velocity: .slow)
            Thread.sleep(forTimeInterval: 1.5)
            keep("\(tab.lowercased())-scrolled")
            app.swipeDown(velocity: .fast)
            app.swipeDown(velocity: .fast)
            Thread.sleep(forTimeInterval: 1)
        }

        // Books' bar button opens its own field, and only one.
        app.navigationBars.buttons["Search"].firstMatch.tap()
        Thread.sleep(forTimeInterval: 1.5)
        keep("books-search-open")
        XCTAssertEqual(app.searchFields.count, 1, "Books shows other than one field while searching")
        app.buttons["Close"].firstMatch.tap()
        Thread.sleep(forTimeInterval: 1)

        // The Search tab still opens its field.
        app.tabBars.buttons["Search"].tap()
        Thread.sleep(forTimeInterval: 2)
        keep("search-tab")
        XCTAssertEqual(app.searchFields.count, 1, "Search shows other than one field")

        // A site page from Search, scrolled: no fade at the top either.
        let manual = app.buttons.matching(NSPredicate(format: "label CONTAINS 'Personal Operating Manual'")).firstMatch
        if manual.waitForExistence(timeout: 5) {
            if !manual.isHittable { app.swipeDown(velocity: .fast) }
            manual.tap()
            Thread.sleep(forTimeInterval: 6)
            // The manual is one of Systems' three documents: it opens there.
            XCTAssertTrue(app.tabBars.buttons["Systems"].isSelected, "the manual didn't open on Systems")
            app.swipeUp(velocity: .slow)
            Thread.sleep(forTimeInterval: 1.5)
            keep("manual-scrolled")
        }
    }
}
