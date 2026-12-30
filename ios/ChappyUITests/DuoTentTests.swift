import XCTest

// Xcode before 27.3 has no `XCUIHinge` (Swift 6.4.4 is Xcode 27.3).
#if compiler(>=6.4.4)

/// An iPhone Duo standing like a tent shows a quote with its book's cover, and
/// the app under it is as it was when the phone is picked up. It needs a Duo
/// simulator, so the hinge tests skip on any other phone.
/// `TEST_RUNNER_CHAPPY_DUO_DIR` names a folder for the pictures.
final class DuoTentTests: XCTestCase {
    private static let cover = "https://m.media-amazon.com/images/I/71jgxi5WW2L._UF1000,1000_QL80_.jpg"
    /// As long as a quote gets (`MAX_CHARS` in `src/lib/books/quotes.ts`).
    private static let long = "The most important work you will ever do is the work nobody has asked you for, "
        + "that you keep putting off, and that you already know by heart how you should start."

    private func quotes(_ text: String) -> String {
        let quote = ["bookId": "the-war-of-art", "title": "The War of Art", "author": "Steven Pressfield",
                     "coverUrl": Self.cover, "text": text]
        return String(decoding: try! JSONSerialization.data(withJSONObject: [quote]), as: UTF8.self)
    }

    @MainActor
    private func needsHinge() throws {
        try XCTSkipIf(XCUIDevice.shared.hinge == nil, "only an iPhone Duo stands")
    }

    @MainActor
    private func fold(_ degrees: CGFloat, held: UIDeviceOrientation) {
        XCUIDevice.shared.hinge?.angle = degrees * .pi / 180
        // Opened on its side, iOS lights the inner screen and it isn't a tent.
        Thread.sleep(forTimeInterval: 2)
        XCUIDevice.shared.orientation = held
        Thread.sleep(forTimeInterval: 4)
    }

    @MainActor private func standUp(_ held: UIDeviceOrientation = .landscapeLeft) { fold(60, held: held) }
    @MainActor private func pickUp() { fold(0, held: .portrait) }

    @MainActor
    private func launch(
        _ arguments: [String] = [], text: String = "Every sun casts a shadow.", quotes given: String? = nil
    ) -> XCUIApplication {
        let app = XCUIApplication()
        app.terminate()
        pickUp()
        app.launchArguments = arguments + ["-ChappyTentQuotes", given ?? quotes(text)]
        app.launch()
        return app
    }

    @MainActor
    private func keep(_ name: String) {
        let shot = XCUIScreen.main.screenshot()
        let attachment = XCTAttachment(screenshot: shot)
        attachment.name = name
        attachment.lifetime = .keepAlways
        add(attachment)
        guard let folder = ProcessInfo.processInfo.environment["CHAPPY_DUO_DIR"] else { return }
        try? shot.pngRepresentation.write(to: URL(fileURLWithPath: folder).appendingPathComponent("\(name).png"))
    }

    @MainActor
    private func assertUpright(_ app: XCUIApplication, _ name: String) {
        let quote = app.buttons["tentQuote"]
        XCTAssertTrue(quote.waitForExistence(timeout: 30), "\(name): no quote")
        XCTAssertTrue(quote.label.contains("The War of Art"), "\(name): another quote, \(quote.label)")
        let window = app.windows.firstMatch.frame.size
        XCTAssertEqual(window, CGSize(width: 678, height: 466), "\(name): the app didn't turn")
    }

    /// Both ways round, from the shelf, and back to the same tab upright.
    @MainActor
    func testQuoteShowsUpright() throws {
        try needsHinge()
        let app = launch()
        app.buttons["Books"].firstMatch.tap()
        for held in [UIDeviceOrientation.landscapeLeft, .landscapeRight] {
            let name = held == .landscapeLeft ? "tent-left" : "tent-right"
            standUp(held)
            assertUpright(app, name)
            keep(name)
            pickUp()
            XCTAssertTrue(app.buttons["tentQuote"].waitForNonExistence(timeout: 5), "\(name): it stays")
            XCTAssertEqual(app.windows.firstMatch.frame.size, CGSize(width: 466, height: 678))
            XCTAssertTrue(app.buttons["Books"].firstMatch.isSelected, "\(name): the tab changed")
        }
    }

