import XCTest

// Xcode before 27.3 has no `XCUIHinge` (Swift 6.4.4 is Xcode 27.3).
#if compiler(>=6.4.4)

/// Every screen but Home on an iPhone Duo, in its three poses: closed, open
/// wide, and open tall. Closed and open wide, the clock, the bar's buttons and
/// the tab bar stand in a column along one side.
///
/// The `test…Clear` tests check the layout. The rest photograph each
/// screen for a person to look over, and run only with a folder to write to
/// (`TEST_RUNNER_CHAPPY_DUO_DIR`).
final class DuoScreensTests: XCTestCase {
    private struct Pose {
        let name: String
        let degrees: CGFloat
        let held: UIDeviceOrientation
        static let all = [
            Pose(name: "closed", degrees: 0, held: .portrait),
            Pose(name: "open", degrees: 180, held: .portrait),
            Pose(name: "tall", degrees: 180, held: .landscapeLeft),
        ]
        /// Partly folded and held upright, with the fold down the middle.
        static let book = Pose(name: "book", degrees: 110, held: .portrait)
    }

    override func setUp() async throws {
        continueAfterFailure = true
        let hinge = await XCUIDevice.shared.hinge
        try XCTSkipIf(hinge == nil, "only an iPhone Duo has two displays")
    }

    @MainActor private func fold(to pose: Pose) {
        XCUIDevice.shared.hinge?.angle = pose.degrees * .pi / 180
        XCUIDevice.shared.orientation = pose.held
        Thread.sleep(forTimeInterval: 3)
    }

    @MainActor private func keep(_ name: String) {
        let shot = XCUIScreen.main.screenshot()
        guard let folder = ProcessInfo.processInfo.environment["CHAPPY_DUO_DIR"] else { return }
        let format = UIGraphicsImageRendererFormat()
        format.scale = 1.5
        format.opaque = true
        let upright = UIGraphicsImageRenderer(size: shot.image.size, format: format).image { _ in
            shot.image.draw(at: .zero)
        }
        let file = URL(fileURLWithPath: folder).appendingPathComponent("\(name).png")
        XCTAssertNoThrow(try XCTUnwrap(upright.pngData()).write(to: file), name)
    }

    private func needsFolder() throws {
        try XCTSkipIf(
            ProcessInfo.processInfo.environment["CHAPPY_DUO_DIR"] == nil,
            "photographs the screens, and has no folder to write to"
        )
    }

    @MainActor private func audit(_ name: String, _ arguments: [String], wait: TimeInterval = 8, swipes: Int = 2,
                       prepare: ((XCUIApplication) -> Void)? = nil) throws {
        try needsFolder()
        let app = XCUIApplication()
        app.launchArguments = arguments
        for pose in Pose.all {
            // A fresh launch each time. Swiping back to the top pulls to
            // refresh, and a fold as that ends leaves its spinner animating
            // out of sight, which every later step waits a minute for.
            app.terminate()
            fold(to: pose)
            app.launch()
            Thread.sleep(forTimeInterval: wait)
            prepare?(app)
            keep("\(name)-\(pose.name)-0")
            for swipe in 0..<swipes {
                app.swipeUp()
                Thread.sleep(forTimeInterval: 1.5)
                keep("\(name)-\(pose.name)-\(swipe + 1)")
            }
        }
        app.terminate()
        fold(to: Pose.all[0])
    }

    private let site = "https://www.chappyasel.com"
    private let books = "https://books.chappyasel.com"

    /// The side column's near edge, or the screen's where the tab bar is at
    /// the bottom.
    @MainActor private func columnEdge(_ app: XCUIApplication, _ pose: Pose) -> CGFloat {
        let screen = app.windows.firstMatch.frame
        guard pose.name != "tall" else { return screen.maxX }
        // Search has its own button at the foot of the column.
        let search = app.buttons.matching(identifier: "Search")
        // A page scrolled down shrinks the tab bar, and scrolling back up
        // brings the button back.
        if search.count == 0 {
            app.swipeDown()
            Thread.sleep(forTimeInterval: 1.5)
        }
        let edge = search.allElementsBoundByIndex.map(\.frame.minX).max()
        // With no column to measure, nothing would count as clear of it.
        XCTAssertNotNil(edge, "\(pose.name): no Search button to measure the column by")
        return edge ?? 0
    }

