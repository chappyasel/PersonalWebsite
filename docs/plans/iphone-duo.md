# iPhone Duo support (iOS app and website)

The Owner asked for the app's screens to use the iPhone Duo's shapes well, for
an ordinary iPhone to behave exactly as before, and for the website to fit the
Duo's Safari. AGENTS.md "iOS app parity" and "Reviews and merging" apply. The
layout facts already found are in `docs/facts.md`, and what landed before this
plan is in `docs/plans/ios-app.md` "iPhone Duo".

Status, 2026-12-31: every slice is merged and live. Slices 1 and 2 landed in #339,
5 and 7 in #340, and 3, 4, 6, 8 and 9 in #343. #344 keeps a pressed quote up until
its book is in place and fades the bottom of the website's card, and #345 hides the
grip between a list and its page until it's dragged. "Left open" lists the rest.

| Slice | What the Owner gets | Where | Needs |
| --- | --- | --- | --- |
| 1 | Today's broken screens fixed, shelf buttons in the side column | app and site | nothing |
| 2 | Folding keeps an open book's page and the shelf's place | app | 1 |
| 3 | A pressed book opens beside the shelf | app | 2 |
| 4 | The same on Lifts | app | 3 |
| 5 | Home's card beside the room in Safari | site | 1 |
| 6 | Home's card beside the room in the app | app | 5 live |
| 7 | The list of quotes the tent reads | site | nothing |
| 8 | A quote while the phone stands like a tent | app | 7 live, 2 |
| 9 | Half folded on a table: room above, card below | app | 6 |

Slices 5 and 7 can be built beside 2, 3 and 4, because they touch only `src/`.
Slice 6 can be built beside 4. Slice 8 can be built beside 4, 6 or 9. Slices 2,
3 and 4 go in order, and so do 6 and 9.

## Decisions

All three are the Owner's short yes to a recommendation (Owner, 2026-12-29,
"Go with your recommendation"). They are weak confirmations, so new evidence or
the Owner's own words can change them.

1. Closed, and open wide, which has the same side column: the Bookshelf's
   filter, sort and More are real toolbar items in the column. Cover size and
   Reading Stats are under More. The shelf's own search button goes, and the tab
   bar's Search stays. The tab bar stays whole.
2. Open: pressing a book opens its notes beside the shelf, about half and half.
   The shelf fills the screen until a book is pressed, and Back closes the book.
   Held tall, the shelf gets the narrower side. Lifts does the same with its list
   and the pressed lift or workout. On Home the card sits beside the room as a
   tall panel, in the app and on the website.
3. Standing like a tent: a quote from the Owner's book notes with its cover, and
   a new one every few minutes. Pressing it opens the book. It works only with
   the app already open.

The mock page also showed these, with no question asked. Half folded on a table,
Home puts the room above the fold and the card below, and no other screen gets a
layout for that pose. Folded like a book gets no layout of its own.

A list beside its detail can always be resized. That is the Owner's rule for
every app, so slices 3 and 4 never use a fixed width.

### Where the build differs from the mock page

- Quotes. The page said 299 quotes from 147 books. 137 of those, from 65 books,
  come from notes whose summary is generated, and nearly all of them sit inside
  that generated section, so the Owner may not have picked them. Seven more name
  a different speaker. Without both groups, 152 quotes from 79 books are left
  (counted 2026-12-29 with a rough script). Slice 7 has the rule.
- Home held tall. The card stays below the room, as today. A 370 pt panel would
  leave the room under 300 pt of a 669 pt screen, and the half-folded layout
  needs that same shape with the card below. The mock drew the panel open wide
  only.
- The shelf's filter, sort and More aren't on screen while a book is beside the
  shelf. The column then holds the book's Back and More, as the mock drew it.
  Closing the book brings them back.

## The shapes

Measured on the iOS 27.3 simulator. No real Duo has been measured.

