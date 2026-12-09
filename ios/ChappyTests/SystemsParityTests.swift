import Foundation
import Testing
import UIKit
@testable import Chappy

/// The native Systems tab against the site's /systems page.
/// `systems-vectors.json` and `systems-fixture.json` are written by `pnpm
/// generate:systems-parity` from the site's own modules
/// (`src/lib/systems/parity`); the app reads `systems-manifest.json` at run
/// time. These tests fail when the Swift ports drift from the site.

private final class BundleToken {}

private func load(_ name: String) throws -> Data {
    let url = try #require(Bundle(for: BundleToken.self).url(forResource: name, withExtension: "json"))
    return try Data(contentsOf: url)
}

fileprivate struct VLink: Decodable {
    let kind: String
    let id: String?
    let readMore: Bool?
    let page: String?
    let href: String?
    let external: Bool?

    var value: RunLink {
        switch kind {
        case "section": .section(id: id!, readMore: readMore!)
        case "site": .site(page: page!, href: href!)
        default: .link(href: href!, external: external!)
        }
    }
}

fileprivate struct VRun: Decodable {
    let kind: String
    let src, name, text, slug, href, label, color: String?
    let bold, italic, code, soft: Bool?
    let link: VLink?

    var value: RunView {
        switch kind {
        case "emoji": .emoji(src: src!, name: name!)
        case "mbti": .mbti(text!)
        case "book": .book(slug: slug!, href: href!, label: label)
        default: .text(TextRun(
            text: text!, bold: bold!, italic: italic!, code: code!, soft: soft!, color: color, link: link?.value))
        }
    }
}

fileprivate struct VSegment: Decodable {
    let kind: String
    let run: NotionRun?
    let soft: Bool?
    let status: String?

    var value: ToggleSegment {
        switch kind {
        case "run": .run(run!, soft: soft!)
        case "arrow": .arrow
        default: .dot(status!)
        }
    }
}

fileprivate struct SystemsVectors: Decodable {
    struct Run: Decodable { let run: NotionRun; let plain, secondary: VRun }
    struct Title: Decodable { let title: [NotionRun]; let status: String?; let segments: [VSegment] }
    struct Reveal: Decodable { let id: String; let path: [String] }
    struct TOC: Decodable { let id, label: String; let emoji: String?; let depth: Int? }
    struct Share: Decodable { let id, url: String }
    struct Updated: Decodable { let iso, label: String }
    struct Print: Decodable { let width, height, cssWidth: Double }

    let runs: [Run]
    let toggleTitles: [Title]
    let reveal: [Reveal]
    let toc: [TOC]
    let shareUrls: [Share]
    let lastUpdated: [Updated]
    let printWidths: [Print]
}

@MainActor
struct SystemsParityTests {
    fileprivate let vectors: SystemsVectors
    let fixture: SystemsData

    init() throws {
        vectors = try JSONDecoder().decode(SystemsVectors.self, from: load("systems-vectors"))
        fixture = try JSONDecoder().decode(SystemsData.self, from: load("systems-fixture"))
    }

    @Test func runsClassifyAsTheSiteDoes() {
        for vector in vectors.runs {
            #expect(SystemsRules.classify(vector.run) == vector.plain.value, "\(vector.run.text)")
            #expect(SystemsRules.classify(vector.run, secondary: true) == vector.secondary.value, "\(vector.run.text)")
        }
    }

