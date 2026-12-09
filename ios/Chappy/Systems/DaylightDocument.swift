import Observation
import SwiftUI

/// The Daylight documents the Systems tab draws natively. Each is the same
/// kind of page on the site (`SkyHero`, `DaylightSection`s of Notion blocks,
/// `SkyFooter`), so one page view draws all three, from its own data and
/// folds.
enum DaylightDoc: String, Sendable, CaseIterable {
    case systems, manual, routine

    private var manifest: SystemsManifest { .shared }

    var path: String {
        switch self {
        case .systems: manifest.page.path
        case .manual: manifest.manual.path
        case .routine: manifest.routine.path
        }
    }

    var pageURL: URL { URL(string: manifest.page.origin + path)! }

    /// The link the site's copy button makes for a section (`sectionShareUrl`).
    func shareURL(_ id: String) -> URL {
        var parts = URLComponents(url: pageURL, resolvingAgainstBaseURL: false)!
        parts.queryItems = [URLQueryItem(name: "section", value: id)]
        parts.fragment = id
        return parts.url!
    }

    var heroGlyph: String {
        switch self {
        case .systems: manifest.page.heroGlyph
        case .manual: manifest.manual.heroGlyph
        case .routine: manifest.routine.heroGlyph
        }
    }

    /// The hero's title at phone width.
    var heroTitle: String {
        switch self {
        case .systems: manifest.page.shortTitle
        case .manual: manifest.manual.phoneTitle
        case .routine: manifest.routine.phoneTitle
        }
    }

    /// The screen's name in Back's history.
    var shortTitle: String {
        switch self {
        case .systems: manifest.page.shortTitle
        case .manual: manifest.manual.shortTitle
        case .routine: manifest.routine.shortTitle
        }
    }

    var visit: SystemsManifest.Event {
        switch self {
        case .systems: manifest.analytics.visit
        case .manual: manifest.manual.visit
        case .routine: manifest.routine.visit
        }
    }

    /// Sections that start folded: Further Reading on Systems, every essay
    /// on the routine.
    @MainActor var sectionsFolded: [String] {
        switch self {
        case .systems: manifest.folds.sectionsFolded
        case .manual: manifest.manual.sectionsFolded
        case .routine:
            manifest.routine.rantsStartFolded
                ? (DocumentStores.routine.data?.otherRants.map(\.id) ?? []) : []
        }
    }

    /// The rail's labels where they differ from the section titles.
    var tocLabels: [String: String] {
        switch self {
        case .routine: manifest.routine.rantLabels
        default: [:]
        }
    }

    /// The page as the shared renderer reads it.
    @MainActor var data: SystemsData? {
        switch self {
        case .systems: SystemsStore.shared.data
        case .manual: DocumentStores.manual.data?.asDocument
        case .routine: DocumentStores.routine.data?.asDocument
        }
    }

    @MainActor var folds: DaylightFolds { SystemsNavigation.shared.folds(self) }

    @MainActor func refresh() async {
        switch self {
        case .systems: await SystemsStore.shared.refresh()
        case .manual: await DocumentStores.manual.refresh()
        case .routine: await DocumentStores.routine.refresh()
        }
    }

    @MainActor func refreshIfStale() async {
        switch self {
        case .systems: await SystemsStore.shared.refreshIfStale()
        case .manual: await DocumentStores.manual.refreshIfStale()
        case .routine: await DocumentStores.routine.refreshIfStale()
        }
    }
}

extension EnvironmentValues {
    /// The document a section, dropdown or link belongs to.
    @Entry var daylightDoc: DaylightDoc = .systems
}

/// One document's folds and scroll requests. Deep links (Search results,
/// other tabs' links, `onOpenURL`) open the folds around their anchor and
/// scroll to it, as `#<id>` does on the site.
@MainActor
@Observable
final class DaylightFolds {
    /// Open top-level sections.
    var openSections: Set<String>
    /// The one open layer: below 640px the site's layers are an accordion
    /// that starts with all seven folded.
    var openLayer: String?
    /// Open dropdowns, by anchor.
    var openToggles: Set<String> = []