    @MainActor private func openPage(_ url: String) -> (XCUIApplication, XCUIElement) {
        let app = XCUIApplication()
        app.terminate()
        fold(to: Pose.all[0])
        app.launchArguments = ["-ChappyOpenURL", url]
        app.launch()
        let page = app.webViews.firstMatch
        XCTAssertTrue(page.waitForExistence(timeout: 30))
        return (app, page)
    }

    /// A link that starts the app on an open phone shows its page beside the
    /// list. Its side stayed blank.
    @MainActor func testLinkOpensBesideTheList() {
        for (name, url) in [("lift", site + "/weightlifting/back-squats"), ("book", books + "/the-right-it")] {
            let app = XCUIApplication()
            app.terminate()
            fold(to: Pose.all[1])
            app.launchArguments = ["-ChappyOpenURL", url]
            app.launch()
            let page = app.webViews.firstMatch
            XCTAssertTrue(page.staticTexts.firstMatch.waitForExistence(timeout: 60), "\(name): its side is blank")
            if page.exists { XCTAssertGreaterThan(page.frame.minX, 200, "\(name): not beside the list") }
            Thread.sleep(forTimeInterval: 4)
            keep("link-\(name)")
        }
    }

    /// A book's page ran under the column's buttons, and its header stopped
    /// partway down with the notes showing above it.
    @MainActor func testBookStaysClear() {
        let (app, page) = openPage(books + "/when-everyone-knows-that-everyone-knows")
        let titles = page.staticTexts.matching(NSPredicate(format: "label BEGINSWITH 'When Everyone Knows'"))
        XCTAssertTrue(titles.firstMatch.waitForExistence(timeout: 30))
        for pose in Pose.all {
            fold(to: pose)
            XCTAssertLessThanOrEqual(page.frame.maxX, columnEdge(app, pose), pose.name)
            XCTAssertFalse(page.links["Chappy's Book Notes"].firstMatch.isHittable, pose.name)
            // The header pins at the top, or under the bar's row when tall.
            let limit: CGFloat = pose.name == "tall" ? 130 : 60
            func checkPinned(_ when: String) {
                let frames = titles.allElementsBoundByIndex.map(\.frame)
                XCTAssertTrue(frames.contains { (0..<limit).contains($0.minY) }, "\(pose.name), \(when): \(frames)")
            }
            // iOS gives the bar's empty line back only once it sees a scroll.
            if pose.name != Pose.all[0].name { checkPinned("before a scroll") }
            app.swipeUp()
            app.swipeUp()
            Thread.sleep(forTimeInterval: 1.5)
            checkPinned("scrolled")
            keep("book-pinned-\(pose.name)")
        }
    }

    /// Meet's title and booking card ran under the column's buttons.
    @MainActor func testMeetStaysClear() {
        let (app, page) = openPage(site + "/meet")
        for pose in Pose.all {
            fold(to: pose)
            XCTAssertLessThanOrEqual(page.frame.maxX, columnEdge(app, pose), pose.name)
        }
    }

    /// The shelf's title went missing closed, and open too on some launches.
    /// Lifts' and Systems' rested against the top of the glass. iOS keeps a
    /// bar title it doesn't draw in the tree, and hittable, so with the bar on
    /// the side only a title in the page counts.
    @MainActor func testTitlesStayClear() {
        let app = XCUIApplication()
        app.launchArguments = ["-ChappyOpenURL", books + "/"]
        let screens = [("Books", "Book Notes"), ("Lifts", "Chappy's Weightlifting"), ("Systems", "Personal Systems")]
        func check(_ pose: Pose, _ how: String) {
            for (tab, title) in screens {
                app.buttons[tab].firstMatch.tap()
                let drawn = pose.name == "tall" ? app.staticTexts : app.scrollViews.staticTexts
                let headings = drawn.matching(NSPredicate(format: "label ENDSWITH %@", title))
                XCTAssertTrue(headings.firstMatch.waitForExistence(timeout: 15), "\(tab), \(pose.name), \(how)")
                Thread.sleep(forTimeInterval: 1)
                let shows = headings.allElementsBoundByIndex.contains { $0.isHittable && $0.frame.minY >= 20 }
                XCTAssertTrue(shows, "\(tab), \(pose.name), \(how): \(headings.allElementsBoundByIndex.map(\.frame))")
            }
        }
        for pose in Pose.all {
            app.terminate()
            fold(to: pose)
            app.launch()
            check(pose, "launched")
        }
        for pose in Pose.all {
            fold(to: pose)
            check(pose, "folded")
        }
    }

