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

    /// An iPhone Duo keeps 84 points for the tab bar on one side when it's
    /// closed or open wide. The card ran under it, close button and all.
    @Test func theCardStopsShortOfASideTabBar() {
        let right = HomeCard.span(in: 466, safeArea: UIEdgeInsets(top: 0, left: 0, bottom: 34, right: 84))
        #expect(right.minX == 20)
        #expect(right.minX + right.width == 374)
        // In a tent the bar can stand on the left.
        let left = HomeCard.span(in: 466, safeArea: UIEdgeInsets(top: 0, left: 84, bottom: 34, right: 0))
        #expect(left.minX == 92)
        #expect(left.minX + left.width == 446)
        // Open wide it keeps its widest and centres in what the bar leaves.
        let wide = HomeCard.span(in: 951, safeArea: UIEdgeInsets(top: 0, left: 0, bottom: 34, right: 84))
        #expect(wide.width == 700)
        #expect(wide.minX + 350 == wide.midX)
        #expect(wide.minX + wide.width < 867)
        // Other phones are as they were.
        let phone = HomeCard.span(in: 402, safeArea: UIEdgeInsets(top: 62, left: 0, bottom: 83, right: 0))
        #expect(phone.minX == 20)
        #expect(phone.width == 362)
    }

    /// One portrait picture filled every screen, so an open Duo showed its
    /// blown-up middle with the shelf's top cut off.
    @Test func everyScreenHasACoverOfItsOwnShape() throws {
        #expect(RoomShape.nearest(to: CGSize(width: 402, height: 874)) == .phone)
        #expect(RoomShape.nearest(to: CGSize(width: 440, height: 956)) == .phone)
        // An iPhone SE is nearer a closed Duo in points.
        #expect(RoomShape.nearest(to: CGSize(width: 375, height: 667)) == .phone)
        #expect(RoomShape.nearest(to: CGSize(width: 320, height: 568)) == .phone)
        #expect(RoomShape.nearest(to: CGSize(width: 466, height: 678)) == .duoClosed)
        #expect(RoomShape.nearest(to: CGSize(width: 951, height: 669)) == .duoOpen)
        #expect(RoomShape.nearest(to: CGSize(width: 669, height: 951)) == .duoTall)
        for shape in RoomShape.allCases {
            for style in [UIUserInterfaceStyle.light, .dark] {
                for name in ["RoomCover", "LaunchRoom"] {
                    let image = try #require(shape.image(name, style: style), "\(name)\(shape.rawValue)")
                    let ratio = image.size.width / image.size.height
                    #expect(abs(ratio - shape.size.width / shape.size.height) < 0.01, "\(name)\(shape.rawValue)")
                }
            }
        }
    }

    /// The card is never empty on a first launch, on a phone or either Duo display.
    @Test func aFreshInstallHasACardStillForEachWidth() throws {
        for style in [UIUserInterfaceStyle.light, .dark] {
            for (width, name) in [
                (440, "HomeCardAbout"), (466, "HomeCardAboutClosed"), (669, "HomeCardAboutWide"), (951, "HomeCardAboutWide"),
            ] {
                #expect(CardSnapshot.bundledName(screenWidth: CGFloat(width)) == name)
                #expect(UIImage(named: name, in: nil, compatibleWith: UITraitCollection(userInterfaceStyle: style)) != nil, "\(name)")
            }
        }
    }
}
