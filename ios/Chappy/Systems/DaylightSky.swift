import SwiftUI

/// The Daylight pages' sky band (`DaylightSky.tsx`, `.dl-sky` in
/// daylight.css), drawn natively: the theme's gradient with its ember glow
/// at the Golden Gate's end, twinkling stars at night, the drifting cloud
/// tile by day, and the SF skyline panning slowly as it does on a phone, its
/// feet hazed into the ground. Birds, the shooting star, the satellite,
/// window lights and the bridge's fireworks are listed gaps
/// (`docs/plans/ios-native-systems.md`).
struct DaylightSky: View {
    @Environment(\.colorScheme) private var scheme
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        GeometryReader { geometry in
            let size = geometry.size
            ZStack(alignment: .bottomLeading) {
                LinearGradient(
                    stops: [
                        .init(color: DaylightInk.token("dl-sky-top"), location: 0),
                        .init(color: DaylightInk.token("dl-sky-mid"), location: 0.62),
                        .init(color: DaylightInk.token("dl-sky-low"), location: 1),
                    ],
                    startPoint: .top, endPoint: .bottom
                )
                ember(size)
                if scheme == .dark {
                    Stars(reduceMotion: reduceMotion)
                        .frame(height: size.height * 0.7)
                        .modifier(TiltParallax(x: 14, y: 10))
                        .frame(maxHeight: .infinity, alignment: .top)
                } else {
                    Clouds(width: size.width, reduceMotion: reduceMotion)
                }
                LinearGradient(colors: [.clear, DaylightInk.token("dl-arc0")], startPoint: .top, endPoint: .bottom)
                    .frame(height: 40)
                Skyline(viewport: size.width, phase: 0, reduceMotion: reduceMotion, moonLift: 0)
                    .offset(y: 1)
                LinearGradient(
                    stops: [.init(color: .clear, location: 0), .init(color: DaylightInk.token("dl-arc0"), location: 0.92)],
                    startPoint: .top, endPoint: .bottom
                )
                .frame(height: 36)
                .offset(y: 1)
            }
            .clipped()
        }
        .accessibilityHidden(true)
    }

    /// `radial-gradient(52% 24% at 91% 100%, glow, transparent 70%)`, light;
    /// dark is narrower and fainter (40% 15%, alpha 0.45).
    private func ember(_ size: CGSize) -> some View {
        let dark = scheme == .dark
        let rx = size.width * (dark ? 0.40 : 0.52), ry = size.height * (dark ? 0.15 : 0.24)
        return Ellipse()
            .fill(RadialGradient(
                colors: [DaylightInk.token("dl-sky-glow", alpha: dark ? 0.45 : 0.8), DaylightInk.token("dl-sky-glow", alpha: 0)],
                center: .center, startRadius: 0, endRadius: rx * 0.7
            ))
            .frame(width: rx * 2, height: rx * 2)
            .scaleEffect(x: 1, y: ry / rx)
            .position(x: size.width * 0.91, y: size.height)
    }
}

/// The two star layers twinkling out of phase (`.dl-stars`, `.dl-stars-b`).
private struct Stars: View {
    let reduceMotion: Bool

    /// (diameter, x%, y%, alpha), as daylight.css places them.
    private static let a: [(CGFloat, CGFloat, CGFloat, Double)] = [
        (3, 12, 22, 1), (3.5, 47, 30, 1), (3, 76, 26, 0.95), (2.5, 94, 34, 0.8), (2.5, 7, 8, 0.85),
        (2, 55, 42, 0.75), (3, 70, 6, 0.95), (3.5, 97, 18, 0.85), (2, 18, 47, 0.7), (2.5, 36, 19, 0.8),
        (2, 59, 9, 0.75), (3, 86, 38, 0.85),
    ]
    private static let b: [(CGFloat, CGFloat, CGFloat, Double)] = [
        (3, 31, 12, 0.95), (2.5, 63, 15, 0.85), (3.5, 88, 10, 0.95), (2.5, 22, 40, 0.75), (3.5, 40, 7, 0.9),
        (2.5, 83, 44, 0.7), (2, 4, 30, 0.7), (3, 27, 27, 0.85), (2.5, 51, 24, 0.75), (2, 67, 36, 0.7),
    ]

    var body: some View {
        TimelineView(.animation(minimumInterval: 1 / 15, paused: reduceMotion)) { context in
            let t = context.date.timeIntervalSinceReferenceDate
            Canvas { canvas, size in
                draw(Self.a, opacity: twinkle(t, period: 5.2, delay: 0), canvas: canvas, size: size)
                draw(Self.b, opacity: twinkle(t, period: 8.6, delay: -2.9), canvas: canvas, size: size)
            }
        }
    }

    /// `dl-twinkle`: full, down to 45% at the middle of the period.
    private func twinkle(_ t: Double, period: Double, delay: Double) -> Double {
        if reduceMotion { return 0.9 }
        let phase = ((t - delay) / period).truncatingRemainder(dividingBy: 1)
        return 0.9 * (1 - 0.55 * (0.5 - 0.5 * cos(phase * 2 * .pi)))
    }

