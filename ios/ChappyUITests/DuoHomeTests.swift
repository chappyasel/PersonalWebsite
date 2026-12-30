import XCTest

// Xcode before 27.3 has no `XCUIHinge` (Swift 6.4.4 is Xcode 27.3).
#if compiler(>=6.4.4)

/// Home on an iPhone Duo: closed, open wide and open on its side. iOS puts
/// the tab bar and the status bar on the trailing edge when the phone is
/// closed or open wide, so the card has to stop short of them, and each
/// display has its own launch cover. It needs a Duo simulator, so it skips
/// on any other. `TEST_RUNNER_CHAPPY_DUO_DIR` names a folder for the
/// pictures, and `TEST_RUNNER_CHAPPY_HOME_ROOT` a site other than the live one.
final class DuoHomeTests: XCTestCase {
    private struct Pose {
        let name: String
        let degrees: CGFloat
        /// A phone held upright opens wide: its hinge is on its side.
        let held: UIDeviceOrientation
        let size: CGSize

        static let closed = Pose(name: "closed", degrees: 0, held: .portrait, size: CGSize(width: 466, height: 678))
        static let open = Pose(name: "open", degrees: 180, held: .portrait, size: CGSize(width: 951, height: 669))
        static let tall = Pose(name: "tall", degrees: 180, held: .landscapeLeft, size: CGSize(width: 669, height: 951))
        /// Half folded on a table, with the fold across the middle.
        static let half = Pose(name: "half", degrees: 100, held: .landscapeLeft, size: CGSize(width: 669, height: 951))
        static let all = [closed, open, tall]
    }

    private var home: [String] {
        ProcessInfo.processInfo.environment["CHAPPY_HOME_ROOT"].map { ["-ChappyHomeRoot", $0] } ?? []
    }

    override func setUp() async throws {
        continueAfterFailure = true
        let hinge = await XCUIDevice.shared.hinge
        try XCTSkipIf(hinge == nil, "only an iPhone Duo has two displays")
    }

    @MainActor
    private func fold(to pose: Pose) {
        XCUIDevice.shared.hinge?.angle = pose.degrees * .pi / 180
        XCUIDevice.shared.orientation = pose.held
        Thread.sleep(forTimeInterval: 4)
    }

    /// Every other check could pass on a display that never folded.
    @MainActor
    private func assertFolded(_ app: XCUIApplication, to pose: Pose) {
        let window = app.windows.firstMatch
        for _ in 0..<10 where window.frame.size != pose.size { Thread.sleep(forTimeInterval: 1) }
        XCTAssertEqual(window.frame.size, pose.size, "\(pose.name): the app's window")
    }

    @MainActor
    private func keep(_ name: String) {
        let shot = XCUIScreen.main.screenshot()
        let attachment = XCTAttachment(screenshot: shot)
        attachment.name = name
        attachment.lifetime = .keepAlways
        add(attachment)
        guard let folder = ProcessInfo.processInfo.environment["CHAPPY_DUO_DIR"] else { return }
        // Redrawn upright, so no viewer needs the file's rotation tag.
        let format = UIGraphicsImageRendererFormat()
        format.scale = shot.image.scale
        format.opaque = true
        let upright = UIGraphicsImageRenderer(size: shot.image.size, format: format).image { _ in
            shot.image.draw(at: .zero)
        }
        try? upright.pngData()?.write(to: URL(fileURLWithPath: folder).appendingPathComponent("\(name).png"))
    }

    /// The bar runs from the Home tab to Search, down a side or along the
    /// bottom. Three frames and no more: each asks for the app's whole tree,
    /// which takes minutes on a busy Mac.
    @MainActor
    private func assertClearOfTabBar(_ app: XCUIApplication, _ pose: String) {
        let bar = app.buttons["Home"].firstMatch.frame.union(app.buttons["Search"].firstMatch.frame)
        let close = app.buttons["homeCardClose"].frame
        XCTAssertFalse(close.isEmpty, "\(pose): the card's close button")
        XCTAssertFalse(bar.intersects(close), "\(pose): the tab bar at \(bar) covers the close button at \(close)")
    }

    /// The launch cover, held up by `-ChappyCoverLimit`, in each pose.
    @MainActor
    func testCover() throws {
        let app = XCUIApplication()
        for pose in Pose.all {
            app.terminate()
            fold(to: pose)
            app.launchArguments = home + ["-ChappyCoverLimit", "20"]
            app.launch()
            XCTAssertTrue(app.otherElements["coverNumber"].waitForExistence(timeout: 15), "\(pose.name): the loading number")
            assertFolded(app, to: pose)
            Thread.sleep(forTimeInterval: 4)
            keep("cover-\(pose.name)")
            assertClearOfTabBar(app, "cover \(pose.name)")
        }
        app.terminate()
        fold(to: .closed)
    }

