import SafariServices
import SwiftUI
import UIKit

/// Where a tap on a link in the page goes, as the web tabs route their link
/// taps: a section opens and scrolls in place, a book pushes its page on this
/// stack, another section of the site switches tabs, a site page with no tab
/// pushes here, and anything else opens in a Safari sheet.
@MainActor
enum SystemsLinks {
    static let scheme = "chappy-systems"
    static var underline: Text.LineStyle { .init(pattern: .solid, color: DaylightInk.muted.opacity(0.25)) }

    static func sectionURL(_ id: String) -> URL { URL(string: "\(scheme)://section/\(id)")! }
    static func statusURL(_ status: String) -> URL { URL(string: "\(scheme)://status/\(status)")! }

    static func open(_ url: URL, in doc: DaylightDoc) -> OpenURLAction.Result {
        let navigation = SystemsNavigation.shared
        if url.scheme == scheme {
            if url.host == "section" {
                doc.folds.reveal(url.lastPathComponent, in: doc.data)
            }
            return .handled
        }
        if let link = BooksLink(url) {
            if case .book(let book) = link {
                navigation.push(book)
            } else {
                SiteBrowser.show(url)
            }
            return .handled
        }
        if SiteTab.owning(url) == .systems {
            navigation.open(url)
            return .handled
        }
        if let host = url.host?.lowercased(), SiteTab.isSiteHost(host) {
            if !SiteBrowser.show(url) { navigation.push(url) }
            return .handled
        }
        presentSafari(url)
        return .handled
    }

    static func presentSafari(_ url: URL) {
        guard url.scheme == "https" || url.scheme == "http",
              let scene = UIApplication.shared.connectedScenes.first as? UIWindowScene,
              var top = scene.keyWindow?.rootViewController else { return }
        while let next = top.presentedViewController { top = next }
        top.present(SFSafariViewController(url: url), animated: true)
    }
}

// MARK: - Block lists

/// A run of blocks with the site's vertical rhythm (`.dl-prose` in
/// daylight.css): 12pt between blocks, 6pt between list and dropdown rows,
/// more above a heading.
struct BlockList: View {
    let blocks: [NotionBlock]
    var relaxedLists = false
    /// The gap between ordinary blocks (a list item's tail uses 6).
    var gap: CGFloat = 12

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            ForEach(Array(blocks.enumerated()), id: \.offset) { index, block in
                BlockView(block: block, relaxedLists: relaxedLists)
                    .padding(.top, index == 0 ? 0 : spacing(before: index))
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private func spacing(before index: Int) -> CGFloat {
        let block = blocks[index], previous = blocks[index - 1]
        if case .heading(let level, _, _) = block { return level == 2 ? 36 : 28 }
        if case .heading = previous { return 8 }
        if block.isRow && previous.isRow { return 6 }
        return gap
    }
}

private extension NotionBlock {
    var isRow: Bool {
        switch self {
        case .bulletedList, .numberedList, .toggle: true
        default: false
        }
    }
}

extension EnvironmentValues {
    /// The ink for prose drawn over the sky (the hero's intro and quote).
    @Entry var proseInk: Color? = nil
}

struct BlockView: View {
    let block: NotionBlock
    var relaxedLists = false
    @State private var inline = SystemsInline.shared
    @Environment(\.proseInk) private var proseInk

    private func writer(style: Font.TextStyle = .body, heavy: Bool = false, ink: Color? = nil) -> RunText {
        RunText(style: style, heavy: heavy, ink: proseInk ?? ink ?? DaylightInk.foreground, glyphInk: proseInk)
    }

    var body: some View {
        let _ = inline.version
        switch block {
        case .paragraph(let runs):
            Prose(text: writer().text(runs))
        case .heading(let level, let runs, let id):
            Prose(text: writer(style: level == 2 ? .title2 : .title3, heavy: true).text(runs),
                  spacing: 3)
                .systemsAnchor(id)
        case .callout(let icon, let color, let content):
            Callout(icon: icon, color: color, content: content)
        case .toggle(let toggle):
            DropdownView(toggle: toggle, relaxedLists: relaxedLists)
        case .bulletedList(let items):
            ListView(items: items, start: nil, relaxed: relaxedLists)
        case .numberedList(let start, let items):
            ListView(items: items, start: start ?? 1, relaxed: relaxedLists)
        case .image(let image):
            PrintView(image: image)
        case .divider:
            Rectangle().fill(DaylightInk.muted.opacity(0.1)).frame(height: 1)
        case .quote(let runs):
            HStack(alignment: .top, spacing: 14) {
                Rectangle().fill(DaylightInk.muted.opacity(0.2)).frame(width: 2)
                Prose(text: writer(ink: DaylightInk.muted).text(runs.map { var run = $0; run.italic = true; return run }))
            }
            .fixedSize(horizontal: false, vertical: true)
        case .table(let headers, let rows):
            TableView(headers: headers, rows: rows)
        case .unknown:
            EmptyView()
        }
    }
}

extension View {
    /// The scroll target for a deep link, a little above the view so the
    /// target lands with room under the bar, as the site's `scroll-mt-24`
    /// clears its sticky rail.
    func systemsAnchor(_ id: String?) -> some View {
        overlay(alignment: .top) {
            if let id {
                Color.clear
                    .frame(height: 1)
                    .alignmentGuide(.top) { _ in 16 }
                    .id(id)
                    .accessibilityHidden(true)
            }
        }
    }
}

/// Running text at the site's 1.6 line height.
struct Prose: View {
    let text: Text
    var spacing: CGFloat = 7

