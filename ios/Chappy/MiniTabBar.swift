import Observation
import SwiftUI
import UIKit
import UIKit.UIGestureRecognizerSubclass

/// Shrinks the tab bar to iOS's own two circles, Home and Search, while
/// Home's card is dismissed, and brings it back with the card (Owner,
/// 2026-12-27: "when it's collapsed the tab bar collapses into the mini view
/// like the new Peer tab bar does").
///
/// The other tabs shrink it as they scroll down (Owner, 2026-12-28: "kind of
/// nice to in general have it collapse like that"), which is iOS's own
/// `tabBarMinimizeBehavior`.
///
/// iOS shrinks the bar only as a finger scrolls the page, and the room never
/// scrolls. So an empty scroll view sits behind the room as Home's content
/// scroll view, and one short drag is played on it: its pan recognizer
/// begins, the offset moves down while `isTracking` is true, and the pan
/// ends. Under `.onScrollDown` that shrinks the bar, and changing to
/// `.onScrollUp` brings it back, both with the system's own animation.
/// Changing to `.never` also brings it back, but in one frame on iOS 27.
/// Everything here is public API. If a later iOS ignores the drag, the bar
/// stays full and the pill stays above it.
@MainActor
@Observable
final class MiniTabBar {
    static let shared = MiniTabBar()
    /// How long the blur under the bar takes to go or come back.
    static let fade: TimeInterval = 0.3

    /// What the tab view is told (`RootView`). SwiftUI writes its own value
    /// over one set on the tab bar controller, so it has to come from here.
    /// On Home it's `.onScrollDown` ahead of any dismissal, since UIKit takes
    /// a moment to act on a change.
    private(set) var behavior: TabBarMinimizeBehavior = MiniTabBar.staysFull ? .never : .onScrollDown

    /// The bar is down to its circles. The blur the full bar needs under it
    /// goes with it (Owner, 2026-12-29).
    private(set) var isShrunk = false

    /// The bar changed size.
    @ObservationIgnored var changed: (() -> Void)?

    /// A tap on the shrunk bar's Home button opened it. iOS does that itself
    /// and changes no selection, so nothing else says so.
    @ObservationIgnored var opened: (() -> Void)?

    @ObservationIgnored private let scroll = StandInScrollView()
    @ObservationIgnored private weak var tabs: UITabBarController?
    @ObservationIgnored private var asked = false
    @ObservationIgnored private var onHome = false
    /// The size last asked for.
    @ObservationIgnored private var wanted = false
    /// The bar reached the size last asked for.
    @ObservationIgnored private var arrived = false
    /// Counts the changes asked for, so a late step of an older one stops.
    @ObservationIgnored private var change = 0
    @ObservationIgnored private var followUntil = Date.distantPast
    @ObservationIgnored private var following = false

    /// Puts the stand-in behind the room.
    func install(in view: UIView) {
        scroll.frame = view.bounds
        scroll.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        view.insertSubview(scroll, at: 0)
    }

    /// What Home's card asks for. The room can move the card while another
    /// tab is on screen, and then the bar waits for Home.
    func set(mini: Bool) {
        asked = mini
        update()
    }

