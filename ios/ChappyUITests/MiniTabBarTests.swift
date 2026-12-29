import XCTest

/// The tab bar shrinks to its two circles as a page scrolls down, and on
/// Home while the card is dismissed (`MiniTabBar`), under real touches. Like
/// `HomeCardTests`, Home's runs only when `CHAPPY_HOME_ROOT` names a site
/// with the native card. It's also the
/// check that a new iOS still takes the drag `MiniTabBar` plays.
final class MiniTabBarTests: XCTestCase {
    override func setUp() {
        continueAfterFailure = true
    }

    private func keep(_ app: XCUIApplication, _ name: String) {
        let shot = XCTAttachment(screenshot: app.screenshot())
        shot.name = name
        shot.lifetime = .keepAlways
        add(shot)
    }

    private func tab(_ app: XCUIApplication, _ name: String) -> XCUIElement {
        app.tabBars.buttons[name].firstMatch
    }

    /// Taps one of the shrunk bar's circles by where it is: iOS 27.3 leaves
    /// a shrunk bar's buttons out of the accessibility tree, its own included.
    private func tapCircle(_ app: XCUIApplication, x: CGFloat, row: CGFloat) {
        app.coordinate(withNormalizedOffset: .zero).withOffset(CGVector(dx: x, dy: row)).tap()
    }

    /// The full bar shows every tab; the shrunk one has room only for the
    /// open one, so `other` is any tab but that.
    private func expectBar(
        _ app: XCUIApplication, mini: Bool, _ why: String, other: String = "Books", line: UInt = #line
    ) {
        let button = tab(app, other)
        let deadline = Date().addingTimeInterval(4)
        while (button.exists && button.isHittable) == mini, Date() < deadline { usleep(200_000) }
        XCTAssertEqual(button.exists && button.isHittable, !mini, why, line: line)
    }

    func testBarFollowsCard() throws {
        guard let root = ProcessInfo.processInfo.environment["CHAPPY_HOME_ROOT"] else {
            throw XCTSkip("CHAPPY_HOME_ROOT names no site with the native card")
        }
        let app = XCUIApplication()
        app.launchArguments = ["-ChappyHomeRoot", root]
        app.launch()
        let title = app.buttons["homeCardTitle"]
        let close = app.buttons["homeCardClose"]
        let pill = app.buttons["homeCardPill"]
        XCTAssertTrue(title.waitForExistence(timeout: 60))
        Thread.sleep(forTimeInterval: 4)
        expectBar(app, mini: false, "the bar is full under the card")
        let cardTop = title.frame.minY
        let row = tab(app, "Search").frame.midY
        let searchX = tab(app, "Search").frame.midX
        keep(app, "1-card")

        close.tap()
        expectBar(app, mini: true, "dismissing the card shrinks the bar")
        Thread.sleep(forTimeInterval: 1)
        keep(app, "2-mini")
        XCTAssertEqual(pill.frame.midY, row, accuracy: 4, "the pill sits on the bar's row")

        pill.tap()
        expectBar(app, mini: false, "the pill brings the bar back")
        Thread.sleep(forTimeInterval: 1.5)
        XCTAssertEqual(title.frame.minY, cardTop, accuracy: 4, "and the card")
        keep(app, "3-pill-tapped")

        // Again, since the stand-in has moved once already.
        close.tap()
        expectBar(app, mini: true, "a second dismissal shrinks it again")
        Thread.sleep(forTimeInterval: 1)
        tapCircle(app, x: 52, row: row)
        expectBar(app, mini: false, "the shrunk Home button opens the bar")
        Thread.sleep(forTimeInterval: 1.5)
        XCTAssertEqual(title.frame.minY, cardTop, accuracy: 4, "the Home button brings the card back too")
        keep(app, "4-home-tapped")

        // Brought back at once, before the bar has finished shrinking.
        close.tap()
        app.coordinate(withNormalizedOffset: .zero).withOffset(CGVector(dx: app.frame.midX, dy: row)).tap()
        Thread.sleep(forTimeInterval: 2)
        if title.isHittable { expectBar(app, mini: false, "the bar is full under a card brought back at once") }
        else { pill.tap(); Thread.sleep(forTimeInterval: 1.5) }

        // Search leaves Home; the bar is still shrunk on the way back.
        close.tap()
        expectBar(app, mini: true, "a third dismissal shrinks it")
        tapCircle(app, x: searchX, row: row)
        Thread.sleep(forTimeInterval: 2)
        keep(app, "5-search")
        // iOS 27 closes Search with its X, iOS 26 with the Home circle.
        let x = app.buttons["Close"].firstMatch
        if x.exists { x.tap() } else { tapCircle(app, x: 52, row: row) }
        Thread.sleep(forTimeInterval: 2)
        keep(app, "6-back-home")
        expectBar(app, mini: true, "Home comes back with the bar still shrunk")

        // Search with the bar shrunk on Home, then a page of another tab.
        tapCircle(app, x: searchX, row: row)
        let books = app.buttons.matching(NSPredicate(format: "label CONTAINS 'My reading collection'")).firstMatch
        XCTAssertTrue(books.waitForExistence(timeout: 8), "Search lists Book Notes")
        books.tap()
        expectBar(app, mini: false, "Books opens with the full bar", other: "Lifts")
        Thread.sleep(forTimeInterval: 2)
        keep(app, "7-books-from-search")
        app.swipeUp()
        expectBar(app, mini: true, "Books shrinks it as it scrolls down", other: "Lifts")
        tapCircle(app, x: 52, row: row)
        expectBar(app, mini: false, "a tap on the circle opens it", other: "Lifts")
        tab(app, "Home").tap()
        Thread.sleep(forTimeInterval: 2)
        expectBar(app, mini: true, "Home comes back as it was left")
        XCTAssertTrue(pill.exists)
        pill.tap()
        expectBar(app, mini: false, "the pill still works after Books")
        Thread.sleep(forTimeInterval: 1.5)
        XCTAssertEqual(title.frame.minY, cardTop, accuracy: 4, "and brings the card back")
        keep(app, "8-home-after-books")
    }

