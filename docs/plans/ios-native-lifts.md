# Native Lifts tab

Goal: the iOS app's Lifts tab draws the weightlifting dashboard
(`/weightlifting`, `src/app/weightlifting/(dashboard)`) in SwiftUI, with the
same parity treatment the Books shelf got (AGENTS.md "iOS app parity",
`docs/plans/ios-app.md` "Native Books tab"). The Weight Log stays on Search's
stack and is out of scope.

Status: plan, waiting on the Owner's answers (2026-12-07).

## What the site page has at phone width

The page is one column: a header, a paragraph, then five collapsible
sections, each a card. Every section header (icon and title, SF Rounded)
collapses its card; all start open, and nothing remembers the choice.

Header

- The weightlifting app's icon and "Chappy's Weightlifting" (SF Rounded,
  semibold), linking to the homepage. The app hides nothing here today.
- "Synced 3h ago" under it, with an amber dot when the last sync failed.
  Its tooltip (phone sync time, last workout date, "Ingested … · trigger",
  "Last sync attempt failed") only opens on hover, so a phone never sees it.
- The story paragraph, with "an app I originally built in high school"
  linking to the App Store listing.

Training History (`TrainingOverYears.tsx`)

- Year stepper: ‹ All Time ›. Back from All Time goes to the newest year,
  forward from the newest year goes to All Time. Disabled at the oldest year.
- A year-over-year chip ("▲ 12% volume vs 2024"), green or red, that jumps
  to the previous year.
- Four stats in a 2 by 2 grid: Workouts, Total Sets, Volume (lbs), Hours,
  each with a subline in Total mode ("3.9 a week", sets per workout, Eiffel
  Towers, days in the gym, from `statTranslations.ts`).
- "On pace for ~N workouts · ~X.XM lbs" for the current year.
- Mode Total, /wk, /day and metric Volume, Hours, Workouts, both saved in
  localStorage (`weightlifting-stats-v2-*`, default Total Workouts).
- Stacked bar chart, one bar per year (All Time) or per month (a year).
  Volume stacks by category in the app's colors, Hours by weekday (blue
  ramp), Workouts by time of day (five colors). An in-progress period gets
  a dashed projected cap in Total mode. Touch shows a tooltip with each
  segment, the total and the projection.
- Legend chips; focusing one dims the other segments and shows its number.
  Volume hides categories under 2%. Workouts adds "Workout start times in
  Pacific time." and each chip's hour range.

Featured Lifts (`PersonalRecords.tsx`)

- A table of the chart's selected lifts, strongest first: category dot,
  name (links to the exercise page), "N instances", est. 1RM in lbs and the
  set behind it ("5x225").

Strength Progression (`StrengthProgressionChart.tsx`)

- Range All, 5Y, 2Y, 1Y, 6M (`?range=`), mode All, PR, Aggregate
  (`?mode=`; PR is the phone default, Aggregate the desktop one).
- "12 exercises ⌄" toggles a row of removable pills (shortened names). The
  Add picker (search, strongest first, 20 rows, best 1RM) is desktop only:
  a phone can remove lifts but not add them. Adding Deadlifts replaces its
  variations, and the picker hides variations while the lift is selected.
  The selection is `?exercises=` and also drives Featured Lifts.
- All and PR: one line per lift in its category color, carried to today.
- Aggregate: the summed best 1RMe per month (blue line), PRs per month
  (bars on a second axis), an asymptotic fit through July 1 anchors (red
  line, Nelder-Mead in the component), the anchors labeled, next July's
  target (green dot), the asymptote as a labeled line, Jan 1 year lines.
  Above it: Current, Projected max, Progress %, Rate lbs/year, and the
  explainer paragraph.
- Empty states: "Select exercises to view progression", "No data for
  selected exercises".

All Workouts (`YearCalendar.tsx`)

- Year stepper (`?year=`), bounded by the first workout and this year.
- Twelve month grids, two across, Monday first. A workout day is bold with
  a bar split by category; today is circled. Tapping a day loads
  `/weightlifting/workout/<date>` (a phone gets the page, not a sheet).
  The per-day category breakdown is a hover tooltip, so phones never see it.

All Exercises (`AllExercises.tsx`)

- Search field, category menu (All categories plus each, with its dot),
  sort menu (Most recent, Most instances, Name), "N exercises".
- Rows: dot, name, category, "N instances", "Last Mar 4, 2026", chevron,
  linking to the exercise page. 25 at a time, then "Show more exercises".

States: each section has a skeleton, an error card with Retry
(`QueryErrorFallback`), and an empty line.

Analytics: the page sends only `deep_page_entered {page: "weightlifting"}`
(`AnalyticsRouteTracker`). No control on it captures an event.

Data: nine public tRPC queries, all under `weightlifting.*`: `getStats`,
`getTrainingAnalytics`, `getCategoryVolume`, `getTrainingSplits`,
`getTopExercises {minSets: 10}`, `getPersonalRecords`, `getSyncStatus`,
`getCalendarData {year}`, `getStrengthProgression {exercises}`, plus
`getExerciseDirectory`.

Pages it opens: the exercise page (`/weightlifting/<slug>`, a port of the
weightlifting app's exercise analytics: sort picker, podium, graph, Show
More with Strength at Bodyweight, query controls, instance rows, variation
picker) and the workout page (`/weightlifting/workout/<date>`: name, date,
stats, exercise cards with supersets).

## Native design

One `NavigationStack` in the Lifts tab, one scrolling page in the site's
order, drawn with iOS controls. Exercise and workout pages are pushed as
live web pages (question 1).

- Bar: large title "Chappy's Weightlifting" (question 2 for the font), the
  sync line under it as a button that opens a small popover with the
  tooltip's lines, so a phone sees them for the first time. No ••• menu:
  theme, font and sound live in Settings under Search.