    /// The shelf's buttons stayed over the covers with the bar on the side,
    /// and its search stood beside the tab bar's (Owner, 2026-12-29).
    @MainActor func testShelfButtonsStandInTheColumn() {
        let app = XCUIApplication()
        app.launchArguments = ["-ChappyOpenURL", books + "/"]
        app.launch()
        for pose in Pose.all {
            fold(to: pose)
            XCTAssertTrue(app.buttons["Sort"].firstMatch.waitForExistence(timeout: 15), pose.name)
            let stats = app.buttons["Reading Stats"].firstMatch
            guard pose.name != "tall" else {
                XCTAssertTrue(stats.exists, "tall: Reading Stats has its own button")
                continue
            }
            let edge = columnEdge(app, pose)
            let screen = app.windows.firstMatch.frame
            XCTAssertGreaterThan(edge, screen.maxX - 90, pose.name)
            for label in ["Filters", "Sort", "View"] {
                let frame = app.buttons[label].firstMatch.frame
                XCTAssertGreaterThan(frame.minX, screen.maxX - 90, "\(pose.name): \(label) \(frame)")
            }
            let searches = app.buttons.matching(identifier: "Search").allElementsBoundByIndex.map(\.frame)
            XCTAssertEqual(Set(searches.map(\.debugDescription)).count, 1, "\(pose.name): \(searches)")
            XCTAssertFalse(stats.exists, "\(pose.name): Reading Stats is under More")
            app.buttons["View"].firstMatch.tap()
            XCTAssertTrue(stats.waitForExistence(timeout: 5), "\(pose.name): Reading Stats in More")
            app.coordinate(withNormalizedOffset: CGVector(dx: 0.3, dy: 0.97)).tap()
            Thread.sleep(forTimeInterval: 1)
        }
    }

    /// Open wide, the middle column of covers sat on the fold.
    @MainActor func testNoCoverCrossesTheFold() throws {
        let app = XCUIApplication()
        app.launchArguments = ["-ChappyOpenURL", books + "/"]
        app.launch()
        fold(to: Pose.all[1])
        let covers = app.scrollViews.buttons.matching(NSPredicate(format: "label CONTAINS ' by '"))
        XCTAssertTrue(covers.firstMatch.waitForExistence(timeout: 20))
        try assertClearOfTheFold(app, atLeast: 5)
        app.buttons["View"].firstMatch.tap()
        app.buttons["View Entire Bookshelf"].firstMatch.tap()
        Thread.sleep(forTimeInterval: 3)
        keep("shelf-full")
        try assertClearOfTheFold(app, atLeast: 100)
    }

    /// One snapshot, since the full view has hundreds of covers.
    @MainActor private func assertClearOfTheFold(_ app: XCUIApplication, atLeast count: Int) throws {
        let fold = app.windows.firstMatch.frame.midX
        var frames: [CGRect] = []
        func collect(_ element: XCUIElementSnapshot) {
            if element.elementType == .button, element.label.contains(" by ") { frames.append(element.frame) }
            element.children.forEach(collect)
        }
        collect(try app.snapshot())
        XCTAssertGreaterThanOrEqual(frames.count, count)
        for frame in frames {
            XCTAssertFalse(frame.minX < fold && frame.maxX > fold, "\(frame) crosses \(fold)")
        }
    }

    /// The first of `elements` that starts a little way down the screen.
    @MainActor private func read(_ elements: XCUIElementQuery, longerThan length: Int) throws -> String {
        let shown = elements.allElementsBoundByIndex.filter {
            (90..<420).contains($0.frame.minY) && $0.label.count > length
        }
        return try XCTUnwrap(shown.min { $0.frame.minY < $1.frame.minY }).label
    }

    /// The text wraps again as the phone opens, and the same offset showed
    /// another chapter.
    @MainActor func testAFoldKeepsThePlaceInABook() throws {
        let (app, page) = openPage(books + "/when-everyone-knows-that-everyone-knows")
        XCTAssertTrue(page.staticTexts.firstMatch.waitForExistence(timeout: 30))
        Thread.sleep(forTimeInterval: 6)
        for _ in 0..<5 { app.swipeUp() }
        Thread.sleep(forTimeInterval: 2)
        let line = try read(page.staticTexts, longerThan: 24)
        for pose in [Pose.all[1], Pose.all[2], Pose.all[0], Pose.all[1], Pose.all[0]] {
            fold(to: pose)
            let frame = page.staticTexts.matching(NSPredicate(format: "label == %@", line)).firstMatch.frame
            let height = app.windows.firstMatch.frame.height
            keep("place-book-\(pose.name)")
            XCTAssertTrue(frame.maxY > 0 && frame.minY < height * 0.75, "\(pose.name): \(line) at \(frame)")
        }
    }

