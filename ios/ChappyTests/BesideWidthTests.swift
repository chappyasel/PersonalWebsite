import CoreGraphics
import Testing
@testable import Chappy

struct BesideWidthTests {
    private let wide = BesideWidth.Row(window: CGSize(width: 951, height: 669), trailing: 84)
    private let tall = BesideWidth.Row(window: CGSize(width: 669, height: 951))

    @Test func onlyAnOpenDuoHasTheRoom() {
        #expect(BesideWidth.isOpen(CGSize(width: 951, height: 669)))
        #expect(BesideWidth.isOpen(CGSize(width: 669, height: 951)))
        #expect(!BesideWidth.isOpen(CGSize(width: 466, height: 678)))
        #expect(!BesideWidth.isOpen(CGSize(width: 440, height: 956)))
    }

    @Test func wideTheEdgeStartsOnTheFold() {
        #expect(BesideWidth.split(wide, chosen: nil).list == 476)
        let left = BesideWidth.Row(window: wide.window, leading: 84)
        #expect(BesideWidth.split(left, chosen: nil).list == 392)
    }

    @Test func tallThePageIsTheWiderSide() {
        #expect(BesideWidth.split(tall, chosen: nil).list == 268)
    }

    @Test func neitherSideGetsTooNarrow() {
        #expect(BesideWidth.split(wide, chosen: 100).list == 240)
        #expect(BesideWidth.split(wide, chosen: 900).list == 547)
        #expect(BesideWidth.split(tall, chosen: 900).list == 349)
    }

    @Test func aLiftsRowKeepsRoomForItsNumbers() {
        var row = tall
        row.leastList = 300
        #expect(BesideWidth.split(row, chosen: nil).list == 300)
    }

    @Test func foldedLikeABookNeitherSideCrossesTheFold() {
        var row = wide
        row.strip = 456...496
        #expect(BesideWidth.split(row, chosen: 300) == .init(list: 456, gap: 40))
    }
}
