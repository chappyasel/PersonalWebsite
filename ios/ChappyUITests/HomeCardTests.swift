import XCTest

/// Home's native glass card (`HomeCard`) under real touches: a drag up
/// leaves the pinned card in place, a sideways swipe travels the room, the X leaves the pill, and the pill brings the card back. It needs a
/// site with the card's page, so it runs only when `CHAPPY_HOME_ROOT` names
/// one (pass `TEST_RUNNER_CHAPPY_HOME_ROOT` to xcodebuild), such as a PR's
/// preview. Each step keeps a screenshot for the Verify page.
final class HomeCardTests: XCTestCase {
    override func setUp() {
        continueAfterFailure = false
    }

    private func keep(_ app: XCUIApplication, _ name: String) {
        let shot = XCTAttachment(screenshot: app.screenshot())
        shot.name = name
        shot.lifetime = .keepAlways
        add(shot)
    }

    /// The card's top edge, which moves as it changes rest.
    private func top(_ title: XCUIElement) -> CGFloat { title.frame.minY }

    func testCardMoves() throws {
        guard let root = ProcessInfo.processInfo.environment["CHAPPY_HOME_ROOT"] else {
            throw XCTSkip("CHAPPY_HOME_ROOT names no site with the native card")
        }
        let app = XCUIApplication()
        app.launchArguments = ["-ChappyHomeRoot", root]
        app.launch()

        let title = app.buttons["homeCardTitle"]
        XCTAssertTrue(title.waitForExistence(timeout: 60))
        Thread.sleep(forTimeInterval: 4)
        let peekTop = top(title)
        keep(app, "1-peek")

        // The card holds still (PR #182): a drag up scrolls its contents and
        // leaves the card where it was.
        let header = title.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5))
        header.press(forDuration: 0.05, thenDragTo: header.withOffset(CGVector(dx: 0, dy: -260)),
                     withVelocity: 700, thenHoldForDuration: 0)
        Thread.sleep(forTimeInterval: 1.2)
        XCTAssertEqual(top(title), peekTop, accuracy: 4, "a drag up leaves the pinned card in place")
        keep(app, "2-after-drag-up")

        // A drag on the contents scrolls them inside the still card.
        let greeting = app.staticTexts.matching(
            NSPredicate(format: "label CONTAINS 'taught myself to code'")
        ).firstMatch
        if greeting.waitForExistence(timeout: 5) {
            let before = greeting.frame.minY
            let body = title.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 4))
            body.press(forDuration: 0.05, thenDragTo: body.withOffset(CGVector(dx: 0, dy: -80)),
                       withVelocity: 300, thenHoldForDuration: 0.3)
            Thread.sleep(forTimeInterval: 1)
            XCTAssertLessThan(greeting.frame.minY, before - 20, "the contents scroll")
            XCTAssertEqual(top(title), peekTop, accuracy: 4, "the card stays put while they do")
            keep(app, "2b-contents-scrolled")
            body.press(forDuration: 0.05, thenDragTo: body.withOffset(CGVector(dx: 0, dy: 120)),
                       withVelocity: 600, thenHoldForDuration: 0)
            Thread.sleep(forTimeInterval: 1)
        } else {
            XCTFail("the About card's text isn't in the accessibility tree")
        }

        // Sideways: the next section.
        let before = title.label
        let middle = title.coordinate(withNormalizedOffset: CGVector(dx: 0.7, dy: 0.5))
        middle.press(forDuration: 0.05, thenDragTo: middle.withOffset(CGVector(dx: -200, dy: 0)),
                     withVelocity: 1200, thenHoldForDuration: 0)
        let changed = NSPredicate(format: "label != %@", before)
        expectation(for: changed, evaluatedWith: title)
        waitForExpectations(timeout: 8)
        Thread.sleep(forTimeInterval: 1.5)
        keep(app, "3-next-section")

        // The X leaves the pill; the pill brings the card back.
        app.buttons["homeCardClose"].tap()
        let pill = app.buttons["homeCardPill"]
        XCTAssertTrue(pill.waitForExistence(timeout: 5))
        Thread.sleep(forTimeInterval: 1.5)
        XCTAssertTrue(pill.isHittable, "the pill shows once the card is dismissed")
        keep(app, "4-dismissed")
        pill.tap()
        Thread.sleep(forTimeInterval: 1.5)
        XCTAssertEqual(top(title), peekTop, accuracy: 4, "the pill restores the card at peek")
        keep(app, "5-restored")
    }
}