    var body: some View {
        text
            .lineSpacing(spacing)
            .fixedSize(horizontal: false, vertical: true)
            .frame(maxWidth: .infinity, alignment: .leading)
    }
}

// MARK: - Lists

private struct ListView: View {
    let items: [[NotionBlock]]
    /// Nil for bullets, else the first number.
    let start: Int?
    let relaxed: Bool

    var body: some View {
        VStack(alignment: .leading, spacing: relaxed ? 10 : 6) {
            ForEach(Array(items.enumerated()), id: \.offset) { index, item in
                ListItemView(item: item, marker: marker(index), relaxed: relaxed, gutter: gutter)
            }
        }
    }

    private func marker(_ index: Int) -> String? { start.map { "\($0 + index)." } }

    /// Room for the marker: two-digit numbers need more (daylight.css gives a
    /// list that reaches ten 1.75rem).
    private var gutter: CGFloat {
        guard let start else { return 16 }
        return start + items.count - 1 >= 10 ? 28 : 20
    }
}

private struct ListItemView: View {
    let item: [NotionBlock]
    let marker: String?
    let relaxed: Bool
    let gutter: CGFloat
    @Environment(\.proseInk) private var proseInk

    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: 6) {
            Text(verbatim: marker ?? "\u{2022}")
                .font(DaylightInk.serif(.body))
                .foregroundStyle(DaylightInk.muted.opacity(0.4))
                .monospacedDigit()
                .frame(width: gutter, alignment: .trailing)
            VStack(alignment: .leading, spacing: 6) {
                if let first = item.first {
                    if case .paragraph(let runs) = first {
                        Prose(text: RunText(secondary: true, ink: proseInk ?? DaylightInk.foreground, glyphInk: proseInk).text(runs))
                    } else {
                        BlockView(block: first, relaxedLists: relaxed)
                    }
                }
                if item.count > 1 {
                    BlockList(blocks: Array(item.dropFirst()), relaxedLists: relaxed, gap: 6)
                }
            }
        }
    }
}

// MARK: - Dropdowns

private struct StatusShown: Identifiable {
    let status: String
    var id: String { status }
}

/// A Notion dropdown (NotionToggle): the site's caret, the title with its
/// arrow and status dot, and the body indented under it. A dropdown with an
/// anchor keeps its state in `SystemsNavigation`, so a deep link can open it.
struct DropdownView: View {
    let toggle: NotionBlock.Toggle
    var relaxedLists = false
    @State private var navigation = SystemsNavigation.shared
    @Environment(\.daylightDoc) private var doc
    @State private var localOpen = false
    @State private var status: StatusShown?
    @Environment(\.openURL) private var openURL

    private var isOpen: Bool {
        toggle.id.map { navigation.folds(doc).openToggles.contains($0) } ?? localOpen
    }

    private var isNote: Bool { toggle.variant == "note" }
    private var style: Font.TextStyle { isNote ? .subheadline : .body }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack(alignment: .top, spacing: 8) {
                Caret(open: isOpen, lineHeight: UIFontMetrics(forTextStyle: style.uiStyle).scaledValue(for: DaylightInk.size(of: style)) * 1.6)
                Prose(text: title)
            }
            .contentShape(Rectangle())
            .onTapGesture { flip() }
            .environment(\.openURL, OpenURLAction { url in
                if url.scheme == SystemsLinks.scheme, url.host == "status" {
                    status = StatusShown(status: url.lastPathComponent)
                    return .handled
                }
                openURL(url)
                return .handled
            })
            .popover(item: $status) { shown in
                Text(SystemsRules.statusLabel(shown.status))
                    .font(DaylightInk.serif(.subheadline))
                    .padding(.horizontal, 12)
                    .padding(.vertical, 8)
                    .presentationCompactAdaptation(.popover)
            }
            .contextMenu { if let id = toggle.id { SectionLinkMenu(id: id) } }
            .accessibilityElement(children: .combine)
            .accessibilityAddTraits(.isButton)
            .accessibilityValue(toggle.status.map(SystemsRules.statusLabel) ?? "")
            .accessibilityHint(isOpen ? "Folds" : "Opens")