| Pose | Points | Bars |
| --- | --- | --- |
| Closed | 466 x 678 | 84 pt column at one side |
| Open wide | 951 x 669 | the same column |
| Open tall | 669 x 951 | ordinary bars, 82 pt at the top |
| Folded like a book | 951 x 669 | column, fold from x 456 to 496 |
| Half folded on a table | 669 x 951 | ordinary bars, fold from y 456 to 496 |
| Tent | 678 x 466 once the app may turn | column, at the left or the right |

In Safari, open wide and open tall have bars across the top and no column. The
page gets the full 951 or 669 pt of width and about 85 pt less height.

One rule tells an open Duo from every other screen: the window's smaller side is
at least 600 pt. An ordinary iPhone's is at most 440, and a closed or standing
Duo's is 466. The rule needs no hinge reading, so the first frame is right,
although the hinge is known only about 0.4 s after launch. An app sharing the
inner screen with another app gets a narrower window and keeps the push it has
today.

## How a page sits beside its list

Use one `NavigationStack`, as today, whose root is one row
holding the shelf and the open page. Don't use `NavigationSplitView`.

How it works:

- `BooksNavigation.path` stays the only record of what is open. Closed, and on an
  ordinary iPhone, the stack pushes it as it does now. Open, the stack is given an
  empty path and the root shows `path.last` beside the shelf.
- The shelf is the root in every pose, so a fold never rebuilds it.
- The page beside the shelf puts Back (`ToolbarItem(placement:
  .cancellationAction)`, the placement Apple names for a custom Back button) and
  its More menu in the stack's own bar. Open wide, iOS moves both to the side
  column. Chapcast has this structure on the Duo already: one stack, one layout,
  toolbar items in the column.
- Only a phone whose screen's smaller side is at least 460 pt gets the new root.
  Every other iPhone runs today's `NavigationStack` and `ShelfView` with nothing
  wrapped around them.

Why not a real split view:

- It has no state in which the list fills the screen and the detail is hidden.
  `NavigationSplitViewVisibility` has only `automatic`, `all`, `doubleColumn` and
  `detailOnly` (read in the iOS 27.3 SDK). Decision 2 needs exactly that state.
- With two columns showing, Apple's guide says the bars are vertical only for the
  detail and horizontal for the list. The shelf's buttons would move from the
  side to the top each time a book opened.
- A fold rebuilds its columns, which Fleet and Chapcast both met. A book's page is
  a web view, so a rebuild reloads it.

What we give up is the edge iOS draws itself. The Duo guide allows a drawn edge
when a split view won't do, and Chapcast's `DuoListEdge` has a working one with a
UI test. `ArrangementView` was ruled out because nothing in its interface lets a
person drag the split.

### Widths

- Open wide, the edge starts at the middle of the screen, which is also the fold.
  The shelf gets 475 pt, and the page gets 391 pt before the side column.
- Open tall, the shelf starts at 268 pt (40%) and the page gets 401 pt.
- The shelf goes down to 240 pt and the page to 320 pt. That lets the shelf be 240
  to 547 pt wide, and 240 to 349 pt tall.
- Each of the two shapes keeps its own share, saved with `@AppStorage`, so turning
  the phone never changes the other one.
- Under 350 pt the shelf shows two columns whatever the cover size, because one
  Medium cover would fill it.
- Folded like a book, the edge moves to the fold strip and neither side crosses
  it. The saved share comes back when the phone is flat. This is what keeps the
  text readable, so it doesn't count as a layout for that pose.
- The edge is a hairline with a 24 pt drag area. A small grip shows only while
  it drags (Owner, 2026-12-30). VoiceOver can
  adjust it.

### The riskiest unknown, and the experiment for it

Nobody has checked that one `WKWebView` can move between a pushed screen and the
side panel in a fold without reloading, going blank or losing its place. Today it
can't: `BookWebView.dismantleUIView` calls `close()`, which drops the page's
message handlers and stops it loading. The same experiment shows whether emptying
the stack's path in a fold draws a pop animation, or leaves bar buttons drawn at
no size, which iOS has done in Fleet after quick folds.

