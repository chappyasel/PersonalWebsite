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

    /// The numbers `presentation.test.ts` holds the site to. The room's camera
    /// takes the panel's width off its left from the site's copy.
    @Test func onlyADuoOpenWideStandsTheCardBesideTheRoom() throws {
        let column = UIEdgeInsets(top: 0, left: 0, bottom: 34, right: 84)
        let panel = try #require(HomeCard.panel(in: CGSize(width: 951, height: 669), safeArea: column))
        #expect(panel.minX == 16)
        #expect(panel.minY == 16)
        #expect(abs(panel.width - 370.89) < 0.01)
        #expect(panel.maxY == 653)
        for size in [
            CGSize(width: 669, height: 951), CGSize(width: 466, height: 678), CGSize(width: 678, height: 466),
            CGSize(width: 402, height: 874), CGSize(width: 440, height: 956), CGSize(width: 956, height: 440),
        ] {
            #expect(HomeCard.panel(in: size, safeArea: .zero) == nil, "\(size)")
        }
        // The loading number stands in the middle of the room that's left.
        let foot = HomeCard.roomFoot(in: CGSize(width: 951, height: 669), safeArea: column)
        #expect(abs(foot.x - (panel.maxX + 867) / 2) < 0.01)
        // An ordinary iPhone's is where it was.
        let phone = UIEdgeInsets(top: 62, left: 0, bottom: 83, right: 0)
        let was = 874 - 83 - 8 - HomeCard.sitePeek(height: 874, bottomInset: 83)
        #expect(HomeCard.roomFoot(in: CGSize(width: 402, height: 874), safeArea: phone) == CGPoint(x: 201, y: was))
    }

    @Test func openingThePhoneStandsTheCardUpAndClosingPutsItBack() {
        let room = WKWebView()
        let card = HomeCard(room: room, origin: { nil })
        let window = UIWindow(frame: CGRect(x: 0, y: 0, width: 466, height: 678))
        card.view.frame = window.bounds
        window.addSubview(card.view)
        card.showBeforeRoom()
        card.view.layoutIfNeeded()
        let low = card.view.card.frame

        card.view.frame = CGRect(x: 0, y: 0, width: 951, height: 669)
        card.view.layoutIfNeeded()
        #expect(card.view.card.frame == HomeCard.panel(in: CGSize(width: 951, height: 669), safeArea: card.view.safeAreaInsets))
        #expect(card.view.isHeld)
        #expect(card.view.dim.alpha == 0)

        card.view.frame = CGRect(x: 0, y: 0, width: 466, height: 678)
        card.view.layoutIfNeeded()
        #expect(card.view.card.frame == low)
        #expect(!card.view.isHeld)
    }

    @Test func halfFoldedTheCardFillsThePartBelowTheFold() throws {
        let tall = CGSize(width: 669, height: 951)
        let bars = UIEdgeInsets(top: 82, left: 0, bottom: 83, right: 0)
        let strip = CGRect(x: 0, y: 456, width: 669, height: 40)
        let card = try #require(HomeCard.belowFold(strip, in: tall, safeArea: bars))
        #expect(card.minY == 496)
        #expect(abs(card.maxY - 860) < 0.01)
        #expect(card.minX == 20)
        #expect(card.width == 629)
        // A fold near the bottom leaves too little to read in.
        #expect(HomeCard.belowFold(strip.offsetBy(dx: 0, dy: 240), in: tall, safeArea: bars) == nil)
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