    /// Home came on screen or left. A bar shrunk with the card opens on the
    /// way out, so the next page starts with the full bar.
    func home(onScreen: Bool) {
        onHome = onScreen
        if onScreen {
            update(again: true)
        } else {
            change += 1
            allow(.never)
            let this = change
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.3) { [weak self] in
                guard let self, this == change else { return }
                allowScrolling()
            }
        }
    }

    /// A page came back to its top. iOS opens the bar there, but not always:
    /// one that stops just short of the top and is then pulled the rest of
    /// the way keeps it small, in a bare test app too (iOS 26.5 and 27.3).
    ///
    /// A swipe down during `.onScrollUp` can't shrink the bar, so a full bar
    /// is left alone and a shrunk one gets it only until it opens.
    func reachedTop() {
        // A link into another tab can skip Home, which finds the bar itself.
        if tabs == nil { tabs = TabCrossfade.tabs }
        guard !onHome, behavior == .onScrollDown, shrunkFrame != nil else { return }
        change += 1
        allow(.onScrollUp)
        allowScrolling(after: change, tries: 6)
    }

    /// Something that can move the bar happened: a scroll, a touch on the
    /// bar, or a page coming on screen. iOS reports no change of size, so
    /// this looks at the bar each frame until it has had time to move.
    func follow() {
        followUntil = Date().addingTimeInterval(0.6)
        guard !following else { return }
        following = true
        look()
    }

    private func look() {
        if tabs == nil { tabs = TabCrossfade.tabs }
        let shrunk = shrunkFrame != nil
        if isShrunk != shrunk { withAnimation(.easeOut(duration: Self.fade)) { isShrunk = shrunk } }
        guard Date() < followUntil else {
            following = false
            return
        }
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.016) { [weak self] in self?.look() }
    }

    private func allowScrolling(after this: Int, tries: Int) {
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.05) { [weak self] in
            guard let self, this == change else { return }
            if tries > 1, shrunkFrame != nil {
                allowScrolling(after: this, tries: tries - 1)
            } else {
                allowScrolling()
            }
        }
    }

    /// Off Home a scroll moves the bar.
    private func allowScrolling() { allow(Self.staysFull ? .never : .onScrollDown) }

    /// With VoiceOver or Switch Control on, the bar stays full. On iOS 27.3
    /// the accessibility tree has none of a shrunk bar's buttons, even when a
    /// finger shrank it.
    private static var staysFull: Bool {
        UIAccessibility.isVoiceOverRunning || UIAccessibility.isSwitchControlRunning
    }

    private func update(again: Bool = false) {
        let mini = asked && !Self.staysFull
        guard onHome, again || mini != wanted else { return }
        wanted = mini
        arrived = false
        change += 1
        play(change, tries: 10)
    }

    private init() {
        for name in [UIAccessibility.voiceOverStatusDidChangeNotification,
                     UIAccessibility.switchControlStatusDidChangeNotification] {
            NotificationCenter.default.addObserver(forName: name, object: nil, queue: .main) { _ in
                MainActor.assumeIsolated {
                    let bar = MiniTabBar.shared
                    if bar.onHome { bar.update() } else { bar.allowScrolling() }
                }
            }
        }
    }

    /// A finger lifted off the tab bar (`TabTouches`). The bar takes a moment
    /// to open for it, and `ifOpened` runs once it has.
    func touchEnded(ifOpened: @escaping () -> Void) {
        follow()
        guard onHome, wanted, arrived else { return }
        watch(change, tries: 30, ifOpened)
    }

    private func watch(_ this: Int, tries: Int, _ ifOpened: @escaping () -> Void) {
        // Search's button changes the bar too, on its way off Home.
        guard this == change, tries > 0, tabs?.selectedIndex == 0 else { return }
        guard isMini else {
            ifOpened()
            opened?()
            return
        }
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.016) { [weak self] in
            self?.watch(this, tries: tries - 1, ifOpened)
        }
    }

    /// The shrunk bar's center line in `view`, or nil while the bar is full.
    func centerY(in view: UIView) -> CGFloat? {
        guard onHome, let frame = shrunkFrame else { return nil }
        return view.convert(CGPoint(x: 0, y: frame.midY), from: tabs?.tabBar).y
    }

    /// The open tab's circle in the shrunk bar, which every item reports as
    /// its own frame. Nil while the bar is full.
    private var shrunkFrame: CGRect? {
        guard let bar = tabs?.tabBar, bar.window != nil, let items = bar.items, items.count > 1,
              let first = items[0].frame(in: bar), let second = items[1].frame(in: bar),
              first.width > 0, first == second else { return nil }
        return first
    }

    private var isMini: Bool { centerY(in: scroll) != nil }

    private func allow(_ next: TabBarMinimizeBehavior) {
        guard behavior != next else { return }
        behavior = next
        follow()
    }

    /// Moves the bar until it has the size asked for. A try can miss: Home
    /// may not be in the window yet, or the behavior has only just changed.
    private func play(_ this: Int, tries: Int) {
        guard this == change, !arrived else { return }
        let attached = attach()
        if attached, wanted == isMini {
            // Shrunk, it has to stay `.onScrollDown`: any other opens the bar.
            allow(.onScrollDown)
            arrived = true
            changed?()
            return
        }
        guard tries > 0 else { return }
        allow(wanted ? .onScrollDown : .onScrollUp)
        if attached, wanted {
            scroll.drag(while: { [weak self] in this == self?.change }) { [weak self] in
                self?.play(this, tries: 0)
            }
        }
        DispatchQueue.main.asyncAfter(deadline: .now() + (attached && wanted ? 0.25 : 0.05)) { [weak self] in
            self?.play(this, tries: tries - 1)
        }
    }

    /// Registers the stand-in on each controller between Home's page and the
    /// tab bar controller, whichever of them the bar asks.
    private func attach() -> Bool {
        guard scroll.window != nil else { return false }
        var responder: UIResponder? = scroll
        while let next = responder, !(next is UIViewController) { responder = next.next }
        var controller = responder as? UIViewController
        while let current = controller {
            if let found = current as? UITabBarController {
                tabs = found
                return true
            }
            if current.contentScrollView(for: .bottom) !== scroll {
                current.setContentScrollView(scroll, for: .bottom)
            }
            controller = current.parent
        }
        return false
    }
}

