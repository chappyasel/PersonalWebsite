import SwiftUI
import UIKit

/// The Systems tab: the homepage's Personal Systems section, its three
/// document cards, each opening its document (Owner, 2026-12-08). Personal
/// Systems is drawn natively in the site's Daylight design (Georgia, its
/// inks and accents, the sky band); the manual, the routine, and the books
/// and site pages they link to open live on this tab's stack.
struct SystemsView: View {
    @State private var navigation = SystemsNavigation.shared

    var body: some View {
        // Outside the stack, the top safe area is the status bar alone.
        GeometryReader { screen in
            NavigationStack(path: $navigation.path) {
                SystemsCardsView(statusBar: max(screen.safeAreaInsets.top, ScreenEdge.margin))
                    .navigationDestination(for: SystemsPage.self) { page in
                        switch page {
                        case .systems:
                            DaylightPageView(doc: .systems)
                        case .manual:
                            DaylightPageView(doc: .manual)
                        case .routine:
                            DaylightPageView(doc: .routine)
                        case .site(let url):
                            // The manual's link to the routine stays on this stack.
                            BookPageView(page: BooksPage(url: url, stack: .systems))
                        }
                    }
            }
        }
    }
}

/// A Daylight document drawn natively: Personal Systems or the manual.
struct DaylightPageView: View {
    let doc: DaylightDoc
    @State private var systemsStore = SystemsStore.shared
    @State private var manualStore = DocumentStores.manual
    @State private var routineStore = DocumentStores.routine
    @State private var navigation = SystemsNavigation.shared
    /// The status bar and nav bar's height over the page, which the sky
    /// reaches up behind.
    @State private var topInset: CGFloat = 0
    /// What an iPhone Duo's side column takes, which the sky reaches under.
    @State private var sides = EdgeInsets()
    @State private var isVisible = false
    @Environment(\.scenePhase) private var scenePhase
    private static let top = "daylight-top"

    private var folds: DaylightFolds { navigation.folds(doc) }

    /// Read through the stores, so a refresh redraws the page.
    private var data: SystemsData? {
        switch doc {
        case .systems: systemsStore.data
        case .manual: manualStore.data?.asDocument
        case .routine: routineStore.data?.asDocument
        }
    }