    /// The anchor waiting to be scrolled to, bumped with `scrollRequests`
    /// so the same anchor twice still scrolls. The page takes it when it
    /// shows, so a link that arrives before the page exists still lands.
    private var scrollTarget: String?
    private(set) var scrollRequests = 0
    private(set) var scrollToTopRequests = 0

    /// An anchor asked for before the page's data was there.
    private var pendingAnchor: String?
    private var seen: Set<String>
    private let doc: DaylightDoc

    @MainActor init(doc: DaylightDoc, data: SystemsData?) {
        self.doc = doc
        let folded = Set(doc.sectionsFolded)
        let ids = data?.sections.map(\.id) ?? []
        openSections = Set(ids).subtracting(folded)
        seen = Set(ids)
    }

    func takeScrollTarget() -> String? {
        defer { scrollTarget = nil }
        return scrollTarget
    }

    func scrollToTop() { scrollToTopRequests += 1 }

    /// Sections the data names that nobody has folded or opened yet start in
    /// their default state (a section added in Notion after launch).
    func adopt(_ data: SystemsData) {
        // Read now, not at launch: the routine folds every essay it has.
        let folded = Set(doc.sectionsFolded)
        let known = openSections.union(seen)
        for section in data.sections where !known.contains(section.id) && !folded.contains(section.id) {
            openSections.insert(section.id)
        }
        seen.formUnion(data.sections.map(\.id))
        if let anchor = pendingAnchor {
            pendingAnchor = nil
            reveal(anchor, in: data)
        }
    }

    /// Opens every fold around `anchor` and scrolls to it, or waits for the
    /// data when it isn't there yet.
    func reveal(_ anchor: String, in data: SystemsData?) {
        guard let data else {
            pendingAnchor = anchor
            return
        }
        let route = SystemsRules.revealPath(data, id: anchor)
        guard !route.isEmpty else { return }
        let layers = Set(data.sections.flatMap { $0.layers ?? [] }.map(\.id))
        let sections = Set(data.sections.map(\.id))
        for id in route {
            if sections.contains(id) {
                openSections.insert(id)
            } else if layers.contains(id) {
                openLayer = id
            } else {
                openToggles.insert(id)
            }
        }
        scrollTarget = anchor
        scrollRequests += 1
    }

    func toggleSection(_ id: String) {
        if openSections.contains(id) { openSections.remove(id) } else { openSections.insert(id) }
    }

    /// The accordion: opening one layer closes the one that was open.
    func toggleLayer(_ id: String) {
        openLayer = openLayer == id ? nil : id
    }

    func toggleDropdown(_ id: String) {
        if openToggles.contains(id) { openToggles.remove(id) } else { openToggles.insert(id) }
    }
}

// MARK: - The manual

/// `public/data/manual.json` (`src/app/manual/types.ts`).
struct ManualData: Decodable, Sendable, DatedDocument {
    struct Panel: Decodable, Sendable {
        let id, title: String
        let blocks: [NotionBlock]
    }
    struct Hero: Decodable, Sendable {
        /// The page's opening paragraphs, before the first hero heading.
        let lead: [NotionBlock]
        /// TL;DR, the 30-second intro, the life purpose, in page order.
        let panels: [Panel]
    }
    struct Section: Decodable, Sendable {
        let id, title, icon: String
        let blocks: [NotionBlock]
    }

    let lastUpdated: String
    let hero: Hero
    let sections: [Section]