Run it first in slice 3, before the rest is reviewed, as one UI test on a Mac with the
iOS 27.3 runtime:

1. Open a long book, scroll it, and set `window.__kept = 1` in the page.
2. Fold closed to open wide to tall to closed, then 20 quick folds.
3. Check that `window.__kept` is still 1, that the block at the top is the same,
   that the shelf's view was made once, and that Back and More have a size.

If the page doesn't survive, the panel layout is used closed as well, with the
page covering the shelf, so the web view never moves. The Owner would notice one
thing on a closed Duo: swiping back from the edge would need our own gesture. If
the layout fails some other way, stop and bring it back to the Owner, because the
split view can't do decision 2 as written.

## What a fold must keep

| State | Where it lives today | What keeps it |
| --- | --- | --- |
| Open book, lift or workout, and the back stack | `path` in the navigation singletons | unchanged, read by both forms |
| The page's web view | `@State` in `BookPageView`, closed when the view goes | `PageKeeper`, outside the views (slice 2) |
| Place in the page | the web view's offset | the page puts its top block back after a width change (slice 2) |
| Place on the shelf | the scroll view's offset | the first visible book's id (slice 2) |
| Search text, filters, sort, size | `BooksStore.shared` | nothing to do |
| Search field open, sheets | `@State` in `ShelfView` | the shelf is never rebuilt |
| Lifts sections open or shut | `@State` in each section | the dashboard is never rebuilt |
| Home's card: resting place, scroll, section | `HomeCard`, one UIKit view | unchanged, with one new resting place |
| Deep links, Spotlight, widgets, links from other tabs | `open(url)` changes `path` | unchanged, so they open beside the list |

A press on the shelf sets `path` to that one book instead of adding to it, so
Back closes the book even after ten presses. On an ordinary iPhone the path is
empty when the shelf can be pressed, so the result is the same there. A link
inside a book's page still adds to the path, and Back returns to the book before
it. Pressing the tab's button closes the book, then scrolls to the top.

## Slices

Every slice is reviewed as on-screen work: none touches access control, a
migration or import, or writes to an outside service. Every slice ends on a Verify
page of the landed build. App slices run `phoneplan prepare` before the land and
`pnpm ios:phone` after the merge.

### 1. Repairs

It carries out decision 1 and fixes what the audit found: two search buttons on
the shelf, a cover on the fold open wide, no fade at the bottom of pages when the
bar is at the side, and Lifts rows running the full width.

- `ShelfFold` sizes the covers so a gap falls on the fold. Medium shows five.
- Lifts rows go in two columns when a card is at least 592 pt wide.
- Closed, Safari ends the Systems and Musings sky in a hard line beside its side
  column, and that stays: no page can draw there (`docs/facts.md`). In the app the
  sky runs under the column.

The audit's last item, Home's card in Safari open wide showing only its title, is
fixed by slice 5. A taller card would have moved the camera, the boot picture and
the CSS once for this slice and again for that one.

### 2. A page and the shelf keep their place

The Owner notices: fold the phone with a book open and the page stays at the same
line. The shelf stays at the same books.

A plain stack already keeps its web view through a fold, so the page keeper moved
to slice 3, where the page first changes places.

Changes:

- `ios/Chappy/Books/BookPageView.swift`: the page notes the block at its top, and
  when its width changes it scrolls back to that block. A touch cancels it.
- `ios/Chappy/Books/BooksView.swift`: `ShelfPlace` follows the visible books
  through `onScrollTargetVisibilityChange` (iOS 18), and the shelf scrolls back to
  the first of them after its column count changes.

Tests: `ShelfPlaceTests`, and `DuoScreensTests.testAFoldKeepsThePlaceInABook` and
`testAFoldKeepsTheShelfsPlace`. `OfflineReadingTests` and `SwipeTests` still pass.

### 3. A book beside the shelf

The Owner notices: decision 2, on Books. The pressed book has a ring, and the edge
between the two drags.

Changes:

