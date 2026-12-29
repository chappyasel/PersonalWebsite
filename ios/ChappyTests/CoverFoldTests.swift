import Testing
import UIKit
import WebKit
@testable import Chappy

/// An iPhone Duo folded while a room loads: the cover takes the new screen's
/// picture, and where a page has none, the pill says the room is coming.
@MainActor
struct CoverFoldTests {
    private static let closed = CGSize(width: 466, height: 678)
    private static let open = CGSize(width: 951, height: 669)

    private func picture() -> UIImage {
        UIGraphicsImageRenderer(size: CGSize(width: 8, height: 8)).image { $0.fill(CGRect(x: 0, y: 0, width: 8, height: 8)) }
    }

    private func find<T: UIView>(_: T.Type, in view: UIView) -> T? {
        (view as? T) ?? view.subviews.lazy.compactMap { find(T.self, in: $0) }.first
    }

    private func fold(_ view: UIView, to size: CGSize) {
        view.frame = CGRect(origin: .zero, size: size)
        view.layoutIfNeeded()
    }

    @Test func aFoldToAScreenWithNoPictureTradesTheNumberForThePill() throws {
        let window = UIWindow(frame: CGRect(origin: .zero, size: Self.closed))
        let view = BrowserView(webView: WKWebView())
        window.addSubview(view)
        window.isHidden = false
        let saved = picture()
        view.showCover { screen, _ in screen.size == Self.closed ? saved : nil }
        fold(view, to: Self.closed)
        let number = try #require(find(CoverNumber.self, in: view))
        let pill = try #require(find(CoverLoadingPill.self, in: view))
        #expect(!number.isHidden)
        #expect(pill.isHidden)
        view.roomLoading(stage: "assets", loaded: 0.5)

        fold(view, to: Self.open)
        #expect(number.isHidden)
        #expect(!pill.isHidden)

        fold(view, to: Self.closed)
        #expect(!number.isHidden)
        #expect(pill.isHidden)
        // The page reports each stage once.
        #expect(number.stage == "assets")
    }

    @Test func aPictureBelongsToTheSideTheTabBarIsOn() {
        let right = RoomScreen(size: Self.open, safeArea: UIEdgeInsets(top: 0, left: 0, bottom: 34, right: 84))
        let left = RoomScreen(size: Self.open, safeArea: UIEdgeInsets(top: 0, left: 84, bottom: 34, right: 0))
        #expect(right != left)
        // The tab bar's height moves the number, not the picture.
        #expect(right == RoomScreen(size: Self.open, safeArea: UIEdgeInsets(top: 0, left: 0, bottom: 20, right: 84)))
        let phone = RoomScreen(size: CGSize(width: 402, height: 874), safeArea: UIEdgeInsets(top: 62, left: 0, bottom: 83, right: 0))
        #expect(phone.bar == .none)
    }
}
