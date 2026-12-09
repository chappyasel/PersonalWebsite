import UIKit
import WebKit

/// The site's glass controls, drawn in Liquid Glass above a tab's page.
///
/// Glass has to sit above what it frosts, and the room is one web view, so
/// the app can't put real glass under a web button. It draws the whole
/// control instead. `script` marks the page (`data-native-glass`) before its
/// scripts run; the site then hides each element it would have drawn in CSS
/// glass (`data-glass-surface`) and posts them on `chappyGlass` every frame
/// one changes: each surface's frame, corner radius and opacity, and the
/// text, icons, fills and tap targets inside it, in the page's own computed
/// styles. A tap here calls `window.chappyGlass.press(n)`, which clicks the
/// element the site drew, so the site keeps every behaviour. A site from
/// before this ignores the mark and keeps its CSS glass. The site's side is
/// `src/lib/ios/nativeGlass.ts`.
@MainActor
final class NativeGlass: NSObject, WKScriptMessageHandler {
    static let handler = "chappyGlass"

    static let script = WKUserScript(
        source: #"document.documentElement.setAttribute("data-native-glass", "");"#,
        injectionTime: .atDocumentStart,
        forMainFrameOnly: true,
        in: .page
    )

    let view = NativeGlassView()
    private weak var webView: WKWebView?

    init(webView: WKWebView) {
        self.webView = webView
        super.init()
        view.webView = webView
        view.onPress = { [weak self] id in self?.press(id) }
    }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.frameInfo.isMainFrame,
              let body = message.body as? [String: Any] else { return }
        let surfaces = (body["surfaces"] as? [[String: Any]] ?? []).compactMap(GlassSurface.init)
        let viewport = body["viewport"] as? [String: Any]
        view.show(surfaces, viewport: CGSize(
            width: glassNumber(viewport?["width"]),
            height: glassNumber(viewport?["height"])
        ))
    }

    /// A new page starts with no glass until it posts its own.
    func navigated() {
        view.show([], viewport: .zero)
    }

    private func press(_ id: Int) {
        SiteHaptics.play()
        webView?.evaluateJavaScript("window.chappyGlass?.press(\(id)) === true")
    }
}

/// A number the page posted, or 0.
private func glassNumber(_ value: Any?) -> CGFloat {
    (value as? NSNumber).map { CGFloat(truncating: $0) } ?? 0
}

// MARK: - What the page posts

struct GlassSurface {
    enum Part {
        case text(CGRect, GlassText)
        case icon(CGRect, name: String, color: UIColor)
        case fill(CGRect, color: UIColor, radius: CGFloat)
        case press(CGRect, id: Int, label: String)
    }

    struct GlassText {
        let text: String
        let font: [String]
        let size: CGFloat
        let weight: Int
        let color: UIColor
        let align: NSTextAlignment
        let lineHeight: CGFloat?
        let letterSpacing: CGFloat
        let wraps: Bool
    }

    let id: Int
    let frame: CGRect
    let radius: CGFloat
    let opacity: CGFloat
    let interactive: Bool
    let dark: Bool
    let contentHeight: CGFloat?
    /// One glass for several page elements (a photo's caption, then the
    /// next one's): it springs to a new size instead of snapping.
    let morphs: Bool
    /// The page element drawn now; a new one under the same glass is a swap.
    let member: Int
    let parts: [Part]

    init?(_ body: [String: Any]) {
        guard let id = (body["id"] as? NSNumber)?.intValue,
              let frame = Self.rect(body) else { return nil }
        self.id = id
        self.frame = frame
        radius = glassNumber(body["radius"])
        opacity = glassNumber(body["opacity"])
        interactive = (body["interactive"] as? Bool) ?? false
        dark = (body["dark"] as? Bool) ?? true
        contentHeight = (body["contentHeight"] as? NSNumber).map { CGFloat(truncating: $0) }
        morphs = (body["morphs"] as? Bool) ?? false
        member = (body["member"] as? NSNumber)?.intValue ?? id
        parts = (body["parts"] as? [[String: Any]] ?? []).compactMap(Self.part)
    }

    private static func rect(_ body: [String: Any]) -> CGRect? {
        guard body["x"] is NSNumber, body["w"] is NSNumber else { return nil }
        return CGRect(
            x: glassNumber(body["x"]), y: glassNumber(body["y"]),
            width: glassNumber(body["w"]), height: glassNumber(body["h"])
        )
    }