    var body: some View {
        ScrollViewReader { proxy in
            ScrollView {
                if let data {
                    VStack(spacing: 0) {
                        Hero(doc: doc, data: data, topInset: topInset, sides: sides).id(Self.top)
                        VStack(alignment: .leading, spacing: 56) {
                            ForEach(data.sections) { SectionView(section: $0) }
                        }
                        .padding(.horizontal, 16)
                        .padding(.top, 44)
                        // No skyline footer (the site's SkyFooter): the tab
                        // bar is the page's foot in the app (Owner, 2026-12-08).
                        .padding(.bottom, 48)
                    }
                } else {
                    ContentUnavailableView {
                        Label("Can't Load \(doc.shortTitle)", systemImage: "wifi.slash")
                    } description: {
                        Text("Pull down to try again.")
                    }
                    .padding(.top, 160)
                }
            }
            .scrollIndicators(.hidden)
            // No fade at the top (Owner, 2026-12-08: "No need for the top
            // fade"); text blurs softly into the tab bar at the bottom.
            .scrollEdgeEffectHidden(true, for: .top)
            .scrollEdgeEffectStyle(.soft, for: .bottom)
            .followsTabBar()
            .onScrollGeometryChange(for: CGFloat.self) { $0.contentInsets.top } action: { _, now in
                topInset = now
            }
            .onChange(of: folds.scrollRequests, initial: true) {
                guard let target = folds.takeScrollTarget() else { return }
                // After the folds around it have opened (240 ms).
                Task {
                    try? await Task.sleep(for: .milliseconds(300))
                    withAnimation(.easeInOut(duration: 0.35)) { proxy.scrollTo(target, anchor: .top) }
                }
            }
            .onChange(of: folds.scrollToTopRequests) {
                withAnimation { proxy.scrollTo(Self.top, anchor: .top) }
            }
        }
        .onGeometryChange(for: EdgeInsets.self) { $0.safeAreaInsets } action: { insets in
            sides = EdgeInsets(top: 0, leading: insets.leading, bottom: 0, trailing: insets.trailing)
        }
        .background(GroundWash().ignoresSafeArea())
        .refreshable { await doc.refresh() }
        .environment(\.daylightDoc, doc)
        .environment(\.openURL, OpenURLAction { SystemsLinks.open($0, in: doc) })
        .tint(DaylightInk.foreground)
        // The title names the screen in Back's history. The bar never shows
        // it: the hero names the page and the tab bar says where you are
        // (Owner, 2026-12-08).
        .navigationTitle(doc.shortTitle)
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .principal) { Color.clear.frame(width: 1, height: 1) }
            ToolbarItem(placement: .topBarTrailing) {
                SectionsMenu(doc: doc, items: (data.map(SystemsRules.toc) ?? []).map { item in
                    var item = item
                    if let label = doc.tocLabels[item.id] { item.label = label }
                    return item
                })
            }
        }
        .task {
            await doc.refreshIfStale()
            // Inline book links draw their covers from the shelf's list.
            await BooksStore.shared.refreshIfStale()
        }
        .onChange(of: data?.lastUpdated, initial: true) {
            if let data { folds.adopt(data) }
        }
        .onAppear {
            isVisible = true
            SystemsAnalytics.pageShown(doc)
        }
        .onDisappear { isVisible = false }
        .onChange(of: scenePhase) { _, phase in
            if phase == .background { SystemsAnalytics.visitEnded() }
            if phase == .active, isVisible {
                SystemsAnalytics.pageShown(doc)
                Task { await doc.refreshIfStale() }
            }
        }
    }
}

// MARK: - Hero

/// The sky band: the Gear and the page's name, the intro and the Hamming
/// quote in sky ink, and when the page was last touched. The site's back
/// link and theme toggle aren't drawn (the tab bar and Settings do their
/// jobs), as `data-app-chrome` hides them in the web tabs.
private struct Hero: View {
    let doc: DaylightDoc
    let data: SystemsData
    let topInset: CGFloat
    let sides: EdgeInsets

    @ScaledMetric(relativeTo: .title) private var glyph: CGFloat = 28

    var body: some View {
        let ink = DaylightInk.skyInk
        VStack(alignment: .leading, spacing: 12) {
            // The gear grows with the title and stays on its first line.
            HStack(alignment: .firstTextBaseline, spacing: 12) {
                Image("ph.\(doc.heroGlyph).duotone")
                    .resizable()
                    .frame(width: glyph, height: glyph)
                    .alignmentGuide(.firstTextBaseline) { $0[.bottom] * 0.85 }
                Text(doc.heroTitle)
                    .font(DaylightInk.serif(.title, bold: true))
                    .accessibilityAddTraits(.isHeader)
            }
            .foregroundStyle(ink)
            BlockList(blocks: data.intro)
                .environment(\.proseInk, ink.opacity(0.95))
            if let updated = SystemsRules.lastUpdatedLabel(data.lastUpdated) {
                Text(updated)
                    .font(DaylightInk.serif(.footnote))
                    .foregroundStyle(ink.opacity(0.8 * 0.6))
                    .padding(.top, 4)
            }
        }
        .shadow(color: DaylightInk.token("dl-sky-top", alpha: 0.55), radius: 7, y: 1)
        .padding(.horizontal, 16)
        // The scroll view starts under the bar; the sky reaches up behind it.
        .padding(.top, 4)
        .padding(.bottom, 160)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(
            DaylightSky()
                .padding(.top, -topInset)
                .padding(.leading, -sides.leading)
                .padding(.trailing, -sides.trailing)
        )
        // A bounce past the top shows more sky, never the paper behind it
        // (Owner, 2026-12-08: padding popped in over the top and vanished
        // once the bounce settled).
        .background(alignment: .top) {
            DaylightInk.token("dl-sky-top")
                .frame(height: 2000)
                .padding(.leading, -sides.leading)
                .padding(.trailing, -sides.trailing)
                .offset(y: -topInset - 2000 + 1)
        }
    }
}

