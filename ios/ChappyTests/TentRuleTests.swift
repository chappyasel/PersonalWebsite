import CoreGraphics
import Foundation
import Testing
@testable import Chappy

struct TentRuleTests {
    private let outer = CGSize(width: 466, height: 678)
    private let inner = CGSize(width: 669, height: 951)

    private func stands(_ degrees: Double?, _ window: CGSize?, _ side: TentRule.Side?, already: Bool = false) -> Bool {
        TentRule(degrees: degrees, window: window, side: side).stands(already: already)
    }

    @Test func onlyAPhoneOnItsSidePartOpenStands() {
        #expect(stands(60, outer, .topLeft))
        #expect(stands(60, outer, .topRight))
        // Once iOS has turned the app.
        #expect(stands(60, CGSize(width: 678, height: 466), .topLeft))
        // Upright or flat on its back, and shut on its side.
        #expect(!stands(60, outer, nil))
        #expect(!stands(0, outer, .topLeft))
        // A laptop and a book use the inner screen.
        #expect(!stands(100, inner, .topLeft))
        #expect(!stands(100, CGSize(width: 951, height: 669), .topLeft))
        // Flat open.
        #expect(!stands(180, outer, .topLeft))
    }

    /// While iOS replaces the app's scene.
    @Test func withNoWindowItNeverStands() {
        #expect(!stands(60, nil, .topLeft))
        #expect(!stands(60, nil, .topLeft, already: true))
    }

    @Test func anOrdinaryIPhoneOnItsSideNeverStands() {
        for size in [CGSize(width: 402, height: 874), CGSize(width: 440, height: 956), CGSize(width: 375, height: 667)] {
            #expect(!stands(nil, size, .topLeft))
        }
    }

    @Test func aHandOnThePhoneDoesntStopIt() {
        #expect(!stands(15, outer, .topLeft))
        #expect(stands(15, outer, .topLeft, already: true))
        #expect(!stands(10, outer, .topLeft, already: true))
    }

    @Test func gravityTellsWhichSideItStandsOn() {
        // Standing at 60 degrees, each half leans 30 from upright.
        #expect(TentRule.side(gravityX: -0.87, y: 0.02) == .topLeft)
        #expect(TentRule.side(gravityX: 0.87, y: 0.02) == .topRight)
        // Upright in a hand, flat on a table, and on a short end.
        #expect(TentRule.side(gravityX: 0.05, y: -0.95) == nil)
        #expect(TentRule.side(gravityX: 0.02, y: 0.03) == nil)
        #expect(TentRule.side(gravityX: 0.1, y: 0.95) == nil)
    }

    @Test func theScreenStaysAwakeOnAChargerAndForHalfAnHourWithout() {
        #expect(TentPower.staysAwake(onBatteryFor: 60, charging: false, lowPower: false))
        #expect(!TentPower.staysAwake(onBatteryFor: 30 * 60, charging: false, lowPower: false))
        #expect(TentPower.staysAwake(onBatteryFor: 24 * 3600, charging: true, lowPower: false))
        #expect(!TentPower.staysAwake(onBatteryFor: 60, charging: true, lowPower: true))
    }
}