    private static func color(_ value: Any?) -> UIColor {
        let parts = (value as? [NSNumber])?.map { CGFloat(truncating: $0) } ?? []
        guard parts.count == 4 else { return .white }
        return UIColor(red: parts[0] / 255, green: parts[1] / 255, blue: parts[2] / 255, alpha: parts[3])
    }

    private static func part(_ body: [String: Any]) -> Part? {
        guard let kind = body["kind"] as? String, let rect = rect(body) else { return nil }
        switch kind {
        case "text":
            guard let text = body["text"] as? String else { return nil }
            let align: NSTextAlignment = switch (body["align"] as? String) ?? "left" {
            case "center": .center
            case "right": .right
            default: .left
            }
            return .text(rect, GlassText(
                text: text,
                font: body["font"] as? [String] ?? [],
                size: glassNumber(body["size"]),
                weight: (body["weight"] as? NSNumber)?.intValue ?? 400,
                color: color(body["color"]),
                align: align,
                lineHeight: (body["lineHeight"] as? NSNumber).map { CGFloat(truncating: $0) },
                letterSpacing: glassNumber(body["letterSpacing"]),
                wraps: (body["wraps"] as? Bool) ?? true
            ))
        case "icon":
            guard let name = body["name"] as? String else { return nil }
            return .icon(rect, name: name, color: color(body["color"]))
        case "fill":
            return .fill(rect, color: color(body["color"]), radius: glassNumber(body["radius"]))
        case "press":
            guard let id = (body["press"] as? NSNumber)?.intValue else { return nil }
            return .press(rect, id: id, label: body["label"] as? String ?? "")
        default:
            return nil
        }
    }
}

// MARK: - Views

/// Holds one view per surface the page shows. Touches pass through to the
/// page except on a surface that takes them there.
final class NativeGlassView: UIView {
    weak var webView: WKWebView?
    var onPress: ((Int) -> Void)?
    private var views: [Int: GlassSurfaceView] = [:]
    private var missingSince: [Int: CFTimeInterval] = [:]
    private var order: [Int] = []
    private var viewport: CGSize = .zero
    private var surfaces: [GlassSurface] = []

    override init(frame: CGRect) {
        super.init(frame: frame)
        backgroundColor = .clear
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { fatalError("init(coder:) is not used") }

    func show(_ next: [GlassSurface], viewport: CGSize) {
        surfaces = next
        self.viewport = viewport
        let ids = Set(next.map(\.id))
        let now = CACurrentMediaTime()
        for (id, view) in views where !ids.contains(id) {
            // A keyed glass gets a moment to come back before it goes, so a
            // page that drops it for a frame mid-swap doesn't rebuild it.
            if view.morphs {
                let since = missingSince[id] ?? now
                missingSince[id] = since
                if now - since < 0.15 {
                    // The page posts only on a change, so look again.
                    DispatchQueue.main.asyncAfter(deadline: .now() + 0.2) { [weak self] in
                        guard let self else { return }
                        self.show(self.surfaces, viewport: self.viewport)
                    }
                    continue
                }
            }
            views[id] = nil
            missingSince[id] = nil
            view.dematerialize()
        }
        for id in ids { missingSince[id] = nil }
        order = next.map(\.id)
        for surface in next {
            let view = views[surface.id] ?? {
                let view = GlassSurfaceView()
                view.onPress = { [weak self] id in self?.onPress?(id) }
                addSubview(view)
                views[surface.id] = view
                return view
            }()
            // Later surfaces draw above earlier ones, as nested glass does on
            // the page.
            bringSubviewToFront(view)
            view.apply(surface)
        }
        setNeedsLayout()
        layoutIfNeeded()
    }

    override func layoutSubviews() {
        super.layoutSubviews()
        guard viewport.width > 0 else { return }
        let scale = bounds.width / viewport.width
        // A page without `viewport-fit=cover` starts below the status bar.
        let top = viewport.height * scale < bounds.height - 1
            ? (webView?.scrollView.adjustedContentInset.top ?? 0)
            : 0
        for surface in surfaces {
            guard let view = views[surface.id] else { continue }
            view.place(in: CGRect(
                x: surface.frame.minX * scale,
                y: top + surface.frame.minY * scale,
                width: surface.frame.width * scale,
                height: surface.frame.height * scale
            ), scale: scale)
        }
    }

    override func hitTest(_ point: CGPoint, with event: UIEvent?) -> UIView? {
        for id in order.reversed() {
            guard let view = views[id], view.takesTouches,
                  view.frame.contains(point) else { continue }
            return view.hitTest(convert(point, to: view), with: event) ?? view
        }
        return nil
    }
}

/// One surface: the glass, and the page's text, icons and tap targets on it.
final class GlassSurfaceView: UIView {
    var onPress: ((Int) -> Void)?
    private(set) var takesTouches = false
    var morphs: Bool { surface?.morphs ?? false }