/// The page's ground (`.dl-ground-wash`): warm at the top, paper below.
struct GroundWash: View {
    var body: some View {
        LinearGradient(
            stops: [
                .init(color: DaylightInk.token("dl-arc0"), location: 0),
                .init(color: DaylightInk.token("dl-arc1"), location: 0.2),
                .init(color: DaylightInk.token("dl-arc2"), location: 0.5),
            ],
            startPoint: .top, endPoint: .bottom
        )
    }
}

// MARK: - Sections and layers

/// A top-level section (`DaylightSection`): its glyph, serif title and caret
/// over a hairline. Further Reading starts folded.
private struct SectionView: View {
    let section: SystemsSection
    @State private var navigation = SystemsNavigation.shared
    @Environment(\.daylightDoc) private var doc

    private var folds: DaylightFolds { navigation.folds(doc) }
    private var isOpen: Bool { folds.openSections.contains(section.id) }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: 12) {
                SectionGlyph(id: section.id, emoji: section.icon, size: 22, style: .title2)
                Text(section.title)
                    .font(DaylightInk.serif(.title2, bold: true))
                    .foregroundStyle(DaylightInk.foreground)
                    .accessibilityAddTraits(.isHeader)
                Spacer(minLength: 8)
                Caret(open: isOpen, lineHeight: 28)
            }
            .padding(.bottom, 10)
            .overlay(alignment: .bottom) {
                Rectangle().fill(DaylightInk.border.opacity(0.8)).frame(height: 1)
            }
            .contentShape(Rectangle())
            .onTapGesture { flip() }
            .contextMenu { SectionLinkMenu(id: section.id) }
            .accessibilityElement(children: .combine)
            .accessibilityAddTraits(.isButton)
            .accessibilityHint(isOpen ? "Folds" : "Opens")

            if isOpen {
                Group {
                    if let layers = section.layers {
                        LayersView(layers: layers)
                    } else if let routine = section.routine {
                        RoutineSectionBody(content: routine, prose: section.blocks ?? []).padding(.top, 12)
                    } else {
                        // Only Systems' sections space their list rows out
                        // (SystemsSection passes relaxedLists); the manual's don't.
                        BlockList(blocks: section.blocks ?? [], relaxedLists: doc == .systems).padding(.top, 20)
                    }
                }
                .transition(.opacity.combined(with: .move(edge: .top)))
            }
        }
        .clipped()
        .systemsAnchor(section.id)
    }

    private func flip() {
        UIImpactFeedbackGenerator(style: .light).impactOccurred()
        withAnimation(.timingCurve(0.22, 1, 0.36, 1, duration: 0.24)) { folds.toggleSection(section.id) }
    }
}

/// The Seven Layers as the site draws them below 640px: an accordion, all
/// folded at first, opening one closes the others (`LayerSections`).
private struct LayersView: View {
    let layers: [SystemsLayer]
    @State private var navigation = SystemsNavigation.shared
    @Environment(\.daylightDoc) private var doc