extension View {
    /// For a tab's scroll view: opens the shrunk tab bar back at the top, and
    /// fades the blur at the bottom out while the bar is shrunk.
    func followsTabBar() -> some View { modifier(TabBarFollower()) }
}

private struct TabBarFollower: ViewModifier {
    /// An iPhone Duo closed or open wide has the tab bar along one side.
    @State private var touchesSide = false
    @Environment(\.beside) private var beside

    func body(content: Content) -> some View {
        let barOnSide = touchesSide || beside.barOnSide
        content
            // With no bar at the bottom to blur into, the page stopped dead
            // at the glass. A short band there takes the same soft edge.
            .safeAreaBar(edge: .bottom, spacing: 0) {
                if barOnSide { SideBarFade().frame(height: SideBarFade.height) }
            }
            .onGeometryChange(for: Bool.self) {
                $0.safeAreaInsets.leading > 0 || $0.safeAreaInsets.trailing > 0
            } action: { touchesSide = $0 }
            // `look` animates this. Inside `.animation(_:body:)` iOS 27.3
            // drops the change when the page sets its edge style first.
            .scrollEdgeEffectHidden(MiniTabBar.shared.isShrunk && !barOnSide, for: .bottom)
            .onScrollGeometryChange(for: Bool.self) { $0.contentOffset.y <= 1 - $0.contentInsets.top } action: { _, top in
                if top { MiniTabBar.shared.reachedTop() }
            }
            .onScrollGeometryChange(for: CGFloat.self) { $0.contentOffset.y } action: { _, _ in
                MiniTabBar.shared.follow()
            }
            .onAppear { MiniTabBar.shared.follow() }
    }
}

/// The band at the foot of a page whose tab bar stands on the side.
struct SideBarFade: UIViewRepresentable {
    /// Over the home indicator's own room, for a native page.
    static let height: CGFloat = 12
    /// The whole band, for a web page (`TabBarEdge`).
    static let full: CGFloat = 40

    func makeUIView(context: Context) -> EdgeBand { EdgeBand() }
    func updateUIView(_ view: EdgeBand, context: Context) {}
}

/// An empty scroll view that only `MiniTabBar` moves.
private final class StandInScrollView: UIScrollView, UIScrollViewDelegate {
    private var playing = false
    private var wanted: (() -> Bool)?
    private var dragged: (() -> Void)?

    override var isTracking: Bool { playing || super.isTracking }
    override var isDragging: Bool { playing || super.isDragging }

    override init(frame: CGRect) {
        super.init(frame: frame)
        delegate = self
        isUserInteractionEnabled = false
        accessibilityElementsHidden = true
        contentInsetAdjustmentBehavior = .never
        showsVerticalScrollIndicator = false
        // Two of these on one screen would turn off the tap on the status bar.
        scrollsToTop = false
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { fatalError("init(coder:) is not used") }

    override func layoutSubviews() {
        super.layoutSubviews()
        let size = CGSize(width: bounds.width, height: bounds.height * 3)
        if contentSize != size { contentSize = size }
    }

    /// Plays one short drag down, then calls `dragged`. The drag ends where
    /// it began if `wanted` turns false first.
    func drag(while wanted: @escaping () -> Bool, _ dragged: @escaping () -> Void) {
        self.wanted = wanted
        self.dragged = dragged
        contentOffset = .zero
        panGestureRecognizer.state = .began
    }

    /// The bar takes a move only once the drag has begun for it as well,
    /// which is some time after the recognizer's state changes. Moves made
    /// before then are lost.
    func scrollViewWillBeginDragging(_ scrollView: UIScrollView) {
        DispatchQueue.main.async { [self] in
            if wanted?() == true {
                playing = true
                // iOS takes the first move as the drag's start.
                contentOffset.y = 200
                contentOffset.y = 400
                playing = false
            }
            panGestureRecognizer.state = .ended
            dragged?()
            wanted = nil
            dragged = nil
        }
    }
}
