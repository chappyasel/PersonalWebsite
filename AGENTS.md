# Agent instructions

## Repository and deployment scope

Implement requested website features in this existing Personal Website repository, using its Next.js app and existing components. Extend an existing prototype here when promoting it to a route. Do not create a separate repository, scaffold another application, or switch hosting/database providers unless Chappy explicitly requests that change.

Run and review work on localhost by default. When Chappy asks to ship or deploy, use the existing production workflow unless he specifies another environment. Pushing `main` deploys to Vercel Production; no separate environment confirmation is needed. Do not select a publishing skill merely because the task mentions a website.

Reuse the standard site password configuration for new private sections. Do not generate a separate password or add another sign-in provider unless requested.

## Facts

Before debugging an area, read its section of [docs/facts.md](docs/facts.md), or of [the room's facts](src/app/components/stacks/docs/facts.md) for anything under `src/app/components/stacks/`. Add a fact there when one costs you a round, and delete one that stops being true. This repository is public: details about people, accounts, health or money stay out of it, in `~/Desktop/Agents/guides/notes/personalwebsite.md` on Chappy's Macs.

## Browser automation

Do not use browser-control tools, Chrome, the in-app browser, Playwright browser
sessions, screenshots, or other interactive browser automation unless Chappy
explicitly asks for browser-based testing or inspection. This applies to UI and
layout changes too: make ordinary changes by inspecting the source and running
targeted unit, type, lint, or existing automated tests instead.

## UI components

Use the existing shadcn/ui components in `src/components/ui/` for standard
controls, popovers, cards, and expandable sections. Compose these components
instead of recreating their styling and interaction behavior with native elements.

Use Phosphor icons for all interface icons across the website. Import from
`@phosphor-icons/react`, or `@phosphor-icons/react/dist/ssr` for server-compatible
components. Never draw navigation, external-link, sorting, or direction icons
with ASCII/Unicode characters, HTML arrow entities, emoji substitutes, or
another icon library. Use `aria-hidden` for decorative icons and accessible
names for icon-only controls. Preserve arrow notation in authored content,
code examples, parsers, and logs. ESLint enforces icon imports and rejects
text arrows in JSX.

Use outlined Phosphor weights for navigation. Keep the desktop navigation's
side pill as its selection marker; do not add a background highlight or switch
its icons to filled weights. ESLint enforces this for `UnitRail.tsx`.

Filled icons are appropriate for earned rating stars, video play controls,
brand logos, and saved or selected control states. Preserve intentional icon
treatments elsewhere; do not apply a site-wide fill-to-outline replacement.

Keep the keyboard shortcut overlay limited to shortcut groups and rows. Do not
add footer text explaining alternate modifiers or legacy shortcuts. Show Command
for search and theme shortcuts, with Phosphor modifier icons. Keep Control
alternatives and the legacy Command-Option-L theme shortcut supported silently.

New collapsibles use `DisclosureCaret` and `DisclosurePanel` from
`src/components/ui/disclosure.tsx`, the book notes' filled caret.

## Design and copy

Chappy's rules for what the site shows and says, with the dates he set them:

- Site copy matches his prose on /manual, /routine and About: plain first-person declaratives, spaced en dashes, no fragments for emphasis, no "not just X" contrasts, and only facts he gave (2026-08-05). Copy he wrote himself is final, punctuation included (2026-08-26). App Store and listing copy stays plain, with no "I" or "my" (2026-12-10).
- No category pills, self-assigned theme labels or engagement counts ("it's clearly kinda bs", 2026-08-03). Meta rows carry verifiable facts; counts the site shows as facts, such as the Books shelf's tag and year counts, stay, in the app too (2026-12-07).
- Icons, favicons and OG cards start from his own compositions (`src/lib/og/daylight.tsx`, Georgia Pro in `public/fonts/v1`), never a glyph on a tile, which he called "pretty generic" (2026-09-04).
- One row anatomy per list: one icon slot (`ICON_SLOT` in `UniversalSearchPalette.tsx`) and one text column; a richer row gets a description line, not a bigger picture (2026-09-07).
- Personal pages are titled "Chappy's X" and their children "Y ~ Chappy's X". OG cards keep the bare title under the eyebrow, and in-site chrome uses bare labels (2026-09-09).
- Section headings on the Books site use Title Case ("Related Books"); prose and docs keep sentence case (2026-10-03).
- The manual, routine and systems pages use no sans-serif: labels are Georgia Pro, uppercase and tracked where needed, and figures stay mono (2026-09-09).
- For scene visuals, match the reference he names literally; passing every check is not approval (2026-08-13). When he asks for "more" of a motion or size, multiply it.

## Debug controls

Every boolean control in Scene Diagnostics uses the existing native checkbox
style, including controls embedded by other components.

When adding an optional visual effect or performance-sensitive rendering path,
add a live on/off control to the existing Scene Diagnostics panel. A query
parameter may remain as a reload-time rollback or benchmarking switch, but it
does not replace the panel control. Debug overrides reset on reload and must
not change the resolved production quality policy. Experimental effects remain
default-off until explicitly approved. Their off path must avoid render-target
allocation, texture sampling, and per-frame effect work.

## Field Notes

When adding or materially expanding a visitor-facing Action, Portal, Artifact,
Easter egg, route, or authored scene experience, evaluate it against the
[achievement quality bar](docs/research/2026-08-24-achievement-exploration-system.md#achievement-quality-bar).
If it passes every test, add the discovery in the same change, including
meaningful combinations with existing modes. Follow the
[catalog](docs/gamification/field-notes-catalog.md) and the implementation in
`src/app/components/stacks/fieldNotes/`. Award semantic success, never a raw
click, failed attempt, or analytics event. In the final handoff, name the added
ID or the quality-bar test that ruled it out.

## Reviews and merging

Merge a PR only with `prereview pr --squash` from the branch's checkout, with the Bash timeout at 600000. It reviews the PR's diff through Fleet's review picker, Codex on the ChatGPT subscription first and then the paid OpenAI API, posts the verdict on the PR, and merges on a pass. A P0 to P2 finding stops it: fix it and run it again, or answer it with `prereview answer <id> "<why it's wrong>"`. A PR gets two reviews. When no pool can review, it says why and merges. A push of `main` is reviewed the same way by the pre-push hook. Never run `gh pr merge` yourself, and never push with `--no-verify` (Owner, 2026-12-13). Here the hook is `.githooks/pre-push`, committed, since `core.hooksPath` points there.

A finished PR merges by default once its checks pass on the head commit and its findings are answered (Owner, 2026-12-09: "You should deploy by default"). `main` has no required checks, so watch `gh pr checks <n> --watch` first. "Here", "locally" and "on main" mean the working tree Chappy is looking at; say which branch a change landed on.

## iOS phone installs

The Owner's phone only ever gets `main` (Owner, 2026-12-08: "it should always be deploying from main. All the things should merge into main so that we can, from there, always have deployed the latest of all the combined work trees").

- Install with `pnpm ios:phone`, never a branch build through `ota publish` or `devicectl`. It exports `origin/main`, so nothing in your worktree goes in. From a branch without the script: `git fetch -q origin main && git show origin/main:scripts/ios/install-phone.sh | zsh`.
- Work reaches the phone by merging first. Check unmerged work in a simulator.
- After merging a change under `ios/`, run `pnpm ios:phone`.
- The script waits up to 15 minutes, until www.chappyasel.com serves the same commit, before it installs, since the app opens on whatever the site serves at that moment and Back keeps that copy.
- Only `pnpm ios:phone` sets the `OWNER` Swift condition. Put anything meant only for the Owner's phone behind `#if OWNER` (`ios/Chappy/OwnerBuild.swift`), never behind `#if DEBUG`: phone builds are Release, and the App Store build must not contain it.
- Don't bump `CURRENT_PROJECT_VERSION`. The script numbers each build by main's commit count and stamps the commit as `ChappyCommit`; `ota` refuses a Chappy build without it.

## iOS app parity

The iOS app (`ios/`) and the site move in lockstep (Owner, 2026-12-07): "we make sure that the mobile app and the web page stay in lockstep, but that we're okay with having the implementations be pretty bifurcated so we can make one more and more native But still maintain parity in terms of functionality and consistently consistency in design language and functionality."

- A change to a feature the app draws natively (the Books shelf, its search, sort, filters, sizes, stats, the book page's controls, the Command palette's search, the weightlifting dashboard at `/weightlifting`, the Personal Systems page, the manual and the routine, and the homepage's Personal Systems cards) ships its app side in the same PR: the same functions, words and order, drawn with iOS controls. Implementations may differ; features and design language may not.
- Where the app wraps the live site (every other tab, each book's page), the site change reaches the app with no app work, but check it at phone width in the app if it touches controls the app hides or moves (`BookChrome` in `ios/Chappy/Books/BookPageView.swift` hides the book page's close button and its row of controls).
- Parity checks: the shelf's controls manifest and golden vectors in `src/lib/books/parity/`, Search's in `src/lib/universal-search/parity/`, the weightlifting dashboard's in `src/lib/weightlifting/parity/` (`pnpm generate:lifts-parity`), and Systems' in `src/lib/systems/parity/` (`pnpm generate:systems-parity`), are recomputed from the TypeScript by tests in `pnpm verify`, and `ios/ChappyTests` checks the Swift against the same files. Change the shelf's logic or options and regenerate them; the Swift must then match. Anything parity can't cover by vectors is listed in `docs/plans/ios-app.md`.
- Icons: the app draws the site's own Phosphor icons and brand marks (`scripts/generate/ios-icons.mjs`, `pnpm generate:ios-icons`, checked in `pnpm verify`): outlined for navigation, bold for controls, as the site does. Use an SF Symbol only where the site has no icon for the thing.
- Type scale (Owner, 2026-12-07): native text picks an iOS text style at its standard size (body 17, subheadline 15, footnote 13, caption 12, caption2 11, headline 17, title3 20, title2 22, title 28, largeTitle 34) through `BooksInk.serif(.style)` or `.font(.style)`, never a point size; nothing below caption2. `src/lib/ios/typeScale.test.ts` fails on a literal size. Site pages in the app (not Home's room) scale the site's text by `TextSize.siteScale` (1.08), which lands its 12, 14 and 16px on footnote, subheadline and body.
- A feature the app can't match yet is a listed gap in `docs/plans/ios-app.md`, never a silent difference.

## Book Notes skill

The repository-owned interface for Chappy's book library lives at `.agents/skills/book-notes/SKILL.md`.

When changing the book schema, Notion mapping, sync filters, freshness behavior, tag taxonomy, or query workflow, review the skill and its references and update them in the same change when their guidance is affected. The authoritative implementation lives in `src/lib/books/` and the `books` / `bookTags` definitions in `src/server/db/schema.ts`.

Notion remains the source of truth. Treat the Postgres mirror as read-only in agent workflows, and never commit or display values from `.env`.