- `ios/Chappy/BesidePages.swift` (new): the list and page in one row, the drawn
  edge, and the path handed to the stack.
- `ios/Chappy/Books/PageKeeper.swift` (new) owns each `BookPageBrowser` by the
  page's own id, so a page can move between the stack and the side panel. The same
  address can be in a path twice, so `BooksPage` gets an id. A browser is closed
  only when its page has left the path and no container holds its web view.
- `ios/Chappy/BesideWidth.swift` (new): pure functions for the starting width, the
  least and most, the fold strip, and the 600 pt rule.
- `BooksView.swift`: the root, the ring, the shelf's buttons hidden while a book
  shows, and two columns under 350 pt. `ShelfFold` stays for the shelf alone on
  the open screen.
- `BookPageView.swift`: Back and More when beside. The header doesn't rise into
  the bar there, though the panel is under 500 pt wide.

State: when a book opens or closes, the shelf's columns change, so the shelf
scrolls to keep the pressed book in view. An open search field stays open, because
closing it rebuilds the shelf. The web view follows the edge live. If that
stutters on the phone, it resizes when the drag ends.

Tests:

- Unit, `PageKeeperTests`: the same page twice gets two browsers, a page that
  leaves the path is closed once, and a page still in the path is never closed.
- `testAFoldKeepsThePage`: the three checks from the experiment.
- Unit, `BesideWidthTests`: each number under "Widths", at 951, 669, 466 and 440.
- `testABookOpensBesideTheShelf`: no page and no edge before a press. After it the
  shelf and page don't overlap, neither runs under the column, the pressed book is
  marked, and tall the shelf is the narrower one. After pressing three books, one
  Back leaves the shelf.
- `testDraggingTheEdgeSizesTheShelf`: from a few points to each side of the edge,
  then turned and turned back to the same width.
- `testALinkOpensBesideTheShelf`: launched with `-ChappyOpenURL`, open and closed.
- `testNothingCrossesTheFold`: needs the book pose added to `Pose`.

### 4. A lift or workout beside the list

The Owner notices: the same on Lifts, with the pressed row marked.

Changes: `ios/Chappy/Lifts/LiftsView.swift` and `LiftsNavigation.swift`, using
`BesidePages`. The Lifts list goes down to 300 pt, because a row holds a name and
its numbers. The dashboard hides its bar today, so the bar shows only while a page
is beside it.

Systems keeps its push. Decision 2 names Books, Lifts and Home, and the Systems
documents are for reading at full width.

Tests: `testALiftOpensBesideTheList` and `testDraggingTheEdgeSizesTheLifts`, and a
picture at 300 pt to check that a row's name and numbers don't overlap.
`LiftsTouchTests` still passes.

### 5. Home's card beside the room on the website

The Owner notices: in Safari, open wide, the card is a tall glass panel on the
left with its text showing, and the shelf is centered in what is left.

Changes:

- `src/app/components/stacks/mobile/presentation.ts`: `cardBesideRoom(width,
  height)`, true from 800 up to 1200 px wide, wider than tall, and at least 500 px
  high. No phone on its side is 500 px high, so ordinary iPhones don't change. An
  iPad on its side and a small desktop window do get the panel. The repo's rule is
  that layout follows the window's size and never the device.
- `dom/PlacardLayer.tsx` and `dom/mobileSheetGeometry.ts`: the sheet's contents in
  a panel 39% of the width, from 320 to 400 px, 16 px in from the edges. It scrolls
  inside, X dismisses it to the pill, and a sideways swipe still changes section.
  It doesn't drag up or down.
- `boot/sideInsets.ts`: the panel's width counts as a left inset, read from
  `--room-inset-card`. The camera, the boot stage and the still room read insets
  there already and shift the shelf to the center of what is left. They read it
  again when the card is dismissed or golf takes the room, which give the width
  back.
- `scene/worldLayout.ts`: the camera also has to stand farther back.
  `cameraCompositionForViewport` fits the shelf between the insets only on a tall
  screen. Open wide it uses the whole window's shape, so the shelf would run
  behind the panel. `scene/golfVisibility.ts` and the boot stage use the same
  numbers and must agree with it.
