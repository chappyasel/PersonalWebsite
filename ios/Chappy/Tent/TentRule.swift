import Foundation

/// Whether an iPhone Duo stands like a tent: half open, on its side, with the
/// outer screen facing out. iOS calls a tent "closed" on the simulator, so the
/// hinge's angle decides, with the screen in use and the side the phone is on.
struct TentRule: Equatable {
    /// How far the hinge is open, or nil on a phone without one.
    var degrees: Double?
    /// The app's window, in either orientation, or nil while it has none.
    var window: CGSize?
    /// Which long side the phone stands on, or nil when it's upright or flat.
    var side: Side?

    /// The way the phone's top points, seen from the front.
    enum Side: Equatable { case topLeft, topRight }

    /// Standing starts at 20 degrees and ends under 12, so a hand on the
    /// phone doesn't start and stop it.
    func stands(already: Bool = false) -> Bool {
        guard let degrees, side != nil, usesOuterScreen else { return false }
        // Flat open the outer screen is off, so an angle near 180 is a fold in
        // progress.
        return degrees >= (already ? 12 : 20) && degrees < 170
    }

    /// The outer screen is 466 by 678 points and the inner one 669 by 951.
    private var usesOuterScreen: Bool {
        guard let window else { return false }
        return min(window.width, window.height) < 500 && max(window.width, window.height) < 700
    }

    /// The side from gravity, which Rotation Lock doesn't hide as it hides the
    /// device's orientation. In a tent the screen leans back, so gravity is
    /// shared between its length and its back.
    static func side(gravityX x: Double, y: Double) -> Side? {
        guard abs(x) > 0.5, abs(x) > abs(y) * 1.5 else { return nil }
        return x < 0 ? .topLeft : .topRight
    }
}

/// How long the screen stays awake with a quote on it. iOS would lock the
/// phone before the second one.
enum TentPower {
    static let batteryLimit: TimeInterval = 30 * 60

    static func staysAwake(onBatteryFor seconds: TimeInterval, charging: Bool, lowPower: Bool) -> Bool {
        if lowPower { return false }
        return charging || seconds < batteryLimit
    }
}