            if isOpen {
                BlockList(blocks: toggle.children, relaxedLists: relaxedLists)
                    .padding(.leading, 24)
                    .padding(.top, 6)
                    .padding(.bottom, 12)
                    .transition(.opacity.combined(with: .move(edge: .top)))
            }
        }
        .foregroundStyle(isNote ? DaylightInk.muted : DaylightInk.foreground)
        .clipped()
        .systemsAnchor(toggle.id)
    }

    private func flip() {
        UIImpactFeedbackGenerator(style: .light).impactOccurred()
        withAnimation(.timingCurve(0.22, 1, 0.36, 1, duration: 0.24)) {
            if let id = toggle.id { navigation.folds(doc).toggleDropdown(id) } else { localOpen.toggle() }
        }
    }

    private var title: Text {
        let ink = isNote ? DaylightInk.muted : DaylightInk.foreground
        let pieces = SystemsRules.splitToggleTitle(toggle.title, status: toggle.status).map { segment -> Text in
            switch segment {
            case .run(let run, let soft):
                let writer = RunText(style: style, secondary: soft, ink: ink)
                return writer.piece(SystemsRules.classify(run, secondary: soft))
            case .arrow:
                let scaled = UIFontMetrics(forTextStyle: .body).scaledValue(for: 15)
                return Text("\u{2009}\(RunText().glyph(Icon.bold("ArrowRight"), color: DaylightInk.muted, size: scaled, opacity: 0.55))\u{2009}")
            case .dot(let status):
                var dot = AttributedString("\u{00A0}\u{25CF}")
                dot.swiftUI.font = .system(.caption2)
                dot.swiftUI.foregroundColor = SystemsRules.statusColor(status)
                dot.link = SystemsLinks.statusURL(status)
                return Text(dot).baselineOffset(1)
            }
        }
        return RunText().join(pieces)
    }
}

/// The site's disclosure caret: Phosphor's bold CaretRight, turning to point
/// down when open, centred on the first line.
struct Caret: View {
    let open: Bool
    let lineHeight: CGFloat
    var size: CGFloat = 14

    var body: some View {
        Image(Icon.bold("CaretRight"))
            .resizable()
            .frame(width: size, height: size)
            .foregroundStyle(DaylightInk.muted.opacity(0.8))
            .rotationEffect(.degrees(open ? 90 : 0))
            .animation(.easeOut(duration: 0.2), value: open)
            .frame(height: lineHeight)
    }
}

/// Copy Link and Share for one anchor, with the link the site's copy button
/// makes (`sectionShareUrl`).
struct SectionLinkMenu: View {
    let id: String
    @Environment(\.daylightDoc) private var doc

    var body: some View {
        let url = doc.shareURL(id)
        Button { UIPasteboard.general.url = url } label: {
            Label { Text("Copy Link") } icon: { Image(Icon.bold("Link")) }
        }
        ShareLink(item: url) {
            Label { Text("Share") } icon: { Image(Icon.bold("Export")) }
        }
    }
}

// MARK: - Callout, image, table

private struct Callout: View {
    let icon: String
    let color: String
    let content: [NotionBlock]

    private var manifest: SystemsManifest { .shared }

    private var isRecap: Bool {
        if case .heading(_, _, let id) = content.first { return id == manifest.callouts.recapId }
        return false
    }

    private var border: Color {
        if let paint = manifest.callouts.borders[color] ?? nil { return DaylightInk.paint(paint) }
        return DaylightInk.border
    }

    var body: some View {
        HStack(alignment: .top, spacing: 12) {
            if !isRecap {
                if let mapped = manifest.callouts.icons[icon.trimmingCharacters(in: .whitespaces)] {
                    Image("ph.\(mapped.glyph).duotone")
                        .resizable()
                        .frame(width: 18, height: 18)
                        .foregroundStyle(mapped.accent.flatMap(DaylightInk.accent) ?? DaylightInk.muted)
                        .padding(.top, 3)
                } else {
                    Text(icon).font(.body).padding(.top, 2)
                }
            }
            BlockList(blocks: content)
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 14)
        .background(DaylightInk.muted.opacity(0.06), in: RoundedRectangle(cornerRadius: 8))
        .overlay {
            if isRecap {
                ZStack {
                    RoundedRectangle(cornerRadius: 8).strokeBorder(border, lineWidth: 1)
                    RoundedRectangle(cornerRadius: 6).strokeBorder(border, lineWidth: 1).padding(2)
                }
            } else {
                RoundedRectangle(cornerRadius: 8).strokeBorder(border, lineWidth: 1)
            }
        }
    }
}

