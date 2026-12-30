import SwiftUI
import UIKit
import WebKit

/// Home's section card, drawn natively in Liquid Glass over the room.
///
/// The room page used to draw this card itself, a sheet with CSS glass. In
/// this app the page leaves its sheet out (`data-native-card`, set by
/// `script`) and tells the app which unit to show on `chappyRoom`:
/// `{card: {unit, label, index, peek}}`, or `{card: null}` while golf, a
/// modal or Field Notes has the room. The card's contents are still the
/// site's: `/app/card` in a clear web view inside the glass, one unit shown
/// at a time (`window.chappyCardShow`), posting its height and tapped links
/// on `chappyCard`. A sideways swipe calls `window.chappyNativeCard.travel`,
/// and every move of the card's top edge calls `frame`, so the camera keeps
/// framing the room above the card as it did above the sheet.
///
/// On an iPhone Duo that is open wide the card stands beside the room instead,
/// and on one half folded on a table it fills the part below the fold. Both
/// are a `held` frame: the contents scroll inside and nothing drags it.
///
/// Three rests, as the sheet had: peek (the room's floor void, measured by
/// the page), expanded (the unit's height, up to the safe area), and
/// dismissed (off screen, leaving a pill between the shrunk tab bar's two
/// circles, `MiniTabBar`). The site's code for all of this
/// is `src/app/components/stacks/dom/nativeCard.ts` and `app/card`.
@MainActor
final class HomeCard: NSObject, WKScriptMessageHandler, WKNavigationDelegate, WKUIDelegate,
    UIGestureRecognizerDelegate {
    struct Unit: Equatable {
        let slug: String
        let label: String
        let index: Int
        var peek: CGFloat
    }

    enum Rest { case peek, expanded, dismissed }

    /// Pinned, the card keeps its resting height: no vertical drag, no
    /// expand, its contents scrolling inside (`pinned` in PlacardLayer, from
    /// #182). Off, because opening the card with a drag and the spring is the
    /// point of drawing it natively (Owner, 2026-12-08: "can we not ... open
    /// it ... that kind of defeats the whole purpose"). Tilt still never moves
    /// it; only a finger does.
    static let pinned = false

    /// Marks the room page before its scripts run, so it leaves its own sheet
    /// out. A site from before the native card ignores it and keeps its sheet.
    static let script = WKUserScript(
        source: #"document.documentElement.setAttribute("data-native-card", "panel");"#,
        injectionTime: .atDocumentStart,
        forMainFrameOnly: true,
        in: .page
    )

    static let handler = "chappyCard"

    let view = HomeCardView()
    private weak var room: WKWebView?
    private let content: WKWebView
    /// Where `/app/card` is served: the room's own origin.
    private let origin: () -> URL?

    private var unit: Unit?
    private var rest: Rest = .peek
    private var contentHeights: [String: CGFloat] = [:]
    private var loaded = false
    private var stale = false
    /// The card page has installed `chappyCardShow` and said so.
    private var pageReady = false
    /// The room's `sheetDismissed` as last heard or set, and a value the card
    /// set that the room hasn't echoed yet.
    private var roomKnowsDismissed = false
    private var toldRoomDismissed: Bool?
    private var retry: Task<Void, Never>?
    /// The tab bar, shrunk while the card is dismissed.
    private let bar = MiniTabBar.shared

    // MARK: Geometry

    /// The card's top edge above its resting bottom, in points. Negative while
    /// it slides off screen.
    private var top: CGFloat = 0 {
        didSet { if top != oldValue { movedAt = CACurrentMediaTime() } }
    }
    /// When the card's top last moved (`SiteBrowser.snapshotLater`).
    private(set) var movedAt: CFTimeInterval = 0
    private var velocity: CGFloat = 0
    private var target: CGFloat?
    private var link: CADisplayLink?
    private var lastFrame: CFTimeInterval = 0
    private var lastPublished: (CGFloat, CGFloat, CGFloat, CGFloat) = (-1, -1, -1, -1)
    /// The card is out of the way (no unit, or the room covers it).
    private var away = true

    /// The card stands still at its first height, which is how the next launch
    /// opens (`SiteBrowser.snapshotLater`).
    var atPeek: Bool {
        // Half folded, the room is framed above the fold, which no launch opens to.
        guard !away, target == nil, held == nil || panel != nil else { return false }
        return panel == nil ? rest == .peek : rest != .dismissed
    }

    private static let header: CGFloat = 56
    private static let corner: CGFloat = 30
    /// The site sheet's spring (`SHEET_SPRING` in PlacardLayer).
    private static let stiffness: CGFloat = 420
    private static let damping: CGFloat = 42
    private static let mass: CGFloat = 0.9
    /// Travel that commits to the next rest, and the flings that commit
    /// anyway or skip one (`DRAG_STEP_PX`, `FLING`, `FLING_SKIP`).
    private static let step: CGFloat = 72
    private static let fling: CGFloat = 600
    private static let skip: CGFloat = 2600

    init(room: WKWebView, origin: @escaping () -> URL?) {
        self.room = room
        self.origin = origin
        let config = WKWebViewConfiguration()
        config.applicationNameForUserAgent = "ChappyApp/1"
        config.allowsInlineMediaPlayback = true
        content = WKWebView(frame: .zero, configuration: config)
        super.init()
        config.userContentController.add(self, name: Self.handler)
        config.userContentController.addUserScript(NativeLook.script)
        config.userContentController.addUserScript(SiteHaptics.script)
        config.userContentController.addUserScript(HomeCardView.bleedScript)
        if let font = SiteFont.script { config.userContentController.addUserScript(font) }
        config.userContentController.addUserScript(AnalyticsSetting.script)
        config.userContentController.add(self, contentWorld: .defaultClient, name: SiteHaptics.handler)
        content.navigationDelegate = self
        content.uiDelegate = self
        content.isOpaque = false
        content.backgroundColor = .clear
        content.scrollView.backgroundColor = .clear
        content.scrollView.contentInsetAdjustmentBehavior = .never
        // The contents sit below the title and blur out at both ends through
        // the system's soft scroll edge, the progressive blur bars use.
        // As the site's card does, the contents start 24pt up inside the
        // header and the page pads them back down (`MOBILE_CARD_BLEED_PX`,
        // `AppCard`), so the fade begins in the header and the text below
        // stays clear. Padding in the page, not a scroll inset: WebKit puts
        // the offset back to 0 when the card grows, ignoring an inset.
        content.scrollView.verticalScrollIndicatorInsets.top = HomeCardView.bleed
        content.scrollView.topEdgeEffect.style = .soft
        content.scrollView.topEdgeEffect.isHidden = true
        content.scrollView.bottomEdgeEffect.style = .soft
        content.scrollView.isScrollEnabled = false
        content.allowsLinkPreview = false
        content.isInspectable = true
        SiteAppearance.track(content)
        view.build(content: content)
        bar.install(in: view)
        bar.changed = { [weak self] in self?.placePill() }
        bar.opened = { [weak self] in self?.openedFromBar() }
        placeholder.frame = content.bounds
        placeholder.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        content.addSubview(placeholder)
        if !Self.pinned { view.titleButton.addTarget(self, action: #selector(toggle), for: .touchUpInside) }
        view.closeButton.addTarget(self, action: #selector(dismiss), for: .touchUpInside)
        view.pill.addTarget(self, action: #selector(restore), for: .touchUpInside)
        view.dim.addGestureRecognizer(UITapGestureRecognizer(target: self, action: #selector(collapse)))
        let pan = UIPanGestureRecognizer(target: self, action: #selector(pan(_:)))
        pan.delegate = self
        view.card.addGestureRecognizer(pan)
        content.scrollView.panGestureRecognizer.require(toFail: pan)
        self.pan = pan
        view.onLayout = { [weak self] in self?.relayout() }
        offsetObservation = content.scrollView.observe(\.contentOffset) { [weak self] scroll, _ in
            let y = scroll.contentOffset.y
            MainActor.assumeIsolated { self?.view.fadeContent() }
            MainActor.assumeIsolated {
                if y > 8 { self?.scrolledSinceExpand = true }
            }
        }
        // The page can grow after layout (an image loading), which deepens
        // the bottom fade without a scroll.
        sizeObservation = content.scrollView.observe(\.contentSize) { [weak self] _, _ in
            MainActor.assumeIsolated { self?.view.fadeContent() }
        }
    }

    private var pan: UIPanGestureRecognizer?
    private var offsetObservation: NSKeyValueObservation?
    private var sizeObservation: NSKeyValueObservation?
    /// The reader scrolled this expanded card. A pull down from its top then
    /// collapses only on a deliberate flick, as the site's sheet does
    /// (`mobileSheetSpentPullCommits`), not on a slow pull that overshot.
    private var scrolledSinceExpand = false

    // MARK: Room

    /// The card is up before the room has reported (`showBeforeRoom`).
    private var beforeRoom = false
    private var wantsBeforeRoom = false

    /// On launch, shows About's card at the site's peek height while the room
    /// loads under its cover, instead of waiting for the room to report its
    /// unit. The room's first report then takes over, and hears where the
    /// card is. Before the card has a size it waits for the first layout.
    func showBeforeRoom() {
        guard unit == nil else { return }
        wantsBeforeRoom = true
        beforeRoom = true
        showBeforeRoomIfSized()
    }

    private func showBeforeRoomIfSized() {
        guard wantsBeforeRoom, unit == nil, bounds.height > 0, view.window != nil else { return }
        wantsBeforeRoom = false
        apply([
            "unit": "about", "label": "About", "index": 0,
            "peek": Self.sitePeek(height: bounds.height, bottomInset: view.safeAreaInsets.bottom),
        ])
    }

    /// The site's `mobileSheetPeekHeight` for a portrait phone: 30% of the
    /// room's height above the card's resting gap, from 168 to 280 points.
    static func sitePeek(height: CGFloat, bottomInset: CGFloat) -> CGFloat {
        min(280, max(168, roomHeight(height: height, bottomInset: bottomInset) * 0.3)).rounded()
    }

    /// The card's left and right edges: 20 points in from the screen, and as
    /// far from a tab bar that stands on one side, as on an iPhone Duo that is
    /// closed or open wide. iOS keeps 84 points for that bar, of which the
    /// last 12 are clear.
    static func span(in width: CGFloat, safeArea: UIEdgeInsets) -> (minX: CGFloat, width: CGFloat, midX: CGFloat) {
        let left = safeArea.left > 0 ? safeArea.left + 8 : 20
        let right = width - (safeArea.right > 0 ? safeArea.right + 8 : 20)
        let card = min(max(0, right - left), 700)
        let midX = (left + right) / 2
        return (midX - card / 2, card, midX)
    }

    /// The panel's gap to the screen's edges (`CARD_BESIDE_GAP_PX`).
    private static let panelGap: CGFloat = 16

    /// The card's frame beside the room, or nil where it goes under it. The
    /// room page makes the same choice for its camera from the same numbers
    /// (`cardBesideRoom` and `cardBesideWidthPx` in `mobile/presentation.ts`,
    /// `roomBootShell.css`), so change them together. Of the iPhones only a
    /// Duo that is open wide is this shape.
    static func panel(in size: CGSize, safeArea: UIEdgeInsets) -> CGRect? {
        guard size.width >= 800, size.width < 1200, size.height >= 500, size.width > size.height else { return nil }
        let top = safeArea.top + panelGap
        return CGRect(
            x: safeArea.left + panelGap, y: top,
            width: min(400, max(320, size.width * 0.39)), height: size.height - panelGap - top
        )
    }

    /// The card's frame below the fold of an iPhone Duo half folded on a
    /// table, where `strip` is what the fold takes across the screen.
    static func belowFold(_ strip: CGRect, in size: CGSize, safeArea: UIEdgeInsets) -> CGRect? {
        let span = Self.span(in: size.width, safeArea: safeArea)
        let height = size.height - safeArea.bottom - 8 - strip.maxY
        // Too short to hold the title and a few lines.
        guard height >= 168 else { return nil }
        return CGRect(x: span.minX, y: strip.maxY, width: span.width, height: height)
    }

    /// The bottom middle of the part of the room no card covers, where the
    /// loading number and pill stand on a launch.
    static func roomFoot(in size: CGSize, safeArea: UIEdgeInsets) -> CGPoint {
        let bottom = size.height - safeArea.bottom - 8
        if let panel = Self.panel(in: size, safeArea: safeArea) {
            return CGPoint(x: (panel.maxX + size.width - safeArea.right) / 2, y: bottom)
        }
        return CGPoint(
            x: Self.span(in: size.width, safeArea: safeArea).midX,
            y: bottom - sitePeek(height: size.height, bottomInset: safeArea.bottom)
        )
    }

    /// The room's height leaves out `--app-bottom-inset` (the tab bar's inset
    /// plus 8, `SiteBrowser.applyBottomInset`).
    static func roomHeight(height: CGFloat, bottomInset: CGFloat) -> CGFloat {
        height - (bottomInset + 8).rounded()
    }

    /// What the room page posted on `chappyRoom`.
    func roomSaid(_ card: Any?) {
        let early = beforeRoom
        endBeforeRoom()
        guard early else { return apply(card) }
        // Nothing the card told the room before its page ran arrived, so the
        // card's own state stands and the room hears it now: a dismissal,
        // then the card's frame.
        let dismissedEarly = rest == .dismissed
        toldRoomDismissed = nil
        guard var body = card as? [String: Any] else { return apply(card) }
        body["dismissed"] = dismissedEarly
        apply(body)
        if dismissedEarly {
            // Pending until the room reports it back, as `settle` does, so a
            // report sent before the room heard it can't reopen the card.
            roomKnowsDismissed = true
            toldRoomDismissed = true
            room?.evaluateJavaScript("window.chappyNativeCard?.setDismissed(true); null") { _, _ in }
        }
        publish(force: true)
        if let script = pendingRoomScript {
            pendingRoomScript = nil
            room?.evaluateJavaScript(script) { _, _ in }
        }
    }

    private var launchCommitSeen = false
    private var beforeRoomExpiry: Task<Void, Never>?

    private func endBeforeRoom() {
        beforeRoom = false
        wantsBeforeRoom = false
        beforeRoomExpiry?.cancel()
        beforeRoomExpiry = nil
    }

    /// Home's cover lifted (the room live, a fallback, or the cover's time
    /// limit). A launch card the room still hasn't claimed goes away shortly
    /// after, so it never sits over a page that has no card.
    func coverLifted() {
        guard beforeRoom, beforeRoomExpiry == nil else { return }
        beforeRoomExpiry = Task { [weak self] in
            try? await Task.sleep(for: .seconds(1.5))
            guard let self, !Task.isCancelled, self.beforeRoom else { return }
            self.endBeforeRoom()
            self.pendingRoomScript = nil
            self.unit = nil
            self.setAway(true)
        }
    }

    private func apply(_ card: Any?) {
        guard let body = card as? [String: Any],
              let slug = body["unit"] as? String,
              let label = body["label"] as? String,
              let index = (body["index"] as? NSNumber)?.intValue,
              let measured = (body["peek"] as? NSNumber).map({ CGFloat(truncating: $0) }) else {
            setAway(true)
            return
        }
        // The page first measures itself before it has the full screen, which
        // dipped the card for half a second while the room loaded, so the
        // app's own reading of the same rule stands once it has a size.
        let peek = bounds.height > 0
            ? Self.sitePeek(height: bounds.height, bottomInset: view.safeAreaInsets.bottom) : measured
        let next = Unit(slug: slug, label: label, index: index, peek: peek)
        let roomDismissed = (body["dismissed"] as? Bool) ?? false
        let previous = unit
        #if DEBUG
        if previous == nil, let launch = Self.launchRest { rest = launch }
        #endif
        unit = next
        view.setTitle(label, icon: Self.icon(for: slug))
        if !loaded || stale {
            load(next.slug)
        } else if previous?.slug != slug {
            show(slug)
        }
        setAway(false)
        // The room's home button and keyboard share the dismissed state.
        // A message the room sent before it heard the card's own change
        // still carries the old value; wait for the room to catch up.
        if let told = toldRoomDismissed, roomDismissed != told {
            if previous?.peek != peek || previous?.slug != slug { settle(to: rest) }
            return
        }
        toldRoomDismissed = nil
        roomKnowsDismissed = roomDismissed
        if previous != nil, roomDismissed != (rest == .dismissed) {
            if roomDismissed { settle(to: .dismissed) } else { restore() }
        } else if previous?.peek != peek || previous?.slug != slug {
            settle(to: rest)
        }
    }

    /// The room page is loading again: it reports a new unit once it runs,
    /// and the card's contents reload with it, so they stay as fresh as the room.
    func roomNavigated() {
        // The launch's first page: the card already shows for it. A later
        // page before the room ever reported ends the launch card.
        if beforeRoom, !launchCommitSeen {
            launchCommitSeen = true
            return
        }
        endBeforeRoom()
        pendingRoomScript = nil
        stale = true
        roomKnowsDismissed = false
        toldRoomDismissed = nil
        setAway(true)
        publish(force: true)
    }

    private func setAway(_ next: Bool) {
        guard away != next else { return }
        away = next
        view.isAway = next
        if next {
            stopSpring()
        } else {
            top = rest == .dismissed ? offScreen : restingTop(for: rest)
            velocity = 0
        }
        view.setNeedsLayout()
        UIView.animate(withDuration: 0.25, delay: 0, options: [.beginFromCurrentState, .allowUserInteraction]) {
            self.view.card.alpha = next || self.rest == .dismissed ? 0 : 1
            self.view.dim.alpha = next ? 0 : self.dimAlpha
        }
        if !next, rest == .dismissed { fadePillIn() } else { fadePillOut() }
        tellBar()
        publish(force: true)
    }

    // MARK: Contents

    /// A still of the unit's cards from the last time they showed (or the
    /// one the app ships with for About), over the page until it's ready,
    /// so the card is never empty while `/app/card` loads (Owner,
    /// 2026-12-13: "Can't it load instantly with more info than that?").
    private let placeholder = CardPlaceholder()
    /// Stills saved this launch, by cache key, so each is saved once.
    private var savedThisLaunch: Set<String> = []

    /// Shows a unit on the card page, answering true only when the page has
    /// a `chappyCardShow` to draw it with, so the still waits for a page
    /// that can.
    private static func showScript(_ slug: String) -> String {
        "typeof window.chappyCardShow === 'function' ? (window.chappyCardShow(\(jsString(slug))), true) : false"
    }

    /// Stills are kept by the screen's width. A panel's goes by its own, which
    /// is near an ordinary iPhone's card, so a fresh install shows that one.
    private var stillWidth: CGFloat { panel?.width ?? bounds.width }

    private func showPlaceholder(_ slug: String) {
        placeholder.layer.removeAllAnimations()
        placeholder.alpha = 1
        placeholder.image = CardSnapshot.image(
            slug: slug, screenWidth: stillWidth, style: content.traitCollection.userInterfaceStyle
        )
        // The page stays hidden under its still until they swap, so the two
        // translucent panels never stack.
        content.scrollView.alpha = placeholder.image == nil ? 1 : 0
    }

    private func dropPlaceholder() {
        placeholder.image = nil
        content.scrollView.alpha = 1
    }

    /// The page has drawn its unit: the still fades out, and a fresh one is
    /// saved once the page has settled.
    private func pageShowing(_ slug: String) {
        // The still and the page draw the same cards, so they swap in one
        // step once the hidden page has had a frame to paint: a fade stacks
        // two translucent panels, which flashed brighter (seen 2026-12-13).
        if placeholder.image != nil {
            Task { [weak self] in
                try? await Task.sleep(for: .seconds(0.2))
                guard let self, self.pageReady, self.unit?.slug == slug else { return }
                self.dropPlaceholder()
            }
        }
        let style = content.traitCollection.userInterfaceStyle
        let width = stillWidth
        let key = CardSnapshot.key(slug: slug, screenWidth: width, style: style)
        guard !savedThisLaunch.contains(key) else { return }
        Task { [weak self] in
            try? await Task.sleep(for: .seconds(1.5))
            guard let self, self.pageReady, self.unit?.slug == slug, self.atPeek,
                  self.placeholder.image == nil,
                  self.content.scrollView.contentOffset.y <= 1 else { return }
            // Folded or switched to the other theme meanwhile, it is another still.
            guard self.content.traitCollection.userInterfaceStyle == style, self.stillWidth == width else { return }
            CardSnapshot.capture(self.content, slug: slug, screenWidth: width, style: style) { saved in
                if saved { self.savedThisLaunch.insert(key) }
            }
        }
    }

    private func load(_ slug: String) {
        showPlaceholder(slug)
        guard let root = origin(), var parts = URLComponents(url: root, resolvingAgainstBaseURL: false) else { return }
        parts.path = "/app/card"
        parts.fragment = nil
        guard let url = parts.url else { return }
        loaded = true
        stale = false
        pageReady = false
        retry?.cancel()
        content.load(URLRequest(url: url))
    }

    /// The next unit's cards, cross-faded in at the top.
    private func show(_ slug: String) {
        // Before the page is ready, its `ready` message shows the unit; the
        // still under the new title is that unit's own.
        guard pageReady else { return showPlaceholder(slug) }
        let page = content
        UIView.animate(withDuration: 0.1, delay: 0, options: [.beginFromCurrentState]) {
            page.alpha = 0
        } completion: { _ in
            page.evaluateJavaScript(Self.showScript(slug)) { [weak self] shown, _ in
                if shown as? Bool == true { self?.pageShowing(slug) }
            }
            page.scrollView.setContentOffset(.zero, animated: false)
            UIView.animate(withDuration: 0.22, delay: 0.04, options: [.beginFromCurrentState]) {
                page.alpha = 1
            }
        }
    }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        if message.name == SiteHaptics.handler {
            SiteHaptics.play()
            return
        }
        // Only the card page itself: a talk's embedded player is a frame of
        // its own and gets no say over the app.
        guard message.frameInfo.isMainFrame,
              message.frameInfo.securityOrigin.host == content.url?.host,
              let body = message.body as? [String: Any] else { return }
        if body["ready"] != nil {
            pageReady = true
            retry?.cancel()
            #if DEBUG
            runDemoIfAsked()
            #endif
            if let slug = unit?.slug {
                content.evaluateJavaScript(Self.showScript(slug)) { [weak self] shown, _ in
                    if shown as? Bool == true { self?.pageShowing(slug) }
                }
            }
            return
        }
        if let hash = body["section"] as? String {
            if rest == .expanded { settle(to: .peek) }
            tellRoom("window.chappyNativeCard?.goTo(\(Self.jsString(hash))); null")
            return
        }
        if body["action"] as? String == "vision-ride" {
            tellRoom("window.chappyNativeCard?.visionRide(); null")
            return
        }
        if let href = body["open"] as? String, let url = URL(string: href, relativeTo: content.url)?.absoluteURL {
            SiteBrowser.openFromCard(url)
            return
        }
        guard let slug = body["unit"] as? String,
              let height = (body["height"] as? NSNumber).map({ CGFloat(truncating: $0) }) else { return }
        contentHeights[slug] = height
        // A spring already under way retargets to the measured height.
        if slug == unit?.slug, rest == .expanded, !dragging { settle(to: .expanded) }
    }

    // MARK: Rests

    private var bounds: CGRect { view.bounds }
    private var panel: CGRect? { Self.panel(in: bounds.size, safeArea: view.safeAreaInsets) }
    /// The frame the card keeps where it isn't dragged: beside the room, or
    /// below the fold. Nil on every other screen.
    private var held: CGRect? {
        panel ?? view.foldStrip.flatMap { Self.belowFold($0, in: bounds.size, safeArea: view.safeAreaInsets) }
    }
    private var lastHeld: CGRect?
    /// Only a sideways swipe moves the card, and its contents always scroll.
    private var still: Bool { Self.pinned || held != nil }

    /// The card's resting bottom: above the tab bar, with the site's 8pt gap.
    private var restingBottom: CGFloat { held?.maxY ?? bounds.height - view.safeAreaInsets.bottom - 8 }
    private var tallest: CGFloat { restingBottom - view.safeAreaInsets.top - 20 }
    private var peekHeight: CGFloat { held?.height ?? min(unit?.peek ?? 0, tallest) }
    private var expandedHeight: CGFloat {
        if let held { return held.height }
        // The page's height includes the bleed's padding, which sits up
        // inside the header.
        let natural = Self.header - HomeCardView.bleed + (unit.flatMap { contentHeights[$0.slug] } ?? 0)
        let height = min(tallest, max(peekHeight, natural))
        // Within a thumb of the top, go all the way (`SHEET_MAX_SNAP_PX`).
        return height >= tallest - 44 ? tallest : height
    }
    /// Past the bottom of the screen, behind the tab bar and gone.
    private var offScreen: CGFloat { restingBottom - bounds.height - 12 }

    private func restingTop(for rest: Rest) -> CGFloat {
        switch rest {
        case .peek: peekHeight
        case .expanded: expandedHeight
        case .dismissed: offScreen
        }
    }

    /// 0 at peek, 1 at expanded.
    private var expansion: CGFloat {
        guard held == nil else { return 0 }
        let span = expandedHeight - peekHeight
        guard span > 1 else { return rest == .expanded ? 1 : 0 }
        return min(1, max(0, (top - peekHeight) / span))
    }

    private var dimAlpha: CGFloat {
        guard !away else { return 0 }
        let strength: CGFloat = view.traitCollection.userInterfaceStyle == .dark ? 0.1 : 0.3
        return strength * expansion
    }

    private func settle(to next: Rest) {
        let was = rest
        rest = next
        if (next == .dismissed) != roomKnowsDismissed {
            roomKnowsDismissed = next == .dismissed
            toldRoomDismissed = roomKnowsDismissed
            room?.evaluateJavaScript(
                "window.chappyNativeCard?.setDismissed(\(next == .dismissed)); null"
            ) { _, _ in }
        }
        matchScrolling()
        if next != .expanded || was != .expanded { scrolledSinceExpand = false }
        if still ? next == .dismissed : next != .expanded {
            content.scrollView.setContentOffset(.zero, animated: was == .expanded)
        }
        if next == .dismissed {
            if !away { fadePillIn() }
        } else if was == .dismissed {
            fadePillOut()
            UIView.animate(withDuration: 0.22, delay: 0, options: [.beginFromCurrentState, .allowUserInteraction]) {
                if !self.away { self.view.card.alpha = 1 }
            }
        }
        describeTitle()
        animate(to: restingTop(for: next))
        tellBar()
    }

    /// A card that keeps its height scrolls its contents at that height.
    private func matchScrolling() {
        content.scrollView.isScrollEnabled = still ? rest != .dismissed : rest == .expanded
    }

    private func describeTitle() {
        view.titleButton.accessibilityLabel = still
            ? unit?.label ?? "Section"
            : "\(rest == .expanded ? "Collapse" : "Expand") \(unit?.label ?? "section") section panel"
        view.titleButton.accessibilityTraits = held == nil ? .button : .header
    }

    /// The phone folded or turned, so the card is held where it wasn't, or the
    /// other way round. Its rest stays: a card that was low or open goes back
    /// to that, and a dismissed one stays dismissed.
    private func heldChanged() {
        if dragging, let pan {
            // Ends the drag, whose course was for the other shape.
            pan.isEnabled = false
            pan.isEnabled = true
        }
        // A spring under way was for the other shape too.
        if let target { top = target }
        stopSpring()
        view.isHeld = held != nil
        matchScrolling()
        describeTitle()
        if !still, rest != .expanded { content.scrollView.setContentOffset(.zero, animated: false) }
    }

    /// Late enough that the bar has shrunk and the pill is on its row.
    private func fadePillIn() {
        UIView.animate(withDuration: 0.22, delay: 0.12, options: [.beginFromCurrentState, .allowUserInteraction]) {
            self.view.pill.alpha = 1
        }
    }

    /// Gone before the opening bar reaches it.
    private func fadePillOut() {
        UIView.animate(withDuration: 0.08, delay: 0, options: [.beginFromCurrentState, .allowUserInteraction, .curveEaseOut]) {
            self.view.pill.alpha = 0
        }
    }

    /// The bar shrinks only while the pill is there to bring it back, so it's
    /// full under a photo or anything else the card steps aside for.
    private func tellBar() { bar.set(mini: rest == .dismissed && !away) }

    /// A tap on the shrunk bar's Home button opened it, and the card comes
    /// back with the bar, so the two never disagree.
    private func openedFromBar() {
        if rest == .dismissed { restore() }
    }

    @objc private func toggle() {
        guard held == nil else { return }
        settle(to: rest == .expanded ? .peek : .expanded)
    }
    @objc private func collapse() { if rest == .expanded { settle(to: .peek) } }
    @objc private func dismiss() { settle(to: .dismissed) }
    @objc private func restore() {
        view.card.alpha = 1
        settle(to: .peek)
    }

    // MARK: Spring

    private func animate(to value: CGFloat) {
        guard !away, bounds.height > 0 else {
            top = value
            view.setNeedsLayout()
            return
        }
        target = value
        if UIAccessibility.isReduceMotionEnabled {
            top = value
            stopSpring()
            layout()
            return
        }
        guard link == nil else { return }
        lastFrame = CACurrentMediaTime()
        let link = CADisplayLink(target: self, selector: #selector(tick(_:)))
        link.preferredFrameRateRange = CAFrameRateRange(minimum: 60, maximum: 120, preferred: 120)
        link.add(to: .main, forMode: .common)
        self.link = link
    }

    @objc private func tick(_ link: CADisplayLink) {
        guard let target else { return stopSpring() }
        let now = link.timestamp
        var dt = min(1.0 / 30, now - lastFrame)
        lastFrame = now
        // Two half steps keep the stiff spring stable at 60Hz.
        dt /= 2
        for _ in 0..<2 {
            let force = -Self.stiffness * (top - target) - Self.damping * velocity
            velocity += force / Self.mass * dt
            top += velocity * dt
        }
        if abs(top - target) < 0.5, abs(velocity) < 5 {
            top = target
            stopSpring()
        }
        layout()
    }

    private func stopSpring() {
        link?.invalidate()
        link = nil
        target = nil
        velocity = 0
        if rest == .dismissed, !away { view.card.alpha = 0 }
    }

    // MARK: Drag

    private var dragging = false
    private var horizontal = false
    private var startTop: CGFloat = 0

    func gestureRecognizerShouldBegin(_ recognizer: UIGestureRecognizer) -> Bool {
        guard let pan = recognizer as? UIPanGestureRecognizer, !away else { return false }
        let v = pan.velocity(in: view)
        // The card holds still above the tab bar (Owner, 2026-12-08, PR #182):
        // only a sideways swipe moves it, to travel the room; a vertical drag
        // scrolls its contents.
        if still { return abs(v.x) > abs(v.y) * 1.5 }
        if abs(v.x) > abs(v.y) * 1.5 { return true }
        // Expanded, the contents scroll; a pull down from their top moves the card.
        guard rest == .expanded else { return true }
        // Where the finger came down: a flick is past the header by now.
        let inContent = pan.location(in: view.card).y - pan.translation(in: view.card).y > Self.header
        if !inContent { return true }
        let scroll = content.scrollView
        let atTop = scroll.contentOffset.y <= 0.5
        let scrolls = scroll.contentSize.height > scroll.bounds.height + 1
        guard !scrolls || atTop, v.y > 0 else { return !scrolls }
        return !scrolledSinceExpand || v.y > Self.fling * 1.5
    }

    @objc private func pan(_ pan: UIPanGestureRecognizer) {
        let t = pan.translation(in: view)
        let v = pan.velocity(in: view)
        switch pan.state {
        case .began:
            stopSpring()
            dragging = true
            horizontal = abs(v.x) > abs(v.y) * 1.5
            startTop = top
            view.grabberActive = !horizontal
        case .changed:
            if horizontal {
                view.cardShift = t.x * 0.25
            } else {
                var next = startTop - t.y
                let high = expandedHeight
                if next > high { next = high + (next - high) * 0.25 }
                top = next
            }
            layout()
        case .ended, .cancelled, .failed:
            dragging = false
            view.grabberActive = false
            if horizontal {
                let committed = pan.state == .ended && (abs(t.x) > 60 || abs(v.x) > 500)
                let travelled = committed && travel(t.x < 0 ? 1 : -1)
                UIView.animate(withDuration: 0.3, delay: 0, usingSpringWithDamping: 0.85, initialSpringVelocity: 0) {
                    self.view.cardShift = 0
                    self.view.layoutIfNeeded()
                }
                if !travelled { settle(to: rest) }
                return
            }
            velocity = -v.y
            settle(to: restAfterDrag(distance: -t.y, velocity: -v.y))
        default:
            break
        }
    }

    /// Where a vertical drag lands, by the sheet's rules: a fling or 72pt of
    /// travel moves one rest; a hard, long throw down from expanded skips
    /// peek. `distance` and `velocity` are positive upward.
    private func restAfterDrag(distance: CGFloat, velocity: CGFloat) -> Rest {
        let up = velocity < -Self.fling ? false : velocity > Self.fling ? true : nil
        let moved = up ?? (distance > Self.step ? true : distance < -Self.step ? false : nil)
        guard let moved else { return rest }
        if moved {
            return rest == .dismissed ? .peek : .expanded
        }
        if rest == .expanded, velocity < -Self.skip, distance < -120 { return .dismissed }
        return rest == .expanded ? .peek : .dismissed
    }

    /// Sends the room a control from the card. Before the room's page has
    /// reported (the launch card), its bridge isn't there yet, so the last
    /// control waits and goes once it reports.
    private func tellRoom(_ script: String) {
        guard !beforeRoom else {
            pendingRoomScript = script
            return
        }
        room?.evaluateJavaScript(script) { _, _ in }
    }

    private var pendingRoomScript: String?

    private func travel(_ direction: Int) -> Bool {
        guard let room else { return false }
        // The launch card stays on About until the room can move.
        guard !beforeRoom else { return false }
        room.evaluateJavaScript("window.chappyNativeCard?.travel(\(direction)) ?? false") { _, _ in }
        // The room answers with its next unit; the card follows that.
        return true
    }

    // MARK: Layout

    /// The view's size or safe area changed. A card at rest moves to where
    /// that rest now is, one in a spring heads there, and one in a drag keeps
    /// its own course.
    private func relayout() {
        showBeforeRoomIfSized()
        if bounds.height > 0 {
            unit?.peek = Self.sitePeek(height: bounds.height, bottomInset: view.safeAreaInsets.bottom)
        }
        if held != lastHeld {
            let switched = (held == nil) != (lastHeld == nil)
            lastHeld = held
            if switched { heldChanged() }
        }
        if !dragging, !away {
            if link == nil { top = restingTop(for: rest) } else { target = restingTop(for: rest) }
        }
        layout()
    }

    private func layout() {
        guard bounds.width > 0 else { return }
        let span = Self.span(in: bounds.width, safeArea: view.safeAreaInsets)
        let height = max(top, peekHeight)
        view.card.frame = CGRect(
            x: (held?.minX ?? span.minX) + view.cardShift,
            y: restingBottom - top,
            width: held?.width ?? span.width,
            height: height
        )
        view.layoutCard(header: Self.header, corner: Self.corner)
        placePill()
        if !away { view.dim.alpha = dimAlpha }
        view.dim.isUserInteractionEnabled = rest == .expanded && !away && held == nil
        publish()
    }

    /// On the shrunk bar's row, between its circles. Above the bar while it's full.
    private var pillCenter: CGPoint {
        CGPoint(x: Self.span(in: bounds.width, safeArea: view.safeAreaInsets).midX, y: bar.centerY(in: view) ?? restingBottom - view.pill.bounds.height / 2)
    }

    private func placePill() {
        // On its way out the pill fades where it is, under the opening bar.
        guard rest == .dismissed, !away, view.pill.center != pillCenter else { return }
        view.pill.center = pillCenter
    }

    /// Tells the room where the card's top edge is, so its camera frames the
    /// room above it. The sizes go along because the page's own can be stale:
    /// WebKit grows it past the safe areas without always saying so.
    private func publish(force: Bool = false) {
        guard let room else { return }
        // Beside the room it covers no floor. The page takes the panel's width
        // off the room's left itself (`--room-inset-card`).
        let covered = away || panel != nil ? 0 : max(0, top)
        let expansion = away ? 0 : self.expansion
        let height = Self.roomHeight(height: bounds.height, bottomInset: view.safeAreaInsets.bottom)
        guard force || abs(covered - lastPublished.0) >= 0.5 || abs(expansion - lastPublished.1) >= 0.005
            || abs(height - lastPublished.2) >= 0.5 || abs(peekHeight - lastPublished.3) >= 0.5 else { return }
        lastPublished = (covered, expansion, height, peekHeight)
        // A card with no size yet has no height to give.
        let known = height > 0 ? ", {vh: \(Double(height)), peek: \(Double(peekHeight))}" : ""
        room.evaluateJavaScript(
            "window.chappyNativeCard?.frame(\(Double(covered)), \(Double(expansion))\(known)); null"
        ) { _, _ in }
    }

    // MARK: Links

    func webView(
        _ webView: WKWebView,
        decidePolicyFor action: WKNavigationAction
    ) async -> WKNavigationActionPolicy {
        guard action.targetFrame?.isMainFrame != false else { return .allow }
        // The card page itself, and nothing else: a whole-card link that
        // assigns `location` would otherwise replace it in this small view.
        if let url = action.request.url, url.path != "/app/card" {
            SiteBrowser.openFromCard(url)
            return .cancel
        }
        return .allow
    }

    func webView(
        _ webView: WKWebView,
        createWebViewWith configuration: WKWebViewConfiguration,
        for action: WKNavigationAction,
        windowFeatures: WKWindowFeatures
    ) -> WKWebView? {
        if let url = action.request.url { SiteBrowser.openFromCard(url) }
        return nil
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        if let slug = unit?.slug { load(slug) }
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        loadFailed()
    }

    /// A page that loads but never says `ready` (an error page, a script that
    /// failed) is retried like one that didn't load.
    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        guard !pageReady else { return }
        retry?.cancel()
        retry = Task { [weak self] in
            try? await Task.sleep(for: .seconds(10))
            guard let self, !Task.isCancelled, !self.pageReady else { return }
            self.loadFailed()
        }
    }

    func webView(
        _ webView: WKWebView,
        didFailProvisionalNavigation navigation: WKNavigation!,
        withError error: Error
    ) {
        loadFailed()
    }

    /// The card page didn't arrive (offline, a timeout). The next unit the
    /// room reports loads it again, and so does a retry a few seconds on.
    private func loadFailed() {
        loaded = false
        pageReady = false
        retry = Task { [weak self] in
            try? await Task.sleep(for: .seconds(5))
            guard let self, !Task.isCancelled, !self.loaded, let slug = self.unit?.slug else { return }
            self.load(slug)
        }
    }

    // MARK: Helpers

    #if DEBUG
    private var demoStarted = false

    /// Debug builds launched with `-ChappyCardDemo YES` run the card through
    /// its moves once the page is ready, for a screen recording: expand,
    /// collapse, two swipes to the next sections, dismiss, and back.
    private func runDemoIfAsked() {
        let arguments = UserDefaults.standard.volatileDomain(forName: UserDefaults.argumentDomain)
        guard !demoStarted, arguments["ChappyCardDemo"] != nil else { return }
        demoStarted = true
        Task { [weak self] in
            let steps: [(Double, (HomeCard) -> Void)] = [
                (4, { $0.settle(to: .expanded) }),
                (3, { $0.settle(to: .peek) }),
                (2.5, { _ = $0.travel(1) }),
                (3, { _ = $0.travel(1) }),
                (3, { $0.settle(to: .dismissed) }),
                (2.5, { $0.restore() }),
            ]
            for (wait, step) in steps {
                try? await Task.sleep(for: .seconds(wait))
                guard let self else { return }
                step(self)
            }
        }
    }

    /// Debug builds launched with `-ChappyCardRest peek|expanded|dismissed` open
    /// the card at that rest, for captures without a scripted drag.
    private static var launchRest: Rest? {
        let arguments = UserDefaults.standard.volatileDomain(forName: UserDefaults.argumentDomain)
        switch arguments["ChappyCardRest"] as? String {
        case "expanded": return pinned ? .peek : .expanded
        case "dismissed": return .dismissed
        case "peek": return .peek
        default: return nil
        }
    }
    #endif

    /// Each unit's icon on the site (`UNITS` in `stacks/data.ts`).
    static func icon(for slug: String) -> String {
        switch slug {
        case "about": Icon.bold("User")
        case "books": Icon.bold("Books")
        case "training": Icon.bold("Barbell")
        case "systems": Icon.bold("Gear")
        case "projects": Icon.bold("Code")
        case "blog": Icon.bold("PenNib")
        case "talks": Icon.bold("MicrophoneStage")
        default: Icon.bold("House")
        }
    }

    private static func jsString(_ value: String) -> String {
        let data = (try? JSONSerialization.data(withJSONObject: [value])) ?? Data("[\"\"]".utf8)
        let array = String(decoding: data, as: UTF8.self)
        return String(array.dropFirst().dropLast())
    }
}

/// The card's views. Touches pass through to the room except on the card, the
/// pill, and the dim while it is up.
final class HomeCardView: UIView {
    let dim = UIView()
    let card = UIView()
    let pill = UIButton(type: .custom)
    let titleButton = UIButton(type: .system)
    let closeButton = UIButton(type: .system)
    var onLayout: (() -> Void)?
    var isAway = true
    /// The card's sideways give under a swipe between sections.
    var cardShift: CGFloat = 0 {
        didSet { onLayout?() }
    }
    var grabberActive = false {
        didSet {
            UIView.animate(withDuration: 0.15) {
                self.grabber.bounds.size.width = self.grabberActive ? 40 : 36
                self.grabber.backgroundColor = self.grabberActive ? .secondaryLabel : .tertiaryLabel
            }
        }
    }

    /// The card keeps one height, so it shows no handle.
    var isHeld = false {
        didSet { grabber.isHidden = isHeld || HomeCard.pinned }
    }
    /// The strip the fold takes across the screen, as of the last layout.
    private(set) var foldStrip: CGRect?

    private let glass = UIVisualEffectView()
    private let grabber = UIView()
    /// Bands over the contents' top and bottom edges that the scroll view's
    /// soft edge effect blurs under. The effect sizes itself to the elements
    /// in its container, so each holds blank ones the size of the band; an
    /// empty view doesn't count. Neither takes touches or shows anything.
    private let topEdge = EdgeBand()
    private let bottomEdge = EdgeBand()
    /// How far each blur band reaches into the resting text: the top one
    /// starts up in the bleed, so it reaches 12pt past the header.
    private static let topBlurReach: CGFloat = 12
    private static let bottomBlurDepth: CGFloat = 20
    /// The contents' bleed up into the header, as `MOBILE_CARD_BLEED_PX`.
    static let bleed: CGFloat = 24
    /// Asks the card page for the bleed's padding (`AppCard`'s
    /// `data-card-bleed`), so a page this build loads pads and an older
    /// build's page doesn't.
    static let bleedScript = WKUserScript(
        source: #"document.documentElement.setAttribute("data-card-bleed", "");"#,
        injectionTime: .atDocumentStart,
        forMainFrameOnly: true,
        in: .page
    )
    /// The room each of the shrunk tab bar's circles takes beside the pill:
    /// its margin, the circle, and a gap.
    private static let circle: CGFloat = 28 + 48 + 12
    private let pillGlass = UIVisualEffectView()
    private let pillLabel = UILabel()
    private let pillIcon = UIImageView()
    private let pillCaret = UIImageView()
    private weak var content: WKWebView?

    override init(frame: CGRect) {
        super.init(frame: frame)
        backgroundColor = .clear
        // The dim is lighter at night, as the room's was.
        registerForTraitChanges([UITraitUserInterfaceStyle.self]) { (view: HomeCardView, _) in
            view.matchContentAppearance()
            view.onLayout?()
        }
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { fatalError("init(coder:) is not used") }

    func build(content: WKWebView) {
        self.content = content
        dim.backgroundColor = .black
        dim.alpha = 0
        addSubview(dim)

        // The tab bar's own glass: untinted, in the dark appearance Home
        // gives the bar (`toolbarColorScheme(.dark)` in ChappyApp), so the
        // card and the bar below read as one material.
        glass.effect = UIGlassEffect(style: .regular)
        glass.overrideUserInterfaceStyle = .dark
        glass.cornerConfiguration = .uniformCorners(radius: .fixed(30))
        card.addSubview(glass)
        card.alpha = 0
        addSubview(card)

        grabber.backgroundColor = .tertiaryLabel
        grabber.layer.cornerRadius = 2.5
        grabber.bounds.size = CGSize(width: 36, height: 5)
        grabber.isAccessibilityElement = false
        // A card that doesn't drag shows no handle, as the room's doesn't.
        grabber.isHidden = HomeCard.pinned
        glass.contentView.addSubview(grabber)

        var title = UIButton.Configuration.plain()
        title.baseForegroundColor = .label
        title.imagePadding = 10
        title.contentInsets = NSDirectionalEdgeInsets(top: 0, leading: 16, bottom: 0, trailing: 8)
        title.titleLineBreakMode = .byTruncatingTail
        titleButton.configuration = title
        titleButton.contentHorizontalAlignment = .leading
        titleButton.accessibilityIdentifier = "homeCardTitle"
        glass.contentView.addSubview(titleButton)

        var close = UIButton.Configuration.plain()
        close.image = Icon.image(Icon.bold("X"))?.withRenderingMode(.alwaysTemplate)
        close.baseForegroundColor = .label
        closeButton.configuration = close
        closeButton.accessibilityLabel = "Close"
        closeButton.accessibilityIdentifier = "homeCardClose"
        glass.contentView.addSubview(closeButton)

        // The glass isn't clipped, so its edge light shows; the cards round
        // their own bottom corners to the glass's.
        content.layer.cornerRadius = 30
        content.layer.cornerCurve = .continuous
        content.layer.maskedCorners = [.layerMinXMaxYCorner, .layerMaxXMaxYCorner]
        content.clipsToBounds = true
        contentFade.colors = Self.fadeColors
        content.layer.mask = contentFade
        glass.contentView.addSubview(content)
        // The contents reach up into the header, so the title, X and handle
        // go back on top of them to keep their taps.
        for control in [grabber, titleButton, closeButton] as [UIView] {
            glass.contentView.bringSubviewToFront(control)
        }
        // Contents scrolled past either end blur out rather than end in a cut,
        // as the site's sheet fades them (`useMobileSheetScrollFade`). The
        // title stays on clear glass above, so it never changes colour.
        for (band, edge) in [(topEdge, UIRectEdge.top), (bottomEdge, .bottom)] {
            let interaction = UIScrollEdgeElementContainerInteraction()
            interaction.scrollView = content.scrollView
            interaction.edge = edge
            band.addInteraction(interaction)
            glass.contentView.addSubview(band)
        }
        matchContentAppearance()

        let pillEffect = UIGlassEffect(style: .regular)
        pillEffect.isInteractive = true
        pillGlass.effect = pillEffect
        pillGlass.overrideUserInterfaceStyle = .dark
        pillGlass.isUserInteractionEnabled = false
        pillGlass.cornerConfiguration = .capsule()
        pill.addSubview(pillGlass)
        pillLabel.font = Self.boldSerif(.subheadline, .subheadline)
        pillLabel.adjustsFontForContentSizeCategory = true
        // Large text in a long name shrinks to fit between the circles.
        pillLabel.adjustsFontSizeToFitWidth = true
        pillLabel.minimumScaleFactor = 0.6
        pillLabel.textColor = .label
        pillIcon.tintColor = pillLabel.textColor
        pillCaret.tintColor = pillLabel.textColor
        pillCaret.image = Icon.image(Icon.bold("CaretUp"))?.withRenderingMode(.alwaysTemplate)
        for part in [pillIcon, pillLabel, pillCaret] as [UIView] {
            part.isUserInteractionEnabled = false
            pillGlass.contentView.addSubview(part)
        }
        pill.alpha = 0
        pill.accessibilityIdentifier = "homeCardPill"
        addSubview(pill)
    }

    /// Georgia Bold on the app's type scale (`BooksInk.serif`), for UIKit:
    /// the style's standard size, scaled with the phone's text size.
    static func boldSerif(_ style: Font.TextStyle, _ metrics: UIFont.TextStyle) -> UIFont {
        let base = UIFont(name: "Georgia-Bold", size: BooksInk.size(of: style))
            ?? .preferredFont(forTextStyle: metrics)
        return UIFontMetrics(forTextStyle: metrics).scaledFont(for: base)
    }

    /// The glass is dark in both themes, as the tab bar is, but the cards
    /// inside follow the room's appearance: a web view under the dark glass
    /// would otherwise read `prefers-color-scheme: dark` on a light phone.
    func matchContentAppearance() {
        content?.overrideUserInterfaceStyle = traitCollection.userInterfaceStyle
    }

    func setTitle(_ label: String, icon: String) {
        var config = titleButton.configuration ?? .plain()
        var text = AttributedString(label)
        text.font = Self.boldSerif(.title3, .title3)
        config.attributedTitle = text
        config.image = Icon.image(icon)?.withRenderingMode(.alwaysTemplate)
        titleButton.configuration = config
        pillLabel.text = label
        pillIcon.image = Icon.image(icon)?.withRenderingMode(.alwaysTemplate)
        pill.accessibilityLabel = "Show \(label)"
        layoutPill()
        setNeedsLayout()
    }

    private func layoutPill() {
        pillLabel.sizeToFit()
        let icon: CGFloat = 16
        let caret: CGFloat = 14
        // The shrunk tab bar's circles are this tall.
        let height: CGFloat = 48
        let width = min(16 + icon + 8 + pillLabel.bounds.width + 8 + caret + 16, max(height, bounds.width - safeAreaInsets.left - safeAreaInsets.right - 2 * Self.circle))
        pill.bounds.size = CGSize(width: width, height: height)
        pillGlass.frame = pill.bounds
        pillIcon.frame = CGRect(x: 16, y: (height - icon) / 2, width: icon, height: icon)
        let labelWidth = width - 16 - icon - 8 - 8 - caret - 16
        pillLabel.frame = CGRect(x: pillIcon.frame.maxX + 8, y: 0, width: max(0, labelWidth), height: height)
        pillCaret.frame = CGRect(x: width - 16 - caret, y: (height - caret) / 2, width: caret, height: caret)
    }

    /// The room card's scroll fade (`useMobileSheetScrollFade`), at both
    /// ends: the cards dissolve into the glass where they're cut off instead
    /// of ending in a straight line, under the soft edge's blur. The top
    /// rests inside the 24pt bleed and the bottom at 4pt; each deepens to
    /// 48pt as text scrolls past it (Owner, 2026-12-09: 72 cut too much).
    /// The top blur waits for the first scroll, so the text at rest is sharp.
    private static let fadeDepth: CGFloat = 48
    /// Where each alpha sits, as a share of the fade's depth.
    private static let fadeStops: [(at: CGFloat, alpha: CGFloat)] = [
        (0, 0), (1 / 6, 0.05), (1 / 3, 0.25), (5 / 9, 0.55), (7 / 9, 0.85), (1, 1),
    ]
    private static let fadeColors = (fadeStops + fadeStops.reversed()).map {
        UIColor(white: 0, alpha: $0.alpha).cgColor
    }
    private let contentFade = CAGradientLayer()

    func fadeContent() {
        guard let content, content.bounds.height > 0 else { return }
        let scroll = content.scrollView
        let height = content.bounds.height
        func depth(_ past: CGFloat, from rest: CGFloat) -> CGFloat {
            let t = min(1, max(0, past) / Self.fadeDepth)
            return rest + t * t * (3 - 2 * t) * (Self.fadeDepth - rest)
        }
        let above = scroll.contentOffset.y
        let below = scroll.contentSize.height - scroll.contentOffset.y - scroll.bounds.height
        let top = min(depth(above, from: Self.bleed), height / 2)
        let bottom = min(depth(below, from: 4), height / 2)
        let hideBlur = above < 2
        if scroll.topEdgeEffect.isHidden != hideBlur {
            UIView.animate(withDuration: 0.2) { scroll.topEdgeEffect.isHidden = hideBlur }
        }
        CATransaction.begin()
        CATransaction.setDisableActions(true)
        contentFade.frame = content.bounds
        let head = Self.fadeStops.map { $0.at * top / height }
        let tail = Self.fadeStops.reversed().map { 1 - $0.at * bottom / height }
        contentFade.locations = (head + tail).map { NSNumber(value: Double($0)) }
        CATransaction.commit()
    }

    func layoutCard(header: CGFloat, corner: CGFloat) {
        glass.frame = card.bounds
        grabber.center = CGPoint(x: card.bounds.midX, y: 5 + 2.5)
        let closeWidth: CGFloat = 48
        titleButton.frame = CGRect(x: 0, y: 8, width: card.bounds.width - closeWidth, height: header - 8)
        closeButton.frame = CGRect(x: card.bounds.width - closeWidth - 4, y: 8, width: closeWidth, height: header - 8)
        let top = header - Self.bleed
        let contentFrame = CGRect(x: 0, y: top, width: card.bounds.width, height: max(0, card.bounds.height - top))
        content?.frame = contentFrame
        let topDepth = min(Self.bleed + Self.topBlurReach, contentFrame.height / 2)
        let bottomDepth = min(Self.bottomBlurDepth, contentFrame.height / 2)
        topEdge.frame = CGRect(x: 0, y: contentFrame.minY, width: contentFrame.width, height: topDepth)
        bottomEdge.frame = CGRect(x: 0, y: contentFrame.maxY - bottomDepth, width: contentFrame.width, height: bottomDepth)
        fadeContent()
    }

    override func layoutSubviews() {
        super.layoutSubviews()
        dim.frame = bounds
        // iOS lays the view out again when this changes, because it was read here.
        foldStrip = foldAcross
        layoutPill()
        onLayout?()
    }

    override func safeAreaInsetsDidChange() {
        super.safeAreaInsetsDidChange()
        setNeedsLayout()
    }

    override func hitTest(_ point: CGPoint, with event: UIEvent?) -> UIView? {
        guard !isAway, let hit = super.hitTest(point, with: event) else { return nil }
        if hit === self { return nil }
        if hit === dim, !dim.isUserInteractionEnabled { return nil }
        if hit === pill || hit.isDescendant(of: pill) { return pill.alpha > 0.01 ? pill : nil }
        if hit.isDescendant(of: card), card.alpha < 0.01 { return nil }
        return hit
    }
}

extension UIView {
    /// The strip an iPhone Duo's fold takes across this view while the phone is
    /// half folded on a table. Nil flat, closed, and with the fold running down.
    var foldAcross: CGRect? {
        #if compiler(>=6.4.4)
        if #available(iOS 27.1, *) {
            return reservedRegions(kind: .division)
                .first { $0.isActive && $0.frame.width > $0.frame.height }?.frame
        }
        #endif
        return nil
    }
}

/// A band the soft scroll edge counts as an element: a blank label and a
/// blank button filling it, since an empty view doesn't shape the effect.
final class EdgeBand: UIView {
    private let label = UILabel()
    private let button = UIButton(configuration: .plain())

    override init(frame: CGRect) {
        super.init(frame: frame)
        isUserInteractionEnabled = false
        isAccessibilityElement = false
        accessibilityElementsHidden = true
        label.text = " "
        label.textColor = .clear
        button.configuration?.title = " "
        button.configuration?.baseForegroundColor = .clear
        addSubview(label)
        addSubview(button)
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { fatalError("init(coder:) is not used") }

    override func layoutSubviews() {
        super.layoutSubviews()
        label.frame = bounds
        button.frame = bounds
    }
}

/// Shows a card still at the card's width, from the top, as the page
/// would draw it.
final class CardPlaceholder: UIView {
    private let picture = UIImageView()

    var image: UIImage? {
        get { picture.image }
        set {
            picture.image = newValue
            setNeedsLayout()
        }
    }

    override init(frame: CGRect) {
        super.init(frame: frame)
        isUserInteractionEnabled = false
        clipsToBounds = true
        picture.contentMode = .scaleToFill
        addSubview(picture)
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { fatalError("init(coder:) is not used") }

    override func layoutSubviews() {
        super.layoutSubviews()
        guard let size = picture.image?.size, size.width > 0 else { return }
        picture.frame = CGRect(x: 0, y: 0, width: bounds.width, height: bounds.width * size.height / size.width)
    }
}

/// The last drawn cards of each unit, per appearance and screen width, at
/// `Library/Caches/home-card/`. A fresh install has About's from the app
/// (`HomeCardAbout`, copied from a simulator's cache: docs/plans/ios-app.md).
enum CardSnapshot {
    private static var directory: URL {
        FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0]
            .appending(path: "home-card", directoryHint: .isDirectory)
    }

    static func key(slug: String, screenWidth: CGFloat, style: UIUserInterfaceStyle) -> String {
        let theme = style == .dark ? "dark" : "light"
        let safe = slug.filter { $0.isLetter || $0.isNumber || $0 == "-" }
        return "\(safe)-\(theme)-\(Int(screenWidth))"
    }

    private static func file(slug: String, screenWidth: CGFloat, style: UIUserInterfaceStyle) -> URL {
        directory.appending(path: key(slug: slug, screenWidth: screenWidth, style: style) + ".png")
    }

    /// Drawn for a phone's card, for a closed Duo's shorter one beside the tab
    /// bar (466 points), and for one 700 points wide on its inner display.
    static func bundledName(screenWidth: CGFloat) -> String {
        if screenWidth > 600 { return "HomeCardAboutWide" }
        return screenWidth > 450 ? "HomeCardAboutClosed" : "HomeCardAbout"
    }

    @MainActor
    static func image(slug: String, screenWidth: CGFloat, style: UIUserInterfaceStyle) -> UIImage? {
        guard screenWidth > 0 else { return nil }
        if !LaunchBenchmark.cold,
           let data = try? Data(contentsOf: file(slug: slug, screenWidth: screenWidth, style: style)),
           let image = UIImage(data: data) {
            return image
        }
        guard slug == "about" else { return nil }
        return UIImage(named: bundledName(screenWidth: screenWidth), in: nil, compatibleWith: UITraitCollection(userInterfaceStyle: style))
    }

    @MainActor
    static func capture(
        _ webView: WKWebView, slug: String, screenWidth: CGFloat, style: UIUserInterfaceStyle,
        done: @escaping @MainActor (Bool) -> Void
    ) {
        // A benchmark run leaves the saved stills as the Owner's launches made them.
        guard webView.bounds.height > 0, !LaunchBenchmark.enabled else { return }
        let target = file(slug: slug, screenWidth: screenWidth, style: style)
        let folder = directory
        // The soft bottom edge is a live blur that a snapshot draws as a dark
        // band (seen 2026-12-13), so it's off for the one frame the snapshot
        // takes; the card's own fade still softens the still's bottom.
        let edge = webView.scrollView.bottomEdgeEffect
        let edgeWasHidden = edge.isHidden
        edge.isHidden = true
        webView.takeSnapshot(with: nil) { image, _ in
            edge.isHidden = edgeWasHidden
            guard let image else { return done(false) }
            Task.detached(priority: .utility) {
                var saved = false
                if let pixels = image.cgImage, !isEmpty(pixels), let data = image.pngData() {
                    try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
                    saved = (try? data.write(to: target, options: .atomic)) != nil
                }
                await done(saved)
            }
        }
    }

    /// True when an 8 by 8 reduction is all clear: a page that hadn't drawn.
    nonisolated static func isEmpty(_ image: CGImage) -> Bool {
        var pixels = [UInt8](repeating: 0, count: 8 * 8 * 4)
        let drawn = pixels.withUnsafeMutableBytes { buffer -> Bool in
            guard let context = CGContext(
                data: buffer.baseAddress, width: 8, height: 8, bitsPerComponent: 8, bytesPerRow: 32,
                space: CGColorSpaceCreateDeviceRGB(),
                bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
            ) else { return false }
            context.draw(image, in: CGRect(x: 0, y: 0, width: 8, height: 8))
            return true
        }
        guard drawn else { return false }
        return stride(from: 3, to: pixels.count, by: 4).allSatisfy { pixels[$0] < 8 }
    }
}
