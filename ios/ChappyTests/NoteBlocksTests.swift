import Foundation
import Testing
@testable import Chappy

/// The offline reader's markdown blocks, on shapes taken from real notes
/// (The Evolution of Cooperation, Actionable Gamification, Plays Well with
/// Others).
struct NoteBlocksTests {
    @Test func headingsListsAndNesting() {
        let blocks = NoteBlocks.parse("""
        # Notes

        **1. When the Surreal Blends into our World**

        - Designing game of life
        - 5 reasons for hobbies \\> work:
            1. Clearly defined goals
            2. Better scorekeeping
        """)
        #expect(blocks == [
            .heading(level: 1, text: "Notes"),
            .paragraph("**1. When the Surreal Blends into our World**"),
            .item(depth: 0, marker: "•", text: "Designing game of life"),
            .item(depth: 0, marker: "•", text: "5 reasons for hobbies \\> work:"),
            .item(depth: 1, marker: "1.", text: "Clearly defined goals"),
            .item(depth: 1, marker: "2.", text: "Better scorekeeping"),
        ])
    }

    @Test func togglesOpenAsHeadings() {
        let blocks = NoteBlocks.parse("""
        <details>
        <summary>The **cooperation** problem</summary>
        - Core question: **cooperation** among egoists

        </details>

        <details>
        <summary><strong>26 Tools</strong></summary>
        - One
        </details>
        """)
        #expect(blocks == [
            .heading(level: 3, text: "The **cooperation** problem"),
            .item(depth: 0, marker: "•", text: "Core question: **cooperation** among egoists"),
            .heading(level: 3, text: "**26 Tools**"),
            .item(depth: 0, marker: "•", text: "One"),
        ])
    }

    @Test func quotesKeepTheirLineBreaks() {
        let blocks = NoteBlocks.parse("""
        > *“The only thing that really matters”*<br>- George Valent
        > second line
        After
        """)
        #expect(blocks == [
            .quote("*“The only thing that really matters”*\n- George Valent\nsecond line"),
            .paragraph("After"),
        ])
    }

    @Test func imagesRulesAndCode() {
        let blocks = NoteBlocks.parse("""
        ![Cover.png](https://example.com/a.png)
        ---
        ```
        let x = 1
        ```
        """)
        #expect(blocks == [
            .image(alt: "Cover.png", url: URL(string: "https://example.com/a.png")!),
            .rule,
            .code("let x = 1"),
        ])
    }

    @Test func codeKeepsItsTextAsWritten() {
        let blocks = NoteBlocks.parse("""
        ```
        <strong>text</strong><br>
        \tindented
        ```
        """)
        #expect(blocks == [.code("<strong>text</strong><br>\n\tindented")])
    }

    @Test func boldParagraphIsNotABullet() {
        #expect(NoteBlocks.parse("**Bold** start") == [.paragraph("**Bold** start")])
    }
}
