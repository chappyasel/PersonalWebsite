import Foundation
import Testing
@testable import Chappy

/// What a build without `OWNER`, the App Store's, sends to Safari.
struct OwnerBuildTests {
    private func isPrivate(_ link: String) -> Bool { OwnerBuild.isPrivate(URL(string: link)!) }

    @Test func signedInPagesArePrivate() {
        #expect(isPrivate("https://www.chappyasel.com/weight-log/edit"))
        #expect(isPrivate("https://www.chappyasel.com/weight-log/edit?week=2026-12-07"))
        #expect(isPrivate("https://www.chappyasel.com/dad"))
        #expect(isPrivate("https://www.chappyasel.com/dad/journal/1999-04-02"))
        #expect(isPrivate("https://chappyasel.com/youtube/calibrate"))
        #expect(isPrivate("https://www.chappyasel.com/admin/captions"))
    }

    @Test func publicPagesStayInTheApp() {
        #expect(!isPrivate("https://www.chappyasel.com/weight-log"))
        #expect(!isPrivate("https://www.chappyasel.com/weight-log/editor-notes"))
        #expect(!isPrivate("https://www.chappyasel.com/daddy-long-legs"))
        #expect(!isPrivate("https://www.chappyasel.com/musings"))
        #expect(!isPrivate("https://example.com/dad"))
    }

    @Test func isOwnerFollowsTheFlag() {
        #if OWNER
        #expect(OwnerBuild.isOwner)
        #else
        #expect(!OwnerBuild.isOwner)
        #endif
    }
}