- Story paragraph as text, its link opening the App Store.
- Sections: a header row with the site's Phosphor icon and title that
  collapses the card, as on the site.
- Training History: a stepper (‹ All Time ›) with the year-over-year chip
  on the right, the 2 by 2 stats grid, the pace line, two segmented
  pickers, a Swift Charts stacked bar chart with drag-to-select showing the
  tooltip's rows above the chart, and legend chips you tap to highlight.
  Metric and mode saved in UserDefaults with the site's defaults. Books'
  `ReadingStatsView` already draws the same shape, so this shares its
  stepper and chart code.
- Featured Lifts: rows, each pushing the exercise page.
- Strength Progression: two segmented pickers, the pills as a wrapping row
  (tap to remove) behind "12 exercises", and an Add button that opens a
  sheet with a searchable list (the site's 20 strongest that match). Swift
  Charts lines; Aggregate draws PRs per month as bars on a scaled trailing
  axis, the trendline, anchors, target and asymptote.
- All Workouts: the stepper and twelve month grids, two across. A tap
  pushes the workout page; a long press shows the day's categories and
  counts with Open and Share.
- All Exercises: a search field, Category and Sort menus, the count, rows
  that push the exercise page, and "Show more exercises".
- Pull to refresh. The last answers are saved to
  `Caches/lifts-dashboard.json`, so the tab draws at launch and offline.
  The ten queries go in one tRPC batch request.
- Links: `/weightlifting?exercises=…&mode=…&range=…&year=…` sets the
  dashboard state; an exercise or workout link pushes its page. Search
  results, widget taps (Latest workout) and other tabs' links go through a
  `LiftsNavigation.open`, as Books' does. Tapping the tab pops to the
  dashboard, then scrolls to the top.
- Pushed pages get the Books page treatment: the tabs' scripts, link taps
  posted to the app (another exercise or workout pushes, the dashboard
  pops, other sections switch tabs, off-site opens a Safari sheet). The
  pages' own back links are hidden through `data-app-chrome`.
- Analytics: `deep_page_entered {page: "weightlifting"}` once per return to
  the front, through a sender shared with the shelf (Books' sender is
  private today; Search's gap list wants the same move).

## Parity harness

The dashboard's logic moves out of the components into pure modules that
the components render from, as Books did:

- `lib/trainingHistory.ts`: scope stepping, stats per scope, chart bars and
  projection, legend keys and totals, delta and pace text, number formats,
  labels, colors, storage defaults. Takes `now` as an argument.
- `lib/strengthProgression.ts`: range cutoff, the All, PR and Aggregate
  series, `fitAsymptotic`, July anchors, target, rate, the stats line,
  `shortenName`, toggle and Add-picker rules, Jan 1 lines, default mode.
- `lib/yearCalendar.ts`: month cells (Monday first), year bounds, the day's
  sorted breakdown and label.
- `lib/featuredLifts.ts` (exists) gains the table's filter and sort.
- `lib/exerciseDirectory.ts` (exists) gains its labels and page size.
- `lib/dashboardUrl.ts`: parse and write the nuqs parameters.
- `lib/syncStatus.ts`: the sync line and its details.

`src/lib/weightlifting/parity/` holds a synthetic fixture, a controls
manifest (every label, option and order above) and vectors computed from
those modules; `parity.test.ts` fails `pnpm verify` when they're stale
(`pnpm generate:lifts-parity`), and `ios/ChappyTests/LiftsParityTests.swift`
checks the Swift against the same files. The fit compares parameters within
a tolerance. Vectors won't cover chart drawing, collapse animation, touch
selection or PostHog delivery.

## Order of work

1. Site: extract the pure modules, components render from them, unit tests
   unchanged and green, the generator, fixture and vectors.
2. App: models, API batch, cache and store; then the sections top to
   bottom; then pushed pages and link routing; then analytics.
3. `ChappyApp.swift`: Lifts tab shows `LiftsView` (a small edit, rebased
   on the lead's follow-up).
4. Simulator pass on the worker, Verify page, install on the Owner's
   phone.

## Gaps and decisions

The Owner's answers (2026-12-07, "yes" to all three):

1. Exercise and workout pages stay the live site, pushed on the Lifts stack
   the way book pages are. Their native versions are later work.
2. Headers use SF Rounded, as the site's Lifts page does, not Georgia.
3. The app adds touch versions of three desktop-only features: the
   Strength Progression Add picker as a searchable sheet, the sync details
   on a tap of "Synced 3h ago", and a long press on a calendar day for its
   categories with Open and Share. The site at phone width is unchanged.

Decided while building:

- One tRPC batch request for the first draw, saved to
  `Caches/lifts-dashboard.json`, so the tab draws at launch and offline.
  Pull to refresh. The app fetches it in the background once the first
  tab is up, instead of preloading the Lifts web view.
- No ••• menu: Share and Copy Link sit on each row's long press.
- `deep_page_entered {page: "weightlifting"}` is sent once each time the
  app comes to the front with Lifts showing, as the site sends it once per
  visit.
- All Exercises shows 25 rows, then "Show more exercises" adds 25.
- Training History's chips light their segments on a tap (the site
  reacts to the pointer). The touched bar's numbers sit above the chart, so
  a finger doesn't cover them.
- The exercise page's `← Chappy's Weightlifting` link carries
  `data-app-chrome`, so the app hides it behind its own Back button.

Known gaps:

- Exercise and workout pages are web pages (Q1).
- Swift Charts' axis ticks and padding are close to Recharts', not equal:
  the vectors check the numbers and words, not the pixels.
- The PR-count axis on Aggregate is drawn on a scaled share of the value
  axis, since Swift Charts has one y scale per chart.
