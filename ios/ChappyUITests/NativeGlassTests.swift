import XCTest

/// The room's glass controls drawn natively (`NativeGlass`) under real taps:
/// the photo viewer's pager steps back a photo and its X closes it, both by
/// clicking the page's own buttons. It needs a site that posts its glass, so
/// it runs only when `CHAPPY_HOME_ROOT` names one (pass
/// `TEST_RUNNER_CHAPPY_HOME_ROOT` to xcodebuild), such as a PR's preview.
/// Each step keeps a screenshot for the Verify page.
final class NativeGlassTests: XCTestCase {
    override func setUp() {
        continueAfterFailure = false
    }

    private func keep(_ app: XCUIApplication, _ name: String) {
        let shot = XCTAttachment(screenshot: app.screenshot())
        shot.name = name
        shot.lifetime = .keepAlways
        add(shot)
    }

    func testPhotoViewerControls() throws {
        guard let root = ProcessInfo.processInfo.environment["CHAPPY_HOME_ROOT"] else {
            throw XCTSkip("CHAPPY_HOME_ROOT names no site that posts its glass")
        }
        // Opens the last About photo through the room's own history handler.
        let open = #"history.pushState(Object.assign({}, history.state, {stacksSceneArtifact: "about-profile-full-v8"}), "", location.href); dispatchEvent(new PopStateEvent("popstate", {state: history.state}))"#
        let app = XCUIApplication()
        app.launchArguments = ["-ChappyHomeRoot", root, "-ChappyRoomScript", open]
        app.launch()

        let previous = app.buttons["Previous image"]
        XCTAssertTrue(previous.waitForExistence(timeout: 90), "the pager is drawn natively")
        // The page hides its own copy, so the only one is the app's, outside
        // any web view.
        XCTAssertFalse(app.webViews.buttons["Previous image"].exists, "the page's pager is hidden")
        XCTAssertEqual(app.buttons.matching(identifier: "Previous image").count, 1)
        let last = app.staticTexts.matching(NSPredicate(format: "label MATCHES '\\\\d+ / \\\\d+'")).firstMatch
        XCTAssertTrue(last.waitForExistence(timeout: 5))
        let count = last.label
        Thread.sleep(forTimeInterval: 1.5)
        keep(app, "1-photo-open")

        previous.tap()
        let stepped = NSPredicate(format: "label != %@", count)
        expectation(for: stepped, evaluatedWith: last)
        waitForExpectations(timeout: 8)
        Thread.sleep(forTimeInterval: 1.5)
        keep(app, "2-previous-photo")

        let close = app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Close'")).firstMatch
        XCTAssertTrue(close.exists)
        close.tap()
        let gone = NSPredicate(format: "exists == false")
        expectation(for: gone, evaluatedWith: previous)
        waitForExpectations(timeout: 8)
        Thread.sleep(forTimeInterval: 1.5)
        keep(app, "3-closed")
    }
}
