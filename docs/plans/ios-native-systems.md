# Native Systems tab (iOS app)

Owner, 2026-12-07: make the app's Systems tab native, with the same parity
treatment Books got. Today the tab is a web view of
https://www.chappyasel.com/systems. The native screen must read like the
site's Daylight page (Georgia, the site's inks and accents, the sky band),
not a generic iOS list. AGENTS.md "iOS app parity" is the rule: same
features, words and order; implementations may differ, design language may
not. `docs/plans/ios-app.md` "Native Books tab" is the model.

Status: decided 2026-12-07 ("agreed on all"), built and verified in the simulator 2026-12-08.

## What the site page does at phone width

Source: `src/app/systems/` (page, hero, sections, layer accordion),
`src/components/notion/` (block renderer, rich text, dropdowns, status dots,
callout), `src/components/daylight/` (sky, section fold, icons, footer).
Data: `public/data/systems.json` (183 KB, Notion via `pnpm generate:systems`,
last synced 2026-09-11), shape pinned by `systems.data.test.ts`.

Page structure:

1. Sky hero: the theme's sky gradient with an ember glow, twinkling stars and
   an occasional shooting star (dark), a drifting cloud layer and a flock of
   birds (light), the generated SF skyline panning slowly on a phone, haze,
   Golden Gate fireworks, scroll parallax. Over it, in sky ink: the duotone
   Gear and "Personal Systems" (the full "Chappy's Personal Systems" from
   640px up), two intro paragraphs, the Hamming quote, and "Last updated
   September 2026". The row's back link and theme toggle are already hidden
   in the app (`data-app-chrome`).
2. Ground: the Daylight ground wash (warm gradient plus grain).
3. Five folding sections, each a duotone Phosphor glyph in its accent, a
   serif title (23px on a phone), a caret, a hairline: At a Glance, The
   Seven Layers, Considerations, Tips for Getting Started, Further Reading.
   Further Reading starts folded.
4. The Seven Layers on a phone is an accordion: all seven folded, opening
   one closes the others. Each header: number, glyph, 22px title, caret.
   Domain Systems (24 blocks) never opens by default at any width.
5. Footer: the skyline standing on the ground, with the bridge's fireworks.

Blocks in the data (counts across the page): 47 dropdowns, 43 bulleted and
9 numbered lists, 22 paragraphs, 10 headings, 1 quote, 1 callout (the DTW26
recap, double border, no icon), 1 image (2400x1200, tap to zoom). The
renderer also supports dividers and tables, which the page doesn't use now.

Inline runs: 289 bold, 16 italic, 1 code, 1 yellow highlight, 25 workspace
emoji drawn as images (`:sunsama:` and others), 61 links:

