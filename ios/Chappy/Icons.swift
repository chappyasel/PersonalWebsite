import SwiftUI
import UIKit

/// The site's own Phosphor icons and brand marks, as template images in
/// `Assets.xcassets/Phosphor`, written by `pnpm generate:ios-icons` from the
/// site's Phosphor package (`scripts/generate/ios-icons.mjs`). `nav` is the
/// outlined weight the site's navigation uses, sized for the tab bar; `bold`
/// is how the site's books controls and Command palette draw theirs, at 18pt.
enum Icon {
    static func nav(_ name: String) -> String { "ph.\(name)" }
    static func bold(_ name: String) -> String { "ph.\(name).bold" }
    /// A selected control state, as the site fills saved or selected icons.
    static func fill(_ name: String) -> String { "ph.\(name).fill" }
    static func brand(_ name: String) -> String { "brand.\(name)" }

    static func image(_ asset: String) -> UIImage? { UIImage(named: asset) }
}

extension SiteTab {
    /// The section's icon on the site (`UniversalSearchPalette` `ICONS`).
    var icon: String {
        switch self {
        case .home: Icon.nav("House")
        case .books: Icon.nav("Books")
        case .lifts: Icon.nav("Barbell")
        case .systems: Icon.nav("Gear")
        case .musings: Icon.bold("PenNib")
        }
    }
}
