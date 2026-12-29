import Observation
import SwiftUI

// MARK: - The manifest's cards

extension SystemsManifest {
    /// The homepage's Personal Systems section (`src/app/components/docCards.ts`).
    struct Cards: Decodable, Sendable {
        struct Document: Decodable, Sendable {
            let href, title, glyph, sky, description, data: String
        }
        struct Beat: Decodable, Sendable { let entry, label: String }
        struct Row: Decodable, Sendable { let id, label: String }
        struct Star: Decodable, Sendable { let x, y, alpha: Double }
        struct Stop: Decodable, Sendable {
            let color: String
            let at: Double
        }
        struct Glow: Decodable, Sendable {
            let width, height, x, y: Double
            let stops: [Stop]
        }
        struct Ember: Decodable, Sendable { let width, height, x, y, fade: Double }
        struct Sky: Decodable, Sendable {
            let top, mid, low, ember, ink, silhouette, ggb: String
            let stars: [Star]
            let glow: Glow?
            let lights: Double?
        }
        struct Lights: Decodable, Sendable { let windows, beacons, crown, lamps: String }

        let title, glyph: String
        let order: [String]
        let documents: [String: Document]
        let manualLabels: [String: String]
        let routineBeats: [Beat]
        let routineSections: [Row]
        let morningSuffix: String
        let ember: Ember
        let skies: [String: Sky]
        let lights: Lights
    }
}

/// The cards' rules: which document each is, and what each lists.
enum SystemsCards {
    enum Key: String, CaseIterable, Sendable { case manual, systems, routine }

    static var manifest: SystemsManifest.Cards { SystemsManifest.shared.cards }

    static func document(_ key: Key) -> SystemsManifest.Cards.Document {
        manifest.documents[key.rawValue]!
    }

    static func url(of key: Key) -> URL {
        URL(string: SystemsManifest.shared.page.origin + document(key).href)!
    }

    /// The routine card's four beats, timed from the routine's own timeline
    /// (PersonalSystems.tsx): a beat whose entry is gone drops out.
    static func beats(_ routine: RoutineData) -> [RoutineBeat] {
        let entries = routine.timeline.am + routine.timeline.pm
        return manifest.routineBeats.compactMap { beat in
            guard let entry = entries.first(where: { $0.title == beat.entry }) else { return nil }
            let morning = entry.time.lowercased().hasSuffix(manifest.morningSuffix)
            return RoutineBeat(time: entry.time, label: beat.label, isMorning: morning)
        }
    }

    /// A manual section's row label: the card's shorter name, or the title.
    static func manualLabel(_ section: ManualData.Section) -> String {
        manifest.manualLabels[section.id] ?? section.title
    }
}

struct RoutineBeat: Equatable, Sendable {
    let time, label: String
    let isMorning: Bool
}

// MARK: - The two other documents' data


protocol DatedDocument { var lastUpdated: String { get } }

/// One document's data, `/data/<name>.json` from the live site, saved to
/// Caches so the card draws at launch and offline; a first launch with no
/// connection reads the copy the app was built with (project.yml bundles
/// both). The newer of the saved and bundled copies wins, as for Systems.
@MainActor
@Observable
final class DocumentStore<Document: Decodable & Sendable & DatedDocument> {
    private(set) var data: Document?
    private let name: String
    private var refreshing = false
    private var lastRefresh: Date?

    init(_ key: SystemsCards.Key) {
        name = key.rawValue
        let cached = (try? Data(contentsOf: cacheURL)).flatMap(Self.decode)
        let bundled = Bundle.main.url(forResource: name, withExtension: "json")
            .flatMap { try? Data(contentsOf: $0) }
            .flatMap(Self.decode)
        data = Self.newer(cached, bundled)
    }

