import CoreMotion
import SwiftUI
import UIKit

/// A quote from the Owner's book notes while an iPhone Duo stands like a tent
/// (Owner, 2026-12-29, "Go with your recommendation"). It shows in a window of
/// its own over the app, so the tab, page and sheet under it stay as they are.
@MainActor
final class Tent {
    static let shared = Tent()

    /// The side it stands on, or nil when it doesn't stand. The app is upright
    /// everywhere else (`AppTurns`), since no other screen has a layout for a
    /// phone on its side.
    private(set) var standing: TentRule.Side?

    private var degrees: Double?
    private var side: TentRule.Side?
    private var window: UIWindow?
    private var showing: Task<Void, Never>?
    private var awake: Task<Void, Never>?
    /// The quote was pressed: its book shows until the phone is next stood up.
    private var pressed = false
    private var watchingSide = false

    /// It has to stand still this long first, so opening the phone quickly on
    /// its side shows nothing.
    private static let settle: Duration = .milliseconds(500)
    /// Between looks for a first quote.
    private static let retry: Duration = .seconds(15)

    private init() {
        NotificationCenter.default.addObserver(
            self, selector: #selector(turned), name: UIDevice.orientationDidChangeNotification, object: nil
        )
        // No sensor speaks up when the app comes back, leaves or loses its scene.
        for (name, action) in [
            (UIApplication.didBecomeActiveNotification, #selector(cameBack)),
            (UIApplication.willResignActiveNotification, #selector(left)),
            (UIApplication.didEnterBackgroundNotification, #selector(update)),
            (UIScene.didDisconnectNotification, #selector(update)),
        ] {
            NotificationCenter.default.addObserver(self, selector: action, name: name, object: nil)
        }
        // The simulator has no accelerometer. Asked only once the hinge moves,
        // it wouldn't know a side the phone was already on.
        if !DeviceTilt.shared.motion.isAccelerometerAvailable {
            UIDevice.current.beginGeneratingDeviceOrientationNotifications()
        }
    }

    // MARK: Standing

    /// The hinge moved, or `nil` once the app can't see one.
    func hinge(degrees next: Double?) {
        if degrees == nil, next != nil { TentQuotes.shared.prepare() }
        degrees = next
        watchSide(next.map { $0 >= 12 && $0 < 170 } ?? false)
        update()
    }

    /// Which way is down matters only while the phone is part open.
    private func watchSide(_ wanted: Bool) {
        guard wanted != watchingSide else { return }
        watchingSide = wanted
        let motion = DeviceTilt.shared.motion
        if motion.isAccelerometerAvailable {
            guard wanted else {
                motion.stopAccelerometerUpdates()
                side = nil
                return
            }
            motion.accelerometerUpdateInterval = 0.2
            motion.startAccelerometerUpdates(to: .main) { [weak self] data, _ in
                guard let pull = data?.acceleration else { return }
                MainActor.assumeIsolated {
                    self?.side = TentRule.side(gravityX: pull.x, y: pull.y)
                    self?.update()
                }
            }
        } else if wanted {
            turned()
        } else {
            side = nil
        }
    }

    @objc private func turned() {
        guard watchingSide, !DeviceTilt.shared.motion.isAccelerometerAvailable else { return }
        side = switch UIDevice.current.orientation {
        case .landscapeLeft: .topLeft
        case .landscapeRight: .topRight
        default: nil
        }
        update()
    }

    private var main: UIWindow? {
        UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
            .filter { $0.activationState != .unattached }.flatMap(\.windows)
            .first { $0 !== window && $0.windowLevel == .normal && $0.rootViewController != nil }
    }

    /// It starts only in the app in use. Once standing, it stays through a lock.
    private var stands: Bool {
        guard standing != nil || UIApplication.shared.applicationState == .active else { return false }
        return TentRule(degrees: degrees, window: main?.bounds.size, side: side).stands(already: standing != nil)
    }

    /// A quote that arrives while the phone is locked, or under Control Center,
    /// counts once the app is back.
    @objc private func left() {
        TentQuotes.shared.stop()
    }

    @objc private func cameBack() {
        update()
        if window != nil { TentQuotes.shared.start() }
    }

    @objc private func update() {
        guard stands else {
            showing?.cancel()
            showing = nil
            if standing != nil { putDown() }
            return
        }
        if standing != nil {
            // Turned end over end onto its other side.
            if standing != side { stand() }
            return
        }
        guard showing == nil else { return }
        showing = Task { [weak self] in
            try? await Task.sleep(for: Self.settle)
            // Nothing turns or covers the app until there is a quote to show.
            // With none saved and no connection, the phone stays as it was.
            while !Task.isCancelled, await !TentQuotes.shared.ready() {
                try? await Task.sleep(for: Self.retry)
            }
            guard let self, !Task.isCancelled else { return }
            showing = nil
            guard stands else { return }
            pressed = false
            stand()
            show()
        }
    }

    private func stand() {
        standing = side
        askToTurn()
    }

    private func putDown() {
        standing = nil
        hide()
        askToTurn()
    }

    /// iOS reads `AppTurns` again.
    private func askToTurn() {
        for view in [main, window] { view?.rootViewController?.setNeedsUpdateOfSupportedInterfaceOrientations() }
    }

    // MARK: The quote

    private func show() {
        guard window == nil, !pressed, let main, let scene = main.windowScene else { return }
        // The keyboard would stand over the quote, and the room pauses while
        // its page has no focus.
        main.endEditing(true)
        DeviceTilt.shared.covered = true
        let window = UIWindow(windowScene: scene)
        window.windowLevel = .normal + 1
        window.overrideUserInterfaceStyle = main.overrideUserInterfaceStyle
        window.rootViewController = TentController(rootView: TentView { [weak self] in self?.open($0) })
        window.alpha = 0
        window.isHidden = false
        self.window = window
        TentQuotes.shared.start()
        stayAwake()
        UIView.animate(withDuration: 0.6) { window.alpha = 1 }
    }

    private func hide() {
        guard let window else { return }
        self.window = nil
        TentQuotes.shared.stop()
        awake?.cancel()
        awake = nil
        UIApplication.shared.isIdleTimerDisabled = false
        UIDevice.current.isBatteryMonitoringEnabled = false
        DeviceTilt.shared.covered = false
        if AppNavigation.shared.selection == .site(.home) { SiteBrowser.existing(.home)?.appeared() }
        window.isUserInteractionEnabled = false
        UIView.animate(withDuration: 0.3) {
            window.alpha = 0
        } completion: { _ in
            window.isHidden = true
            // Not before: the next quote would show as this one fades.
            Task { await TentQuotes.shared.moveOn() }
        }
    }

    private func open(_ quote: BookQuote) {
        // A second tap while the quote is still up.
        guard !pressed else { return }
        pressed = true
        // A sheet left open would stand over the book.
        main?.rootViewController?.dismiss(animated: false)
        BooksNavigation.shared.open(BooksLink.bookURL(quote.bookId))
        AppNavigation.shared.show(.books)
        TentQuotes.shared.stop()
        // The tabs cross-fade, and a quote that left now would show the old one.
        Task {
            try? await Task.sleep(for: .milliseconds(400))
            hide()
        }
    }

    /// Looks again every few seconds, for a charger pulled out or Low Power
    /// Mode switched on.
    private func stayAwake() {
        UIDevice.current.isBatteryMonitoringEnabled = true
        awake = Task {
            var since = Date()
            while !Task.isCancelled {
                let charging = [.charging, .full].contains(UIDevice.current.batteryState)
                if charging { since = Date() }
                UIApplication.shared.isIdleTimerDisabled = TentPower.staysAwake(
                    onBatteryFor: Date().timeIntervalSince(since),
                    charging: charging,
                    lowPower: ProcessInfo.processInfo.isLowPowerModeEnabled
                )
                try? await Task.sleep(for: .seconds(10))
            }
        }
    }
}

/// The app is portrait in its Info.plist. It turns only while an iPhone Duo
/// stands like a tent, to the side it stands on, so Rotation Lock and an
/// ordinary iPhone on its side change nothing.
final class AppTurns: NSObject, UIApplicationDelegate {
    func application(
        _ application: UIApplication, supportedInterfaceOrientationsFor window: UIWindow?
    ) -> UIInterfaceOrientationMask {
        // An interface orientation is named for the opposite side to the device's.
        switch Tent.shared.standing {
        case .topLeft: .landscapeRight
        case .topRight: .landscapeLeft
        case nil: .portrait
        }
    }
}

extension View {
    /// On the root view: hears an iPhone Duo's hinge. Other iPhones have none.
    @ViewBuilder func watchesHinge() -> some View {
        #if compiler(>=6.4.4)
        if #available(iOS 27.1, *) {
            background { HingeWatch().accessibilityHidden(true) }
        } else {
            self
        }
        #else
        self
        #endif
    }
}

#if compiler(>=6.4.4)
@available(iOS 27.1, *)
private struct HingeWatch: UIViewRepresentable {
    func makeUIView(context: Context) -> UIView {
        let view = UIView()
        view.isUserInteractionEnabled = false
        view.addInteraction(UIHingeInteraction { _, update in
            Tent.shared.hinge(degrees: update.hinge.map { $0.angle * 180 / .pi })
        })
        return view
    }

    func updateUIView(_ view: UIView, context: Context) {}
}
#endif

/// Full screen: no clock, and the home indicator fades out.
private final class TentController: UIHostingController<TentView> {
    override var prefersStatusBarHidden: Bool { true }
    override var prefersHomeIndicatorAutoHidden: Bool { true }
}

/// A book's cover with the line from its notes beside it.
struct TentView: View {
    let open: (BookQuote) -> Void
    @State private var quotes = TentQuotes.shared

    var body: some View {
        GeometryReader { proxy in
            ZStack {
                BooksInk.background.ignoresSafeArea()
                if let shown = quotes.shown {
                    Button { open(shown.quote) } label: { page(shown, insets: proxy.safeAreaInsets) }
                        .buttonStyle(.plain)
                        .accessibilityIdentifier("tentQuote")
                        .id(shown.quote.key)
                        .transition(.opacity)
                }
            }
            .animation(.easeInOut(duration: 1.2), value: quotes.shown)
        }
    }

    private func page(_ shown: TentQuotes.Shown, insets: EdgeInsets) -> some View {
        HStack(spacing: 36) {
            Image(uiImage: shown.cover)
                .resizable()
                .scaledToFit()
                .clipShape(.rect(cornerRadius: 12, style: .continuous))
                .frame(maxWidth: 200, maxHeight: 300)
                .accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 22) {
                Text("\u{201c}\(shown.quote.text)\u{201d}")
                    .font(BooksInk.serif(.title))
                    .lineSpacing(5)
                    // Large text sizes shrink a long quote to fit the screen.
                    .minimumScaleFactor(0.35)
                VStack(alignment: .leading, spacing: 3) {
                    Text(shown.quote.title)
                        .font(BooksInk.serif(.headline, bold: true))
                    Text(shown.quote.author)
                        .font(BooksInk.serif(.subheadline))
                        .foregroundStyle(BooksInk.muted)
                }
                .lineLimit(2)
                .minimumScaleFactor(0.6)
                .layoutPriority(1)
            }
            .foregroundStyle(BooksInk.foreground)
            .multilineTextAlignment(.leading)
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        // iOS already keeps the camera's side clear.
        .padding(.leading, insets.leading > 0 ? 0 : 44)
        .padding(.trailing, insets.trailing > 0 ? 0 : 40)
        .padding(.vertical, 40)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .contentShape(.rect)
    }
}