    /// The Books tab is `testQuoteShowsUpright`'s.
    @MainActor
    func testQuoteShowsFromEveryTab() throws {
        try needsHinge()
        let app = launch()
        for tab in ["Home", "Lifts", "Systems", "Search"] {
            app.buttons[tab].firstMatch.tap()
            standUp()
            assertUpright(app, tab)
            pickUp()
            XCTAssertTrue(app.buttons["tentQuote"].waitForNonExistence(timeout: 5), "\(tab): it stays")
            keep("tent-after-\(tab)")
            // Search has the keyboard up, and its tab goes with the bar.
            if tab != "Search" { XCTAssertTrue(app.buttons[tab].firstMatch.isSelected, "\(tab): the tab changed") }
        }
    }

    @MainActor
    func testQuoteShowsOverASheet() throws {
        try needsHinge()
        let app = launch()
        app.buttons["Books"].firstMatch.tap()
        app.buttons["View"].firstMatch.tap()
        app.buttons["Reading Stats"].firstMatch.tap()
        let title = app.staticTexts["Reading Stats"].firstMatch
        XCTAssertTrue(title.waitForExistence(timeout: 20))
        keep("tent-sheet-before")
        standUp()
        assertUpright(app, "sheet")
        keep("tent-sheet")
        pickUp()
        XCTAssertTrue(app.buttons["tentQuote"].waitForNonExistence(timeout: 5), "sheet: it stays")
        XCTAssertTrue(title.exists, "the sheet closed")
        keep("tent-sheet-after")
    }

    /// Offline on a first launch. The app has no layout for a phone on its side.
    @MainActor
    func testWithNoQuoteTheAppStaysAsItWas() throws {
        try needsHinge()
        let app = launch(quotes: "[]")
        standUp()
        XCTAssertFalse(app.buttons["tentQuote"].exists)
        XCTAssertEqual(app.windows.firstMatch.frame.size, CGSize(width: 466, height: 678), "the app turned")
        keep("tent-no-quote")
        pickUp()
    }

    @MainActor
    func testTheLongestQuoteFitsAtTheLargestText() throws {
        try needsHinge()
        let app = launch(["-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryAccessibilityXXXL"], text: Self.long)
        standUp()
        assertUpright(app, "tent-large")
        keep("tent-large")
    }

    @MainActor
    func testPressingAQuoteOpensItsBook() throws {
        try needsHinge()
        let app = launch()
        standUp()
        assertUpright(app, "press")
        app.buttons["tentQuote"].tap()
        XCTAssertTrue(app.buttons["tentQuote"].waitForNonExistence(timeout: 5))
        XCTAssertTrue(app.webViews.staticTexts["The War of Art"].firstMatch.waitForExistence(timeout: 30), "its book")
        keep("tent-pressed")
        pickUp()
        keep("tent-pressed-then-up")
        standUp()
        XCTAssertTrue(app.buttons["tentQuote"].waitForExistence(timeout: 10), "stood up again")
        pickUp()
    }

    /// Stood up on the Home Screen, it waits for the app.
    @MainActor
    func testStandingStartsOnceTheAppIsBack() throws {
        try needsHinge()
        let app = launch()
        XCUIDevice.shared.press(.home)
        standUp()
        app.activate()
        assertUpright(app, "back")
        keep("tent-back")
        pickUp()
    }

    @MainActor
    func testAPressedBookStaysThroughTheBackground() throws {
        try needsHinge()
        let app = launch()
        standUp()
        assertUpright(app, "press")
        app.buttons["tentQuote"].tap()
        let title = app.webViews.staticTexts["The War of Art"].firstMatch
        XCTAssertTrue(title.waitForExistence(timeout: 30), "its book")
        XCUIDevice.shared.press(.home)
        Thread.sleep(forTimeInterval: 2)
        app.activate()
        XCTAssertFalse(app.buttons["tentQuote"].waitForExistence(timeout: 5), "the quote covers the book again")
        XCTAssertTrue(title.exists, "its book")
        pickUp()
    }

    /// Any iPhone without a hinge stays upright on its side.
    @MainActor
    func testAnOrdinaryIPhoneStaysUpright() throws {
        try XCTSkipIf(XCUIDevice.shared.hinge != nil, "this is an iPhone Duo")
        let app = XCUIApplication()
        app.launch()
        let upright = app.windows.firstMatch.frame.size
        XCUIDevice.shared.orientation = .landscapeLeft
        Thread.sleep(forTimeInterval: 3)
        XCTAssertEqual(app.windows.firstMatch.frame.size, upright)
        XCUIDevice.shared.orientation = .portrait
    }
}
#endif