    private var cacheURL: URL {
        FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0]
            .appendingPathComponent("\(name).json")
    }

    private static func decode(_ bytes: Data) -> Document? {
        try? JSONDecoder().decode(Document.self, from: bytes)
    }

    static func newer(_ cached: Document?, _ bundled: Document?) -> Document? {
        guard let cached, let bundled else { return cached ?? bundled }
        let picked = SystemsStore.newerDate(cached.lastUpdated, bundled.lastUpdated)
        return picked == .second ? bundled : cached
    }

    func refreshIfStale() async {
        if let lastRefresh, Date().timeIntervalSince(lastRefresh) < 300 { return }
        await refresh()
    }

    func refresh() async {
        guard !refreshing else { return }
        refreshing = true
        defer { refreshing = false }
        let key = SystemsCards.Key(rawValue: name)!
        var request = URLRequest(url: URL(string: SystemsManifest.shared.page.origin + SystemsCards.document(key).data)!)
        request.cachePolicy = .reloadRevalidatingCacheData
        request.timeoutInterval = 20
        guard let (bytes, response) = try? await URLSession.shared.data(for: request),
              (response as? HTTPURLResponse)?.statusCode == 200,
              let fresh = Self.decode(bytes) else { return }
        data = fresh
        lastRefresh = Date()
        try? bytes.write(to: cacheURL, options: .atomic)
    }
}

@MainActor
enum DocumentStores {
    static let manual = DocumentStore<ManualData>(.manual)
    static let routine = DocumentStore<RoutineData>(.routine)
}

// MARK: - The section

/// The tab's first screen: the homepage's Personal Systems section, its
/// heading over the three document cards, each opening its document.
struct SystemsCardsView: View {
    /// The status bar's height. The page starts under it, behind the bar.
    let statusBar: CGFloat

    @State private var systems = SystemsStore.shared
    @State private var manual = DocumentStores.manual
    @State private var routine = DocumentStores.routine
    @ScaledMetric(relativeTo: .title) private var glyph: CGFloat = 28

    @State private var navigation = SystemsNavigation.shared
    private static let top = "cards-top"

    private var cards: SystemsManifest.Cards { SystemsCards.manifest }