    /// Three columns closed, five open: the same offset showed other books.
    @MainActor func testAFoldKeepsTheShelfsPlace() throws {
        let app = XCUIApplication()
        app.launchArguments = ["-ChappyOpenURL", books + "/"]
        fold(to: Pose.all[0])
        app.launch()
        let covers = app.scrollViews.buttons.matching(NSPredicate(format: "label CONTAINS ' by '"))
        XCTAssertTrue(covers.firstMatch.waitForExistence(timeout: 20))
        for _ in 0..<4 { app.swipeUp() }
        Thread.sleep(forTimeInterval: 2)
        let book = try read(covers, longerThan: 4)
        for pose in [Pose.all[1], Pose.all[2], Pose.all[0]] {
            fold(to: pose)
            let cover = covers.matching(NSPredicate(format: "label == %@", book)).firstMatch
            keep("place-shelf-\(pose.name)")
            // Not `isHittable`, which raises an error for a view that a fold
            // moved off the screen.
            let frame = cover.exists ? cover.frame : .zero
            let height = app.windows.firstMatch.frame.height
            XCTAssertTrue(frame.midY > 0 && frame.midY < height, "\(pose.name): \(book) at \(frame)")
        }
    }

    /// The passages a search finds are under the covers, and have no cover to
    /// go back to. Only the open tall shelf has its own search button.
    @MainActor func testAFoldKeepsThePlaceInTheNoteMatches() throws {
        let app = XCUIApplication()
        app.terminate()
        app.launchArguments = ["-ChappyOpenURL", books + "/"]
        fold(to: Pose.all[2])
        app.launch()
        XCTAssertTrue(app.scrollViews.buttons.firstMatch.waitForExistence(timeout: 20))
        // The tab bar has a Search of its own at the bottom. This word is
        // in dozens of notes. The search skips words such as "because".
        let searches = app.buttons.matching(identifier: "Search").allElementsBoundByIndex
        try XCTUnwrap(searches.min { $0.frame.midY < $1.frame.midY }).tap()
        Thread.sleep(forTimeInterval: 1)
        app.typeText("attention\n")
        let rows = app.scrollViews.buttons.matching(NSPredicate(format: "label CONTAINS ' \u{b7} '"))
        let found = rows.firstMatch.waitForExistence(timeout: 20)
        keep("place-notes-found")
        XCTAssertTrue(found)
        for _ in 0..<3 { app.swipeUp() }
        Thread.sleep(forTimeInterval: 2)
        let row = try read(rows, longerThan: 20)
        for pose in [Pose.all[0], Pose.all[1], Pose.all[2]] {
            fold(to: pose)
            let match = rows.matching(NSPredicate(format: "label == %@", row)).firstMatch
            keep("place-notes-\(pose.name)")
            let frame = match.exists ? match.frame : .zero
            let height = app.windows.firstMatch.frame.height
            XCTAssertTrue(frame.midY > 0 && frame.midY < height, "\(pose.name): \(row) at \(frame)")
        }
        fold(to: Pose.all[0])
    }

    // MARK: A page beside its list

    /// A list and what its rows open, on the two tabs that show both at once.
    private struct Beside {
        let tab: String
        let address: String
        let rows: NSPredicate
        /// The least the list is dragged to (`BesideWidth.Row.leastList`).
        let least: CGFloat

        static let books = Beside(
            tab: "Books", address: "https://books.chappyasel.com/",
            rows: NSPredicate(format: "label CONTAINS ' by '"), least: 240
        )
        static let lifts = Beside(
            tab: "Lifts", address: "https://www.chappyasel.com/weightlifting",
            rows: NSPredicate(format: "label CONTAINS 'Last '"), least: 300
        )
    }