- 28 book links: cover thumbnail plus italic title (a bare URL shows the
  library's title). Tap opens the book page. The hover card is skipped on
  touch.
- 9 section links (`#foundations`): the leading emoji becomes the target's
  glyph in its accent; tap opens and scrolls to it. "Read more" links become
  glyph plus bent arrow (none on this page today; the manual uses them).
- 4 site links (manual, home, Lifts): the page's glyph in front; a pasted
  URL shows the page's title.
- 20 external links (Sunsama, Linear, GitHub and others).

Dropdowns:

- A title "→ rest" draws the arrow as Phosphor ArrowRight and softens the
  words after it.
- A status dot (implementing 6, partial 4, next 3, not yet 7; 31 live with
  no dot) sits after the system's name. Tapping the dot names the state
  ("Partially implemented") without opening the dropdown.
- "Note on …" dropdowns (1) are asides in muted, smaller type.
- Opening a dropdown writes `#id` into the address (replace, not push), so a
  copied URL reopens it; a URL with an id opens every fold around it and
  scrolls there.

Deep links: `/systems#<id>` opens the section, layer and every dropdown
around the target. Search results (the app's Search tab and the site's
palette) land on these anchors.

Hidden on a phone: the Sections rail (needs a wide screen) and the
copy-section-link button (hover devices only).

Analytics: one `deep_page_entered {page: "systems"}` per page load
(`AnalyticsRouteTracker`). Nothing else on this page.

## Native design

`ios/Chappy/Systems/`, one `NavigationStack` on the Systems tab, all SwiftUI.

- Data: fetch `/data/systems.json` (served static, ETag, `max-age=0`),
  decode the block types above, save to `Caches/systems.json`, and ship the
  current file in the app as the first-launch fallback (project.yml points
  at `public/data/systems.json`, so a build always carries the latest sync).
  Pull to refresh fetches again.
- Hero: see Q1. The bar sits clear over the sky with no title. Once the
  hero's title scrolls under it, the bar shows "Personal Systems" in Georgia
  (`BooksInk.styleBars`), as the book pages fold their header up.
- Sections and layers: custom disclosure rows drawn like the site (glyph,
  Georgia title, the site's Phosphor caret turning 90°, hairline), with the
  site's 240ms ease curve and a light haptic. Folding rules come from the
  parity manifest.
- Rich text: one `Text` per paragraph built from `AttributedString` runs,
  with inline `Text(Image)` for covers, workspace emoji, section glyphs, the
  arrow and status dots, so they wrap with the words. Links route through an
  `OpenURLAction`:
  - section link: open and scroll in place;
  - book: push the live book page (`BookPageView`) on the Systems stack, so
    Back returns to the same spot;
  - a site page with a tab: switch tabs (`SiteBrowser.show`); one without
    (manual, routine): push here;
  - anything else: the in-app Safari sheet the web tabs use.
- Status dots: a tap shows the site's label in a small popover over the row;
  VoiceOver reads the label after the title.
- Image: framed like the site's print (mat, hairline, shadow); tap opens a
  full-screen zoomable viewer.
- Book covers and facts come from the Books shelf cache (`BooksStore`), so
  no extra request; a book missing from the cache shows its title alone, as
  on the site.
- Long press on a section, layer or dropdown header: Copy Link and Share,
  with the URL the site's copy button makes (`sectionShareUrl`:
  `/systems?section=<id>#<id>`, which gets the section's own share card).
- Deep links: `SystemsNavigation.open(url)` opens the folds around the
  anchor and scrolls to it. Search results, widget-style `onOpenURL` links
  and other tabs' links into `/systems` go through it.
- Text size follows the phone's Dynamic Type (`relativeTo:`), as the web
  tabs do with `TextSize`. Theme follows `SiteAppearance`.
- Analytics: `deep_page_entered {page: "systems"}` once per return to the
  front. `ShelfAnalytics`'s sender becomes a shared `SiteAnalytics` first
  (the Search gaps list already asks for that), with `$current_url` per
  call.
- Tab change: `ChappyApp.swift` swaps `SiteWebView(tab: .systems)` for
  `SystemsView()`, one small edit beside Books'. The Systems web browser is
  no longer preloaded.

## Parity harness

Same shape as Books and Search: the site's logic moves into pure TS modules
that the components render from, golden files are generated from them and
checked in `pnpm verify`, and `ios/ChappyTests/SystemsParityTests.swift`
checks the Swift against the same files.

New pure modules (no React, no visual change on the site):

- `src/components/notion/runs.ts`: `classifyRun(run)` returns what
  RichTextRenderer draws for a run: book (slug, label or library title),
  section link (target id, emoji stripped, read-more form), site page (page
  key, display text), external or internal link, plus the secondary-ink
  rule and the highlight colour. RichTextRenderer renders from it.
- `src/components/notion/toggleTitle.ts`: `splitToggleTitle(title, status)`
  returns the segments around the leading arrow and where the dot goes.
- `src/app/systems/lib/folds.ts`: the sections folded by default, the
  layers folded at every width, the phone accordion rule, and
  `revealPath(data, id)`, the folds a deep link opens, in order.
- `src/components/daylight/sectionGlyphs.ts`: id and emoji to Phosphor name
  and accent, which `sectionIcons.tsx` maps to components.
- The callout's icon map and recap case, `SYSTEM_STATUS_LABEL`, the
  "Last updated" formatter, the image sizing rule (half pixel width, at
  most 26rem tall), list markers, and the page's titles.

`src/lib/systems/parity/`: a synthetic `fixture.json` that covers every
block and run kind, plus generated `manifest.json` (labels, glyph names and
accents, status labels and colours, fold rules, titles, the analytics event)
and `vectors.json` (run classes, toggle segments, reveal paths, dates, image
sizes). `pnpm generate:systems-parity` writes them; `parity.test.ts` fails
when they drift. Vectors use the fixture, not the live page, so a Notion
sync never turns `pnpm verify` red. The Swift test also decodes the real
`public/data/systems.json`, so a new block type fails a test instead of
vanishing.

Icons: `pnpm generate:ios-icons` gains a duotone weight (`ph.<Name>.duotone`)
for the section glyphs and Gear; a template image keeps the duotone's 20%
layer as alpha, so one tint draws both tones. Plus ArrowRight,
ArrowBendRightDown and the callout glyphs.

Colours: the Daylight accents (`--dl-am`, `--dl-pm`, `--dl-plum`,
`--dl-ic-*`), sky and ground tokens join a `DaylightInk` beside `BooksInk`.
The manifest carries the HSL values from `globals.css` and `daylight.css`,
so a retint on the site fails the Swift test until the app follows.

Not covered by vectors: animation timing, layout spacing, the sky's motion,
scroll position after a deep link, and PostHog delivery. The Verify page
covers those by eye.

## Build slices

1. Site refactor into the pure modules, parity generator and tests. No
   visual change; the existing LayerSections and data tests stay green.
2. Swift model, decoder, store (fetch, cache, bundled copy) and parity
   tests.
3. Document renderer: blocks, rich text, links, dots, image viewer.
4. Page: hero, sections, accordion, bar fold, deep links, long-press
   menus, analytics, tab swap.
5. Simulator pass on Max64 (light, dark, largest text, a deep link from
   Search, offline launch), Verify page, phone install.

Slice 1 builds and tests on Linux, so it can go to the cloud lane; the rest
are Swift and stay local.

## Decisions (Owner, 2026-12-07: "agreed on all")

1. Sky hero: the gradient, twinkling stars (dark), drifting clouds (light)
   and the panning skyline are native now, with the title, intro and quote
   over them in sky ink; the skyline footer closes the page. Birds, the
   shooting star, window lights and the fireworks are gaps for a later round.
2. The Seven Layers keep the site's phone accordion: one open at a time,
   Domain Systems never opens by itself.
3. One bar button at the right: the rail's Sections list (sections with
   their layers nested, the rail's labels), then Share Page and Copy Link.
   A long press on a section, layer or dropdown header gives Copy Link and
   Share for that spot. Nothing floats over the page.

## Known gaps (to list in ios-app.md once built)

- Book links show no facts card (the site skips it on touch too).
- Text isn't selectable inside rows that fold (SwiftUI selection takes the
  tap).

## All three documents (Owner, 2026-12-08: "yes")

The Systems tab holds the homepage's whole Personal Systems section, not
just /systems: "That was the whole point ... in the homepage, the personal
systems section has the three."

1. The tab opens on that section: the "Personal Systems" heading over the
   three document cards (Manual, Systems, Routine), each with its sky
   cover, its table of contents and "Last updated". A card pushes its
   document. Personal Systems is one tap further than before.
2. `/manual`, `/routine`, `/systems` and the manual. and routine.
   subdomains all belong to the Systems tab: a room tap, a Search row or a
   link switches there and opens that document (shipped in #179).
3. The Manual and the Routine go native next, Manual first, with the same
   treatment as Systems (Daylight design, folds, offline copy, parity
   vectors). Until each is built, its card opens the live page.

Status: all three built 2026-12-08 (#185). One page view
(`DaylightPageView`) draws Systems, the manual and the routine, each from
its own data and folds (`DaylightDocument.swift`); the manual and routine
map onto the Systems model (`asDocument`), with the routine's timelines and
supplement stacks as their own section bodies (`RoutineViews.swift`). The
routine page's words and order live in `src/app/routine/outline.ts`, the
manual's phone title in `src/app/manual/heroTitle.ts`, and the cards' in
`src/app/components/docCards.ts`; the systems manifest carries all three.
Gaps: the routine's ground is the wash, not the site's arc; card covers
don't tilt; the hero's birds and shooting star are still later.

Slices:

- **Cards.** The cards' words, glyphs, skies and the routine's beats move
  out of `DocCard.tsx`, `PersonalManual.tsx`, `SystemsOverview.tsx` and
  `DailyRoutine.tsx` into one module the site and the systems manifest both
  read. The app bundles and fetches manual.json and routine.json for the
  cards' contents. A `skyline.lights` template asset draws the windows.
- **Native Manual.** Hero panels and sections from manual.json, through the
  Systems block renderer.
- **Native Routine.** The timeline, supplement cards and sections from
  routine.json.