    var body: some View {
        ScrollViewReader { proxy in
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    // The heading scrolls away with the cards. Pinned in the
                    // bar it stayed on screen over them (Owner, 2026-12-10).
                    HStack(alignment: .firstTextBaseline, spacing: 10) {
                        Image("ph.\(cards.glyph).duotone").resizable()
                            .frame(width: glyph, height: glyph)
                            .alignmentGuide(.firstTextBaseline) { $0[.bottom] * 0.85 }
                        Text(cards.title)
                            .font(DaylightInk.serif(.title, bold: true))
                            .accessibilityAddTraits(.isHeader)
                            // The bar's unseen title has the same words.
                            .accessibilityIdentifier("systems-cards-heading")
                    }
                    .foregroundStyle(DaylightInk.foreground)
                    .padding(.bottom, 4)
                    // Gone while a document is over the cards, and back as
                    // they return: a swipe back holds the document's Back
                    // button in the bar's row, over where the heading rests.
                    .opacity(navigation.path.isEmpty ? 1 : 0)
                    .animation(.easeOut(duration: 0.25), value: navigation.path.isEmpty)

                    ForEach(cards.order.compactMap(SystemsCards.Key.init(rawValue:)), id: \.self) { key in
                        Button { SystemsNavigation.shared.show(key) } label: { card(key) }
                            .buttonStyle(CardPress())
                    }
                }
                .padding(.horizontal, 16)
                .padding(.top, 8)
                .padding(.bottom, 32)
                .id(Self.top)
            }
            .opensTabBarAtTop()
            .onChange(of: navigation.cardsToTopRequests) {
                withAnimation { proxy.scrollTo(Self.top, anchor: .top) }
            }
        }
        .scrollEdgeEffectHidden(true, for: .top)
        .scrollEdgeEffectStyle(.soft, for: .bottom)
        // The bar stays, empty, and the page starts under the status bar
        // behind it, so the heading rests in the bar's row. A hidden bar here
        // split the bar apart on a swipe back from a document: its Sections
        // button slid away with the page while the back button stayed at the
        // screen's edge (Owner, 2026-12-09).
        .safeAreaPadding(.top, statusBar)
        .ignoresSafeArea(.container, edges: .top)
        .background(GroundWash().ignoresSafeArea())
        .navigationTitle(cards.title)
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .principal) { Color.clear.frame(width: 1, height: 1) }
        }
        .refreshable {
            async let a: Void = systems.refresh()
            async let b: Void = manual.refresh()
            async let c: Void = routine.refresh()
            _ = await (a, b, c)
        }
        .task {
            async let a: Void = systems.refreshIfStale()
            async let b: Void = manual.refreshIfStale()
            async let c: Void = routine.refreshIfStale()
            _ = await (a, b, c)
        }
    }

    @ViewBuilder private func card(_ key: SystemsCards.Key) -> some View {
        switch key {
        case .manual:
            DocCardView(key: key, updated: manual.data?.lastUpdated) {
                RowGrid(rows: (manual.data?.sections ?? []).map {
                    CardRow(id: $0.id, emoji: $0.icon, label: SystemsCards.manualLabel($0))
                })
            }
        case .systems:
            DocCardView(key: key, updated: systems.data?.lastUpdated) {
                RowGrid(rows: (systems.data?.sections.first { $0.layers != nil }?.layers ?? []).map {
                    CardRow(id: $0.id, emoji: $0.icon, label: $0.title)
                })
            }
        case .routine:
            DocCardView(key: key, updated: routine.data?.lastUpdated) {
                VStack(alignment: .leading, spacing: 12) {
                    if let data = routine.data { BeatLine(beats: SystemsCards.beats(data)) }
                    RowGrid(rows: cards.routineSections.map {
                        CardRow(id: $0.id, emoji: "", label: $0.label)
                    })
                }
            }
        }
    }
}

/// A light press: the card dips a little, as the site's TiltCard does on tap.
private struct CardPress: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .scaleEffect(configuration.isPressed ? 0.98 : 1)
            .animation(.easeOut(duration: 0.15), value: configuration.isPressed)
    }
}

// MARK: - One card

/// DocCard: the cover (sky, skyline, glyph, title and description), then
/// the card's own contents and "Last updated".
private struct DocCardView<Contents: View>: View {
    let key: SystemsCards.Key
    let updated: String?
    @ViewBuilder let contents: Contents

    private var document: SystemsManifest.Cards.Document { SystemsCards.document(key) }
    private var sky: SystemsManifest.Cards.Sky { SystemsCards.manifest.skies[document.sky]! }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            cover
            VStack(alignment: .leading, spacing: 12) {
                contents
                if let label = updated.flatMap(SystemsRules.lastUpdatedLabel) {
                    Text(label)
                        .font(DaylightInk.serif(.footnote))
                        .foregroundStyle(DaylightInk.muted.opacity(0.6))
                        .frame(maxWidth: .infinity, alignment: .trailing)
                }
            }
            .padding(16)
        }
        .background(DaylightInk.token("muted", alpha: 0.4), in: RoundedRectangle(cornerRadius: 24, style: .continuous))
        .background(.ultraThinMaterial, in: RoundedRectangle(cornerRadius: 24, style: .continuous))
        .clipShape(RoundedRectangle(cornerRadius: 24, style: .continuous))
        .overlay(
            RoundedRectangle(cornerRadius: 24, style: .continuous)
                .strokeBorder(DaylightInk.foreground.opacity(0.06))
        )
        .shadow(color: .black.opacity(0.07), radius: 7.5, y: 4)
        .contentShape(RoundedRectangle(cornerRadius: 24, style: .continuous))
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(.isButton)
    }

    private var cover: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack(alignment: .firstTextBaseline, spacing: 8) {
                Image("ph.\(document.glyph).duotone").resizable()
                    .frame(width: 20, height: 20)
                    .alignmentGuide(.firstTextBaseline) { $0[.bottom] * 0.82 }
                Text(document.title).font(DaylightInk.serif(.title3, bold: true))
            }
            Text(document.description)
                .font(DaylightInk.serif(.callout))
                .opacity(0.8)
                .fixedSize(horizontal: false, vertical: true)
        }
        .multilineTextAlignment(.leading)
        .foregroundStyle(CardSky.color(sky.ink))
        .shadow(color: .black.opacity(0.35), radius: 6, y: 1)
        .padding(16)
        .frame(maxWidth: .infinity, minHeight: 160, alignment: .topLeading)
        .background { CoverSky(sky: sky) }
        .clipped()
    }
}