    @MainActor private func launch(_ beside: Beside, in pose: Pose, _ more: [String] = []) -> (XCUIApplication, XCUIElementQuery) {
        let app = XCUIApplication()
        app.terminate()
        fold(to: pose)
        app.launchArguments = ["-ChappyOpenURL", beside.address] + more
        app.launch()
        let rows = app.scrollViews.buttons.matching(beside.rows)
        XCTAssertTrue(rows.firstMatch.waitForExistence(timeout: 30), beside.tab)
        Thread.sleep(forTimeInterval: 2)
        return (app, rows)
    }

    /// Lifts keeps its exercises under charts, so the rows start off screen.
    @MainActor private func press(_ rows: XCUIElementQuery, _ skip: Int = 0, in app: XCUIApplication) throws {
        for _ in 0..<12 {
            let screen = app.windows.firstMatch.frame
            let shown = rows.allElementsBoundByIndex.filter {
                $0.frame.midY > 90 && $0.frame.midY < screen.maxY - 120 && $0.frame.width > 20
            }
            if shown.count > skip {
                shown[skip].coordinate(withNormalizedOffset: CGVector(dx: 0.3, dy: 0.5)).tap()
                Thread.sleep(forTimeInterval: 2)
                return
            }
            // The list, which may share the screen with a page. A drag that
            // starts slowly on a chart picks a bar in place of scrolling.
            app.scrollViews.firstMatch.swipeUp(velocity: .fast)
            Thread.sleep(forTimeInterval: 1)
        }
        XCTFail("no row to press")
    }

    @MainActor private func edge(_ app: XCUIApplication) -> XCUIElement {
        app.descendants(matching: .any).matching(identifier: "beside-edge").firstMatch
    }

    @MainActor private func checkOpening(_ beside: Beside) throws {
        for pose in [Pose.all[1], Pose.all[2]] {
            let (app, rows) = launch(beside, in: pose)
            let screen = app.windows.firstMatch.frame
            XCTAssertFalse(edge(app).exists, "\(beside.tab) \(pose.name): an edge before anything is pressed")
            XCTAssertFalse(app.webViews.firstMatch.exists, "\(beside.tab) \(pose.name): a page before anything is pressed")
            keep("beside-\(beside.tab)-\(pose.name)-0")
            try press(rows, in: app)
            let page = app.webViews.firstMatch
            XCTAssertTrue(page.waitForExistence(timeout: 20), "\(beside.tab) \(pose.name): no page")
            Thread.sleep(forTimeInterval: 5)
            keep("beside-\(beside.tab)-\(pose.name)-1")
            let line = edge(app).frame.midX
            XCTAssertGreaterThanOrEqual(line, beside.least - 1, pose.name)
            XCTAssertGreaterThanOrEqual(page.frame.minX, line - 1, "\(pose.name): the page is under the list")
            XCTAssertLessThanOrEqual(page.frame.maxX, columnEdge(app, pose), "\(pose.name): the page is under the column")
            XCTAssertTrue(rows.allElementsBoundByIndex.contains { $0.isSelected }, "\(pose.name): no row is marked")
            if pose.name == "tall" {
                XCTAssertLessThan(line, screen.midX, "tall: the list is the wider side")
            } else {
                XCTAssertEqual(line, screen.midX, accuracy: 2, "wide: the edge isn't on the fold")
            }
            // Three presses are one page deep.
            try press(rows, 1, in: app)
            try press(rows, 0, in: app)
            app.buttons["Back"].firstMatch.tap()
            XCTAssertTrue(edge(app).waitForNonExistence(timeout: 5), "\(beside.tab) \(pose.name): Back didn't close it")
            XCTAssertFalse(page.exists, pose.name)
            app.terminate()
        }
        fold(to: Pose.all[0])
    }

    @MainActor func testABookOpensBesideTheShelf() throws { try checkOpening(.books) }
    @MainActor func testALiftOpensBesideTheList() throws { try checkOpening(.lifts) }