    private let glass = UIVisualEffectView()
    private let scroll = UIScrollView()
    private var partViews: [UIView] = []
    private var surface: GlassSurface?
    private var materialized = false
    private var effect: UIGlassEffect?
    private var placed = false
    /// The glass stays up through a swap until this time.
    private var holdGlassUntil: CFTimeInterval = 0
    /// The morph in flight, if any; a newer one replaces it.
    private var morph = 0

    override init(frame: CGRect) {
        super.init(frame: frame)
        backgroundColor = .clear
        addSubview(glass)
        scroll.backgroundColor = .clear
        scroll.showsVerticalScrollIndicator = false
        scroll.alwaysBounceVertical = false
        scroll.contentInsetAdjustmentBehavior = .never
        glass.contentView.addSubview(scroll)
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { fatalError("init(coder:) is not used") }

    func apply(_ next: GlassSurface) {
        let previous = surface
        if next.morphs, let previous, previous.member != next.member {
            swap()
        }
        surface = next
        takesTouches = next.interactive && next.opacity > 0.5
        overrideUserInterfaceStyle = next.dark ? .dark : .light
        if previous?.interactive != next.interactive || effect == nil {
            let effect = UIGlassEffect(style: .regular)
            effect.isInteractive = next.interactive
            self.effect = effect
            if materialized { glass.effect = effect }
        }
        // The page fades a surface in and out on its own clock: the text
        // follows it, and the glass materializes once it is mostly there.
        scroll.alpha = next.opacity
        // The incoming element fades in from nothing as the outgoing text
        // fades out; the glass stays up between them.
        let show = next.opacity > 0.35 || CACurrentMediaTime() < holdGlassUntil
        if show != materialized {
            materialized = show
            UIView.animate(withDuration: 0.25) {
                self.glass.effect = show ? self.effect : nil
            }
        }
        scroll.isScrollEnabled = next.contentHeight != nil
        buildParts(
            next.parts,
            changed: partViews.count != next.parts.count || !Self.sameKinds(previous?.parts ?? [], next.parts)
        )
    }

    func place(in frame: CGRect, scale: CGFloat) {
        guard let surface else { return }
        // Where the glass shows now, mid-morph included, on screen.
        let shown = (glass.layer.presentation()?.frame ?? glass.frame)
            .offsetBy(dx: self.frame.minX, dy: self.frame.minY)
        let resized = abs(frame.width - self.frame.width) > 1 || abs(frame.height - self.frame.height) > 1
        let morphs = surface.morphs && placed && resized
        // The text goes where the page draws it at once; only the glass moves.
        self.frame = frame
        placed = true
        let radius = surface.radius * scale
        glass.cornerConfiguration = radius >= min(bounds.width, bounds.height) / 2 - 0.5
            ? .capsule()
            : .uniformCorners(radius: .fixed(radius))
        if morphs {
            // The glass springs from where it showed to its new shape. The
            // text rides inside it, so it moves the other way on the same
            // spring and holds still on screen while it crossfades.
            let start = shown.offsetBy(dx: -frame.minX, dy: -frame.minY)
            UIView.performWithoutAnimation {
                glass.frame = start
                scroll.frame = CGRect(origin: CGPoint(x: -start.minX, y: -start.minY), size: bounds.size)
            }
            morph += 1
            let current = morph
            // The new text is laid out at its final place, so the glass
            // reveals it as it grows instead of the text running past it.
            glass.contentView.clipsToBounds = true
            UIView.animate(
                withDuration: 0.35, delay: 0, usingSpringWithDamping: 0.86, initialSpringVelocity: 0,
                options: [.allowUserInteraction]
            ) {
                self.glass.frame = self.bounds
                self.scroll.frame = CGRect(origin: .zero, size: self.bounds.size)
            } completion: { _ in
                if self.morph == current {
                    self.morph = 0
                    self.glass.contentView.clipsToBounds = false
                }
            }
        } else if morph == 0 {
            glass.frame = bounds
            scroll.frame = glass.contentView.bounds
        }
        scroll.layer.cornerRadius = radius
        scroll.layer.cornerCurve = .continuous
        scroll.clipsToBounds = surface.contentHeight != nil
        scroll.contentSize = CGSize(width: bounds.width, height: (surface.contentHeight ?? surface.frame.height) * scale)
        for (view, part) in zip(partViews, surface.parts) {
            layout(view, part, scale: scale)
        }
    }

    /// The page swapped this glass's element for the next one: copies of the
    /// old text and icons fade out where they stood, above the glass, while
    /// the glass springs to the new element's shape (`place`) and its own
    /// labels take the new text as the page fades it in. (A snapshot of views
    /// inside glass comes out blank, and labels added to glass mid-spring
    /// don't draw until it settles, so the labels stay and copies leave.)
    private func swap() {
        holdGlassUntil = CACurrentMediaTime() + 0.5
        guard let host = superview, scroll.alpha > 0.01 else { return }
        let fading = UIView(frame: scroll.convert(scroll.bounds, to: host))
        fading.isUserInteractionEnabled = false
        fading.alpha = scroll.alpha
        for view in partViews {
            let copy: UIView
            if let label = view as? UILabel {
                let text = UILabel()
                text.numberOfLines = label.numberOfLines
                text.lineBreakMode = label.lineBreakMode
                text.attributedText = label.attributedText
                copy = text
            } else if let image = view as? UIImageView {
                let icon = UIImageView(image: image.image)
                icon.tintColor = image.tintColor
                icon.contentMode = image.contentMode
                copy = icon
            } else {
                continue
            }
            copy.frame = view.frame.offsetBy(dx: -scroll.contentOffset.x, dy: -scroll.contentOffset.y)
            fading.addSubview(copy)
        }
        host.insertSubview(fading, aboveSubview: self)
        UIView.animate(withDuration: 0.2, delay: 0, options: [.curveEaseOut]) {
            fading.alpha = 0
        } completion: { _ in
            fading.removeFromSuperview()
        }
    }

    /// Fades the glass away, then leaves.
    func dematerialize() {
        takesTouches = false
        UIView.animate(withDuration: 0.2, animations: {
            self.glass.effect = nil
            self.scroll.alpha = 0
        }, completion: { _ in self.removeFromSuperview() })
    }

    // MARK: Parts

    private static func sameKinds(_ a: [GlassSurface.Part], _ b: [GlassSurface.Part]) -> Bool {
        a.count == b.count && zip(a, b).allSatisfy { kind($0) == kind($1) }
    }

    private static func kind(_ part: GlassSurface.Part) -> Int {
        switch part {
        case .text: 0
        case .icon: 1
        case .fill: 2
        case .press: 3
        }
    }

    private func buildParts(_ parts: [GlassSurface.Part], changed: Bool) {
        if changed {
            partViews.forEach { $0.removeFromSuperview() }
            partViews = parts.map { part in
                let view: UIView = switch part {
                case .text: UILabel()
                case .icon: UIImageView()
                case .fill: UIView()
                case .press: GlassPress()
                }
                scroll.addSubview(view)
                return view
            }
            // Tap targets above the text and icons they cover.
            for view in partViews where view is GlassPress { scroll.bringSubviewToFront(view) }
        }
        for (view, part) in zip(partViews, parts) { configure(view, part) }
    }

    private func configure(_ view: UIView, _ part: GlassSurface.Part) {
        switch part {
        case let .text(rect, text):
            guard let label = view as? UILabel else { return }
            label.numberOfLines = text.wraps ? 0 : 1
            label.lineBreakMode = text.wraps ? .byWordWrapping : .byClipping
            let line = text.lineHeight ?? text.size * 1.3
            label.attributedText = Self.attributed(text, multiline: rect.height > line * 1.5)
        case let .icon(_, name, color):
            guard let image = view as? UIImageView else { return }
            image.image = Icon.image(Icon.bold(name))?.withRenderingMode(.alwaysTemplate)
            image.tintColor = color
            image.contentMode = .scaleAspectFit
        case let .fill(_, color, radius):
            view.backgroundColor = color
            view.layer.cornerRadius = radius
            view.isUserInteractionEnabled = false
        case let .press(_, id, label):
            guard let press = view as? GlassPress else { return }
            press.id = id
            press.accessibilityLabel = label
            press.onPress = { [weak self] id in self?.onPress?(id) }
        }
    }

    private func layout(_ view: UIView, _ part: GlassSurface.Part, scale: CGFloat) {
        func scaled(_ rect: CGRect) -> CGRect {
            CGRect(x: rect.minX * scale, y: rect.minY * scale, width: rect.width * scale, height: rect.height * scale)
        }
        switch part {
        case let .text(rect, text):
            // Native text runs a hair wider and taller than WebKit's at
            // times; the spare room keeps it from clipping, and the label
            // centres its text in the extra height.
            var frame = scaled(rect).insetBy(dx: 0, dy: -4)
            let spare: CGFloat = 6
            frame.size.width += spare
            switch text.align {
            case .center: frame.origin.x -= spare / 2
            case .right: frame.origin.x -= spare
            default: break
            }
            view.frame = frame
        case let .icon(rect, _, _), let .fill(rect, _, _), let .press(rect, _, _):
            view.frame = scaled(rect)
        }
    }

    private static func attributed(_ text: GlassSurface.GlassText, multiline: Bool) -> NSAttributedString {
        let font = font(text.font, size: text.size, weight: text.weight)
        let paragraph = NSMutableParagraphStyle()
        paragraph.alignment = text.align
        paragraph.lineBreakMode = text.wraps ? .byWordWrapping : .byClipping
        var attributes: [NSAttributedString.Key: Any] = [
            .font: font,
            .foregroundColor: text.color,
            .kern: text.letterSpacing,
        ]
        // One line centres itself in the label, as CSS centres it in its
        // line box. Only wrapped lines need the page's spacing between them.
        if multiline, let lineHeight = text.lineHeight, lineHeight > 0 {
            paragraph.minimumLineHeight = lineHeight
            paragraph.maximumLineHeight = lineHeight
            // CSS centres the glyphs in the line; UIKit sits them on its floor.
            attributes[.baselineOffset] = (lineHeight - font.lineHeight) / 4
        }
        attributes[.paragraphStyle] = paragraph
        return NSAttributedString(string: text.text, attributes: attributes)
    }

    /// The first family in the page's list the phone has. The site's Georgia
    /// Pro and its serif fallbacks draw in the phone's Georgia, its sans in
    /// the system font, and its mono in the system's monospaced font.
    static func font(_ families: [String], size: CGFloat, weight: Int) -> UIFont {
        let bold = weight >= 600
        let systemWeight: UIFont.Weight = switch weight {
        case ..<350: .light
        case ..<450: .regular
        case ..<550: .medium
        case ..<650: .semibold
        default: .bold
        }
        func georgia() -> UIFont {
            UIFont(name: bold ? "Georgia-Bold" : "Georgia", size: size) ?? .systemFont(ofSize: size, weight: systemWeight)
        }
        for family in families {
            let key = family.lowercased()
            if key.contains("mono") {
                return .monospacedSystemFont(ofSize: size, weight: systemWeight)
            }
            if ["-apple-system", "system-ui", "sans-serif", "blinkmacsystemfont", "ui-sans-serif"].contains(key)
                || key.hasPrefix("sf pro") || key.hasPrefix("geist") {
                return .systemFont(ofSize: size, weight: systemWeight)
            }
            if key == "serif" || key.hasPrefix("georgia") || key == "ui-serif" {
                return georgia()
            }
            let descriptor = UIFontDescriptor(fontAttributes: [.family: family])
            let font = UIFont(descriptor: descriptor, size: size)
            if font.familyName.caseInsensitiveCompare(family) == .orderedSame {
                guard bold, let heavy = descriptor.withSymbolicTraits(.traitBold) else { return font }
                return UIFont(descriptor: heavy, size: size)
            }
        }
        return georgia()
    }
}

/// A tap target over a link or button the page drew. The interactive glass
/// around it answers the touch.
final class GlassPress: UIControl {
    var id = 0
    var onPress: ((Int) -> Void)?

    override init(frame: CGRect) {
        super.init(frame: frame)
        isAccessibilityElement = true
        accessibilityTraits = .button
        addTarget(self, action: #selector(pressed), for: .touchUpInside)
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { fatalError("init(coder:) is not used") }

    @objc private func pressed() {
        onPress?(id)
    }
}
