import UIKit

/// The site's loading number (`LoadingNumber.tsx`), drawn over the room's
/// cover: it lies flat in the grass at 2.00, and stands up and thickens as it
/// climbs to 3.00 while the 3D room loads behind the picture.
///
/// The scale is `numberClimb.ts`'s. Change the two together.
enum NumberClimb {
    /// Each gate's share of the climb, and how fast the number creeps while
    /// that gate stays shut.
    static let shares: [String: (from: Double, to: Double, ms: Double)] = [
        "starting": (0, 0.14, 1600),
        "assets": (0.14, 0.66, 4000),
        "firstFrame": (0.66, 0.88, 2600),
        "meadow": (0.88, 0.96, 1400),
        "opening": (1, 1, 1),
    ]

    /// Where the number should be heading, 0 to 1.
    static func target(stage: String, stageMs: Double, loaded: Double) -> Double {
        guard let share = shares[stage] else { return 0 }
        let crept = 1 - exp(-max(0, stageMs) / share.ms)
        let assets = stage == "assets" ? min(0.96, loaded) : 0
        return share.from + (share.to - share.from) * max(crept, assets)
    }

    /// One frame of a critically damped spring that never counts down.
    static func step(
        value: Double, speed: Double, target: Double, frameMs: Double, stiffness: Double
    ) -> (value: Double, speed: Double) {
        let dt = min(frameMs, 1000.0 / 30) / 1000
        let next = speed + (stiffness * stiffness * (target - value) - 2 * stiffness * speed) * dt
        return (max(value, min(target, value + next * dt)), max(0, next))
    }

    static func label(_ value: Double) -> String {
        String(format: "%.2f", 2 + min(1, (value * 100).rounded() / 100))
    }

    /// Blades standing in front of the digits, in `numberClimb.ts`'s 320 by 46
    /// box.
    static func blades(in rect: CGRect) -> CGPath {
        var seed = 11.0
        func random() -> Double {
            seed = (seed * 16807).truncatingRemainder(dividingBy: 2_147_483_647)
            return seed / 2_147_483_647
        }
        func at(_ x: Double, _ y: Double) -> CGPoint {
            CGPoint(x: rect.minX + x / 320 * rect.width, y: rect.minY + y / 46 * rect.height)
        }
        let path = CGMutablePath()
        var x = 4.0
        while x < 316 {
            let edge = 1 - pow(abs(x - 160) / 160, 6)
            let height = (7 + random() * 21) * edge
            let lean = (random() - 0.5) * 14
            let half = 1.7 + random() * 1.9
            path.move(to: at(x - half, 46))
            path.addLine(to: at(x - half, 35))
            path.addQuadCurve(to: at(x + lean, 28 - height), control: at(x - half * 0.4, 28 - height * 0.3))
            path.addQuadCurve(to: at(x + half, 35), control: at(x + half * 0.9, 28 - height * 0.3))
            path.addLine(to: at(x + half, 46))
            path.closeSubpath()
            x += 2.9
        }
        return path
    }
}

@MainActor
final class CoverNumber: UIView {
    private static let layers = 16
    private static let leaveSeconds = 0.5

    /// Clips the digits at the ground, where they sink on the way out.
    private let window3D = CALayer()
    /// The eye. Its `sublayerTransform` is the perspective.
    private let eye = CALayer()
    private let sink = CATransformLayer()
    private let tilt = CATransformLayer()
    private var digits: [CATextLayer] = []
    private let face = CAGradientLayer()
    private let faceText = CATextLayer()
    /// The picture again, cut to blades, in front of the digits.
    private let grass = CALayer()
    private let grassPicture = CALayer()
    private let grassMask = CAGradientLayer()
    private let grassBlades = CAShapeLayer()

    private var link: CADisplayLink?
    private var state = (value: 0.0, speed: 0.0)
    /// The page's last report, kept until `stop` even when it comes before
    /// the number is on screen: the page never repeats one.
    private(set) var stage = "starting"
    private var loaded = 0.0
    private var stageSince: CFTimeInterval?
    private var last: CFTimeInterval = 0
    private var shown = ""
    private var em: CGFloat = 0
    private var ready = false
    private var left: (() -> Void)?

