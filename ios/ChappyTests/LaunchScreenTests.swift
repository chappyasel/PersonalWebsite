import Testing
import UIKit
@testable import Chappy

/// The launch screen shows the blurred picture the cover then sharpens, on
/// every screen. Nothing can run in a launch screen, so its constraints choose.
@MainActor
struct LaunchScreenTests {
    @Test(arguments: [
        CGSize(width: 320, height: 568), CGSize(width: 375, height: 667), CGSize(width: 402, height: 874),
        CGSize(width: 440, height: 956), CGSize(width: 466, height: 678), CGSize(width: 951, height: 669),
        CGSize(width: 669, height: 951),
    ])
    func theLaunchScreenShowsTheCoversPicture(size: CGSize) throws {
        let controller = try #require(UIStoryboard(name: "LaunchScreen", bundle: .main).instantiateInitialViewController())
        let view = try #require(controller.view)
        view.frame = CGRect(origin: .zero, size: size)
        view.layoutIfNeeded()
        let pictures = view.subviews.compactMap { $0 as? UIImageView }
        #expect(pictures.count == RoomShape.allCases.count)
        let seen = try #require(pictures.last { $0.frame.intersects(view.bounds) })
        // All of it: 5% over the screen, centred, as the cover starts.
        #expect(abs(seen.frame.midX - size.width / 2) < 1)
        #expect(abs(seen.frame.width - size.width * 1.05) < 1)
        let wanted = try #require(RoomShape.nearest(to: size).image("LaunchRoom", style: view.traitCollection.userInterfaceStyle))
        #expect(seen.image?.pngData() == wanted.pngData())
    }
}