    private var folds: DaylightFolds { navigation.folds(doc) }

    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            ForEach(layers) { layer in
                let open = folds.openLayer == layer.id
                VStack(alignment: .leading, spacing: 0) {
                    HStack(spacing: 10) {
                        HStack(spacing: 6) {
                            if let number = layer.number {
                                Text(verbatim: "\(number)")
                                    .font(DaylightInk.serif(.subheadline))
                                    .monospacedDigit()
                                    .foregroundStyle(DaylightInk.muted.opacity(0.6))
                                    .frame(width: 12)
                            }
                            SectionGlyph(id: layer.id, emoji: layer.icon, size: 20, style: .title3)
                        }
                        Text(layer.title)
                            .font(DaylightInk.serif(.title3, bold: true))
                            .foregroundStyle(DaylightInk.foreground)
                            .accessibilityAddTraits(.isHeader)
                        Spacer(minLength: 8)
                        Caret(open: open, lineHeight: 28)
                    }
                    .padding(.vertical, 14)
                    .contentShape(Rectangle())
                    .onTapGesture {
                        UIImpactFeedbackGenerator(style: .light).impactOccurred()
                        withAnimation(.timingCurve(0.22, 1, 0.36, 1, duration: 0.24)) { folds.toggleLayer(layer.id) }
                    }
                    .contextMenu { SectionLinkMenu(id: layer.id) }
                    .accessibilityElement(children: .combine)
                    .accessibilityAddTraits(.isButton)
                    .accessibilityHint(open ? "Folds" : "Opens")

                    if open {
                        BlockList(blocks: layer.blocks)
                            .padding(.leading, 4)
                            .padding(.top, 4)
                            .padding(.bottom, 20)
                            .transition(.opacity.combined(with: .move(edge: .top)))
                    }
                }
                .clipped()
                .systemsAnchor(layer.id)
            }
        }
    }
}

/// A section or layer's duotone glyph in its accent (`SectionIcon`), or its
/// emoji when the site has no glyph for it.
struct SectionGlyph: View {
    let id: String
    let emoji: String
    let size: CGFloat
    /// The header's text style, for an emoji with no glyph.
    let style: Font.TextStyle

    var body: some View {
        if let asset = SystemsRules.sectionGlyph(id: id, emoji: emoji) {
            Image(asset)
                .resizable()
                .frame(width: size, height: size)
                .foregroundStyle(SystemsRules.accent(forSection: id) ?? DaylightInk.muted.opacity(0.85))
        } else {
            Text(emoji).font(.system(style))
        }
    }
}

// MARK: - Sections menu

/// The bar's one button: the site's Sections rail (every section with its
/// layers under it, in the rail's words), which opens and scrolls to the
/// one picked, then Share and Copy Link for the page.
private struct SectionsMenu: View {
    let doc: DaylightDoc
    let items: [SystemsTOCItem]

    var body: some View {
        Menu {
            // The rail nests the layers under The Seven Layers; a menu can't
            // indent, so the layers sit in a group of their own.
            ForEach(Array(groups.enumerated()), id: \.offset) { index, group in
                Section(index == 0 ? "Sections" : "") {
                    ForEach(group) { item in
                        Button {
                            withAnimation(.timingCurve(0.22, 1, 0.36, 1, duration: 0.24)) {
                                doc.folds.reveal(item.id, in: doc.data)
                            }
                        } label: {
                            Label {
                                Text(item.label)
                            } icon: {
                                if let asset = SystemsRules.sectionGlyph(id: item.id, emoji: item.emoji) {
                                    Image(asset)
                                }
                            }
                        }
                    }
                }
            }
            Section {
                ShareLink(item: doc.pageURL) {
                    Label { Text("Share") } icon: { Image(Icon.bold("Export")) }
                }
                Button { UIPasteboard.general.url = doc.pageURL } label: {
                    Label { Text("Copy Link") } icon: { Image(Icon.bold("Link")) }
                }
            }
        } label: {
            Image(Icon.bold("ListBullets"))
        }
        .accessibilityLabel("Sections")
    }

    /// Runs of sections and runs of layers, in the rail's order.
    private var groups: [[SystemsTOCItem]] {
        items.reduce(into: [[SystemsTOCItem]]()) { groups, item in
            if let last = groups.last?.last, (last.depth == nil) == (item.depth == nil) {
                groups[groups.count - 1].append(item)
            } else {
                groups.append([item])
            }
        }
    }
}