    @Test func dropdownTitlesSplitAsTheSiteDoes() {
        for vector in vectors.toggleTitles {
            #expect(
                SystemsRules.splitToggleTitle(vector.title, status: vector.status) == vector.segments.map(\.value),
                "\(vector.title.map(\.text).joined())"
            )
        }
    }

    @Test func deepLinksOpenTheSameFolds() {
        for vector in vectors.reveal {
            #expect(SystemsRules.revealPath(fixture, id: vector.id) == vector.path, "\(vector.id)")
        }
    }

    @Test func sectionsListMatchesTheRail() {
        let toc = SystemsRules.toc(fixture)
        #expect(toc.map(\.id) == vectors.toc.map(\.id))
        #expect(toc.map(\.label) == vectors.toc.map(\.label))
        #expect(toc.map(\.depth) == vectors.toc.map(\.depth))
    }

    @Test func sectionLinksMatchTheCopyButton() {
        for vector in vectors.shareUrls {
            #expect(SystemsRules.shareURL(vector.id).absoluteString == vector.url)
        }
    }

    @Test func datesAndPrintSizesMatch() {
        for vector in vectors.lastUpdated {
            #expect(SystemsRules.lastUpdatedLabel(vector.iso) == vector.label)
        }
        for vector in vectors.printWidths {
            #expect(SystemsRules.printWidth(width: vector.width, height: vector.height) == vector.cssWidth)
        }
    }

    /// Every glyph the page can name is in the asset catalog
    /// (`pnpm generate:ios-icons`).
    @Test func everyGlyphHasAnAsset() throws {
        let manifest = SystemsManifest.shared
        let data = try #require(Bundle.main.url(forResource: "systems", withExtension: "json"))
        let page = try JSONDecoder().decode(SystemsData.self, from: Data(contentsOf: data))
        let ids = page.sections.flatMap { [$0.id] + ($0.layers ?? []).map(\.id) }
        var names = ids.compactMap { manifest.glyphs.byId[$0] }
        names += manifest.glyphs.sitePages.values.map(\.glyph)
        names += manifest.callouts.icons.values.map(\.glyph)
        names.append(manifest.page.heroGlyph)
        for name in Set(names) {
            #expect(UIImage(named: "ph.\(name).duotone") != nil, "ph.\(name).duotone")
        }
        for asset in ["skyline.base", "skyline.ggb", "skyline.sutro-red", "skyline.sutro-white", "daylight.clouds"] {
            #expect(UIImage(named: asset) != nil, "\(asset)")
        }
    }

    /// The page's committed data decodes with no block the app can't draw.
    @Test func committedPageHasNoUnknownBlocks() throws {
        let url = try #require(Bundle.main.url(forResource: "systems", withExtension: "json"))
        let page = try #require(SystemsStore.decode(Data(contentsOf: url)))
        var unknown: [String] = []
        func walk(_ blocks: [NotionBlock]) {
            for block in blocks {
                switch block {
                case .unknown(let type): unknown.append(type)
                case .toggle(let toggle): walk(toggle.children)
                case .callout(_, _, let content): walk(content)
                case .bulletedList(let items), .numberedList(_, let items): items.forEach(walk)
                default: break
                }
            }
        }
        walk(page.intro)
        for section in page.sections {
            walk(section.blocks ?? [])
            section.layers?.forEach { walk($0.blocks) }
        }
        #expect(unknown.isEmpty, "\(unknown)")
        #expect(SystemsRules.lastUpdatedLabel(page.lastUpdated) != nil)
    }

    /// An app update's bundled page wins over an older saved copy, and a
    /// copy that can't be read never hides the other.
    @Test func opensTheNewerCopy() throws {
        let bytes = try load("systems-fixture")
        func page(_ iso: String) throws -> SystemsData {
            var object = try #require(JSONSerialization.jsonObject(with: bytes) as? [String: Any])
            object["lastUpdated"] = iso
            return try JSONDecoder().decode(SystemsData.self, from: JSONSerialization.data(withJSONObject: object))
        }
        let september = try page("2026-09-20T10:00:00.000Z")
        let october = try page("2026-10-02T10:00:00.000Z")
        #expect(SystemsStore.newer(september, october)?.lastUpdated == october.lastUpdated)
        #expect(SystemsStore.newer(october, september)?.lastUpdated == october.lastUpdated)
        #expect(SystemsStore.newer(nil, september)?.lastUpdated == september.lastUpdated)
        #expect(SystemsStore.newer(october, nil)?.lastUpdated == october.lastUpdated)
    }

    @Test func visitEventIsTheSites() {
        let visit = SystemsManifest.shared.analytics.visit
        #expect(visit.event == "deep_page_entered")
        #expect(visit.properties == ["page": "systems"])
        let payload = ShelfAnalytics.payload(
            event: visit.event, properties: visit.properties, distinctID: "x", now: Date(), page: .init(SystemsRules.pageURL))
        let properties = try? #require(payload["properties"] as? [String: Any])
        #expect(properties?["$pathname"] as? String == "/systems")
        #expect(properties?["$host"] as? String == "www.chappyasel.com")
    }

    /// The manual and the routine belong to the Systems tab, as the
    /// homepage's Personal Systems section holds all three: a room tap or a
    /// link switches there (Owner, 2026-12-08).
    @Test func manualAndRoutineOpenOnSystems() throws {
        for address in [
            "https://www.chappyasel.com/systems",
            "https://www.chappyasel.com/manual",
            "https://www.chappyasel.com/routine#supplements",
            "https://manual.chappyasel.com/",
            "https://routine.chappyasel.com/",
        ] {
            let url = try #require(URL(string: address))
            #expect(SiteTab.destination(url) == .systems, "\(address)")
        }
        #expect(SiteTab.isSystemsCompanion(URL(string: "https://www.chappyasel.com/manual")!))
        #expect(!SiteTab.isSystemsCompanion(URL(string: "https://www.chappyasel.com/systems#sunsama")!))
        #expect(SiteTab.destination(URL(string: "https://www.chappyasel.com/manualx")!) == nil)
    }

    /// The cards read the bundled documents as the homepage does: the
    /// manual's sections with their short labels, the routine's four beats
    /// timed from its timeline, and a glyph asset for every row and cover.
    @MainActor @Test func cardsReadTheDocuments() throws {
        let cards = SystemsCards.manifest
        #expect(cards.order == ["manual", "systems", "routine"])
        for key in SystemsCards.Key.allCases {
            let document = SystemsCards.document(key)
            #expect(UIImage(named: "ph.\(document.glyph).duotone") != nil, "\(document.glyph)")
            #expect(cards.skies[document.sky] != nil)
        }
        let routine = try #require(DocumentStores.routine.data)
        let beats = SystemsCards.beats(routine)
        #expect(beats.map(\.label) == cards.routineBeats.map(\.label))
        #expect(beats.first?.isMorning == true)
        #expect(beats.last?.isMorning == false)
        let manual = try #require(DocumentStores.manual.data)
        #expect(!manual.sections.isEmpty)
        for section in manual.sections {
            #expect(SystemsRules.sectionGlyph(id: section.id, emoji: section.icon) != nil, "\(section.id)")
        }
        for row in cards.routineSections {
            #expect(SystemsRules.sectionGlyph(id: row.id, emoji: "") != nil, "\(row.id)")
        }
        let personality = manual.sections.first { $0.id == "personality-strengths-blind-spots" }
        if let personality { #expect(SystemsCards.manualLabel(personality) == "Personality & Strengths") }
        #expect(CardSky.color("#ffd08ae6") != CardSky.color("#ffd08a00"))
    }

    /// The manual drawn by the shared Daylight page, as the site lays it
    /// out: its lead in the sky, the first hero panel opening the body with
    /// the rest as subheadings in it, then the Notion sections under their
    /// phone titles. Every block is one the renderer knows, and a link to a
    /// panel or a dropdown opens the folds around it.
    @MainActor @Test func manualReadsAsTheSite() throws {
        let manual = try #require(DocumentStores.manual.data)
        let doc = manual.asDocument
        #expect(!doc.intro.isEmpty)
        let opener = try #require(manual.hero.panels.first)
        #expect(doc.sections.first?.id == opener.id)
        #expect(doc.sections.count == manual.sections.count + 1)
        for panel in manual.hero.panels.dropFirst() {
            #expect(SystemsRules.revealPath(doc, id: panel.id) == [opener.id], "\(panel.id)")
        }
        let short = SystemsManifest.shared.manual.sectionShortTitles
        for (section, drawn) in zip(manual.sections, doc.sections.dropFirst()) {
            #expect(drawn.title == (short[section.id] ?? section.title))
        }
        func unknown(_ blocks: [NotionBlock]) -> [String] {
            blocks.flatMap { block -> [String] in
                switch block {
                case .unknown(let type): [type]
                case .toggle(let toggle): unknown(toggle.children)
                case .callout(_, _, let content): unknown(content)
                case .bulletedList(let items), .numberedList(_, let items): items.flatMap(unknown)
                default: []
                }
            }
        }
        #expect(unknown(doc.intro + doc.sections.flatMap { $0.blocks ?? [] }).isEmpty)
        #expect(DaylightDoc.manual.shareURL("feedback").absoluteString == "https://www.chappyasel.com/manual?section=feedback#feedback")
        #expect(DaylightDoc.manual.visit.properties["page"] == "manual")
        #expect(SystemsNavigation.page(for: URL(string: "https://manual.chappyasel.com/")!) == .manual)
        #expect(SystemsNavigation.page(for: URL(string: "https://www.chappyasel.com/routine")!) == .routine)
    }

    /// The routine as page.tsx lays it out: Why So Early?, the two
    /// timelines, the stacks under the supp-stacks prose (its tables are the
    /// cards), then the other essays, folded, under the rail's short labels.
    @MainActor @Test func routineReadsAsTheSite() throws {
        let routine = try #require(DocumentStores.routine.data)
        let doc = routine.asDocument
        let manifest = SystemsManifest.shared.routine
        let ids = doc.sections.map(\.id)
        #expect(Array(ids.prefix(4)) == [manifest.whyEarly.id] + manifest.arms.map(\.id) + [manifest.suppStacks.id])
        #expect(Array(ids.dropFirst(4)) == routine.otherRants.map(\.id))
        #expect(!ids.dropFirst(4).contains(manifest.suppStacks.id))
        let supp = try #require(doc.sections.first { $0.id == manifest.suppStacks.id })
        #expect(!(supp.blocks ?? []).contains { if case .table = $0 { true } else { false } })
        if case .timeline(let arc, let entries) = doc.sections[1].routine {
            #expect(arc == "am")
            #expect(entries.first?.time == routine.timeline.am.first?.time)
        } else {
            Issue.record("Morning isn't a timeline")
        }
        #expect(Set(DaylightDoc.routine.sectionsFolded) == Set(routine.otherRants.map(\.id)))
        #expect(DaylightDoc.routine.tocLabels["sleep-duration"] == "Sleep")
        let stack = [
            RoutineData.Supplement(name: "a", link: nil, costPerDay: "$0.42", dosage: "", benefits: ""),
            RoutineData.Supplement(name: "b", link: nil, costPerDay: "~$1.10", dosage: "", benefits: ""),
            RoutineData.Supplement(name: "c", link: nil, costPerDay: "free", dosage: "", benefits: ""),
        ]
        #expect(RoutineData.costLabel(stack) == "$1.52/day total")
        #expect(DaylightDoc.routine.visit.properties["page"] == "routine")
        #expect(UIImage(named: Icon.bold("Sun")) != nil && UIImage(named: Icon.bold("MoonStars")) != nil)
    }
}
