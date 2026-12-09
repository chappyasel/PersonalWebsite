import Foundation

/// `public/data/systems.json`, the Personal Systems page as the site's
/// Notion sync writes it (`src/app/systems/types.ts`).
struct SystemsData: Decodable, Sendable {
    let lastUpdated: String
    /// The opening paragraphs and the Hamming quote, before the first section.
    let intro: [NotionBlock]
    let sections: [SystemsSection]
}

struct SystemsSection: Decodable, Sendable, Identifiable {
    let id: String
    let title: String
    let icon: String
    /// A flat section's blocks; nil for the layered one.
    let blocks: [NotionBlock]?
    /// The Seven Layers; nil for a flat section.
    let layers: [SystemsLayer]?
    /// A section the routine builds itself (a timeline arm, the stacks);
    /// never in the JSON.
    var routine: RoutineContent? = nil

    private enum CodingKeys: String, CodingKey { case id, title, icon, blocks, layers }
}

struct SystemsLayer: Decodable, Sendable, Identifiable {
    let id: String
    /// The "3." in "3. Planning & Review Cycles", when the heading has one.
    let number: Int?
    let title: String
    let icon: String
    let blocks: [NotionBlock]
}

/// One run of Notion rich text (`RichText` in `src/components/notion/types.ts`).
struct NotionRun: Codable, Hashable, Sendable {
    struct CustomEmoji: Codable, Hashable, Sendable {
        let name: String
        let src: String
    }

    var text: String
    var bold: Bool?
    var italic: Bool?
    var code: Bool?
    var color: String?
    var link: String?
    var customEmoji: CustomEmoji?
}

struct NotionTableCell: Decodable, Hashable, Sendable {
    let text: String
    let link: String?
}

/// One Notion block (`NotionBlock` in `src/components/notion/types.ts`).
/// A type the app doesn't know decodes as `.unknown`, so a new block in
/// Notion leaves a gap instead of failing the page; `SystemsParityTests`
/// fails on one in the committed data.
indirect enum NotionBlock: Decodable, Sendable {
    case paragraph([NotionRun])
    case heading(level: Int, content: [NotionRun], id: String?)
    case callout(icon: String, color: String, content: [NotionBlock])
    case toggle(Toggle)
    case bulletedList([[NotionBlock]])
    case numberedList(start: Int?, items: [[NotionBlock]])
    case image(Image)
    case divider
    case quote([NotionRun])
    case table(headers: [String], rows: [[String: NotionTableCell]])
    case unknown(String)

    struct Toggle: Sendable {
        let title: [NotionRun]
        let children: [NotionBlock]
        /// "note": an aside ("Note on …"), drawn smaller in muted ink.
        let variant: String?
        /// Implementation state; nil means live.
        let status: String?
        let id: String?
    }

    struct Image: Sendable {
        let src: String
        let alt: String
        let invert: Bool
        let width: Double?
        let height: Double?
    }

    private enum Key: String, CodingKey {
        case type, content, level, id, icon, color, title, children, variant, status
        case items, start, src, alt, invert, width, height, headers, rows
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: Key.self)
        let type = try c.decode(String.self, forKey: .type)
        switch type {
        case "paragraph":
            self = .paragraph(try c.decode([NotionRun].self, forKey: .content))
        case "heading":
            self = .heading(
                level: try c.decode(Int.self, forKey: .level),
                content: try c.decode([NotionRun].self, forKey: .content),
                id: try c.decodeIfPresent(String.self, forKey: .id)
            )
        case "callout":
            self = .callout(
                icon: try c.decode(String.self, forKey: .icon),
                color: try c.decode(String.self, forKey: .color),
                content: try c.decode([NotionBlock].self, forKey: .content)
            )
        case "toggle":
            self = .toggle(Toggle(
                title: try c.decode([NotionRun].self, forKey: .title),
                children: try c.decode([NotionBlock].self, forKey: .children),
                variant: try c.decodeIfPresent(String.self, forKey: .variant),
                status: try c.decodeIfPresent(String.self, forKey: .status),
                id: try c.decodeIfPresent(String.self, forKey: .id)
            ))
        case "bulleted_list":
            self = .bulletedList(try c.decode([[NotionBlock]].self, forKey: .items))
        case "numbered_list":
            self = .numberedList(
                start: try c.decodeIfPresent(Int.self, forKey: .start),
                items: try c.decode([[NotionBlock]].self, forKey: .items)
            )
        case "image":
            self = .image(Image(
                src: try c.decode(String.self, forKey: .src),
                alt: try c.decodeIfPresent(String.self, forKey: .alt) ?? "",
                invert: try c.decodeIfPresent(Bool.self, forKey: .invert) ?? false,
                width: try c.decodeIfPresent(Double.self, forKey: .width),
                height: try c.decodeIfPresent(Double.self, forKey: .height)
            ))
        case "divider":
            self = .divider
        case "quote":
            self = .quote(try c.decode([NotionRun].self, forKey: .content))
        case "table":
            self = .table(
                headers: try c.decode([String].self, forKey: .headers),
                rows: try c.decode([[String: NotionTableCell]].self, forKey: .rows)
            )
        default:
            self = .unknown(type)
        }
    }

    /// The dropdown or heading anchor this block carries.
    var anchor: String? {
        switch self {
        case .toggle(let toggle): toggle.id
        case .heading(_, _, let id): id
        default: nil
        }
    }
}
