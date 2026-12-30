import Foundation
import Testing
@testable import Chappy

@MainActor
struct PageKeeperTests {
    private final class Page: KeptPage {
        var isHeld = true
        var closed = 0
        func close() { closed += 1 }
    }

    private final class Stack { var ids: [UUID] = [] }

    @Test func aPageOnTheStackSurvivesItsView() {
        let stack = Stack(), id = UUID()
        stack.ids = [id]
        let keeper = PageKeeper<Page> { stack.ids.contains($0) }
        let page = keeper.page(id) { Page() }
        page.isHeld = false
        keeper.released(page)
        #expect(page.closed == 0)
        #expect(keeper.page(id) { Page() } === page)
    }

    @Test func aPageOffTheStackClosesOnceItsViewGoes() {
        let stack = Stack(), id = UUID()
        stack.ids = [id]
        let keeper = PageKeeper<Page> { stack.ids.contains($0) }
        let page = keeper.page(id) { Page() }
        stack.ids = []
        keeper.settle()
        #expect(page.closed == 0, "still sliding off the screen")
        page.isHeld = false
        keeper.released(page)
        keeper.settle()
        #expect(page.closed == 1)
    }

    /// Beside the list only the last page has a view.
    @Test func aPageWithNoViewClosesAsItLeavesTheStack() {
        let stack = Stack(), id = UUID()
        stack.ids = [id]
        let keeper = PageKeeper<Page> { stack.ids.contains($0) }
        let page = keeper.page(id) { Page() }
        page.isHeld = false
        stack.ids = []
        keeper.settle()
        #expect(page.closed == 1)
    }

    @Test func aPageNoStackListsClosesWithItsView() {
        let keeper = PageKeeper<Page> { _ in false }
        let page = keeper.page(UUID()) { Page() }
        page.isHeld = false
        keeper.released(page)
        #expect(page.closed == 1)
    }

    @Test func theSameAddressTwiceIsTwoPages() {
        let url = URL(string: "https://books.chappyasel.com/dune")!
        #expect(BooksPage(url: url) != BooksPage(url: url))
    }
}