    /// Drags from each side of the edge, then turns the phone and turns it back.
    @MainActor private func checkDragging(_ beside: Beside) throws {
        let (app, rows) = launch(beside, in: Pose.all[1])
        try press(rows, in: app)
        let edge = edge(app)
        XCTAssertTrue(edge.waitForExistence(timeout: 20))
        func drag(from offset: CGFloat, by distance: CGFloat) -> CGFloat {
            // From the edge, not the app: on an open Duo, a touch placed from
            // the app's own corner never arrives.
            let start = edge.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5))
                .withOffset(CGVector(dx: offset, dy: 0))
            start.press(forDuration: 0.1, thenDragTo: start.withOffset(CGVector(dx: distance, dy: 0)))
            Thread.sleep(forTimeInterval: 1)
            return edge.frame.midX
        }
        for (offset, distance) in [(CGFloat(-6), CGFloat(-90)), (6, 60)] {
            let was = edge.frame.midX
            XCTAssertEqual(drag(from: offset, by: distance), was + distance, accuracy: 14, beside.tab)
        }
        keep("beside-\(beside.tab)-dragged")
        let chosen = edge.frame.midX
        XCTAssertEqual(drag(from: 0, by: -800), beside.least, accuracy: 2, "\(beside.tab): the least")
        _ = drag(from: 0, by: chosen - edge.frame.midX)
        let kept = edge.frame.midX
        fold(to: Pose.all[2])
        fold(to: Pose.all[1])
        XCTAssertEqual(edge.frame.midX, kept, accuracy: 1, "\(beside.tab): turned and turned back")
        // The next test starts from the middle again.
        _ = drag(from: 0, by: app.windows.firstMatch.frame.midX - edge.frame.midX)
        app.terminate()
        fold(to: Pose.all[0])
    }

    @MainActor func testDraggingTheEdgeSizesTheShelf() throws { try checkDragging(.books) }
    @MainActor func testDraggingTheEdgeSizesTheLifts() throws { try checkDragging(.lifts) }

    /// The page moves between the stack and the row without loading again. The
    /// script runs once a launch, so what it adds is gone from a new page. It
    /// adds it again whenever the site's own code redraws the page.
    @MainActor func testAFoldKeepsThePage() throws {
        let mark = "kept page"
        let script = "setInterval(() => document.getElementById(`kept`) || document.body.insertAdjacentHTML(`beforeend`,"
            + "`<button id=kept style=\"position:fixed;top:40%;left:0;z-index:99;font-size:8px\">\(mark)</button>`), 500)"
        let app = XCUIApplication()
        app.terminate()
        fold(to: Pose.all[0])
        app.launchArguments = ["-ChappyOpenURL", books + "/when-everyone-knows-that-everyone-knows", "-ChappyPageScript", script]
        app.launch()
        let kept = app.webViews.buttons[mark]
        guard kept.waitForExistence(timeout: 60) else {
            keep("kept-no-mark")
            return XCTFail("the script didn't run: \(app.webViews.firstMatch.debugDescription.prefix(3000))")
        }
        func check(_ how: String) {
            XCTAssertTrue(kept.waitForExistence(timeout: 10), "\(how): the page loaded again")
            for label in ["Back", "Book actions"] {
                let button = app.buttons[label].firstMatch
                XCTAssertTrue(button.exists, "\(how): no \(label)")
                XCTAssertGreaterThan(button.frame.width, 10, "\(how): \(label) has no size")
            }
        }
        for pose in [Pose.all[1], Pose.all[2], Pose.all[0]] {
            fold(to: pose)
            check(pose.name)
            keep("kept-\(pose.name)")
        }
        for turn in 0..<20 {
            XCUIDevice.shared.hinge?.angle = turn.isMultiple(of: 2) ? .pi : 0
            Thread.sleep(forTimeInterval: 0.7)
        }
        Thread.sleep(forTimeInterval: 3)
        check("20 quick folds, closed")
        fold(to: Pose.all[1])
        check("20 quick folds, open")
        keep("kept-after-20")
        app.terminate()
        fold(to: Pose.all[0])
    }

    /// A link stands beside the shelf when the phone is open.
    @MainActor func testALinkOpensBesideTheShelf() {
        let app = XCUIApplication()
        app.terminate()
        fold(to: Pose.all[1])
        app.launchArguments = ["-ChappyOpenURL", books + "/when-everyone-knows-that-everyone-knows"]
        app.launch()
        XCTAssertTrue(edge(app).waitForExistence(timeout: 30), "open: the book isn't beside the shelf")
        fold(to: Pose.all[0])
        XCTAssertFalse(edge(app).exists, "closed: an edge")
        XCTAssertTrue(app.webViews.firstMatch.exists, "closed: the book")
        app.buttons["Back"].firstMatch.tap()
        XCTAssertTrue(app.buttons["Sort"].firstMatch.waitForExistence(timeout: 10), "closed: Back goes to the shelf")
    }

    /// Held like a book, the list and the page stand on either side of the fold.
    @MainActor func testNothingCrossesTheFold() throws {
        let (app, rows) = launch(.books, in: Pose.all[1])
        try press(rows, in: app)
        XCTAssertTrue(app.webViews.firstMatch.waitForExistence(timeout: 20))
        fold(to: Pose.book)
        keep("beside-book")
        let middle = app.windows.firstMatch.frame.midX
        XCTAssertGreaterThanOrEqual(app.webViews.firstMatch.frame.minX, middle + 15)
        for frame in rows.allElementsBoundByIndex.map(\.frame) where frame.width > 0 {
            XCTAssertLessThanOrEqual(frame.maxX, middle - 15, "\(frame)")
        }
        XCTAssertFalse(edge(app).exists, "the fold is the edge")
        app.terminate()
        fold(to: Pose.all[0])
    }

    @MainActor func testBook() throws { try audit("book", ["-ChappyOpenURL", books + "/when-everyone-knows-that-everyone-knows"], wait: 14, swipes: 3) }
    @MainActor func testBookOffline() throws {
        try needsFolder()
        // The saved notes need one launch that saves them.
        let app = XCUIApplication()
        app.launch()
        Thread.sleep(forTimeInterval: 45)
        app.terminate()
        try audit("offline", ["-ChappyOffline", "YES", "-ChappyOpenURL", books + "/the-evolution-of-cooperation"])
    }
    @MainActor func testShelf() throws { try audit("shelf", ["-ChappyOpenURL", books + "/"]) }
    @MainActor func testStats() throws {
        try audit("stats", ["-ChappyOpenURL", books + "/"], swipes: 0) { app in
            let stats = app.buttons["Reading Stats"].firstMatch
            if !stats.exists { app.buttons["View"].firstMatch.tap(); Thread.sleep(forTimeInterval: 1) }
            stats.tap()
            Thread.sleep(forTimeInterval: 2)
        }
    }
    @MainActor func testShelfSearch() throws {
        try audit("shelfsearch", ["-ChappyOpenURL", books + "/"], swipes: 1) { app in
            app.buttons["Search"].firstMatch.tap()
            Thread.sleep(forTimeInterval: 1)
            // With the bar on the side this is the tab bar's Search.
            if !app.keyboards.firstMatch.exists { app.textFields.firstMatch.tap() }
            app.typeText("knowledge\n")
            Thread.sleep(forTimeInterval: 3)
        }
    }
    @MainActor func testLifts() throws { try audit("lifts", ["-ChappyLiftsURL", site + "/weightlifting"], swipes: 6) }
    @MainActor func testExercise() throws { try audit("exercise", ["-ChappyLiftsURL", site + "/weightlifting/back-squats"], wait: 14) }
    @MainActor func testSystems() throws { try audit("systems", ["-ChappySystemsURL", site + "/systems"], swipes: 4) }
    @MainActor func testSystemsTab() throws {
        try audit("systemstab", []) { $0.buttons["Systems"].firstMatch.tap(); Thread.sleep(forTimeInterval: 3) }
    }
    @MainActor func testManual() throws { try audit("manual", ["-ChappySystemsURL", site + "/manual"], swipes: 3) }
    @MainActor func testRoutine() throws { try audit("routine", ["-ChappySystemsURL", site + "/routine"], swipes: 3) }
    @MainActor func testSearch() throws {
        try audit("search", ["-ChappySearchTab", "YES"], swipes: 1) { app in app.buttons["Search"].firstMatch.tap(); Thread.sleep(forTimeInterval: 2) }
    }
    @MainActor func testSearchQuery() throws { try audit("searchquery", ["-ChappySearchTab", "YES", "-ChappySearchQuery", "sleep"], swipes: 1) }
    @MainActor func testSettings() throws {
        try audit("settings", ["-ChappySearchTab", "YES"], swipes: 1) { app in
            app.buttons.matching(NSPredicate(format: "label CONTAINS 'Settings'")).firstMatch.tap()
            Thread.sleep(forTimeInterval: 2)
        }
    }
    /// Only a build with `OWNER` has this screen (`OwnerBuild`), and it needs the
    /// owner token.
    @MainActor func testWeightLog() throws {
        try audit("weight", ["-ChappyOpenURL", "chappy://weight"])
    }
    @MainActor func testMusings() throws { try audit("musings", ["-ChappyOpenURL", site + "/musings"], wait: 14) }
    @MainActor func testMeet() throws { try audit("meet", ["-ChappyOpenURL", site + "/meet"], wait: 14) }
}
#endif
