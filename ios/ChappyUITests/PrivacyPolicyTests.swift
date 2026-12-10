import XCTest

/// App Review wants the privacy policy inside the app (guideline 5.1.1):
/// Settings, from Search's list, opens www.chappyasel.com/privacy in a
/// Safari sheet.
final class PrivacyPolicyTests: XCTestCase {
    private var app: XCUIApplication!

    override func setUp() {
        continueAfterFailure = true
        app = XCUIApplication()
        app.launch()
        XCTAssertTrue(app.tabBars.buttons["Search"].waitForExistence(timeout: 15))
    }

    private func keep(_ name: String) {
        let shot = XCTAttachment(screenshot: app.screenshot())
        shot.name = name
        shot.lifetime = .keepAlways
        add(shot)
    }

    func testSettingsOpensThePrivacyPolicy() {
        app.tabBars.buttons["Search"].tap()
        let settings = app.buttons.matching(NSPredicate(format: "label CONTAINS 'Settings'")).firstMatch
        XCTAssertTrue(settings.waitForExistence(timeout: 10), "Search doesn't list Settings")
        settings.tap()

        let privacy = app.buttons["Privacy Policy"]
        XCTAssertTrue(privacy.waitForExistence(timeout: 5), "Settings has no Privacy Policy row")
        Thread.sleep(forTimeInterval: 1)
        keep("settings")

        privacy.tap()
        let heading = app.staticTexts["Chappy's Privacy Policy"]
        XCTAssertTrue(heading.waitForExistence(timeout: 20), "the privacy policy didn't load")
        Thread.sleep(forTimeInterval: 1.5)
        keep("privacy-policy")
    }
}