    /// Down shrinks the bar and the top brings it back, on each page that scrolls.
    func testBarFollowsScrolling() {
        let app = XCUIApplication()
        app.launch()
        XCTAssertTrue(tab(app, "Books").waitForExistence(timeout: 30))
        Thread.sleep(forTimeInterval: 4)
        let row = tab(app, "Search").frame.midY

        func scroll(_ page: String) {
            Thread.sleep(forTimeInterval: 1.5)
            expectBar(app, mini: false, "\(page) starts with the full bar", other: "Home")
            app.swipeUp()
            expectBar(app, mini: true, "\(page) shrinks the bar on the way down", other: "Home")
            Thread.sleep(forTimeInterval: 1)
            keep(app, "\(page)-down")
            app.swipeUp()
            app.swipeUp()
            Thread.sleep(forTimeInterval: 1)
            // More swipes than the way down took, so the page is at its top.
            // One that stops just short of it and a pull from there is where
            // iOS alone can leave the bar small.
            for _ in 0..<6 {
                app.swipeDown()
                Thread.sleep(forTimeInterval: 1.5)
            }
            expectBar(app, mini: false, "\(page) opens the bar at the top", other: "Home")
            Thread.sleep(forTimeInterval: 1)
            keep(app, "\(page)-up")
        }

        tab(app, "Lifts").tap()
        Thread.sleep(forTimeInterval: 3)
        scroll("lifts")

        tab(app, "Systems").tap()
        let card = app.buttons.matching(NSPredicate(format: "label CONTAINS 'seven layers I use'")).firstMatch
        XCTAssertTrue(card.waitForExistence(timeout: 15), "the Systems cards never showed")
        card.tap()
        Thread.sleep(forTimeInterval: 2)
        scroll("systems")

        tab(app, "Books").tap()
        Thread.sleep(forTimeInterval: 4)
        scroll("books")
        app.swipeUp()
        expectBar(app, mini: true, "books shrinks it again", other: "Home")
        tapCircle(app, x: 52, row: row)
        expectBar(app, mini: false, "a tap on the circle opens the bar", other: "Home")
        XCTAssertTrue(tab(app, "Books").isSelected, "and stays on Books")

        // A book's page is a web view, which the bar has to be told about.
        app.coordinate(withNormalizedOffset: CGVector(dx: 0.28, dy: 0.45)).tap()
        XCTAssertTrue(app.webViews.firstMatch.waitForExistence(timeout: 15), "no book page opened")
        Thread.sleep(forTimeInterval: 6)
        scroll("book-page")
    }

    /// A link opens Lifts without Home ever on screen.
    func testBarFollowsScrollingFromALink() throws {
        let app = XCUIApplication()
        app.open(try XCTUnwrap(URL(string: "https://www.chappyasel.com/weightlifting")))
        XCTAssertTrue(tab(app, "Lifts").waitForExistence(timeout: 30))
        Thread.sleep(forTimeInterval: 4)
        XCTAssertTrue(tab(app, "Lifts").isSelected, "the link didn't open Lifts")
        for round in 1...2 {
            app.swipeUp()
            app.swipeUp()
            expectBar(app, mini: true, "round \(round) shrinks the bar", other: "Home")
            for _ in 0..<4 {
                app.swipeDown()
                Thread.sleep(forTimeInterval: 1.5)
            }
            expectBar(app, mini: false, "round \(round) opens it at the top", other: "Home")
        }
    }

    /// The Systems cards, and pages under Search: Settings barely scrolls, so
    /// only its top is checked, and Musings is a web page.
    func testBarFollowsScrollingElsewhere() throws {
        let app = XCUIApplication()
        app.launch()
        XCTAssertTrue(tab(app, "Systems").waitForExistence(timeout: 30))
        Thread.sleep(forTimeInterval: 4)

        func scroll(_ page: String, shrinks: Bool = true) {
            app.swipeUp()
            Thread.sleep(forTimeInterval: 1.5)
            if shrinks { expectBar(app, mini: true, "\(page) shrinks the bar", other: "Lifts") }
            keep(app, "\(page)-down")
            for _ in 0..<4 {
                app.swipeDown()
                Thread.sleep(forTimeInterval: 1.5)
            }
            expectBar(app, mini: false, "\(page) opens it at the top", other: "Lifts")
            keep(app, "\(page)-up")
        }

        tab(app, "Systems").tap()
        Thread.sleep(forTimeInterval: 3)
        scroll("cards")

        tab(app, "Search").tap()
        let settings = app.buttons.matching(NSPredicate(format: "label CONTAINS 'Settings'")).firstMatch
        XCTAssertTrue(settings.waitForExistence(timeout: 10), "Search doesn't list Settings")
        settings.tap()
        Thread.sleep(forTimeInterval: 3)
        scroll("settings", shrinks: false)

        app.open(try XCTUnwrap(URL(string: "https://www.chappyasel.com/musings")))
        Thread.sleep(forTimeInterval: 6)
        scroll("musings")
    }
}