- `illustration/roomBootShell.css`: the same rule as a media query, for the first
  paint.
- `dom/nativeCard.ts`: an app build that has the panel sets `data-native-card` to
  "panel", and the page then takes the width off by the same rule. An older app
  leaves it empty and gets the room as it is now. The page already knows its size,
  a dismissal and golf, so the app sends no width.

State: resizing across the rule keeps the section, the dismissed state and the
card's scroll.

Tests: unit tests for `cardBesideRoom` at 951x584, 669x866, 466x678, 402x874,
956x440, 1024x690, 1199x700 and 1200x700. A test that the CSS query and the
function agree at those sizes. Unit tests for the insets with a panel open and
dismissed, and for the shelf's edges landing between the panel and the right side.
On screen, Safari on the simulator open wide, tall and closed, with the address
typed in, and a desktop window dragged through 800 and 1200 px.

### 6. Home's card beside the room in the app

The Owner notices: the same panel in the app, open wide.

Changes: `ios/Chappy/HomeCard.swift` gets a frame beside the room, sized by slice
5's rule (`HomeCard.panel`). `ios/Chappy/SiteBrowser.swift`
and the bundled first pictures (`HomeCardAboutWide`, `RoomCover*` for the open
shape) match the new framing, or a launch would jump. The site must be live
first, or the room would sit behind the panel.

State: opening the phone shows the panel whether the card was low or open, and
closing it puts the card back where it was. A dismissed card stays dismissed.

Tests: `HomeCardSizeTests` gets the panel's frame at 951x669, plus no panel at
669x951, 466x678, 402x874 and 440x956. `DuoHomeTests.testCard` checks that the
panel is clear of the column, that the text scrolls, that X and the pill work, and
that the card returns to its old height when closed. `HomeCardTests` still passes
on an ordinary iPhone.

### 7. The quotes

The Owner notices nothing until slice 8.

The site picks the quotes and the app saves the answer. Reading them out of the
saved notes on the phone was the other choice. It fails when Offline Reading is
off, the saved notes don't say which books have generated summaries, and it would
need a second copy of the rule in Swift with parity vectors. On the site, a better
filter ships without an app build.

Changes:

- `src/lib/books/quotes.ts`: a pure `bookQuotes(book)`.
- `src/server/api/routers/books.ts`: `books.getQuotes`, a `publicProcedure` query
  returning `bookId`, `title`, `author`, `coverUrl` and `text` for each quote. The
  notes it reads are already public.

A quote is kept when all of these hold:

- It is a blockquote line in the book's notes, 40 to 160 characters once Markdown
  marks, tags and its own quote marks are removed.
- If the book has `isAutomated` set, the quote isn't under the `Summary` or `Key
  Takeaways` heading, which are generated there.
- It reads alone: it doesn't start mid-sentence, and it has no shorthand such as an
  arrow or a bracketed word.
- The book is finished.
- It doesn't name another speaker, after a line break or a dash. The screen credits
  the book's author, so such a quote would be credited to the wrong person.
- It has no link, and the same words weren't already kept from a re-read.

Tests: unit tests with one example for each rule, taken from the public notes. A
small saved answer (`src/lib/books/parity/quotes.json`) is checked against the
route's output type. Slice 8 adds that file to the app's test resources in
`ios/project.yml` and decodes it. On the notes of
2026-12-29 the rule keeps 144 quotes from 75 books.

### 8. The tent

The Owner notices: decision 3, from any tab. It fades in after the phone has stood
still for about half a second.

Changes:

- `ios/Chappy/Tent/TentRule.swift` (new): a pure function. The phone stands when
  the outer screen is on, the hinge is open at least 20 degrees, and the phone is
  on its side. It uses the angle because the simulator reports a tent as closed.
  Lying flat and shut on its side is not a tent, and neither is standing on a short
  end.
- `ios/Chappy/Tent/TentQuotes.swift` (new): fetches and saves the list, shuffles
  it, remembers the place, and moves on every 4 minutes.
  Nothing turns or covers the app until it has a first quote, and it looks again
  every 15 seconds while the phone stands. The saved list comes first, then a
  fetched one if none of its covers load. A quote counts as seen once it's on a
  standing phone with the app in use. The tent starts only while the app is in use.
  Each stand starts with a new quote.
- `ios/Chappy/Tent/Tent.swift` (new): the quote in its own window above the app,
  so sheets and pages stay as they are underneath, and `AppTurns`, the app
  delegate. It hears the hinge from a `UIHingeInteraction` behind
  `if #available(iOS 27.1, *)`, and takes the side from gravity, which Rotation
  Lock doesn't hide. The simulator has no accelerometer, so there it uses the
  device's orientation.