    /// The live room and the card at each rest, folding with the app open.
    @MainActor
    func testCard() throws {
        let app = XCUIApplication()
        app.terminate()
        fold(to: .closed)
        app.launchArguments = home
        app.launch()
        let title = app.buttons["homeCardTitle"]
        XCTAssertTrue(title.waitForExistence(timeout: 60))
        // Kept frames start once the loading number has left.
        let number = app.otherElements["coverNumber"]
        for _ in 0..<20 where number.exists { Thread.sleep(forTimeInterval: 2) }
        Thread.sleep(forTimeInterval: 6)
        for pose in Pose.all {
            fold(to: pose)
            assertFolded(app, to: pose)
            keep("peek-\(pose.name)")
            assertClearOfTabBar(app, "peek \(pose.name)")
            let low = app.buttons["homeCardClose"].frame
            title.tap()
            Thread.sleep(forTimeInterval: 2)
            keep("expanded-\(pose.name)")
            assertClearOfTabBar(app, "expanded \(pose.name)")
            if pose.name == Pose.open.name {
                // Beside the room it's as tall as it gets, so its title does nothing.
                XCTAssertEqual(app.buttons["homeCardClose"].frame, low, "the panel moved")
                XCTAssertLessThan(low.maxX, 951 * 0.45, "the card isn't beside the room")
                XCTAssertLessThan(low.minY, 60, "the panel doesn't reach the top")
            } else {
                XCTAssertLessThan(app.buttons["homeCardClose"].frame.minY, low.minY, "\(pose.name): the card didn't open")
            }
            title.tap()
            Thread.sleep(forTimeInterval: 1.5)
            app.buttons["homeCardClose"].tap()
            let pill = app.buttons["homeCardPill"]
            XCTAssertTrue(pill.waitForExistence(timeout: 5), "\(pose.name): the pill")
            Thread.sleep(forTimeInterval: 2)
            keep("dismissed-\(pose.name)")
            pill.tap()
            Thread.sleep(forTimeInterval: 1.5)
            XCTAssertTrue(title.exists, "\(pose.name): the card is back")
        }
        app.terminate()
        fold(to: .closed)
    }

    /// The card is low, then beside the room, then low again, and a dismissed
    /// one stays away through both folds.
    @MainActor
    func testFoldingPutsTheCardBack() throws {
        let app = XCUIApplication()
        app.terminate()
        fold(to: .closed)
        app.launchArguments = home
        app.launch()
        let close = app.buttons["homeCardClose"]
        XCTAssertTrue(close.waitForExistence(timeout: 60))
        Thread.sleep(forTimeInterval: 10)
        let low = close.frame
        fold(to: .open)
        assertFolded(app, to: .open)
        XCTAssertLessThan(close.frame.minY, 60, "open: the panel")
        fold(to: .closed)
        assertFolded(app, to: .closed)
        XCTAssertEqual(close.frame.minY, low.minY, accuracy: 1, "closed again: where it was")
        close.tap()
        let pill = app.buttons["homeCardPill"]
        XCTAssertTrue(pill.waitForExistence(timeout: 5))
        fold(to: .open)
        assertFolded(app, to: .open)
        keep("dismissed-then-open")
        XCTAssertTrue(pill.exists, "open: still dismissed")
        fold(to: .closed)
    }

    /// Half folded on a table: the room above the fold, the card below it.
    @MainActor
    func testHalfFolded() throws {
        let app = XCUIApplication()
        app.terminate()
        fold(to: .tall)
        app.launchArguments = home
        app.launch()
        let title = app.buttons["homeCardTitle"]
        XCTAssertTrue(title.waitForExistence(timeout: 60))
        Thread.sleep(forTimeInterval: 10)
        let flat = title.frame
        fold(to: .half)
        assertFolded(app, to: .half)
        keep("half")
        XCTAssertGreaterThanOrEqual(title.frame.minY, 490, "the title is in the fold or above it")
        XCTAssertLessThan(title.frame.minY, 520, "the card doesn't start at the fold")
        assertClearOfTabBar(app, "half")
        app.buttons["homeCardClose"].tap()
        XCTAssertTrue(app.buttons["homeCardPill"].waitForExistence(timeout: 5))
        Thread.sleep(forTimeInterval: 2)
        keep("half-dismissed")
        fold(to: .tall)
        XCTAssertTrue(app.buttons["homeCardPill"].exists, "flat again: still dismissed")
        app.buttons["homeCardPill"].tap()
        Thread.sleep(forTimeInterval: 1.5)
        XCTAssertEqual(title.frame.minY, flat.minY, accuracy: 1, "flat again: where it was")
        app.terminate()
        fold(to: .closed)
    }
}
#endif
