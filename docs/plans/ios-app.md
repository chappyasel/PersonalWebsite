# iOS app

Goal: ship chappyasel.com as an App Store app that clears Guideline 4.2
(Minimum Functionality) by adding things only a native app can do, while the
site itself keeps updating without review.

## Built (2026-11-23)

- `app.widget` tRPC query (`src/server/api/routers/app.ts`,
  `src/server/queries/appWidget.ts`): books in progress, latest workout, latest
  musing. Public, one request per widget refresh. Checked against real data on
  a local dev server.
- `ios/`: XcodeGen project (`xcodegen generate` in `ios/`), bundle
  `com.chappyasel.site`, iOS 26, team Q82S7VERUD. The `.xcodeproj` is
  gitignored.
  - App: native tab bar Home, Books, Lifts, Systems, and iOS 26's search
    tab. The Owner asked for Home, Books, Lifts, Systems, More, Search
    (2026-12-07), but a phone's tab bar holds five, Search included; with six,
    iOS folds Search into its own More. Musings and the Weight Log, which have
    no tab, open on Search's stack, and its empty screen lists them (Weight
    Log under "In the App", Musings among the site's destinations). One
    WKWebView per site section,
    pull to refresh, swipe back, off-site links in an in-app Safari sheet,
    user agent suffix `ChappyApp/1`.
  - Widgets: Currently Reading (small, medium) and Latest (medium). Taps open
    the app on the matching tab and URL.
  - Builds for the simulator. Not yet run on a simulator or device.

## Weight Log (2026-11-24, merged 2026-11-25)

Owner decisions: an owner token in the Keychain instead of Google sign-in;
v1 is today's entry, the Weeks table, and corrections, with Plan and Set
points left on the web editor; a cached table that opens at once and
refreshes on open; App Intents replace the Log Weight Shortcut. The bar is
"at least as good" as the Shortcut and the web editor.

- Auth: `WEIGHT_LOG_APP_TOKEN` (`src/env.js`) as a bearer stands in for the
  Google session in `ownerProcedure`, on `weightLog.*` paths only
  (`isOwnerApp`, `src/server/api/ownerApp.test.ts`). Its own token, so
  revoking it leaves the Shortcut and the mirror working. Local copy:
  `~/.config/personal-website/weight-log-app-token`. Set in Vercel
  Production 2026-11-25. The Owner said "merge and push" (2026-11-25), so it
  merged on Devin's review alone; the Codex and fresh-Claude deep review that
  access-control slices take has not run yet.
- `weightLog.sheet` (`src/lib/weight-log/app-sheet.ts`): the server builds
  what `WeekSheet.tsx` builds (shown phase, this week's bare row, loose rows,
  text, colors, editable cells, carried weigh-in). The app only renders it.
- `weightLog.logWeighIn`: the Shortcut's save (`exists` / `replace`), plus
  the card's three weeks as app rows.
- `ios/Chappy/WeightLog/`: Weight Log (on Search's stack) with a today card (carried value in
  grey, Save, Replace confirmation, outcome line, week line, 3-week card),
  the Weeks table (frozen Week column, workbook colors, today ring, struck
  excluded days, header hints), a cell editor above the keyboard (Done,
  arrows, Cancel, empty deletes), one-level Undo with the web's messages,
  phase menu, Go to date, offline queue for today's entry.
- Intents: Log Weight (opens the tab focused) and Save Weight (background,
  asks before replacing, snippet of the 3-week card), both in Shortcuts and
  Siri, so the Action button can run them.
- Testing before merge: a dev server on Portable (`next dev -p 3917`) served
  tailnet-only with `tailscale serve --bg --https=10443`; build 4's site is
  set to it through a dropped `Documents/weight-log-base`. That dev server
  reads and writes the production database. Turn the proxy off with
  `tailscale serve --https=10443 off`.
- Not yet seen rendered by an agent: no simulator pass. The Owner used
  build 4 against the dev server and asked to merge without listing gaps.
- After merge the dev server and proxy were stopped and a
  `Documents/weight-log-base` of `https://www.chappyasel.com` was dropped
  so build 4 talks to production.

## Room boot in the app (2026-11-27, build 7)

- The site skips its drawing handoff when the user agent carries
  `ChappyApp/` (`src/app/components/stacks/boot/nativeShell.ts`). The room
  goes live as soon as it is ready, with no dissolve or camera travel.
- The page posts to the app's `chappyRoom` handler: `starting` from the
  inline script in `RoomHomePage`, then `live` or `fallback` when the boot
  settles. `SiteBrowser` covers Home's room pages until then. With no
  `starting` by the load event, the cover lifts, which covers pages without
  the room and deploys from before this change. A 10-second limit backs both,
  or 45 seconds once the page has posted its loading steps, since the page
  gives up by itself at 40. The retry of a failed room keeps 10. The first launch after an install waits for WebKit
  to compile the room's shaders: on 2026-12-29 three launches in a row on a
  fresh simulator went live after more than 24 s, 8.7 s and 2.7 s, and a launch
  on the Owner's iPhone 18 Pro passed 10 s. The cover lifted too early there,
  onto the page's drawing with its number back near 2.30.
- The cover shows the room as it looked the last time it went live
  (`Library/Caches/room-cover/<page>-<theme>-<w>x<h>.jpg`, with Home's page
  named `home-b<build>`). Before Home has
  one, as on the first launch after install, it shows the `RoomCover` picture
  the app ships with (`pnpm ios:room-cover`, light and dark, copied from the
  frames the app saved on the Owner's phone, or drawn in headless Chrome with
  `--render`, which tells the page where the card is and hides what the app
  hides, so the two frame alike); other room pages show
  the site's background color (`LaunchBackground`).
  An iPhone Duo's screens have their own bundled pictures (`RoomCoverDuoClosed`,
  `RoomCoverDuoOpen`, `RoomCoverDuoTall`), and `RoomShape` picks the one nearest
  the screen's width and height. Folding the phone while Home loads swaps the
  picture and keeps the number's count. A page with no picture for the new
  screen trades the number for the "Loading the room" pill. Saved frames are
  kept per side of the tab bar (`RoomScreen`), because the shelf stands clear
  of it. The bundled ones are drawn for the right side only, so a first launch
  with the bar on the left, possible in a tent, starts about 84 pt off.
  Home's snapshot counts only for the build that took it, so an update opens
  on its own bundled picture and not on a photo the site has since changed.
  It's taken 20 seconds or more after the room goes live, once the card has
  rested at one screen size for 3 seconds: a frame from behind an open card
  opened the next launch on half a shelf (seen 2026-12-29).
  A blank snapshot is never saved or shown: the Owner's phone had kept an
  all-black dark cover (seen 2026-12-12).
- The launch screen (`LaunchScreen.storyboard`) is the same picture out of
  focus (`LaunchRoom`, which `pnpm ios:room-cover` also writes), 5% larger than
  the screen because the cover's drift starts there. The storyboard holds one
  picture per `RoomShape` and pushes the wrong ones off screen with constraints
  on the width and height, because a closed Duo has a phone's size classes.
  The cover's first frame
  repeats it and sharpens, and the number fades in. iOS draws a launch
  storyboard only from a signed app, so an unsigned simulator build opens on
  black until `codesign --force --deep --sign -` runs on it. After an update
  iOS can keep the old launch picture until the phone restarts, and a deleted
  and reinstalled app kept it in the simulator too (seen 2026-12-29). In the
  simulator its colors are more saturated than the app's (seen 2026-12-27).