- `ios/Chappy/ChappyApp.swift`: the delegate and the hinge.

Turning. The app stays portrait in `project.yml`. The app delegate's
`application(_:supportedInterfaceOrientationsFor:)` answers landscape only while
the phone stands, and portrait at every other time. The app asks iOS to read it
again with `setNeedsUpdateOfSupportedInterfaceOrientations()`. Cloudbar allows the
turn on a Duo at all times, but here that would also turn every screen on a closed
Duo lying on its side, and none is laid out for that. iOS 27 marks this method
deprecated in favor of `UIWindowSceneDelegate`, but the app still supports iOS 26
and Cloudbar's test shows it works on 27.3.

iOS does turn the app when the answer changes while it runs (27.3 simulator,
2026-12-30). Unverified, since neither can be tried without the phone: whether
Rotation Lock stops the turn, and which side gravity reads as.

Pressing the quote calls `BooksNavigation.open` and shows the Books tab, as a
widget press does. The book is upright on the standing phone. The quote returns
the next time the phone is stood up.

Offline, it shows saved quotes whose covers are saved. With no quotes saved, the
phone stays as it is today.

Screen and battery. iOS would lock the phone within minutes, before a second
quote. So `isIdleTimerDisabled` is on while the quote shows: for as long as it
stands on a charger, and for 30 minutes on battery. After that, or in Low Power
Mode, iOS locks as usual. The app never changes the screen's brightness. The app
hides the room's web view under the quote, so it can stop drawing, and stops Tilt.
How much battery 30 minutes uses is unverified.

State: the window underneath turns too, so slice 2's shelf and page places are
what bring it back unchanged.

Tests:

- Unit, `TentRuleTests`: every pose, opening the phone quickly, flat on its side,
  and an ordinary iPhone on its side, which never matches.
- Unit, `TentQuotesTests`: slice 7's fixture decodes, no repeat until every quote
  has shown, the offline list, and the 30 minute limit with a clock passed in.
- `DuoTentTests` (new): the quote shows upright from each tab and over an open
  sheet, the longest quote fits at the largest text size, a press opens that book,
  and picking the phone up leaves the tab, page and place as they were. Launch
  arguments shorten the 4 minutes and supply the quotes.
- An ordinary iPhone turned on its side stays portrait.

### 9. Half folded on a table

The Owner notices: on Home, the room is above the fold and the card below it.

Changes: `ios/Chappy/HomeCard.swift`. When `reservedRegions` reports an active
fold strip that runs across the screen, the card's top rests just under it, and
`frame` tells the room how much is covered, as it does now. Unfolding puts the card
back where it was.

Tests: a unit test for the card's frame with a strip at y 456 to 496, and
`DuoHomeTests.testHalfFolded`: the card starts below the strip, ends above the tab
bar, and stays dismissed if it was dismissed.

## Testing every slice

- Duo tests need Xcode 27.3 and an iOS 27.3 runtime on a worker Mac. They skip on
  any other phone. After a fold, read frames instead of `isHittable`.
- Add the missing poses to `Pose` when a slice first needs them: book in slice 3,
  tent in slice 8, half folded in slice 9.
