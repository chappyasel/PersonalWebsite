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

    private func openSettings() {
        app.tabBars.buttons["Search"].tap()
        let settings = app.buttons.matching(NSPredicate(format: "label CONTAINS 'Settings'")).firstMatch
        XCTAssertTrue(settings.waitForExistence(timeout: 10), "Search doesn't list Settings")
        settings.tap()
    }

    /// Share Analytics is on by default, turns off, and stays off after a relaunch.
    func testShareAnalyticsSwitch() {
        openSettings()
        let toggle = app.switches["Share Analytics"]
        XCTAssertTrue(toggle.waitForExistence(timeout: 5), "Settings has no Share Analytics switch")
        XCTAssertEqual(toggle.value as? String, "1")
        toggle.coordinate(withNormalizedOffset: CGVector(dx: 0.9, dy: 0.5)).tap()
        XCTAssertEqual(toggle.value as? String, "0")
        Thread.sleep(forTimeInterval: 1)
        keep("settings-analytics-off")

        app.terminate()
        app.launch()
        XCTAssertTrue(app.tabBars.buttons["Search"].waitForExistence(timeout: 15))
        openSettings()
        let again = app.switches["Share Analytics"]
        XCTAssertTrue(again.waitForExistence(timeout: 5))
        XCTAssertEqual(again.value as? String, "0", "the switch didn't stay off")
        again.coordinate(withNormalizedOffset: CGVector(dx: 0.9, dy: 0.5)).tap()
        XCTAssertEqual(again.value as? String, "1")
    }

    /// "Open chappyasel.com" leaves the app for Safari on the site.
    func testSettingsOpensTheWebsiteInSafari() {
        openSettings()
        let website = app.buttons["Open chappyasel.com"]
        XCTAssertTrue(website.waitForExistence(timeout: 5), "Settings has no website row")
        Thread.sleep(forTimeInterval: 1)
        keep("settings-website-row")

        website.tap()
        let safari = XCUIApplication(bundleIdentifier: "com.apple.mobilesafari")
        XCTAssertTrue(safari.wait(for: .runningForeground, timeout: 20), "Safari didn't open")
        // A first launch shows a tip over the toolbar; the site then loads.
        let close = safari.buttons["Close"].firstMatch
        if close.waitForExistence(timeout: 5) { close.tap() }
        let home = safari.webViews.firstMatch.staticTexts["Chappy Asel"].firstMatch
        XCTAssertTrue(home.waitForExistence(timeout: 45), "the site didn't load in Safari")
        Thread.sleep(forTimeInterval: 3)
        let shot = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        shot.name = "safari-website"
        shot.lifetime = .keepAlways
        add(shot)
    }

    func testSettingsOpensThePrivacyPolicy() {
        openSettings()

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
