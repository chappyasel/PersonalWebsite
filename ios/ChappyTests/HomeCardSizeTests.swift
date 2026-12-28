import Testing
import UIKit
import WebKit
@testable import Chappy

/// The card rests at a share of the screen's height, and the room's camera is
/// framed from that same number, so both have to follow a new size.
@MainActor
struct HomeCardSizeTests {
    @Test func theCardFollowsANewSizeWithoutHearingFromTheRoom() {
        let room = WKWebView()
        let card = HomeCard(room: room, origin: { nil })
        let window = UIWindow(frame: CGRect(x: 0, y: 0, width: 402, height: 640))
        card.view.frame = window.bounds
        window.addSubview(card.view)
        card.showBeforeRoom()
        card.view.layoutIfNeeded()
        let short = card.view.card.frame.height

        card.view.frame.size.height = 874
        card.view.layoutIfNeeded()

        let inset = card.view.safeAreaInsets.bottom
        let expected = HomeCard.sitePeek(height: 874, bottomInset: inset)
        #expect(short < expected)
        #expect(card.view.card.frame.height == expected)
    }
}