- Each tab's web view lives for the app's life and is created when SwiftUI
  first shows the tab. Creating Home's in `ChappyApp.init` (the first cut of
  build 7) made every swipe crash: UIKit's gesture code inserted nil into its
  delayed touches. `ChappyUITests` swipes four ways after launch to catch it.
  A page whose web process iOS ends is reloaded under the cover.
- A tapped link switches to the tab that owns it: the books host, musings,
  Lifts, and the room itself (Home). Pages with no tab, such as the manual,
  open where they were tapped. The app cancels the load in the tab that was
  tapped, then sends that page a `pageshow` as if it came Back, because Next's
  router ignores a second tap on a link whose load never finished.
- Haptics play only on the books site (Owner, 2026-11-30: "just do it for the
  books site"). The app injects the tap listener, so the site has no code for
  it, and UIKit's medium impact plays (felt on the Owner's phone, 2026-12-06).
  Core Haptics was tried and dropped. iOS plays no haptics for an app that
  isn't on screen, so a test launched from the Mac proves nothing unless the
  phone is unlocked and in hand.
- three's loaders fetch `/models` and `/images/stacks` with `?v=<hash>`
  (`scene/roomAssetVersion.ts`, hash in `next.config.js`), served
  `max-age=31536000, immutable`, only for the build's own hash and only in
  production builds (`next dev` leaves URLs plain). The Musings paper
  textures' hand-written `?v=` keeps the revalidating cache. Drawing-layer `<img>` tags keep plain URLs and
  still revalidate (eight 304s per launch).
- Debug builds take `-ChappyHomeRoot <url>` to open Home on a local build.
- Phone, local production build over the tailnet: warm app launches went live
  at 1.55 to 1.80 s (four runs); Safari on the same build revealed at 2.8 to 3.9 s. The
  first two launches after install took 16.7 and 5.2 s (cold cache, first
  shader compile); not yet explained further.
- The page posts `live` two frames after the boot settles, so the canvas
  reveal has painted before the app snapshots it.
- Snapshots are keyed by iOS appearance, the one input known before the page
  loads. A site theme override is in the stored frame, so only the first
  launch after changing it shows the other theme for about 1.7 s.
- Order: merge the site before publishing build 7. Against a site without the
  announcement, a phone that already holds a snapshot shows it, then drops
  back to the old drawing at load.

## Speed plan (Owner, 2026-12-06)

The Owner asked whether the app should ship the whole site to load instantly.
Decision: keep pages live and make them feel instant. Bundling the site would
make Books, Lifts and musings stale and turn most site fixes into app
releases (29 site commits in the 30 days to 2026-12-06). The room's
remaining 1.6 to 1.8 s is on-device scene work that bundling can't remove.

1. Room boot (#171, merged 2026-12-06).
2. Other tabs load off screen once the first tab's page is up
   (`SiteBrowser.loadOtherTabs`). Each browser gets the visible tab's size
   first so its page doesn't lay out at zero width. Lifts gains the most: its
   page took 1.9 s to first byte (`no-store`) on 2026-12-06.
3. Next, if still worth it: show each tab's saved copy at once and refresh
   behind it, which also gives offline reading for App Review.
4. Then: ship the room's models and images (about 15 MB) in the app for the
   first launch after install (16.7 s in the test). WKWebView can't intercept
   `https` loads, so this needs a custom scheme or a service worker; test that
   first.

### Launch benchmark (2026-12-12)

`pnpm ios:launch-benchmark` times Home on the Owner's phone: it kills and
relaunches the app over devicectl, alternating cold and warm runs, and prints
medians in seconds after the process started: when Home's load began, first
byte, HTML, DOM ready, the last response, and the room live, with request count,
cache hits and KB. Home gets a WebKit data store of its own for these runs
(`-ChappyBenchmarkStore`), so the app's real cache and storage are untouched.
A cold run (`-ChappyColdStart YES`) starts on a new, empty store and the
shipped cover; the warm run after it reuses the store
(`ios/Chappy/LaunchBenchmark.swift`, `OWNER` builds only). Requests are read
again 5 s after the room settles, so ones that finish after `live` count. A
new store doesn't clear WebKit's compiled shaders or anything iOS keeps
outside the app, so a reinstall can still be slower than a cold run. The last
response against live says whether item 4 (shipping the room's assets) is worth
building.

First run, build 697 (main 967a3a1e) on the Owner's iPhone 18 Pro over USB,
2026-12-12 at 22:15, five pairs, every run live:

| Launch | Room live (median, range) | Downloaded by live | Downloaded in all |
| ------ | ------------------------- | ------------------ | ----------------- |
| Cold   | 2.81 s (2.78 to 3.14)     | about 4.0 MB       | 7.0 MB, 258 req   |
| Warm   | 1.62 s (1.60 to 1.83)     | about 0.1 MB       | 0.1 MB            |

By live, a cold launch has fetched 2.1 MB of script, 0.8 MB of images and
0.5 MB of models; the other 3 MB (far shelves) lands after the room is on
screen. The gap between cold and warm, about 1.2 s, is the most item 4 could
save, and the script, the largest share, can't ship in the app. Item 4 isn't
worth building on this evidence. The 16.7 s first launch of 2026-11-27 didn't
reproduce; a reinstall (fresh WebKit shader cache, first web process) is still
unmeasured. Which network the phone used isn't recorded: Tailscale showed it
on cellular earlier that evening.

### Covering the first open (Owner, 2026-12-12)

- The cover moves: it starts 5% large and eases to its true size over 4 s,
  leaning with the phone's tilt while it has room to (`CoverMotion` in
  `SiteBrowser.swift`), so it matches the live frame by the time the room
  goes live. Off under Reduce Motion.
- Home's card shows over the cover from launch, on About at the site's peek
  height (`HomeCard.showBeforeRoom`, a port of `mobileSheetPeekHeight`), and
  goes back under the page's glass once the cover lifts. The room's first
  report takes over and hears the card's frame.
- Home's card is never empty while `/app/card` loads (about 1.3 s on a fresh
  install): a still of the unit's cards from its last showing sits over the
  page until the page has drawn (`CardSnapshot` in `HomeCard.swift`, saved at
  `Library/Caches/home-card/<slug>-<theme>-<screen width>.png`). A fresh install
  has About's, `HomeCardAbout` in the asset catalog, copied from an iPhone 17 Pro
  simulator's cache (402 pt wide, like the iPhone 18 Pro) in both themes after
  opening the app, `HomeCardAboutClosed` from a closed iPhone Duo's (466 pt),
  and `HomeCardAboutWide` from an open one's (951 pt); recopy all three when
  About's text changes. The snapshot hides the scroll view's soft bottom edge
  for its one frame, since a live blur comes out as a dark band.
- A fresh install's Books tab starts on the shelf the app ships with
  (`ios/Chappy/Books/BundledShelf.json`, `pnpm ios:books-shelf`) and
  refreshes on open. Covers still load from the network.