- Ordinary iPhone: install the build from before and the build from after, take the
  same screens with the clock fixed, and compare the pixels. Do Home, the shelf, a
  book, Lifts, a lift and Systems, then a push, a swipe back and a widget link. Any
  difference stops the land.
- Parity vectors: no slice changes the shelf's search, sort, filters or groups, so
  the existing vectors must pass untouched. If slice 1 moved a control, the
  controls manifest in `src/lib/books/parity/` and `ShelfManifestTests` say so.

The simulator can't show these, so they need a real Duo:

- What the hinge reports in a tent, and when the outer screen turns on.
- Auto-Lock, battery use and heat with a quote showing.
- Rotation Lock.
- Whether dragging the edge feels smooth beside a live page.
- Whether the panel and the grip are easy to reach.

## Left open

Seen on the landed build and kept (2026-12-30). The Owner hasn't ruled on them:

- A pressed book's side is blank until its page loads from the website, as on any
  iPhone. Drawing the cover and title from the shelf first would fill it.
- Half folded, the name at the top left of Home runs over the globe.
- In Lifts, the text in the shortest All-Time Bests bar touches its bottom edge, on
  every iPhone. A least height for the bar would fix it.
- Lifts shows its Search exercises field while the tab bar's Search is in the side
  column.
- A link or widget opened while the phone stands stays under the quote until the
  phone is picked up.

Not settled: in 3 of 5 runs of Safari on the simulated Duo, opening the phone
blanked the homepage or left "3D view unavailable" with its Retry 3D button. All
three were on a Mac at load 240 to 560. The other two were clean, and so were six
size changes during loading in Playwright's WebKit and Chromium. The cause wasn't
read from the page, so try it on a real Duo before changing the room's boot.

## The Owner's rules, by slice

- 3, 4: a list can be resized. Bars show no title once scrolled, and there is no
  fade at the top. A tab that pushes pages keeps a bar while a page shows.
- 3, 4, 6: tilt never moves the card, and the tab bar still shrinks on scroll.
- 5, 6: app and site change together, with the same size rule in both.
- 7, 8: plain copy and no labels of our own, so the screen has the quote, the title
  and the author, and nothing else.
- 8: text uses `BooksInk.serif` styles, never a point size.
- All: no shadow behind text, and Phosphor icons where the site has one.

Two earlier rules meet these decisions:

- Home's card opens by dragging, because pinning it "defeats the whole purpose"
  (Owner, 2026-12-08). Beside the room it covers nothing it needs to uncover, so
  it stays open and X dismisses it. The drag stays on every other shape.
- The shelf has its own search button (Owner, 2026-12-08). Decision 1 removes it only
  where the bar is at the side.

## Gaps to list in `docs/plans/ios-app.md`

Each goes in "Known gaps" with the slice that makes it:

- 3: the app opens a book beside the shelf on an open Duo. The website opens its
  page as before.
- 4: the same for Lifts.
- 8: the tent is app only, because a website can't see the hinge angle. This is
  from memory of Safari, unverified for iOS 27.3.
- 8: the tent works only with the app open, by decision 3.
- 9: half folded is app only.

## Checked and unchecked

Read in the iOS 27.3 SDK on 2026-12-29: `onHingeChange`, `DeviceHinge`,
`reservedRegions`, `toolbarVerticalEdge` and `ArrangementView` (iOS 27.1),
`onScrollVisibilityChange` (iOS 18), the four `NavigationSplitViewVisibility`
values, `isIdleTimerDisabled`, and both ways to answer for orientation. Apple's
"Preparing your app for iPhone Duo" page is the source for which column gets
vertical bars and for the Back button's placement.

Taken from measurements in Fleet, Chapcast, Cloudbar and this repo, not repeated
for this plan: the sizes above, toolbar items moving to the column, and a custom
layout keeping its views through folds.

Unverified: everything under "The riskiest unknown", the turn while running in
slice 8, and the list a real Duo is needed for. No code was built or run for this
plan.
