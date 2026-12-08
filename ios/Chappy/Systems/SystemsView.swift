import SwiftUI
import UIKit

/// The Systems tab: chappyasel.com/systems drawn natively, in the site's
/// Daylight design (Georgia, its inks and accents, the sky band). Books and
/// site pages it links to open live on this tab's stack.
struct SystemsView: View {
    @State private var navigation = SystemsNavigation.shared

    var body: some View {
        NavigationStack(path: $navigation.path) {
            SystemsPageView()
                .navigationDestination(for: SystemsPage.self) { page in
                    // The manual's link to the routine stays on this stack.
                    BookPageView(page: BooksPage(url: page.url, stack: .systems))
                }
        }
    }
}

private struct SystemsPageView: View {
    @State private var store = SystemsStore.shared
    @State private var navigation = SystemsNavigation.shared
    /// Whether the hero's title has scrolled under the bar.
    @State private var folded = false
    /// The status bar and nav bar's height over the page, which the sky
    /// reaches up behind.
    @State private var topInset: CGFloat = 0
    @State private var isVisible = false
    @Environment(\.scenePhase) private var scenePhase
    private static let top = "systems-top"

    private var manifest: SystemsManifest { .shared }

    var body: some View {
        ScrollViewReader { proxy in
            ScrollView {
                if let data = store.data {
                    VStack(spacing: 0) {
                        Hero(data: data, topInset: topInset).id(Self.top)
                        VStack(alignment: .leading, spacing: 56) {
                            ForEach(data.sections) { SectionView(section: $0) }
                        }
                        .padding(.horizontal, 16)
                        .padding(.top, 44)
                        Horizon().padding(.top, 80)
                    }
                } else {
                    ContentUnavailableView {
                        Label("Can't Load Personal Systems", systemImage: "wifi.slash")
                    } description: {
                        Text("Pull down to try again.")
                    }
                    .padding(.top, 160)
                }
            }
            .scrollIndicators(.hidden)
            // Text fades into a blur under the bar and tab bar, never a hard
            // edge. Over the sky at the top there's nothing to blur, so the
            // bar shows only once the hero's title has gone under it.
            .scrollEdgeEffectStyle(.soft, for: .all)
            .scrollEdgeEffectHidden(!folded, for: .top)
            .onScrollGeometryChange(for: Bool.self) { scroll in
                scroll.contentOffset.y + scroll.contentInsets.top > 150
            } action: { _, now in
                withAnimation(.easeInOut(duration: 0.2)) { folded = now }
            }
            .onScrollGeometryChange(for: CGFloat.self) { $0.contentInsets.top } action: { _, now in
                topInset = now
            }
            .onChange(of: navigation.scrollRequests, initial: true) {
                guard let target = navigation.takeScrollTarget() else { return }
                // After the folds around it have opened (240 ms).
                Task {
                    try? await Task.sleep(for: .milliseconds(300))
                    withAnimation(.easeInOut(duration: 0.35)) { proxy.scrollTo(target, anchor: .top) }
                }
            }
            .onChange(of: navigation.scrollToTopRequests) {
                withAnimation { proxy.scrollTo(Self.top, anchor: .top) }
            }
        }
        .background(GroundWash().ignoresSafeArea())
        .refreshable { await store.refresh() }
        .environment(\.openURL, OpenURLAction { SystemsLinks.open($0) })
        .tint(DaylightInk.foreground)
        // The title names the screen in Back's history; the bar shows it,
        // in the serif, only once the hero's own title has scrolled away.
        .navigationTitle(manifest.page.shortTitle)
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .principal) {
                Text(manifest.page.shortTitle)
                    .font(DaylightInk.serif(.headline, bold: true))
                    .foregroundStyle(DaylightInk.foreground)
                    .opacity(folded ? 1 : 0)
            }
            ToolbarItem(placement: .topBarTrailing) {
                SectionsMenu(items: store.data.map(SystemsRules.toc) ?? [])
            }
        }
        .task {
            await store.refreshIfStale()
            // Inline book links draw their covers from the shelf's list.
            await BooksStore.shared.refreshIfStale()
        }
        .onChange(of: store.data?.lastUpdated, initial: true) {
            if let data = store.data { navigation.adopt(data) }
        }
        .onAppear {
            isVisible = true
            SystemsAnalytics.pageShown()
        }
        .onDisappear { isVisible = false }
        .onChange(of: scenePhase) { _, phase in
            if phase == .background { SystemsAnalytics.visitEnded() }
            if phase == .active, isVisible {
                SystemsAnalytics.pageShown()
                Task { await store.refreshIfStale() }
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
    let data: SystemsData
    let topInset: CGFloat

    @ScaledMetric(relativeTo: .title) private var glyph: CGFloat = 28
    private var manifest: SystemsManifest { .shared }

    var body: some View {
        let ink = DaylightInk.skyInk
        VStack(alignment: .leading, spacing: 12) {
            // The gear grows with the title and stays on its first line.
            HStack(alignment: .firstTextBaseline, spacing: 12) {
                Image("ph.\(manifest.page.heroGlyph).duotone")
                    .resizable()
                    .frame(width: glyph, height: glyph)
                    .alignmentGuide(.firstTextBaseline) { $0[.bottom] * 0.85 }
                Text(manifest.page.shortTitle)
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
        .background(DaylightSky().padding(.top, -topInset))
    }
}

/// The page's ground (`.dl-ground-wash`): warm at the top, paper below.
private struct GroundWash: View {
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

/// The skyline standing on the ground under the last section (`SkyFooter`),
/// half a pan cycle out from the hero's.
private struct Horizon: View {
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        GeometryReader { geometry in
            Skyline(viewport: geometry.size.width, phase: 200, reduceMotion: reduceMotion, moonLift: 22)
        }
        .frame(height: max(UIScreen.main.bounds.width * 1.5, 900) * 149.2 / 1440)
        .padding(.top, 48)
        .accessibilityHidden(true)
    }
}

// MARK: - Sections and layers

/// A top-level section (`DaylightSection`): its glyph, serif title and caret
/// over a hairline. Further Reading starts folded.
private struct SectionView: View {
    let section: SystemsSection
    @State private var navigation = SystemsNavigation.shared

    private var isOpen: Bool { navigation.openSections.contains(section.id) }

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
                    } else {
                        BlockList(blocks: section.blocks ?? [], relaxedLists: true).padding(.top, 20)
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
        withAnimation(.timingCurve(0.22, 1, 0.36, 1, duration: 0.24)) { navigation.toggleSection(section.id) }
    }
}

/// The Seven Layers as the site draws them below 640px: an accordion, all
/// folded at first, opening one closes the others (`LayerSections`).
private struct LayersView: View {
    let layers: [SystemsLayer]
    @State private var navigation = SystemsNavigation.shared

    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            ForEach(layers) { layer in
                let open = navigation.openLayer == layer.id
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
                        withAnimation(.timingCurve(0.22, 1, 0.36, 1, duration: 0.24)) { navigation.toggleLayer(layer.id) }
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
    let items: [SystemsTOCItem]
    @State private var navigation = SystemsNavigation.shared

    var body: some View {
        Menu {
            // The rail nests the layers under The Seven Layers; a menu can't
            // indent, so the layers sit in a group of their own.
            ForEach(Array(groups.enumerated()), id: \.offset) { index, group in
                Section(index == 0 ? "Sections" : "") {
                    ForEach(group) { item in
                        Button {
                            if let data = SystemsStore.shared.data {
                                withAnimation(.timingCurve(0.22, 1, 0.36, 1, duration: 0.24)) {
                                    navigation.reveal(item.id, in: data)
                                }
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
                ShareLink(item: SystemsRules.pageURL) {
                    Label { Text("Share") } icon: { Image(Icon.bold("Export")) }
                }
                Button { UIPasteboard.general.url = SystemsRules.pageURL } label: {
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
