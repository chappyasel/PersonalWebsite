import CoreGraphics
import Testing
import UIKit
@testable import Chappy

/// The cover's number climbs as the site's does (`numberClimb.test.ts`).
struct NumberClimbTests {
    @Test func eachGateStartsWhereTheLastOneEnds() {
        let order = ["starting", "assets", "firstFrame", "meadow"]
        for (gate, next) in zip(order, order.dropFirst()) {
            #expect(NumberClimb.shares[gate]?.to == NumberClimb.shares[next]?.from)
        }
        #expect(NumberClimb.target(stage: "opening", stageMs: 0, loaded: 0) == 1)
    }

    @Test func aShutGateNeverReachesItsEnd() {
        let target = NumberClimb.target(stage: "assets", stageMs: 20_000, loaded: 1)
        #expect(target < 0.66)
        #expect(target > 0.6)
    }

    @Test func theNumberNeverCountsDown() {
        var state = (value: 0.6, speed: 0.0)
        for _ in 0 ..< 60 {
            let next = NumberClimb.step(value: state.value, speed: state.speed, target: 0.3, frameMs: 16, stiffness: 7)
            #expect(next.value >= state.value)
            state = next
        }
    }

    @Test func readyLandsOnThreeWithinHalfASecond() {
        var state = (value: 0.7, speed: 0.0)
        for _ in 0 ..< 30 {
            state = NumberClimb.step(value: state.value, speed: state.speed, target: 1, frameMs: 1000 / 60, stiffness: 26)
        }
        #expect(NumberClimb.label(state.value) == "3.00")
        #expect(NumberClimb.label(0) == "2.00")
    }

    @Test func bladesStayInsideTheStrip() {
        let strip = CGRect(x: 0, y: 0, width: 200, height: 29)
        let box = NumberClimb.blades(in: strip).boundingBoxOfPath
        #expect(!box.isEmpty)
        #expect(strip.insetBy(dx: -4, dy: -1).contains(box))
    }

    /// Home can load before it's on screen, and the page reports each stage once.
    @MainActor @Test func aReportFromBeforeTheNumberShowsStands() {
        let number = CoverNumber(frame: CGRect(x: 0, y: 0, width: 402, height: 874))
        number.report(stage: "firstFrame", loaded: 1)
        number.start(picture: UIImage(), foot: CGPoint(x: 201, y: 540), dark: false)
        #expect(number.stage == "firstFrame")
        number.stop()
        #expect(number.stage == "starting")
    }
}
