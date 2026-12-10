import XCTest

/// The native Systems tab's taps: the layer accordion, a dropdown, a link
/// inside a dropdown's title, the Sections menu, a section's long press and
/// a book link. Each step keeps a screenshot for the Verify page.
final class SystemsTabTests: XCTestCase {
    private var app: XCUIApplication!

    override func setUp() {
        continueAfterFailure = true
        app = XCUIApplication()
        app.launch()
        let tab = app.tabBars.buttons["Systems"]
        XCTAssertTrue(tab.waitForExistence(timeout: 15))
        tab.tap()
        // The tab opens on the three document cards; Personal Systems is the middle one.
        let card = app.buttons.matching(NSPredicate(format: "label CONTAINS 'seven layers I use'")).firstMatch
        XCTAssertTrue(card.waitForExistence(timeout: 15), "the Systems cards never showed")
        card.tap()
        let title = app.staticTexts.matching(NSPredicate(format: "label CONTAINS 'Personal Systems'")).firstMatch
        XCTAssertTrue(title.waitForExistence(timeout: 15), "the Systems page never showed")
        Thread.sleep(forTimeInterval: 2)
    }

    private func keep(_ name: String) {
        let shot = XCTAttachment(screenshot: app.screenshot())
        shot.name = name
        shot.lifetime = .keepAlways
        add(shot)
    }

    /// The heading over the cards, by its identifier: the bar's unseen
    /// title has the same words and never moves.
    private var cardsHeading: XCUIElement {
        app.staticTexts["systems-cards-heading"].firstMatch
    }

    private func button(_ text: String) -> XCUIElement {
        app.buttons.matching(NSPredicate(format: "label CONTAINS %@", text)).firstMatch
    }

    private func scrollTo(_ element: XCUIElement, limit: Int = 12) {
        var tries = 0
        while !element.isHittable && tries < limit {
            app.swipeUp(velocity: .slow)
            tries += 1
        }
    }

    /// The tab's first screen is the homepage's section: three cards, each
    /// opening its document, and Back returns to the cards.
    func testThreeCards() {
        app.navigationBars.buttons.firstMatch.tap()
        let manual = app.buttons.matching(NSPredicate(format: "label CONTAINS 'Personal Operating Manual'")).firstMatch
        XCTAssertTrue(manual.waitForExistence(timeout: 8), "no Manual card")
        Thread.sleep(forTimeInterval: 1)
        keep("0-cards")
        let routine = app.buttons.matching(NSPredicate(format: "label CONTAINS 'Core Daily Routine'")).firstMatch
        XCTAssertTrue(routine.exists, "no Routine card")
        app.swipeUp(velocity: .slow)
        Thread.sleep(forTimeInterval: 1)
        keep("0-cards-routine")
        app.swipeDown(velocity: .fast)
        manual.tap()
        let lead = app.staticTexts.matching(NSPredicate(format: "label CONTAINS 'I wrote this for anyone'")).firstMatch
        XCTAssertTrue(lead.waitForExistence(timeout: 12), "the Manual card didn't open the manual")
        // The manual is native: its sections fold, TL;DR first.
        XCTAssertTrue(app.buttons.matching(NSPredicate(format: "label CONTAINS 'TL;DR'")).firstMatch.waitForExistence(timeout: 5))
        Thread.sleep(forTimeInterval: 1)
        keep("0-manual-top")
        app.swipeUp(velocity: .slow)
        Thread.sleep(forTimeInterval: 1)
        keep("0-manual-body")
        app.navigationBars.buttons.firstMatch.tap()
        XCTAssertTrue(manual.waitForExistence(timeout: 5), "Back didn't return to the cards")

        // The routine is native too: its Morning timeline, an entry opening.
        app.swipeUp(velocity: .slow)
        routine.tap()
        let wake = app.buttons.matching(NSPredicate(format: "label CONTAINS 'Wake Up'")).firstMatch
        XCTAssertTrue(wake.waitForExistence(timeout: 10), "the Routine card didn't open the routine's timeline")
        Thread.sleep(forTimeInterval: 1)
        keep("0-routine-top")
        var tries = 0
        while !wake.isHittable && tries < 8 { app.swipeUp(velocity: .slow); tries += 1 }
        wake.tap()
        Thread.sleep(forTimeInterval: 1)
        keep("0-routine-timeline")
        let stack = app.staticTexts.matching(NSPredicate(format: "label CONTAINS 'MORNING STACK'")).firstMatch
        tries = 0
        while !stack.isHittable && tries < 14 { app.swipeUp(velocity: .slow); tries += 1 }
        XCTAssertTrue(stack.exists, "no Morning Stack")
        Thread.sleep(forTimeInterval: 1)
        keep("0-routine-stacks")
    }