/// A picture framed as the site frames its prints (`.dl-print`): mat,
/// frame, soft shadow. A tap opens it full screen.
private struct PrintView: View {
    let image: NotionBlock.Image
    @State private var inline = SystemsInline.shared
    @State private var zoomed = false
    @Environment(\.colorScheme) private var scheme

    private var source: URL? {
        guard let path = image.src.addingPercentEncoding(withAllowedCharacters: .alphanumerics) else { return nil }
        return URL(string: "\(SystemsManifest.shared.page.origin)/_next/image?url=\(path)&w=1080&q=75")
    }

    var body: some View {
        let width = image.width.flatMap { w in image.height.map { SystemsRules.printWidth(width: w, height: $0) } } ?? 320
        let aspect = (image.width ?? 4) / (image.height ?? 3)
        let picture = source.flatMap { inline.remoteImage($0) }
        HStack {
            Spacer(minLength: 0)
            Group {
                if let picture {
                    Image(uiImage: picture)
                        .resizable()
                        .colorInvertIf(image.invert && scheme == .dark)
                } else {
                    DaylightInk.token("dl-mat")
                }
            }
            .aspectRatio(aspect, contentMode: .fit)
            .frame(maxWidth: width)
            .overlay(Rectangle().strokeBorder(DaylightInk.token("dl-frame", alpha: 0.28), lineWidth: 1))
            .padding(9.6)
            .background(DaylightInk.token("dl-mat"))
            .overlay(RoundedRectangle(cornerRadius: 3).strokeBorder(DaylightInk.token("dl-frame"), lineWidth: 3))
            .shadow(color: .black.opacity(0.12), radius: 1, y: 1)
            .shadow(color: .black.opacity(0.18), radius: 13, y: 10)
            .onTapGesture { if picture != nil { zoomed = true } }
            .accessibilityLabel(image.alt)
            Spacer(minLength: 0)
        }
        .fullScreenCover(isPresented: $zoomed) {
            if let picture { ZoomedImage(image: picture, invert: image.invert && scheme == .dark) }
        }
    }
}

private extension View {
    @ViewBuilder func colorInvertIf(_ invert: Bool) -> some View {
        if invert { self.colorInvert().hueRotation(.degrees(180)) } else { self }
    }
}

/// The picture full screen: pinch to zoom, double tap to fill, swipe down or
/// tap Close to return.
private struct ZoomedImage: View {
    let image: UIImage
    let invert: Bool
    @Environment(\.dismiss) private var dismiss
    @State private var scale: CGFloat = 1
    @GestureState private var pinch: CGFloat = 1
    /// Where earlier drags left the zoomed image; the drag under way adds to it.
    @State private var offset: CGSize = .zero
    @GestureState private var drag: CGSize = .zero

    var body: some View {
        ZStack(alignment: .topTrailing) {
            Color.black.ignoresSafeArea()
            Image(uiImage: image)
                .resizable()
                .scaledToFit()
                .colorInvertIf(invert)
                .scaleEffect(scale * pinch)
                .offset(x: offset.width + drag.width, y: offset.height + drag.height)
                .gesture(MagnifyGesture()
                    .updating($pinch) { value, state, _ in state = value.magnification }
                    .onEnded { value in scale = min(max(scale * value.magnification, 1), 5) })
                .simultaneousGesture(DragGesture()
                    .updating($drag) { value, state, _ in if scale > 1 { state = value.translation } }
                    .onEnded { value in
                        if scale > 1 {
                            offset.width += value.translation.width
                            offset.height += value.translation.height
                        } else {
                            if value.translation.height > 120 { dismiss() }
                            offset = .zero
                        }
                    })
                .onTapGesture(count: 2) {
                    withAnimation(.spring) { scale = scale > 1 ? 1 : 2.5; offset = .zero }
                }
            Button { dismiss() } label: {
                Image(Icon.bold("X")).foregroundStyle(.white).padding(12)
            }
            .glassEffect(.regular.interactive(), in: .circle)
            .padding()
            .accessibilityLabel("Close")
        }
    }
}

private struct TableView: View {
    let headers: [String]
    let rows: [[String: NotionTableCell]]

    var body: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            Grid(alignment: .leading, horizontalSpacing: 16, verticalSpacing: 8) {
                GridRow {
                    ForEach(headers, id: \.self) { Text($0).font(DaylightInk.serif(.subheadline, bold: true)) }
                }
                Divider()
                ForEach(Array(rows.enumerated()), id: \.offset) { _, row in
                    GridRow {
                        ForEach(headers, id: \.self) { header in
                            let cell = row[header]
                            if let link = cell?.link, let url = URL(string: link) {
                                Link(cell?.text ?? "", destination: url).underline()
                            } else {
                                Text(cell?.text ?? "")
                            }
                        }
                    }
                    .font(DaylightInk.serif(.subheadline))
                }
            }
        }
    }
}
