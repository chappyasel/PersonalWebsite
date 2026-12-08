import Foundation
import Testing
@testable import Chappy

/// Tilt to Look's angle filter (`DeviceTilt.step`): the gyroscope's turn,
/// integrated, leaked back to rest, and held at one full turn.
@MainActor
struct DeviceTiltTests {
    private let frame = 1.0 / 60

    @Test func aTurnMovesTheAngleTheSameWay() {
        // A right edge turning away spins about +y; a top tipping toward the
        // viewer spins about +x.
        let angle = DeviceTilt.step((0, 0), rate: (0.5, -0.5), dt: frame)
        #expect(angle.x > 0)
        #expect(angle.y < 0)
    }

    @Test func aHeldAngleRecentres() {
        var angle = (x: DeviceTilt.fullTurn / 2, y: 0.0)
        for _ in 0 ..< Int(DeviceTilt.recentreSeconds * 3 / frame) {
            angle = DeviceTilt.step(angle, rate: (0, 0), dt: frame)
        }
        #expect(abs(angle.x) < DeviceTilt.fullTurn * 0.06)
    }

    @Test func aLongTurnStopsAtTheLeash() {
        var angle = (x: 0.0, y: 0.0)
        for _ in 0 ..< 120 {
            angle = DeviceTilt.step(angle, rate: (0, 2), dt: frame)
        }
        #expect(angle.y == DeviceTilt.fullTurn)
        // Turning back moves it at once.
        let back = DeviceTilt.step(angle, rate: (0, -2), dt: frame)
        #expect(back.y < angle.y)
    }

    @Test func noTimeNoChange() {
        let angle = DeviceTilt.step((0.1, -0.1), rate: (3, 3), dt: 0)
        #expect(angle.x == 0.1)
        #expect(angle.y == -0.1)
    }
}