    /// The cards' heading rests in the bar's row and scrolls away with the
    /// cards (Owner, 2026-12-10: pinned in the bar it was "always on").
    func testCardsHeadingScrolls() {
        app.navigationBars.buttons.firstMatch.tap()
        let heading = cardsHeading
        XCTAssertTrue(heading.waitForExistence(timeout: 8), "no heading over the cards")
        Thread.sleep(forTimeInterval: 1)
        let rest = heading.frame
        let bar = app.navigationBars.firstMatch.frame
        XCTAssertLessThan(rest.minY, bar.maxY, "the heading rests below the empty bar")
        XCTAssertGreaterThanOrEqual(rest.minY, bar.minY, "the heading rests under the status bar")
        keep("cards-heading-rest")
        app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.6)).press(
            forDuration: 0.05, thenDragTo: app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.4)),
            withVelocity: .slow, thenHoldForDuration: 0.5)
        Thread.sleep(forTimeInterval: 1)
        keep("cards-heading-scrolled")
        XCTAssertTrue(!heading.exists || heading.frame.minY < rest.minY - 40, "the heading stayed put while the cards scrolled")
    }

    /// A swipe from the left edge, held partway and then let go, returns
    /// from a document to the cards with their heading at rest.
    func testSwipeBackToCards() {
        app.coordinate(withNormalizedOffset: CGVector(dx: 0.01, dy: 0.5)).press(
            forDuration: 0.05, thenDragTo: app.coordinate(withNormalizedOffset: CGVector(dx: 0.65, dy: 0.5)),
            withVelocity: .slow, thenHoldForDuration: 1.5)
        let heading = cardsHeading
        let manual = app.buttons.matching(NSPredicate(format: "label CONTAINS 'Personal Operating Manual'")).firstMatch
        XCTAssertTrue(manual.waitForExistence(timeout: 8), "the swipe didn't return to the cards")
        Thread.sleep(forTimeInterval: 1.5)
        let bar = app.navigationBars.firstMatch.frame
        XCTAssertTrue(heading.exists, "no heading over the cards after the swipe")
        XCTAssertLessThan(heading.frame.minY, bar.maxY, "the heading rests below the bar after the swipe")
        keep("cards-after-swipe-back")
    }

    /// A flick to the top, and a pull held past it, leave the title where
    /// it was: on Personal Systems, the cards and Lifts.
    func testTopBounceSettles() {
        settles("Personal Systems")
        app.navigationBars.buttons.firstMatch.tap()
        Thread.sleep(forTimeInterval: 2)
        settles("the cards", element: cardsHeading)
        app.tabBars.buttons["Lifts"].tap()
        Thread.sleep(forTimeInterval: 4)
        settles("Lifts", title: "Chappy's Weightlifting")
    }

    private func settles(_ screen: String, title label: String = "Personal Systems", element: XCUIElement? = nil) {
        let title = element ?? app.staticTexts[label].firstMatch
        XCTAssertTrue(title.waitForExistence(timeout: 8))
        let rest = title.frame.minY
        app.swipeUp(velocity: .fast)
        app.swipeDown(velocity: .fast)
        app.swipeDown(velocity: .fast)
        Thread.sleep(forTimeInterval: 3)
        XCTAssertEqual(title.frame.minY, rest, accuracy: 1, "\(screen) settled off its top after a flick")
        app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.3)).press(
            forDuration: 0.05, thenDragTo: app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.45)),
            withVelocity: .slow, thenHoldForDuration: 1.5)
        Thread.sleep(forTimeInterval: 4)
        XCTAssertEqual(title.frame.minY, rest, accuracy: 1, "\(screen) settled off its top after a pull")
    }

    /// The page ends on its last section, with no skyline footer.
    func testPageFoot() {
        for _ in 0..<12 { app.swipeUp(velocity: .fast) }
        Thread.sleep(forTimeInterval: 1.5)
        keep("page-foot")
    }

    func testAccordionDropdownAndTitleLink() {
        let foundations = button("Foundations")
        scrollTo(foundations)
        foundations.tap()
        Thread.sleep(forTimeInterval: 1)
        keep("1-foundations-open")

        // Opening another layer closes Foundations (the phone accordion).
        let execution = button("Execution Systems")
        scrollTo(execution)
        execution.tap()
        Thread.sleep(forTimeInterval: 1)
        XCTAssertFalse(button("World Model").exists, "Foundations stayed open")
        keep("2-execution-open")

        // A tap on the row's caret side opens the dropdown.
        let routine = button("Core Daily Routine")
        scrollTo(routine)
        routine.coordinate(withNormalizedOffset: CGVector(dx: 0.02, dy: 0.3)).tap()
        Thread.sleep(forTimeInterval: 1)
        keep("3-dropdown-open")

        // A tap on the link in its title pushes the routine page instead.
        routine.coordinate(withNormalizedOffset: CGVector(dx: 0.25, dy: 0.3)).tap()
        Thread.sleep(forTimeInterval: 6)
        keep("4-title-link-pushed")
        XCTAssertTrue(app.navigationBars.buttons.firstMatch.exists)

        // The routine's link to the manual opens on this same stack, not the
        // hidden Books stack: the manual shows, and Back returns to the routine.
        let manual = app.links.matching(NSPredicate(format: "label CONTAINS 'Operating Manual'")).firstMatch
        XCTAssertTrue(manual.waitForExistence(timeout: 10), "no manual link on the routine page")
        manual.tap()
        // The manual's own opening line, which the routine page doesn't have.
        let manualLead = app.staticTexts.matching(NSPredicate(format: "label CONTAINS 'I wrote this for anyone'")).firstMatch
        XCTAssertTrue(manualLead.waitForExistence(timeout: 12), "the manual never showed on the Systems stack")
        XCTAssertTrue(app.tabBars.buttons["Systems"].isSelected)
        keep("4b-manual-pushed")
        app.navigationBars.buttons.firstMatch.tap()
        let routineLead = app.staticTexts.matching(NSPredicate(format: "label CONTAINS 'infamously early'")).firstMatch
        XCTAssertTrue(routineLead.waitForExistence(timeout: 8), "Back didn't return to the routine")
    }

    func testSectionsMenuAndBookLink() {
        app.buttons["Sections"].tap()
        Thread.sleep(forTimeInterval: 1)
        keep("5-sections-menu")
        app.buttons.matching(NSPredicate(format: "label CONTAINS 'Further Reading'")).firstMatch.tap()
        Thread.sleep(forTimeInterval: 2)
        keep("6-further-reading")

        let book = app.links.matching(NSPredicate(format: "label CONTAINS 'Atomic Habits'")).firstMatch
        if book.waitForExistence(timeout: 3) {
            scrollTo(book)
            book.tap()
            Thread.sleep(forTimeInterval: 7)
            keep("7-book-pushed")
        } else {
            XCTFail("No Atomic Habits link")
        }
    }

    func testLongPressAndStatusDot() {
        let considerations = button("Considerations")
        scrollTo(considerations)
        considerations.press(forDuration: 1.2)
        Thread.sleep(forTimeInterval: 1)
        keep("8-long-press")
        XCTAssertTrue(app.buttons["Copy Link"].exists)
        app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.1)).tap()

        // World Model's title ends in a status dot that explains itself.
        app.swipeDown(velocity: .fast)
        let foundations = button("Foundations")
        scrollTo(foundations)
        foundations.tap()
        Thread.sleep(forTimeInterval: 1)
        let dot = app.links.matching(NSPredicate(format: "label CONTAINS '●'")).firstMatch
        if dot.waitForExistence(timeout: 3) {
            scrollTo(dot)
            dot.tap()
            Thread.sleep(forTimeInterval: 1)
            keep("9-status-popover")
        } else {
            keep("9-status-row")
            XCTFail("No status dot link")
        }
    }
}
