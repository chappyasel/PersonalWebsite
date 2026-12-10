import UIKit

/// What only the Owner's own phone carries. `pnpm ios:phone` builds with the
/// `OWNER` Swift condition. Every other build, the App Store's included,
/// compiles out the Weight Log, its Log Weight and Save Weight intents and
/// the owner token (`#if OWNER`), and opens the site's signed-in pages in
/// Safari: App Review can't sign in to them, and a hidden feature fails
/// review (guideline 2.3.1).
enum OwnerBuild {
    #if OWNER
    static let isOwner = true
    #else
    static let isOwner = false
    #endif

    /// Site pages behind the Owner's Google sign-in or the family's
    /// password: the weight log editor, Dad's Journal, YouTube and the
    /// admin tools.
    static let privatePaths = ["/weight-log/edit", "/dad", "/youtube", "/admin"]

    static func isPrivate(_ url: URL) -> Bool {
        guard let host = url.host?.lowercased(), SiteTab.isSiteHost(host) else { return false }
        let path = url.path.lowercased()
        return privatePaths.contains { path == $0 || path.hasPrefix($0 + "/") }
    }

    /// Opens a private page in Safari on any build but the Owner's. True
    /// when it did, so the caller drops the link.
    @MainActor
    static func sendsToSafari(_ url: URL) -> Bool {
        guard !isOwner, isPrivate(url) else { return false }
        UIApplication.shared.open(url)
        return true
    }
}