- The site's loading number stands in the cover's grass (Owner, 2026-12-27:
  "Did you update the mobile app loading? I don't see it here"). The page is
  hidden until the room is live, so the app draws its own: `CoverNumber`, with
  the site's steps and climb (`NumberClimb`, a port of `numberClimb.ts`), rises
  from 2.00 as the page posts `{loading, loaded}` on `chappyRoom`
  (`reportNativeShellLoading`). Before the page's first report, or on a deploy
  without it, the number creeps by its own clock. It runs to 3.00 only once the
  room is live, then the cover fades and the number sinks into the live grass.
  Its blades are cut from the cover picture. The digits are the system's serif,
  because the phone's Georgia has only old-style ones. The cover itself comes in
  from a blur.
- The pill the Owner asked for on 2026-12-14 ("The user might be confused and
  think it's just like ... an image") now shows only where there is no picture,
  and so no number: a dark glass "Loading the room" 3 s after the cover goes
  up, or at once on a touch (`CoverLoadingPill`). Touches are seen in
  `BrowserView.hitTest`, since WebKit's gestures keep a tap recognizer from
  firing, and the page still gets them.
- The page hears the tab bar's height (`--app-bottom-inset`) as its navigation
  commits, not only after load. Until 2026-12-27 it measured its sheet without
  it, and Home's card grew by 27 pt and shrank back while the room loaded.
- Debug builds take `-ChappyCoverLimit <s>`, which holds the cover to that
  limit whatever the room reports, and `-ChappyLoadingPillDelay <s>`, for
  `CoverLoadingTests`.

## Native Books tab (Owner, 2026-12-06)

The Books list, search, sort and filters are SwiftUI (`ios/Chappy/Books/`).
Each book's page stays the live web page, pushed on the tab's stack.

- The shelf fetches `books.getAll` once, as the site does, and narrows,
  sorts and groups it on the phone with the logic ported from `BooksGrid.tsx`.
  The color sort is a port of `src/lib/books/coverColor.ts`, and the badge
  tint a port of `cardPalette.ts`. Change those files and the Swift together.
- The last list is saved to `Caches/books-shelf.json`, so the shelf draws at
  launch and offline. Covers come through the site's `/_next/image` at the
  width the shelf asks for on a phone, cached on disk under `book-covers`.
- Covers show as on a phone: the jacket with the site's status badges
  (Reading, Abandoned, re-read, No Notes). The title overlay is a hover
  effect on the site, so it isn't drawn.
- Search filters titles and authors at once and asks `books.searchNotes`
  after 300 ms, listing matches under "Mentioned in Notes". A row opens the
  book at the passage with `?hl=` and its anchor, as on the site.
- Sort and Filters are toolbar menus with the site's options: Read Date,
  Title, Rating, Published, Runtime, Pages, Color, each with its own default
  direction; tags, Has Notes, Is Summarized, Re-reads, Show Abandoned, Min
  Rating.
- A book screen's web view has the tabs' scripts, text size and offline
  copy. A script posts each link tap to the app so Next's router never moves
  the view: a book pushes a screen, the shelf (with any `?tags=`) pops to the
  list, another section switches tabs (`SiteBrowser.show`), a page with no
  tab pushes here, and anything else opens in a Safari sheet. The page's
  close button moves Next's router without a link, so the screen also
  watches its address: the shelf pops to the list, another book goes back
  and pushes natively.
- A long press on a cover or a notes row gives Open, Share and Copy Link over
  the cover. Covers are buttons on the web shelf, so the web tabs' link menu
  never reached them.
- Widget taps, other tabs' links and `onOpenURL` go through
  `BooksNavigation.open`. Tapping the tab pops to the list, then scrolls to
  the top.

The search field sits under the large title and shows on a pull down, as
in Mail. Pinned open (`displayMode: .always`), it kept the large title
collapsed on first show in the iOS 27 simulator.

Parity (Owner, 2026-12-07): the app keeps every function the site has, with
the same words and design language, drawn natively; AGENTS.md "iOS app
parity" has the rule. The native shelf now has the site's cover size (S, M,
L as 3, 2 and 1 columns: the site's widths all come out as 2 columns on a
phone), zoom out (View Entire Bookshelf, or pinch, with One Seamless Grid),
Reading Stats (a sheet from the chart button, on the site's own
`getReadingAnalytics` and `getDailyReading`), tag and section counts, Share
Shelf and Copy Shelf Link with the URL nuqs writes, links that apply every
shelf parameter, and the shelf's PostHog event.

- Parity harness: the site's shelf logic lives in pure modules
  (`src/app/books/lib/shelf.ts`, `filters.ts`, `size.ts`, `readingStats.ts`,
  `shelfUrl.ts`, `src/components/ui/yearHeatmapGrid.ts`) that the components
  render from. `src/lib/books/parity/` holds a synthetic fixture and the
  generated `manifest.json` and `vectors.json`; `parity.test.ts` fails
  `pnpm verify` when they're stale (`pnpm generate:books-parity`), and
  `ios/ChappyTests` checks the Swift against the same files. Vectors don't
  cover zoom-out sizing, column counts, chart drawing or PostHog delivery.
- Analytics: the site sends no `$pageview` (`capture_pageview` is false); a
  /books visit is `deep_page_entered {page: "books"}`. The app sends that once
  per return to the front, plus `book_link_copied`, to PostHog's capture API
  with the site's public key and the web views' posthog-js distinct id (the
  `ph_<key>_posthog` cookie), else a per-install id. Not yet seen arriving in
  PostHog; simulator runs send nothing unless `CHAPPY_ANALYTICS=1`.
- Debug builds take `-ChappyBooksURL <url>` to open a Books link at launch,
  since the simulator hands https links to Safari.
- Small differences left: projected stats bars have no dashed outline; the
  Min Rating row doesn't show the chosen value; picking a tag returns to the
  parent menu.