/// A cover's sky as DocCard paints it: the gradient, the ember low on the
/// right, the dawn's glow, the stars, then the skyline with its lit windows.
private struct CoverSky: View {
    let sky: SystemsManifest.Cards.Sky

    var body: some View {
        GeometryReader { proxy in
            let size = proxy.size
            let ember = SystemsCards.manifest.ember
            ZStack(alignment: .bottomLeading) {
                LinearGradient(
                    stops: [
                        .init(color: CardSky.color(sky.top), location: 0),
                        .init(color: CardSky.color(sky.mid), location: 0.62),
                        .init(color: CardSky.color(sky.low), location: 1),
                    ],
                    startPoint: .top, endPoint: .bottom
                )
                CardSky.ellipse(
                    in: size, width: ember.width, height: ember.height, x: ember.x, y: ember.y,
                    stops: [(sky.ember, 0), ("#00000000", ember.fade)]
                )
                if let glow = sky.glow {
                    CardSky.ellipse(
                        in: size, width: glow.width, height: glow.height, x: glow.x, y: glow.y,
                        stops: glow.stops.map { ($0.color, $0.at) }
                    )
                }
                ForEach(Array(sky.stars.enumerated()), id: \.offset) { _, star in
                    Circle()
                        .fill(Color.white.opacity(star.alpha))
                        .frame(width: 2, height: 2)
                        .position(x: size.width * star.x / 100, y: size.height * star.y / 100)
                }
                CoverSkyline(sky: sky)
                    .frame(width: size.width, height: size.height * 0.62, alignment: .bottomLeading)
            }
            .frame(width: size.width, height: size.height)
        }
    }
}

/// The skyline at the cover's foot: the whole city across the cover's
/// width, as DocSkyline's symbol fits its strip (`xMinYMax meet`).
private struct CoverSkyline: View {
    let sky: SystemsManifest.Cards.Sky

    var body: some View {
        let lights = SystemsCards.manifest.lights
        ZStack(alignment: .bottomLeading) {
            layer("skyline.base", sky.silhouette)
            layer("skyline.ggb", sky.ggb)
            if let opacity = sky.lights {
                Group {
                    layer("skyline.windows", lights.windows)
                    layer("skyline.beacons", lights.beacons)
                    layer("skyline.crown", lights.crown)
                    layer("skyline.lamps", lights.lamps)
                }
                .opacity(opacity)
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .bottomLeading)
        .allowsHitTesting(false)
    }

    private func layer(_ asset: String, _ hex: String) -> some View {
        Image(asset).resizable().aspectRatio(contentMode: .fit).foregroundStyle(CardSky.color(hex))
    }
}

enum CardSky {
    /// A #rrggbbaa colour from the manifest.
    static func color(_ hex: String) -> Color {
        var value: UInt64 = 0
        Scanner(string: String(hex.dropFirst())).scanHexInt64(&value)
        return Color(
            red: Double((value >> 24) & 0xFF) / 255,
            green: Double((value >> 16) & 0xFF) / 255,
            blue: Double((value >> 8) & 0xFF) / 255,
            opacity: Double(value & 0xFF) / 255
        )
    }

