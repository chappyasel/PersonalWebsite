import CoreMotion
import UIKit
import WebKit

/// Tilt to Look: the phone's gyroscope moves the page that shows, as a mouse
/// does on a desktop. The room on Home moves like a window held in the hand,
/// and a daylight page's sky drifts behind its skyline: the site's own hero
/// on Musings and the manual, and the native one on Systems (`TiltParallax`).
///
/// The page receives `window.__chappyTilt(x, y)` about 60 times a second
/// (`src/lib/ios/deviceTilt.ts`). Each runs from -1 to 1: x is positive with
/// the right edge turned away, y with the top edge tipped toward the viewer.
/// The angles are the gyroscope's rotation, integrated and leaked back toward
/// zero, so however the phone is held becomes the rest within a few seconds
/// and only a fresh turn moves the page, as iOS's own wallpaper parallax does.
///
/// Off when the setting is off, under Reduce Motion, and while the app isn't
/// active. Motion data needs no permission prompt.
@MainActor
final class DeviceTilt {
    static let shared = DeviceTilt()

    static let settingKey = "tiltToLook"

    /// The turn, in radians, that reads as a full pointer push.
    static let fullTurn = 12.0 * .pi / 180
    /// How long a held angle takes to fade to a third (the recentre).
    static let recentreSeconds = 2.5
    /// A page hears at least this often, so it never takes a still phone
    /// for one the app has left (the page's stale limit is 400 ms).
    private static let keepAlive = 0.2

    /// The app's one motion manager, as Core Motion asks. `Tent` reads the
    /// accelerometer from it.
    let motion = CMMotionManager()
    /// Something covers the pages (`Tent`), so nobody sees them tilt.
    var covered = false { didSet { refresh() } }
    private let pages = NSHashTable<WKWebView>.weakObjects()
    private var angle = (x: 0.0, y: 0.0)
    private var lastTimestamp: TimeInterval?
    private var lastSent: [ObjectIdentifier: (x: Double, y: Double, at: TimeInterval)] = [:]
    private var running = false
    /// Native views on screen that read `eased` (`TiltParallax`).
    private var nativeViewers = 0

    /// The tilt for native views, eased toward each reading as the site
    /// eases it (`HeroParallax`'s 8 per second), so both skies move alike.
    private(set) var eased = (x: 0.0, y: 0.0)
    private static let easeRate = 8.0
    private var appActive = UIApplication.shared.applicationState == .active

    var isEnabled: Bool {
        get { UserDefaults.standard.object(forKey: Self.settingKey) as? Bool ?? true }
        set {
            UserDefaults.standard.set(newValue, forKey: Self.settingKey)
            refresh()
        }
    }

    private init() {
        motion.deviceMotionUpdateInterval = 1.0 / 60
        let center = NotificationCenter.default
        center.addObserver(
            self, selector: #selector(becameActive),
            name: UIApplication.didBecomeActiveNotification, object: nil
        )
        center.addObserver(
            self, selector: #selector(resigningActive),
            name: UIApplication.willResignActiveNotification, object: nil
        )
        center.addObserver(
            self, selector: #selector(refresh),
            name: UIAccessibility.reduceMotionStatusDidChangeNotification, object: nil
        )
    }

    @objc private func becameActive() {
        appActive = true
        refresh()
    }

    @objc private func resigningActive() {
        appActive = false
        refresh()
    }

    /// A native view that reads `eased` came on screen, or went.
    func addViewer() {
        nativeViewers += 1
        refresh()
    }

    func removeViewer() {
        nativeViewers = max(0, nativeViewers - 1)
        refresh()
    }

    /// A web view whose pages may hear the tilt while it's on screen.
    func track(_ webView: WKWebView) {
        pages.add(webView)
        refresh()
    }

    /// Starts or stops the gyroscope to match the setting, the app's state
    /// and whether a tracked page is on screen. Call when one comes or goes.
    @objc func refresh() {
        let wanted = isEnabled
            && !UIAccessibility.isReduceMotionEnabled
            && appActive
            && !covered
            && motion.isDeviceMotionAvailable
            && (!visiblePages.isEmpty || nativeViewers > 0)
        if wanted == running { return }
        running = wanted
        if wanted {
            lastTimestamp = nil
            angle = (0, 0)
            motion.startDeviceMotionUpdates(to: .main) { [weak self] data, _ in
                guard let data else { return }
                MainActor.assumeIsolated { self?.update(data) }
            }
        } else {
            motion.stopDeviceMotionUpdates()
            angle = (0, 0)
            eased = (0, 0)
            for page in pages.allObjects { send(0, 0, to: page, at: .infinity) }
            lastSent.removeAll()
        }
    }

    private var visiblePages: [WKWebView] {
        pages.allObjects.filter { $0.window != nil && !$0.isHidden }
    }

    private func update(_ data: CMDeviceMotion) {
        let dt = lastTimestamp.map { min(0.05, max(0, data.timestamp - $0)) } ?? 0
        lastTimestamp = data.timestamp
        angle = Self.step(angle, rate: (data.rotationRate.x, data.rotationRate.y), dt: dt)
        let x = angle.y / Self.fullTurn
        let y = angle.x / Self.fullTurn
        let ease = 1 - exp(-Self.easeRate * dt)
        eased = (eased.x + (x - eased.x) * ease, eased.y + (y - eased.y) * ease)
        let visible = visiblePages
        if visible.isEmpty, nativeViewers == 0 {
            refresh()
            return
        }
        for page in visible { send(x, y, to: page, at: data.timestamp) }
    }

    /// One gyroscope sample: integrate the turn, leak it back toward rest,
    /// and hold it on a leash at one full turn, so swinging past the limit
    /// and back moves the page at once instead of after a dead spell.
    static func step(
        _ angle: (x: Double, y: Double),
        rate: (x: Double, y: Double),
        dt: Double
    ) -> (x: Double, y: Double) {
        let leak = exp(-dt / recentreSeconds)
        func next(_ value: Double, _ rate: Double) -> Double {
            min(fullTurn, max(-fullTurn, (value + rate * dt) * leak))
        }
        return (next(angle.x, rate.x), next(angle.y, rate.y))
    }

    private func send(_ x: Double, _ y: Double, to page: WKWebView, at time: TimeInterval) {
        let id = ObjectIdentifier(page)
        if let last = lastSent[id], time.isFinite,
           abs(last.x - x) < 0.002, abs(last.y - y) < 0.002,
           time - last.at < Self.keepAlive { return }
        if time.isFinite { lastSent[id] = (x, y, time) }
        let call = String(format: "window.__chappyTilt&&window.__chappyTilt(%.4f,%.4f);null", x, y)
        page.evaluateJavaScript(call, completionHandler: nil)
    }
}