    override init(frame: CGRect) {
        super.init(frame: frame)
        isUserInteractionEnabled = false
        isHidden = true
        window3D.masksToBounds = true
        layer.addSublayer(window3D)
        window3D.addSublayer(eye)
        eye.addSublayer(sink)
        sink.addSublayer(tilt)
        // Back to front.
        for _ in 1 ..< Self.layers {
            let copy = CATextLayer()
            digits.append(copy)
            tilt.addSublayer(copy)
        }
        face.mask = faceText
        tilt.addSublayer(face)
        grass.masksToBounds = true
        grass.addSublayer(grassPicture)
        grassPicture.contentsGravity = .resizeAspectFill
        grassMask.colors = [UIColor.black.cgColor, UIColor.black.cgColor, UIColor.clear.cgColor]
        grassMask.locations = [0, 0.78, 1]
        grassMask.mask = grassBlades
        grass.mask = grassMask
        layer.addSublayer(grass)
        isAccessibilityElement = true
        accessibilityLabel = String(localized: "Loading the room")
        accessibilityTraits = .updatesFrequently
        accessibilityIdentifier = "coverNumber"
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { fatalError("init(coder:) is not used") }

    /// Lays the number in `picture`'s grass with its feet on `foot`.
    /// `keepingCount` moves a number already climbing to a new picture.
    func start(picture: UIImage, foot: CGPoint, dark: Bool, keepingCount: Bool = false) {
        CATransaction.begin()
        CATransaction.setDisableActions(true)
        defer { CATransaction.commit() }
        em = min(76, max(44, bounds.height * 0.0735))

        // The web's box: 4.4em by 2.4em, its foot 0.07em under the ground,
        // seen from 3.5em up and 10.8em away.
        window3D.frame = CGRect(x: foot.x - 2.2 * em, y: foot.y - 2.33 * em, width: 4.4 * em, height: 2.4 * em)
        eye.bounds = .zero
        eye.position = CGPoint(x: 2.2 * em, y: 2.4 * em - 3.5 * em)
        var perspective = CATransform3DIdentity
        perspective.m34 = -1 / (10.8 * em)
        eye.sublayerTransform = perspective
        sink.position = CGPoint(x: 0, y: 3.43 * em)
        tilt.position = .zero

        let box = CGRect(x: -1.6 * em, y: -em, width: 3.2 * em, height: em)
        let scale = traitCollection.displayScale > 0 ? traitCollection.displayScale : 3
        for (index, copy) in digits.enumerated() {
            let depth = CGFloat(digits.count - index) / CGFloat(Self.layers - 1)
            place(copy, in: box, scale: scale)
            copy.foregroundColor = Self.side(depth: depth, dark: dark).cgColor
            copy.zPosition = -0.26 * em * depth
        }
        face.anchorPoint = CGPoint(x: 0.5, y: 1)
        face.bounds = CGRect(origin: .zero, size: box.size)
        face.position = .zero
        face.colors = (dark
            ? [UIColor(rgb: 0xF4F6FF), UIColor(rgb: 0xC3CCE6), UIColor(rgb: 0x7F8FB4)]
            : [UIColor(rgb: 0xFFFFFF), UIColor(rgb: 0xF3F8F1), UIColor(rgb: 0xC9DCB9)]).map(\.cgColor)
        face.locations = dark ? [0.18, 0.55, 0.84] : [0.2, 0.6, 0.86]
        faceText.contentsScale = scale
        faceText.alignmentMode = .center
        faceText.frame = face.bounds

        grass.frame = CGRect(x: foot.x - 1.6 * em, y: foot.y - 0.28 * em, width: 3.2 * em, height: 0.46 * em)
        grassPicture.contents = picture.cgImage
        grassPicture.frame = CGRect(
            x: -grass.frame.minX, y: -grass.frame.minY, width: bounds.width, height: bounds.height
        )
        grassMask.frame = grass.bounds
        grassBlades.frame = grass.bounds
        grassBlades.path = NumberClimb.blades(in: grass.bounds)

        if !keepingCount { state = (0, 0) }
        ready = false
        left = nil
        shown = ""
        sink.removeAllAnimations()
        sink.position = CGPoint(x: 0, y: 3.43 * em)
        layer.removeAllAnimations()
        alpha = 1
        isHidden = false
        last = CACurrentMediaTime()
        stageSince = stageSince ?? last
        draw()
        link?.invalidate()
        let link = CADisplayLink(target: self, selector: #selector(tick))
        link.add(to: .main, forMode: .common)
        self.link = link
        if !UIAccessibility.isReduceMotionEnabled { sway() }
    }

    /// The page's report (`reportNativeShellLoading`).
    func report(stage next: String, loaded: Double) {
        guard !ready, NumberClimb.shares[next] != nil else { return }
        self.loaded = loaded
        guard next != stage else { return }
        stage = next
        stageSince = CACurrentMediaTime()
    }

    /// The room is live: runs to 3.00, then sinks into the grass.
    func finish(_ done: @escaping () -> Void) {
        guard link != nil else { return done() }
        ready = true
        left = done
    }

    /// Off screen until the next `start`, with the page's last report and the
    /// count kept: a fold can reach a screen with no picture to stand in.
    func pause() {
        link?.invalidate()
        link = nil
        isHidden = true
    }

    func stop() {
        pause()
        grassPicture.contents = nil
        stage = "starting"
        loaded = 0
        stageSince = nil
        ready = false
    }

    @objc private func tick() {
        let now = CACurrentMediaTime()
        // 3.00 means the room is on screen, so the page's last gate only
        // brings the number close.
        let target = ready ? 1 : min(0.98, NumberClimb.target(
            stage: stage, stageMs: (now - (stageSince ?? now)) * 1000, loaded: loaded
        ))
        state = NumberClimb.step(
            value: state.value, speed: state.speed, target: target,
            frameMs: (now - last) * 1000, stiffness: ready ? 26 : 7
        )
        last = now
        draw()
        if ready, shown == "3.00" { leave() }
    }

    private func leave() {
        link?.invalidate()
        link = nil
        let done = left
        left = nil
        let seconds = Self.leaveSeconds
        if !UIAccessibility.isReduceMotionEnabled {
            let drop = CABasicAnimation(keyPath: "position.y")
            drop.toValue = sink.position.y + 1.05 * em
            drop.duration = seconds
            drop.timingFunction = CAMediaTimingFunction(controlPoints: 0.5, 0, 0.75, 0.4)
            drop.fillMode = .forwards
            drop.isRemovedOnCompletion = false
            sink.add(drop, forKey: "sink")
        }
        UIView.animate(withDuration: seconds * 0.6, delay: seconds * 0.4, options: [.curveEaseIn]) {
            self.alpha = 0
        } completion: { _ in
            // A new cover may have started the number again.
            guard self.link == nil else { return }
            self.stop()
            done?()
        }
    }

    private func draw() {
        let label = NumberClimb.label(state.value)
        guard label != shown else { return }
        shown = label
        accessibilityValue = label
        let up = CGFloat(state.value * state.value * (3 - 2 * state.value))
        CATransaction.begin()
        CATransaction.setDisableActions(true)
        let front = NSAttributedString(string: label, attributes: [
            .font: Self.font(size: em), .kern: -0.02 * em, .foregroundColor: UIColor.black,
        ])
        faceText.string = front
        for copy in digits {
            copy.string = NSAttributedString(string: label, attributes: [
                .font: Self.font(size: em), .kern: -0.02 * em,
                .foregroundColor: copy.foregroundColor.map { UIColor(cgColor: $0) } ?? .white,
            ])
        }
        if UIAccessibility.isReduceMotionEnabled {
            // An earlier cover may have left the digits leaning.
            tilt.transform = CATransform3DIdentity
        } else {
            let turn = CATransform3DMakeRotation(-16 * .pi / 180 * up, 0, 1, 0)
            let lean = CATransform3DRotate(turn, 81 * .pi / 180 * (1 - up), 1, 0, 0)
            tilt.transform = CATransform3DScale(lean, 1, 1, max(0.04, up))
        }
        CATransaction.commit()
    }

    private func place(_ copy: CATextLayer, in box: CGRect, scale: CGFloat) {
        copy.contentsScale = scale
        copy.alignmentMode = .center
        copy.anchorPoint = CGPoint(x: 0.5, y: 1)
        copy.bounds = CGRect(origin: .zero, size: box.size)
        copy.position = .zero
    }

    /// The compositor turns it, so it keeps moving while the page loads.
    private func sway() {
        let turn = CAKeyframeAnimation(keyPath: "transform.rotation.y")
        turn.values = [0, -11 * CGFloat.pi / 180, 0, 11 * CGFloat.pi / 180, 0]
        turn.duration = 8
        turn.repeatCount = .infinity
        turn.calculationMode = .cubic
        sink.add(turn, forKey: "sway")
    }

    private static func side(depth: CGFloat, dark: Bool) -> UIColor {
        let (near, far): ((CGFloat, CGFloat, CGFloat), (CGFloat, CGFloat, CGFloat)) = dark
            ? ((104, 118, 158), (52, 64, 98))
            : ((176, 196, 178), (132, 158, 138))
        func mix(_ a: CGFloat, _ b: CGFloat) -> CGFloat { (a + (b - a) * depth) / 255 }
        return UIColor(red: mix(near.0, far.0), green: mix(near.1, far.1), blue: mix(near.2, far.2), alpha: 1)
    }

    /// The system's serif: the phone's Georgia has only digits that hang
    /// below the line, and the site's number stands on it.
    private static func font(size: CGFloat) -> UIFont {
        let base = UIFont.systemFont(ofSize: size, weight: .bold).fontDescriptor
        let serif = (base.withDesign(.serif) ?? base).addingAttributes([.featureSettings: [
            [UIFontDescriptor.FeatureKey.type: kNumberCaseType, .selector: kUpperCaseNumbersSelector],
            [UIFontDescriptor.FeatureKey.type: kNumberSpacingType, .selector: kMonospacedNumbersSelector],
        ]])
        return UIFont(descriptor: serif, size: size)
    }
}

private extension UIColor {
    convenience init(rgb: UInt32) {
        self.init(
            red: CGFloat(rgb >> 16 & 0xFF) / 255, green: CGFloat(rgb >> 8 & 0xFF) / 255,
            blue: CGFloat(rgb & 0xFF) / 255, alpha: 1
        )
    }
}