Book page controls: the row under a book's title (theme, font, other reads,
Copy Link, Audible, Notion) moves to one ellipsis menu at the navigation
bar's right (other reads, Copy Link, Share, Listen on Audible, View in
Notion, then Font and Theme pickers). `BookChrome` hides the row; it stays in
the page so the native buttons click its links and the site's analytics
events still fire. It also hides the crumb over the title ("Chappy's Book
Notes · 337 books"), since Back goes to the shelf (Owner, 2026-12-07). The
bar draws no title: the page folds its own cover and
title into a header as it scrolls (the "nav title animation" the Owner kept),
and once folded the header scrolls on up into the bar's line between Back
and the menu and pins there (Owner, 2026-12-07: "needs to come up to the
actual top bar"). The site tags the header `data-book-header` and its row
`data-book-header-row` for this; the bar's edge effect is off on book pages
and a band of the page color backs the status bar instead.
Another reading pushes a screen where the site replaces the page.

Books shelf bar: the large title is the site's name, "Chappy's Book Notes",
when it fits in the width (else "Book Notes"), and the small title in the
bar stays in the serif. Search is a magnifying glass in the bar's group of
icons (search, filters, sort, view), packed closer than the bar's default;
the search field shows under the bar only while it's open, so the shelf
jumps to the top as it opens and closes.

Search tab (`ios/Chappy/Search/`): the site's Command palette as it shows
on touch, drawn natively. The public index
(`/data/universal-search-index.json`) is searched on the phone with the
site's normalizing and ranking ported to Swift, and books and lifts come from
`/api/search`. Parity: `src/lib/universal-search/parity/` (search- prefixed
fixture, manifest and vectors, `pnpm generate:search-parity`) and
`ios/ChappyTests/SearchParityTests.swift`. Gaps:

- No analytics yet: the palette sends universal_search_opened,
  result_selected, provider_settled, zero_results and group_expanded. The
  shelf's sender is private and pins `$current_url` to the shelf, so a shared
  sender comes first.
- Dad's Journal never shows, since the app has no signed cookie.
- Recent results live on the phone (UserDefaults), apart from the web views'
  localStorage, and nothing clears them (the site clears them with a Site
  action, which touch doesn't show).
- Page tiles use the PNG icon, so they don't recolor for dark mode. Writing
  thumbnails load full size.
- The search field's own close stands in for the palette's X; group headings
  are List section headers.
- Not covered by vectors: debounce timing, the loading skeleton, keeping
  cached rows when a provider times out, "Show N more" animation, live-region
  announcements, and ICU regex edge cases (`\b`, case folding outside ASCII).

Site chrome in the app (Owner, 2026-12-07: tabs and search at the bottom,
one control at the top, the rest in a menu): the site tags what the app does
natively `data-app-chrome` (the room's mobile section rail and search
buttons, its theme and sound corner, and the daylight header row's back
link and theme toggle, with `data-hero-sep` on that row's separators), and
`NativeLook` hides them in every web view. Their jobs move to Settings,
a row under Search's "In the App" (`SettingsView`): Theme, Font, and the
room's scene sound, which clicks Home's hidden button. A floating ••• on each
page was tried and dropped (Owner, 2026-12-07: "should not be persistent").

Headers: every bar title is Georgia Bold, large or small
(`BooksInk.styleBars`), so nothing turns sans as it folds (Owner,
2026-12-07: "We don't want that ever anywhere with any header"). Search's
title is pinned at the top left and never folds.

Home's bottom card (Owner, 2026-12-07, yes to both): the site's sheet takes
iOS's grabber (36 by 5, flat, 5px down) and 30px corners on the website and
in the app. In the app, Home sets `--app-bottom-inset` on the page (the tab
bar's safe-area inset plus 8pt), and the sheet rests above the tab bar as a
card rounded on all corners, its content clipped to that outline, the
dismissed chip 16px above the bar. Pull to refresh is off on Home: a drag
down on the card also pulled the page and reloaded the room. Home's tab bar
is dark glass with white items in both themes (Owner, 2026-12-08: the chip
and the bar ran together).

The room's grass (Owner, 2026-12-08: the app "keeps losing the grass"): the
room learns its quality in its first seconds live and keeps what it learns
(a survival result, no meadow, for 24 hours). The app used to snapshot the
room for its launch cover and load its other tabs at that moment, which could
read as dropped frames. Home now loads the other tabs when it's left, takes
the snapshot 20 seconds after the room is live and encodes it off the main
thread, and gives the page focus back whenever Home appears (without focus
the room drops its samples and can't recover). The room's storage moved to
v12 and its survival lease to v3, which clears what earlier builds learned.
Survival no longer removes the grass (#183): it thins the meadow to 40% of its
tufts and turns off butterflies, petals, and wildlife. The app doesn't send
`?perf-report=1`, so PostHog has no record of a phone's survival session.

Near grass on phones (Owner, 2026-12-08: the grass at the bottom moved "way
too fast" when panning): on the narrow lens the lawn from just in front of
the shelves (z 1) to the phone's frame bottom (z 3.4) eases to half height
(`NARROW_LENS_NEAR_GRASS` in meadowField.ts), so it reads as lawn while the
camera trucks. Desktop and screenshot captures build the lawn as before.

Home re-tap (Owner, 2026-12-08): tapping Home while it shows travels the room
back to the About shelf, animated, by the path a section link takes
(`travelToSection`); the room offers it to the app as `window.chappyRoomHome`
(`installNativeHomeTravel`), and the app falls back to its history when the
room can't travel.

Type scale (Owner, 2026-12-07: text "a little bit too small" on Books,
Lifts and Systems): native text uses iOS's text styles at their standard
sizes (`BooksInk.serif(.style)`), checked by `src/lib/ios/typeScale.test.ts`;
site pages other than Home scale the site's text by 1.08
(`TextSize.siteScale`), so its 12/14/16px read as 13/15/17pt.

Search's tab (Owner, 2026-12-07: "I really like the separate circle"):
`.searchable` sits on the TabView with the search role, so iOS folds the
tab bar into one circle beside a bottom field and animates it. iOS 26 does
that by default. iOS 27 draws the search role as a plain tab with the field
at the top unless `.tabViewSearchActivation(.searchTabSelection)` is set,
which also opens the keyboard when Search is picked. A hand-drawn bottom row
on iOS 27 was tried and dropped: it had none of the system's motion. The
prominent role and `.searchToolbarBehavior(.minimize)` don't give the
bottom field. The phone runs iOS 27.3; check Search on an iOS 27 simulator
as well as 26. Debug builds
take `-ChappySiteOrigin <origin>` to open every web tab on a preview deploy.

Theme is app-wide (`SiteAppearance` in `NativeFeel.swift`): the app reads
the site's shared `theme` cookie, sets its windows to match (native screens
and the tab bar included), and tells every open page through a `storage`
event, which next-themes handles as a change from another tab. A theme
picked on any page reaches the whole app.

Known gaps: a launch that opens straight on Books doesn't preload the other
tabs until one of them shows.

Icons (Owner, 2026-12-07: "use the actual Phosphor icon so it's consistent
with what we actually use on the website"): `pnpm generate:ios-icons` writes
the site's Phosphor icons and brand marks into
`ios/Chappy/Assets.xcassets/Phosphor` as template SVGs, outlined at 24pt for
the tab bar and bold at 18pt for the Books bar, menus, badges and Search rows,
each matched to the icon the site draws for the same thing. `pnpm verify`
fails when the catalog is stale. SF Symbols remain only where the site has no
icon: the empty states and the Weight Log.

A pushed book is blank for 3 to 5 s on the Max64 simulator before the page
paints (frame timestamps, 2026-12-07), and its cover image lands about 3 s
later still. A spare web view started ahead of the push didn't change that,
so it was removed: the wait is the page's own load, not WebKit's start.
Next to try: draw the cover, title and author natively from the cached shelf
at once, with the page loading under them. Measure on the phone first.
Seek simulator recordings with timestamps (`ffprobe -show_entries
packet=pts_time`): they are variable frame rate, and `-ss` frame grabs gave
timings off by seconds.

Text size uses `-webkit-text-size-adjust`. `pageZoom` scaled each page
without reflowing it, so large sizes ran past the right edge. At the largest
sizes the Lifts title truncates, since the site styles it as one line.

## Native Lifts tab (Owner, 2026-12-07)

The Lifts tab draws the weightlifting dashboard natively
(`ios/Chappy/Lifts/`), in the site's order: Training History, Featured
Lifts, Strength Progression, All Workouts and All Exercises. Exercise and
workout pages stay the live site, pushed on the Lifts stack. The plan, the
Owner's answers and the gaps are in `docs/plans/ios-native-lifts.md`. The
site's logic lives in pure modules under `src/app/weightlifting/lib/`, and
`ios/ChappyTests/LiftsParityTests.swift` checks the port against
`src/lib/weightlifting/parity/`.

## Search fields and bars (Owner, 2026-12-08; #179)

These replace what the older sections above say.

- Search fields: "a few too many places to search". Only the Search tab
  and Books' magnifying glass have one. `.searchable` sits on the Search
  tab's content, because on the TabView iOS pins its field atop every tab.
  `SearchFieldTests` checks each tab.
- Home: a swipe past the first shelf does nothing in the app ("I'd rather
  that it just doesn't activate"); the site keeps it (`edgeSearchAllowed`).
- Bars: Books, Lifts and Systems show no title once scrolled, and no
  screen but Search fades at the top ("No need for the top fade"). The tab
  bar keeps its soft fade.
- Reading stats is a glass card as tall as its content: the year stepper
  heads it, with no title, Done button or larger size; a tap outside
  dismisses it ("you just press elsewhere to dismiss", 2026-12-08).
- The Daylight pages end on their last section, with no skyline footer:
  the tab bar is the page's foot (2026-12-08).
- A tab root that pushes pages keeps a bar. A hidden root bar comes apart
  on a swipe back: the page's trailing buttons slide away with it while the
  back button rides the page's edge (Owner, 2026-12-09). Lifts still hides
  its bar. Search's heading sits in its bar. The Systems cards' bar is
  empty: their heading is in the page and scrolls away with the cards,
  because in the bar it stayed on screen over them ("static and always
  on", Owner, 2026-12-10). The cards' scroll view ignores the bar's safe
  area and pads by the status bar's height, so the heading rests in the
  bar's row. It fades out while a document is over the cards, because a
  swipe back holds the document's Back button over that spot.
- A screen that hides its bar still sets
  `.navigationBarTitleDisplayMode(.inline)`. Without it iOS holds the large
  title's room open during a bounce, and the page hangs low, then snaps up.

## Native Systems tab (Owner, 2026-12-07)

The tab opens on the homepage's three Personal Systems cards, and the
Manual and the Routine are native too (Owner, 2026-12-08; #185). `/manual`,
`/routine` and their subdomains belong to this tab. Personal Systems draws
chappyasel.com/systems in SwiftUI (`ios/Chappy/Systems/`) in the Daylight
design: the sky band, the five folding sections, the Seven
Layers accordion, dropdowns with status dots, and one bar button with the
Sections list, Share and Copy Link. Books and site pages it links to open
live on its stack. `docs/plans/ios-native-systems.md` has the design, the
decisions and the gaps. Parity: `src/lib/systems/parity/` (systems-
prefixed fixture, manifest and vectors, `pnpm generate:systems-parity`) and
`ios/ChappyTests/SystemsParityTests.swift`; the app reads the manifest at
run time, so the site's labels, glyphs and colours reach it with each build.

## Tilt to Look (2026-12-08, build 34, PRs #178 and #182)

The phone's gyroscope moves the page the way a mouse does on a desktop, an
app-only feature for Guideline 4.2.

- `ios/Chappy/DeviceTilt.swift` integrates the gyroscope's rotation rate,
  leaks it back to rest over 2.5 s, holds it at a 12° leash, and calls
  `window.__chappyTilt(x, y)` on each visible web view at 60 Hz. It runs only
  while a tracked page is on screen, the app is active, Reduce Motion is off,
  and Settings' Tilt to Look is on.
- `src/lib/ios/deviceTilt.ts` receives it; a reading older than 400 ms is
  rest. In the app `CameraRig` rests the pointer and turns the finished
  pose rigidly about the grass at the bottom edge of the frame
  (`bottomEdgePivot`, `turnViewAboutPivot`, `DEVICE_TILT_*` in
  `pointerCameraTilt.ts`), so the bottom of Home holds still while the shelf
  and skyline swing (Owner, 2026-12-08). The meadow check poses that turn;
  pitch goes toward the top only, since a lower eye found the front line at
  0.7 to 0.75 aspect.
- With tilt doing the looking, the app drops the swipe's 4° rubber-band
  turn past the first and last shelf (`roomEdgeMotion.ts`). Swipe travel
  between shelves stays. Home's card holds still too: it keeps its resting
  height, scrolls inside, and wears the tab bar's dark glass in both themes
  (`data-app-card` in `PlacardLayer.tsx`).
- `HeroParallax` slides the daylight hero's stars, birds and cloud tile by
  depth (`--dl-tiltx`, `--dl-tilty`) on Musings and the manual. The native
  Systems sky does the same through `TiltParallax` and `DeviceTilt.eased`
  (`ios/Chappy/Systems/DaylightSky.swift`).
- Not yet felt on a phone by an agent: headless captures inject the calls.

## Native glass card on Home (Owner, 2026-12-08)

The Owner asked to move Home's bottom card from the page into the app so it
can use native glass, and chose "shell first": a native card now, with the
site's section cards still inside it, and each unit's contents drawn
natively later, one at a time.

- `ios/Chappy/HomeCard.swift`: a `UIGlassEffect` card over Home's web view,
  the tab bar's untinted dark glass in both themes (Owner, 2026-12-08: it
  read as a different material with a tint). A drag up or a tap on the
  title opens it with the site sheet's spring; open, its contents scroll
  below the title and blur and fade into the glass at both ends: iOS's soft
  scroll edge under the site's scroll-fade mask (Owner, 2026-12-08: "real
  progressive blur at the top"; 2026-12-09: the title flipped dark with text
  behind it, and the bottom should fade to match; the fades are 48 deep,
  not 72, matching the site's sheet, and start 24 up in the header), and a
  drag down closes it (Owner, 2026-12-08: pinning
  it "defeats the whole purpose"). Tilt never moves it. A sideways swipe
  travels the room, and the X leaves a glass pill that brings it back.
  `HomeCard.pinned` holds it still at peek instead, as #182 does for the
  room's web card in older builds.
- While the card is dismissed, the tab bar shrinks to iOS's two circles,
  Home and Search, and the pill sits between them (Owner, 2026-12-27: "when
  it's collapsed the tab bar collapses into the mini view like the new Peer
  tab bar does"). Peer's bar shrinks as a list scrolls, and the room never
  scrolls, so `MiniTabBar` plays a short drag on an empty scroll view behind
  the room. The card and the bar move together: the pill, or a tap on the
  shrunk Home button, brings both back. The pill fades out before the opening bar
  reaches it, and the tab crossfade's still goes at once, since it would
  hide the card for half a second. Every tab keeps the full bar with
  VoiceOver or Switch Control on, since iOS 27.3 leaves a shrunk bar's
  buttons out of the accessibility tree.
- Books, Lifts, Systems and the pages they open shrink the bar on the way
  down and open it back at the top (Owner, 2026-12-28: "kind of nice to in
  general have it collapse like that"). That's iOS's own behavior for a
  native scroll view. A web page (a book, the manual, Musings) names its
  scroll view to its controller for it (`TabBarEdge`), except while a
  book's saved notes cover it offline. iOS alone sometimes
  leaves the bar small at the top, so the page also opens it there
  (`followsTabBar`). The blur at the bottom fades out as the bar shrinks and
  back in as it opens (Owner, 2026-12-29), on web pages through `TabBarEdge`.
  `MiniTabBarTests` checks it with real taps; run it on each new iOS.
- The room page leaves its own sheet out when `<html>` has
  `data-native-card`, which only this build sets (`HomeCard.script`). Older
  builds and the website keep the web sheet. The room posts
  `{card: {unit, label, index, peek}}` on `chappyRoom`, or `{card: null}`
  during golf, a modal, Field Notes, a focused prop or a photo
  (`NativeCardBridge` in `PlacardLayer.tsx`, `stacks/dom/nativeCard.ts`).
  The app calls `window.chappyNativeCard.travel(dir)` and `.frame(top,
  expansion)`, so the camera still frames the room above the card.
- `/app/card` renders every unit's placard with the room's stylesheet, one
  shown at a time (`window.chappyCardShow`). It posts the shown unit's
  height and every tapped link on `chappyCard`, and the app opens links as
  the room would (`SiteBrowser.openFromCard`).
- Known gaps: a sideways swipe on a horizontally scrolling row inside the
  card travels the room instead of scrolling the row. A link to a room stop
  reloads Home at that stop rather than travelling. The card page loads
  while the room boots, which hasn't been checked against the room's
  quality learning.

## Native glass overlays (Owner, 2026-12-08; #191)

The Owner asked for native glass wherever the site draws CSS glass. The app
draws each glass control itself above the page, since glass can't sit under
web text in one web view.

- The app sets `data-native-glass` on <html>. An element marked
  `data-glass-surface` is hidden there, and `src/lib/ios/nativeGlass.ts` posts
  its frame, text, icons, fills and tap targets on `chappyGlass` each frame.
  `ios/Chappy/NativeGlass.swift` draws them in `UIGlassEffect` and clicks the
  page's element on a tap.
- New glass opts in with `data-glass-surface`, and each icon in it with
  `data-glass-icon="<Phosphor name>"`. Add the name to `ios-icons.mjs`; the
  test fails on a missing icon.
- Glass text is laid out in Georgia, not Georgia Pro, while the flag is set
  (`globals.css`), because the app draws it in the phone's Georgia. Georgia
  Bold is about 8% wider, and until 2026-12-25 most two-word titles lost
  their last word: "Chappy's Weightlifting" read "Chappy's".
- Marked so far: the photo viewer (close, caption, link, pager), prop
  captions and their link, portal and globe labels, the 2D room's notice and
  object labels.
- Not yet: hover-only tooltips (rail, Field Notes trigger), glass inside the
  native card's `/app/card` page (talk cards, stats cards), and sheet
  controls, which phones never show.
- `NativeGlassTests` checks the pager and X with real taps. Debug builds take
  `-ChappyRoomScript <js>`, run once the room is live, to open a state.

## Tab crossfade (Owner, 2026-12-09)

A tab switch crossfades the pages over 0.25 s (`TabCrossfade` in
`ChappyApp.swift`); the tab bar keeps its own animation. What the simulator
showed while building it:

- The order depends on how the tab changed. After a link or an App Intent
  sets `AppNavigation.selection`, UIKit has made the new tab the selected
  controller but the old page is still in the tab bar controller's
  `UITransitionView`, and the swap lands 30 to 130 ms later (0.6 to 0.9 s on
  a tab's first visit). A tap on the tab bar swaps the pages first and
  changes the selection after, with Home's view already out of the window.
  The first build took its still at the selection only, so a tap faded a
  still of the new page after the 1.5 s limit, and a return to Home showed a
  blank screen for about 1.75 s (Owner, 2026-12-10: "switching between pages
  ... so slow", "a lot of the text just disappeared"). A gesture recognizer
  on the tab bar (`TabTouches`) now takes the still, and Home's held frame,
  when a finger comes down; a touch that changes nothing drops them 0.5 s
  after it lifts.
- To see the order on the simulator, tap the bar from XCUITest
  (`app.tabBars.buttons["Books"]`); `simctl openurl` stops at an "Open in
  Chappy?" prompt, and a programmatic switch takes the other order.
- A `CATransition` added at selection time missed that swap, so the fade
  watches for the new page and starts then.
- `snapshotView(afterScreenUpdates: false)` mirrors its source live until
  the source leaves the window, then keeps its last frame. A snapshot of the
  `UITransitionView` showed the new page at once; one of the old page works.
  `drawHierarchy` leaves out Liquid Glass.
- Home's web view draws nothing for about 0.35 s after it returns, so Home
  keeps a still of its last frame over the web view (`holdLastFrame`) until
  three animation frames have run, or 1 s.
- iOS draws its own short blend between tabs, so a capture with a broken fade
  still shows one or two blended frames. Check fade spans with
  `ffmpeg -vf "select=gt(scene\,0.004),showinfo"` on the recording.

## Universal links (Owner, 2026-12-10)

A chappyasel.com link tapped in Messages, Mail or Notes opens the app when
it's installed. `public/.well-known/apple-app-site-association` names the
app and excludes `/api`, `/app`, files (any path with a dot, which no
page has, plus generated icons and share images) and
`OwnerBuild.privatePaths`; the app sends those to Safari, so they can't be
universal links or Safari would hand them back. The entitlement lists www,
books, weightlifting, manual and routine. The apex redirects to www, and
Apple doesn't follow redirects for the file, so apex links stay in Safari.
`onOpenURL` gets the links: a tab's page opens on its tab, and a page with
no tab (/meet, /privacy) opens on Search's stack, as a Spotlight result
does. `src/lib/ios/appSiteAssociation.test.ts` keeps the file, the private
paths and the entitlement in step.

Apple's CDN caches the file, so a new or changed one can take up to a day
to reach phones. Universal links never fire from a link typed into Safari
or from a page on the same domain. Leaving the app for Safari through the
status bar's domain button can turn them off for that domain; a long press
on a link and "Open in Chappy" turns them back on.

App Clips (discussed the same day): not now. A `/meet` clip from an NFC
card is the one fit, and it waits until the full app is on the App Store.

## iPhone Duo (2026-12-29)

Every screen but Home, the Weight Log included, was photographed on the simulator's Duo closed, open
and open turned tall (`DuoScreensTests`; the layout facts are in
`docs/facts.md`). Home has its own change. What was wrong, and what holds it:

- A book's page ran under the side column's buttons, its folded header pinned
  below the top with the notes showing over it, and the crumb was back. The
  page's frame now ends at the column (`BookPageContainer`), and the header
  rises into the bar's line only where the bar is over a phone-width page.
  Elsewhere it pins under the bar, or at the top when the bar is on the side.
- Meet's title and booking card ran under the same buttons. Same frame.
- The bottom blur showed with no tab bar under it (`TabBarEdge`).
- iOS doesn't draw the shelf's large title when the bar is on the side, closed
  always and open on some launches, so the page draws it there.
- Lifts' and Systems' titles rested on the glass (`clearsScreenEdge`).
- Reading Stats kept room for the column its card covers, which broke
  "116,892" over two lines.
- The Weight Log's table ran on under the side buttons, hiding the weekend.
  It clips there now (`WeekGrid`).

- The shelf's filter, sort and More stayed in the empty bar at the top. They are
  separate toolbar items now, so iOS puts them in the column. Reading Stats is
  under More there, and the tab bar's Search is the only one.
- Open wide, the middle column of covers sat on the fold (`ShelfFold`), and
  Lifts ran one list across 867 points (`RowColumns` makes two columns).
- Systems' and Musings' sky stopped in a hard line at the column. It runs under
  it in the app and in Safari (`SideColumnSky`).
- A fold kept the scroll offset, which is another chapter or other books at the
  new width. The page (`PagePlace`) and the shelf (`ShelfPlace`) go back to
  what was on screen.

`testBookStaysClear`, `testMeetStaysClear`, `testTitlesStayClear`,
`testShelfButtonsStandInTheColumn`, `testNoCoverCrossesTheFold` and the two
`testAFoldKeeps...` tests hold the layout. They need Xcode 27.3 and skip on any other phone.
What the Owner chose, and why, is in `docs/plans/iphone-duo.md`.

An open or standing Duo also has layouts of its own:

- **A page beside its list** (`BesideStack`, on Books and Lifts). The list has
  the whole screen until a row is pressed, then the page opens beside it, and
  Back closes it. The edge between them drags, and each tab keeps a width for
  each shape. A Duo opened like a book gets the fold as its edge. A fold moves
  the page between the stack and the row without loading it again
  (`PageKeeper`). Filter, sort and More leave the bar while a page is open.
- **Home's card beside the room** open wide, as the website shows it, and under
  the fold when the Duo stands half folded on a table (`HomeCard`). Held tall it
  stays under the room.
- **A book quote while the Duo stands like a tent** (`Tent`, `TentRule`,
  `TentQuotes`), in a window over the app, with a new one every 4 minutes. The
  list comes from the site. The app turns on its side only then (`AppTurns`).
  App only: a website can't see the hinge.

`testABookOpensBesideTheShelf`, `testALiftOpensBesideTheList`, the two
`testDraggingTheEdge...` tests, `testAFoldKeepsThePage`, `DuoHomeTests` and
`DuoTentTests` hold these. Not checked on a real Duo: whether Rotation Lock
stops the tent's turn, which side gravity reads as, and what 30 minutes of
quotes costs the battery.

## Known gaps

- The app icon is the Owner's own square crop of the Miami photo (`Profile 4.jpg`,
  2026-12-27), at 1024 with no alpha channel (App Store Connect rejects one) and
  no metadata. The website's icons use the same photo (`public/images/about/portrait.jpg`).
- Owner-only builds: only `pnpm ios:phone` sets the `OWNER` Swift condition
  (`ios/Chappy/OwnerBuild.swift`). Every other build compiles out the Weight
  Log, its Log Weight and Save Weight intents and the owner token, and opens
  the site's signed-in pages (`/weight-log/edit`, `/dad`, `/youtube`,
  `/admin`) in Safari, so App Review never meets Google sign-in in the app
  (4.8) or a hidden feature (2.3.1). Simulator and test builds leave OWNER
  out too; pass `SWIFT_ACTIVE_COMPILATION_CONDITIONS='$(inherited) OWNER'`
  to xcodebuild to check the Weight tab there.
- 4.2: Books, Lifts, Systems and Search are native SwiftUI now, with widgets,
  Spotlight and Tilt to Look. The review notes should say so; the room and
  musings stay web views.

- Weight Log: no background refresh (`BGAppRefreshTask`), so the cache
  refreshes only on open. Plan and Set points stay on the web editor.
- Devin's PR #162 findings left open: Go to date into another phase loads
  it but doesn't open the day's cell; Go to date on a past week with no row
  opens nothing (the web editor builds a bare row); the 3-week card under
  today's entry keeps the save's values after a table correction; widgets
  show gallery samples as live data when the fetch fails.
- The hand-built Log Weight Shortcut and its `WEIGHT_LOG_ENTRY_TOKEN` still
  work; retire them once the Owner has moved the Action button to the app's
  Save Weight or Log Weight intent.

## App Store submission (2026-12-10)

In the repo:

- `ios/Chappy/PrivacyInfo.xcprivacy`: no tracking; PostHog's product
  interaction, install id and IP-derived coarse location for analytics,
  declared as linked since one id joins a visitor's events;
  the site's error reports; what /meet takes (name, email, phone, LinkedIn
  profile, note);
  UserDefaults under CA92.1. The widget calls no required-reason API, so it
  has no manifest.
- www.chappyasel.com/privacy (`src/app/privacy/page.tsx`) says the same in
  words, and Settings opens it (guideline 5.1.1 wants it inside the app).
  Change the page and the manifest together.
- `ITSAppUsesNonExemptEncryption` is NO and the version comes from
  `MARKETING_VERSION` (1.4 since 2026-12-31; 1.0 shipped as build 688,
  1.1 as build 702, 1.2 as build 705, 1.3 as build 790, 1.4 as build 809);
  the build number is main's commit count, as on the phone.
- `pnpm ios:app-store` archives origin/main without OWNER and exports
  `Chappy.ipa`; `--upload` sends it to App Store Connect. It signs with the
  team's API key, the one Daybreak's TestFlight upload uses:
  `~/.appstoreconnect/private_keys/AuthKey_<id>.p8` and
  `~/.appstoreconnect/issuer_id` (`ASC_KEY_PATH`, `ASC_KEY_ID` and
  `ASC_ISSUER_ID` override them). Xcode has no Apple account signed in on
  these Macs, so the key is required. An export of build 673 on 2026-12-10
  made the App Store profiles for the app and the widget.

- Offline reading (`ios/Chappy/Books/OfflineBooks.swift`): after each shelf
  load and 10 s after launch, the app saves every book's notes from
  `books.getById` to Application Support (283 books, about 3 MB), four at a
  time, refetching a copy older than three days. A book page that fails
  offline with no saved webarchive draws the notes natively
  (`OfflineBookView`, `NoteBlocks` for the markdown, Notion toggles opened
  as headings); pulling down tries the page again. Settings has an Offline
  Reading switch, on by default; off deletes the saved notes. Its footer
  shows the count. Debug builds take `-ChappyOffline YES` to open books from the
  saved notes; `OfflineReadingTests` uses it.

- Share Analytics (Settings, on by default): off stops `ShelfAnalytics` and
  sets the `chappy_no_analytics=1` cookie on `.chappyasel.com`, which
  `src/lib/analytics.ts` reads before it loads PostHog and before each
  event or error report. A cookie rather than a page script, so pages
  loaded later in any web view see the switch as it is now.

Still to do, in order:

1. The App Store Connect record for `com.chappyasel.site`, named Chappy.
2. `pnpm ios:app-store --upload`, then a TestFlight pass on the phone.
3. App Privacy answers that match the manifest (analytics linked, not
   tracking), the privacy policy URL,
   6.9" iPhone screenshots (the app is iPhone only), description, keywords,
   support URL (www.chappyasel.com), and the review notes below.
4. Submit for review, with a screen recording of the steps in the notes
   attached in App Review Information.

Guideline 4.2 (Minimum Functionality) is the risk: personal and portfolio
apps are usually rejected as "not sufficiently different from a mobile
browsing experience." The notes lead with what a website can't do and give
the reviewer steps to see each one.

### Listing

What App Store Connect shows, set from here (2026-12-10). Change it here
first.

- Name: Chappy Asel ("Chappy" was taken). Subtitle: Book notes, lifts and
  systems.
- Category: Books, then Lifestyle. Age rating: 4+ (nothing in the
  questionnaire applies). Price: free, every country but mainland China,
  which needs an ICP filing.
- Support URL: https://www.chappyasel.com. Marketing URL:
  https://www.chappyasel.com. Privacy policy URL:
  https://www.chappyasel.com/privacy. Copyright: 2026 Chappy Asel.
- Keywords: `book notes,reading,books,notes,lifting,training log,workouts,routine,manual,personal`
- Screenshots and the header, in three steps (Owner, 2026-12-27: "rethink
  those app stopre images and need a header"). Six frames run from day to
  night, each over its own shelf of the 3D room, and the first is the room
  alone. Each has its tab's plain name and no selling line (Owner, 2026-12-27:
  "totally cringe"), and only the shelf is framed, midway between the name and
  the phone, with no city, bridge or moon behind it:
  1. `AppStoreScreenshotsTests` on an iPhone 18 Pro Max simulator
     (1320 × 2868) with `TEST_RUNNER_CHAPPY_SCREENSHOTS=1` captures the raw
     screens. Run it once in light and once in dark
     (`xcrun simctl ui <id> appearance light`), and export each xcresult's
     attachments to `<raw>/light` and `<raw>/dark`. Lifts is scrolled so its
     bar chart shows (Owner, 2026-12-28: "a bit, even more visual"), and
     `testLiftsScreenshot` retakes it alone. The app's pages scroll behind the
     clock, so `statusBars` in config.json covers that strip with the one from
     the same screen before it scrolled.
  2. `pnpm ios:app-store-art --out <art>` renders the shelves from the live
     site. It needs a Mac with a GPU. Look at each one: the "C" on About turns,
     so retake it with `--only about` when it faces away. It takes the city and
     the moon out of the sky's shader, and stops if that shader has changed.
  3. `pnpm ios:app-store-frames --art <art> --raw <raw> --out <dir>` writes the
     six frames and `header.png` (5244 × 2950). Names, shelves and places are
     in `scripts/ios/app-store-frames/config.json`. A shelf that moves in its
     render needs its `shelf` edges there measured again. The bezel is
     Apple's product art by way of the Weightlifting App's light copy;
     `dark-bezel.py` darkens it.

  The iPhone Duo has a second, wide set (2853 × 2007): Home on the whole open
  phone, then Books, Weightlifting and Systems open over their shelves, and a
  quote on a standing phone. It uses the same three steps:
  1. `AppStoreDuoScreenshotsTests` on an iPhone Duo simulator (Xcode 27.3 and
     iOS 27.3, which can fold it), once in light and once in dark. It keeps
     the open screen at 2853 × 2007 and the standing one at 2034 × 1398.
  2. The `duo-` shelves come out of `ios:app-store-art` with the others. In a
     wide view a negative tilt lowers the camera and leaves the shelf where it
     is, so make room with the dolly.
  3. `--only duo` writes `duo-1.png` to `duo-5.png`.

  Apple shows a "made for iPhone Duo" badge on a listing with Duo screenshots,
  and requires them from April 2027 for apps built with the iOS 27.1 SDK or
  later.

  Upload them to an unsubmitted version through the App Asset Library API,
  since the live version's pictures can't change: frames are
  `APP_SCREENSHOTS_AND_PREVIEWS` images placed as `APP_SCREENSHOT` in
  `IPHONE_DYNAMIC_ISLAND_LARGE_PROFILE` (the Duo's go in
  `IPHONE_DUO_PROFILE`, which takes 2853 × 2007 and 2034 × 1398 pictures
  either way up, ten at most), and the header is a
  `CREATIVE_ASSETS` image placed as `PRODUCT_PAGE_HEADER_ASSET` in
  `DEFAULT_PROFILE`. A new version starts with copies of the last version's
  placements, so delete the ones you're replacing from the draft first.
  1.4 kept the phone's six and the header, and only added the Duo's five.
- Version 1.3 (Owner, 2026-12-29, "submit") carries the new frames, the
  header and the new icon, and goes live by itself once approved. Its What's
  New: "Home now opens with a soft picture that fades into the 3D room.
  There's a new app icon too." A new version starts with the last one's
  What's New, so write it each time.
- Version 1.4 (Owner, 2027-01-01, "ok") is the first with the iPhone Duo
  layouts and the Duo frames, and goes live by itself once approved. The quote
  frame shows Hamming's "The Art of Doing Science and Engineering" (Owner,
  2027-01-01: "choose a better quote"). Its What's New: "Chappy now fits
  iPhone Duo. Open it to read a book or a lift beside its list, or stand it
  up for a quote from my books."

Description:

```text
Chappy is the iPhone app for chappyasel.com: my book notes, training log
and personal systems.

Books: the books I've read, with my notes on most of them. Sort and filter the
shelf by tag, search inside the notes, and see reading stats. Every book's
notes are saved on the phone, so they open without a connection.

Lifts: my training records, charts and a calendar of workouts.

Systems: my user manual, daily routine and the systems I run on.

Home is the 3D room from the site, and Musings has my writing.

Widgets show the book I'm reading and my latest post, and Spotlight finds
any book.

On iPhone Duo, a book or a lift opens beside its list, and standing the phone
up shows a quote from one of my books.

No account, no ads, nothing to buy.
```

### Review notes

Paste into App Store Connect, App Review Information, Notes:

```text
Chappy is the iPhone app for chappyasel.com: my book notes, training log
and personal systems. No account or sign-in is needed, and nothing is
behind a paywall.

The Books, Lifts and Systems tabs and Search are native SwiftUI, not web
views. They read the site's public data and keep it on the phone:

1. Offline reading. Every book's notes are saved on the phone. While
   online, open Books, then Search > Settings: the Offline Reading footer
   counts the saved books once the download finishes (about 30 seconds). Then turn
   on Airplane Mode, open Books, and tap any book: it opens from the
   saved notes.
2. Widgets. Long-press the Home Screen and add Chappy's Currently Reading
   or Latest widget. Tapping a widget opens that book or post in the app.
3. Spotlight. Swipe down on the Home Screen and search a book title, such
   as "Atomic Habits". Books and posts open in the app.
4. Tilt to Look. On Home, tilt the phone to look around the 3D room.
   It can be turned off in Search > Settings.
5. Books tab. Sort, filter by tag, search inside the notes, and open
   reading stats from the chart button at the top left.
6. Lifts tab. Training records, charts and a calendar of workouts, with a
   long press on a day for its summary.

Home (the 3D room) and the Musings posts are web views of the site, so new
writing appears without an app update.

The privacy policy is in Search > Settings > Privacy Policy and at
https://www.chappyasel.com/privacy.
```

Before pasting, check each step on the TestFlight build. The widget names,
the stats button and the Lifts long press come from the code, not
from a run on the store build.

## Next

1. Deep review of the owner-app bearer path (Codex, then a fresh Claude).
   Store builds compile it out, so it doesn't hold up submission.
2. Simulator pass on the worker: the room in WKWebView, tabs, Weight tab,
   widget taps. TestFlight covers it for the store build.
3. Background refresh for the weight cache.