    /// CSS's `radial-gradient(W% H% at X% Y%, …)`: an ellipse whose radii
    /// are W% and H% of the cover, centred at X%, Y%.
    static func ellipse(
        in size: CGSize, width: Double, height: Double, x: Double, y: Double,
        stops: [(String, Double)]
    ) -> some View {
        let rx = size.width * width / 100, ry = size.height * height / 100
        return EllipticalGradient(
            stops: stops.map { .init(color: color($0.0), location: $0.1 / 100) },
            center: .center, startRadiusFraction: 0, endRadiusFraction: 0.5
        )
        .frame(width: rx * 2, height: ry * 2)
        .position(x: size.width * x / 100, y: size.height * y / 100)
    }
}

// MARK: - The cards' contents

private struct CardRow: Identifiable {
    let id: String
    let emoji: String
    let label: String
}

/// A two-column table of contents, each row behind its section's glyph.
private struct RowGrid: View {
    let rows: [CardRow]

    var body: some View {
        LazyVGrid(
            columns: [GridItem(.flexible(), spacing: 16, alignment: .leading),
                      GridItem(.flexible(), spacing: 16, alignment: .leading)],
            alignment: .leading, spacing: 8
        ) {
            ForEach(rows) { row in
                HStack(spacing: 8) {
                    SectionGlyph(id: row.id, emoji: row.emoji, size: 15, style: .subheadline)
                    Text(row.label)
                        .font(DaylightInk.serif(.subheadline))
                        .foregroundStyle(DaylightInk.foreground)
                        .lineLimit(1)
                        .truncationMode(.tail)
                }
            }
        }
    }
}

/// The routine card's timeline: four beats on a line, morning in amber and
/// evening in indigo, the line cut away under each ring.
private struct BeatLine: View {
    let beats: [RoutineBeat]
    @Environment(\.colorScheme) private var scheme

    private func tint(_ morning: Bool) -> Color {
        // yellow-700 / amber-400, indigo-600 / indigo-400 (DailyRoutine.tsx)
        switch (morning, scheme == .dark) {
        case (true, false): Color(red: 0xA1 / 255, green: 0x62 / 255, blue: 0x07 / 255)
        case (true, true): Color(red: 0xFB / 255, green: 0xBF / 255, blue: 0x24 / 255)
        case (false, false): Color(red: 0x4F / 255, green: 0x46 / 255, blue: 0xE5 / 255)
        case (false, true): Color(red: 0x81 / 255, green: 0x8C / 255, blue: 0xF8 / 255)
        }
    }

    var body: some View {
        GeometryReader { proxy in
            let step = proxy.size.width / CGFloat(max(beats.count, 1))
            ZStack(alignment: .topLeading) {
                // The track between each pair of rings.
                ForEach(0..<max(beats.count - 1, 0), id: \.self) { i in
                    LinearGradient(
                        colors: [tint(beats[i].isMorning), tint(beats[i + 1].isMorning)],
                        startPoint: .leading, endPoint: .trailing
                    )
                    .frame(width: max(step - 16, 0), height: 2)
                    .offset(x: step * (CGFloat(i) + 0.5) + 8, y: 7)
                }
                ForEach(Array(beats.enumerated()), id: \.offset) { i, beat in
                    VStack(spacing: 4) {
                        Circle().strokeBorder(tint(beat.isMorning), lineWidth: 2)
                            .frame(width: 16, height: 16)
                            .padding(.bottom, 4)
                        Text(beat.time)
                            .font(.system(.footnote, design: .monospaced).weight(.semibold))
                            .monospacedDigit()
                            .foregroundStyle(tint(beat.isMorning))
                        Text(beat.label)
                            .font(DaylightInk.serif(.footnote))
                            .foregroundStyle(DaylightInk.foreground)
                    }
                    .frame(width: step)
                    .offset(x: step * CGFloat(i))
                }
            }
        }
        .frame(height: 72)
        .accessibilityElement(children: .combine)
    }
}