    /// The manual as the shared renderer draws it. The hero's lead is the
    /// sky's prose; the first panel opens the body as its own section, with
    /// every later panel a subheading inside it (`ManualOverview`); then the
    /// Notion sections, under their phone-width titles (`ManualSection`).
    var asDocument: SystemsData {
        let shortTitles = SystemsManifest.shared.manual.sectionShortTitles
        var body: [SystemsSection] = []
        if let opener = hero.panels.first {
            let rest = hero.panels.dropFirst().flatMap { panel in
                [NotionBlock.heading(level: 3, content: [NotionRun(text: panel.title)], id: panel.id)] + panel.blocks
            }
            body.append(SystemsSection(id: opener.id, title: opener.title, icon: "", blocks: opener.blocks + rest, layers: nil))
        }
        body += sections.map {
            SystemsSection(id: $0.id, title: shortTitles[$0.id] ?? $0.title, icon: $0.icon, blocks: $0.blocks, layers: nil)
        }
        return SystemsData(lastUpdated: lastUpdated, intro: hero.lead, sections: body)
    }
}

// MARK: - The routine

/// `public/data/routine.json` (`src/app/routine/types.ts`).
struct RoutineData: Decodable, Sendable, DatedDocument {
    struct Entry: Decodable, Sendable {
        let time, title: String
        let blocks: [NotionBlock]
    }
    struct Timeline: Decodable, Sendable { let am, pm: [Entry] }
    struct Supplement: Decodable, Sendable {
        let name: String
        let link: String?
        let costPerDay, dosage, benefits: String
    }
    struct Supplements: Decodable, Sendable { let am, pm: [Supplement] }
    struct Rant: Decodable, Sendable {
        let id, title, icon: String
        let blocks: [NotionBlock]
    }

    let lastUpdated: String
    let intro: [NotionBlock]
    let whyEarly: [NotionBlock]
    let timeline: Timeline
    let supplements: Supplements
    let rants: [Rant]

    private var manifest: SystemsManifest.Routine { SystemsManifest.shared.routine }

    /// The essays after the timeline: all but supp-stacks (`otherRants`).
    var otherRants: [Rant] { rants.filter { $0.id != manifest.suppStacks.id } }

    /// The routine as the shared renderer draws it, in page.tsx's order:
    /// Why So Early?, the Morning and Evening timelines, the supplement
    /// stacks under the supp-stacks essay's prose, then the other essays.
    var asDocument: SystemsData {
        var sections: [SystemsSection] = []
        let why = manifest.whyEarly
        if !whyEarly.isEmpty {
            sections.append(SystemsSection(id: why.id, title: why.title, icon: why.icon, blocks: whyEarly, layers: nil))
        }
        for arm in manifest.arms {
            var section = SystemsSection(id: arm.id, title: arm.label, icon: "", blocks: [], layers: nil)
            section.routine = .timeline(arc: arm.arc, entries: arm.arc == "am" ? timeline.am : timeline.pm)
            sections.append(section)
        }
        if !supplements.am.isEmpty || !supplements.pm.isEmpty {
            let supp = manifest.suppStacks
            // The essay's tables are the cards.
            let prose = (rants.first { $0.id == supp.id }?.blocks ?? []).filter {
                if case .table = $0 { return false }
                return true
            }
            var section = SystemsSection(id: supp.id, title: supp.title, icon: "", blocks: prose, layers: nil)
            section.routine = .supplements(am: supplements.am, pm: supplements.pm)
            sections.append(section)
        }
        sections += otherRants.map {
            SystemsSection(id: $0.id, title: $0.title, icon: $0.icon, blocks: $0.blocks, layers: nil)
        }
        return SystemsData(lastUpdated: lastUpdated, intro: intro, sections: sections)
    }

    /// A stack's daily cost: the first number in each cost (`stackCostPerDay`).
    static func costLabel(_ stack: [Supplement]) -> String {
        let total = stack.reduce(0.0) { sum, supplement in
            guard let range = supplement.costPerDay.range(of: "[0-9.]+", options: .regularExpression),
                  let value = Double(supplement.costPerDay[range]) else { return sum }
            return sum + value
        }
        return String(format: "$%.2f/day total", total)
    }
}

/// What a routine section draws in place of plain blocks.
enum RoutineContent: Sendable {
    case timeline(arc: String, entries: [RoutineData.Entry])
    case supplements(am: [RoutineData.Supplement], pm: [RoutineData.Supplement])
}