    private func draw(_ stars: [(CGFloat, CGFloat, CGFloat, Double)], opacity: Double, canvas: GraphicsContext, size: CGSize) {
        for (d, x, y, alpha) in stars {
            // The CSS draws a radial gradient that fades out at 60%: a soft
            // dot a little smaller than its box.
            let r = d * 0.5
            let rect = CGRect(x: size.width * x / 100 - r, y: size.height * y / 100 - r, width: d, height: d)
            canvas.fill(Path(ellipseIn: rect), with: .color(.white.opacity(alpha * opacity)))
        }
    }
}

/// The cloud tile, one screen wide, drifting a tile per 241 s (`.dl-clouds`).
private struct Clouds: View {
    let width: CGFloat
    let reduceMotion: Bool

    var body: some View {
        let height = width * 342 / 1600
        TimelineView(.animation(minimumInterval: 1 / 30, paused: reduceMotion)) { context in
            let t = reduceMotion ? 0 : context.date.timeIntervalSinceReferenceDate
            let shift = CGFloat((t / 241).truncatingRemainder(dividingBy: 1)) * width
            // Tilt to Look slides the tile sideways only, as daylight.css
            // does, so a tile starts a screen to the left to cover the slide.
            let tilt = reduceMotion ? 0 : -CGFloat(DeviceTilt.shared.eased.x) * 6
            HStack(spacing: 0) {
                ForEach(0 ..< 3, id: \.self) { _ in
                    Image("daylight.clouds").resizable().frame(width: width, height: height)
                }
            }
            .offset(x: -shift - width + tilt)
        }
        .frame(width: width, height: height, alignment: .leading)
        .clipped()
        .offset(y: 1)
        .onAppear { if !reduceMotion { DeviceTilt.shared.addViewer() } }
        .onDisappear { if !reduceMotion { DeviceTilt.shared.removeViewer() } }
    }
}

/// The generated SF skyline (`Skyline.tsx`, skylineGeometry.ts) as four
/// template layers, at least 1.5 screens wide and panning its overhang over
/// 200 s and back, as the site does below 700px.
struct Skyline: View {
    let viewport: CGFloat
    /// Seconds into the pan cycle to start at; the footer runs half a cycle out.
    let phase: Double
    let reduceMotion: Bool
    /// How far the moon rides above its authored spot (the footer raises it).
    let moonLift: CGFloat

    @Environment(\.colorScheme) private var scheme

    private static let viewBox = CGSize(width: 1440, height: 149.2)
    private static let moon = (x: 837.61, y: 34.42, r: 14.34)

    var body: some View {
        let width = max(viewport * 1.5, 900)
        let scale = width / Self.viewBox.width
        let height = Self.viewBox.height * scale
        TimelineView(.animation(minimumInterval: 1 / 30, paused: reduceMotion)) { context in
            let t = reduceMotion ? 0 : context.date.timeIntervalSinceReferenceDate + phase
            // ease-in-out, alternating: 0 to 1 over 200 s, then back.
            let cycle = (t / 200).truncatingRemainder(dividingBy: 2)
            let linear = cycle < 1 ? cycle : 2 - cycle
            let eased = 0.5 - 0.5 * cos(linear * .pi)
            ZStack(alignment: .topLeading) {
                if scheme == .dark { moon(scale: scale) }
                layer("skyline.base", "dl-sil")
                layer("skyline.ggb", "dl-ggb")
                layer("skyline.sutro-red", "dl-sutro-red")
                layer("skyline.sutro-white", "dl-sutro-white")
            }
            .frame(width: width, height: height)
            .offset(x: CGFloat(eased) * (viewport - width))
        }
        .frame(width: viewport, height: height, alignment: .leading)
    }

    private func layer(_ asset: String, _ token: String) -> some View {
        Image(asset).resizable().foregroundStyle(DaylightInk.token(token))
    }

    private func moon(scale: CGFloat) -> some View {
        let r = Self.moon.r * scale
        return ZStack {
            Circle()
                .fill(RadialGradient(
                    colors: [Color(red: 0.42, green: 0.5, blue: 0.66).opacity(0.3), .clear],
                    center: .center, startRadius: 0, endRadius: r * 3.8
                ))
                .frame(width: r * 7.6, height: r * 7.6)
            Circle()
                .fill(RadialGradient(
                    colors: [Color(red: 0.85, green: 0.85, blue: 0.8), Color(red: 0.68, green: 0.72, blue: 0.79)],
                    center: .center, startRadius: 0, endRadius: r
                ))
                .frame(width: r * 2, height: r * 2)
        }
        .position(x: Self.moon.x * scale, y: Self.moon.y * scale - moonLift)
    }
}

/// Slides a sky layer against the phone's tilt, `x` and `y` points at full
/// tilt, as daylight.css slides the site's hero (`--dl-tiltx`, `--dl-tilty`):
/// the farther the layer, the farther it goes, as behind a window.
struct TiltParallax: ViewModifier {
    let x: CGFloat
    let y: CGFloat
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    func body(content: Content) -> some View {
        if reduceMotion {
            content
        } else {
            TimelineView(.animation) { _ in
                let tilt = DeviceTilt.shared.eased
                content.offset(x: -CGFloat(tilt.x) * x, y: -CGFloat(tilt.y) * y)
            }
            .onAppear { DeviceTilt.shared.addViewer() }
            .onDisappear { DeviceTilt.shared.removeViewer() }
        }
    }
}
