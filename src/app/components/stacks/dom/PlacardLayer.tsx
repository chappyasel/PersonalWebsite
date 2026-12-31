"use client";

// Museum placards — the dense DOM content for each unit, screen-fixed as a
// sibling of the canvas (never <Html transform>). Desktop: one framed panel
// per unit docked right, crossfaded by activeUnit. Mobile: a bottom sheet
// with three detents — peek (the default, filling the floor void under the
// bookcase), expanded (full height), and dismissed (a chip, the world with
// nothing on it). The active document mounts immediately; after the world is
// revealed, the remaining documents become resident one at a time during
// idle windows so travel never has to reconstruct them.
import { requestBookPrefetch } from "../bookPrefetch";
import { CARD_AWAY_ATTRIBUTE } from "../boot/sideInsets";
import {
  type StacksData,
  type StacksSlots,
  UNITS,
  unitIndexFromHash,
  unitUrl,
} from "../data";
import { isEditableShortcutTarget } from "../input/editableShortcutTarget";
import {
  CARD_BESIDE_GAP_PX,
  CARD_BESIDE_WIDTH,
  cardBesideRoom,
  cardBesideWidthPx,
} from "../mobile/presentation";
import { wheelStepGesture } from "../mobile/wheelStepGesture";
import { PHOTO_SOURCES } from "../photoSources";
import {
  effectivePlacardGlassMode,
  isSceneTraveling,
  useScenePerformanceSettings,
} from "../scene/scenePerformance";
import { bookLengthFraction } from "../scene/units/featuredBookGeometry";
import {
  STACKS_DESKTOP_QUERY,
  STACKS_MOBILE_QUERY,
} from "../scene/worldLayout";
import {
  closeStacksPanel,
  openStacksPanel,
  publishPanelFraming,
  setStacksSheetDismissed,
  useStacks,
} from "../store";
import {
  APPLE_VISION_PRO_URL,
  activateVisionRide,
} from "../visionRide/visionRideEntry";
import {
  BookOpenTextIcon,
  BooksIcon,
  CaretRightIcon,
  CaretUpIcon,
  ClockCounterClockwiseIcon,
  StarIcon,
  TagIcon,
  XIcon,
} from "@phosphor-icons/react";
import {
  AnimatePresence,
  type MotionStyle,
  animate,
  motion,
  useMotionValue,
  useReducedMotion,
  useTransform,
} from "framer-motion";
import Image from "next/image";
import Link from "next/link";
import {
  type CSSProperties,
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import audioLicenses from "~~/audio/LICENSES.json";
import licenses from "~~/models/LICENSES.json";

import { enhanceCoverUrl } from "~/lib/books/coverUtils";
import { getBookPath } from "~/lib/books/paths";
import type { HomepageBookPreview } from "~/lib/books/types";
import { useBookNotesActionLabel } from "~/lib/books/useBookNotesActionLabel";
import { recordModalOrigin } from "~/lib/originFlight";
import { useTapFirstCapability } from "~/lib/useTapFirstCapability";
import { devSubdomainUrl } from "~/lib/util";

import { Keycap } from "~/components/ui/keycap";
import { tooltipSurfaceClassName } from "~/components/ui/tooltip";

import { BookCoverSizeGroup } from "./BookCoverSizeGroup";
import { BookSubjectCards } from "./BookSubjectCards";
import {
  PlacardCardHeading,
  PlacardLinkCard,
  PlacardNestedLinkCard,
} from "./PlacardStatsCard";
import {
  chromeHidden,
  chromeKeyEventFrom,
  chromeKeyIntent,
} from "./chromeKeys";
import { desktopScrollViewportStyle } from "./desktopScrollViewport";
import { readFocusMode, writeFocusMode } from "./focusMode";
import {
  MOBILE_SHEET_HORIZONTAL_DOMINANCE,
  MOBILE_SHEET_TITLE_CLAMP,
  MOBILE_SHEET_TITLE_MIN_PX,
  MOBILE_SHEET_WHEEL_COOLDOWN_MS,
  type MobileSheetHeightMeasurement,
  type MobileSheetTopPull,
  type MobileSheetWheelIntentState,
  accumulateMobileSheetWheelIntent,
  mobileSheetChipActive,
  mobileSheetDimOpacity,
  mobileSheetGeometry,
  mobileSheetHidden,
  mobileSheetHorizontalSwipeIntent,
  mobileSheetMaterialOverscan,
  mobileSheetPeekHeight,
  mobileSheetPublishedCoverage,
  mobileSheetRenderedHeight,
  mobileSheetRestY,
  mobileSheetRubberBandY,
  mobileSheetScrollIntent,
  mobileSheetSpentPullCommits,
  mobileSheetTopPullAfterScroll,
  mobileSheetTopPullY,
} from "./mobileSheetGeometry";
import { MOBILE_SHEET_LIGHT_MATERIAL_CSS } from "./mobileSheetLightMaterial";
import {
  ROOM_COVER_ATTRIBUTES,
  hasNativeCard,
  postRoomCard,
  roomCoversCard,
} from "./nativeCard";
import { nextPlacardToPrepare } from "./placardResidency";
import { PLACARD_PAPER_SURFACE_CSS } from "./placardSurface";
import { pressLandsInRoom } from "./roomPress";
import { BookStatsCard } from "./statsCards";
import { useDesktopDetailsBoundary } from "./useDesktopDetailsBoundary";
import {
  MOBILE_CARD_BLEED_PX,
  MOBILE_SCROLL_FADE_PX,
  useMobileSheetScrollFade,
} from "./useMobileSheetScrollFade";
import { useNativeCardFraming } from "./useNativeCardFraming";
import { useSheetNavigation } from "./useSheetNavigation";
import {
  formatLength,
  formatReadDates,
  formatSingleReadDate,
} from "~/app/books/lib/format";

/** Home/End belong to the section whose scroller owns focus, not the room
 * behind it. Keeping this on the scroller also means nested links can use the
 * keys without first moving focus to an otherwise invisible scroll box. */
function handleSectionBoundaryKey(event: React.KeyboardEvent<HTMLDivElement>) {
  if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
  if (event.key !== "Home" && event.key !== "End") return;
  const target = event.target as HTMLElement;
  if (
    /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName) ||
    target.isContentEditable
  )
    return;
  event.preventDefault();
  event.stopPropagation();
  event.currentTarget.scrollTo({
    top: event.key === "Home" ? 0 : event.currentTarget.scrollHeight,
    behavior: "auto",
  });
}

/** Desktop placard. The containing panel is gone — a blurred panel holding
 * blurred cards was a box on a box (owner at browse) — so each content
 * block keeps its own single blurred surface and the headers sit directly
 * on the scene. Losing the container is also what buys the extra width.
 *
 * Desktop deliberately leaves the scroller unmasked. A mask creates a
 * backdrop root and prevents the cards inside it from sampling the scene;
 * keeping each card's glass on the card also lets native scrolling move its
 * content and surface in the same composited layer. */
const Panel = memo(function Panel({
  active,
  mounted,
  label,
  children,
}: {
  active: boolean;
  mounted: boolean;
  label: string;
  children: React.ReactNode;
}) {
  const scrollRef = useRef<HTMLDivElement>(null);
  return (
    <div
      aria-hidden={!active}
      // aria-hidden alone is a trap: the six inactive placards stay in the
      // tab order, so keyboard focus walks into content that is invisible
      // AND announced as hidden. `inert` is what actually removes a subtree
      // from focus and the a11y tree. It matters more now that the About
      // placard carries permanently sr-only photo-source links.
      inert={!active}
      // Fade-out-then-in: the entering placard waits for the leaving one —
      // simultaneous crossfade rendered as text-over-text mush (audit §2.5).
      // Full viewport height lets long sections scroll while the vertical
      // padding keeps native card surfaces clear of the viewport edges.
      className={`absolute inset-y-0 right-0 w-full ${
        active ? "pointer-events-auto" : "pointer-events-none"
      }`}
    >
      <div
        ref={scrollRef}
        data-stacks-scrollable
        onKeyDown={handleSectionBoundaryKey}
        tabIndex={active ? 0 : -1}
        aria-label={`${label} section content`}
        // aria-hidden is duplicated from the wrapper on purpose: the input
        // bridge and the scroll-isolation gate both look up the ACTIVE
        // scroller by this attribute pair.
        aria-hidden={!active}
        // Eighty pixels at each end lowers the initial header position and
        // gives the first and last cards more room at the scroll boundaries.
        // Keep this fixed rather than growing it with the viewport height.
        //
        // Native desktop overscroll is safe now that each card's material and
        // content live in the same composited surface: they rubber-band as one
        // instead of exposing lag between a scroller and a mirrored backing.
        // Scroll chaining is already handled a layer up — ScrollBridges' wheel
        // listener bails on targets inside [data-stacks-scrollable].
        className="stacks-scroll placard-scroll relative h-full overflow-y-auto px-8 py-20"
        style={desktopScrollViewportStyle}
      >
        {/* Keep short placards centred, with one pixel of overflow so native
            desktop rubber-banding also works when all the content fits. */}
        <div className="flex min-h-[calc(100%+1px)] flex-col justify-center">
          {mounted ? children : null}
        </div>
      </div>
    </div>
  );
});

/** Section-swap cadence shared by the desktop dock and mobile sheet. */
const SWAP_OUT_MS = 120;
const SWAP_IN_MS = 220;
/** A section change follows the horizontal room: forward content arrives
 * from the right and previous content from the left. Twelve pixels is enough
 * to make direction legible without making a reading panel feel like a
 * carousel. */
const SWAP_DISTANCE_PX = 12;

/** Framer's reduced-motion snapshot is correct at mount, but a browser or OS
 * preference can change while the page is open. Mirror the media query so an
 * already-mounted world also stops immediately (the world is not mounted at
 * all when reduced motion is present at boot). */
function useStacksReducedMotion() {
  const framerReduced = useReducedMotion();
  const [mediaReduced, setMediaReduced] = useState(false);
  useEffect(() => {
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setMediaReduced(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);
  return Boolean(framerReduced) || mediaReduced;
}

const PLACARD_IDLE_TIMEOUT_MS = 1_000;
const PLACARD_FALLBACK_DELAY_MS = 250;
const PLACARD_PREPARATION_GAP_MS = 500;

/** Mount the current document immediately. Once the world is revealed,
 * prepare one additional document per idle slice, nearest-first, and retain
 * it for the lifetime of the scene. Travel pauses the background queue so a
 * speculative mount cannot create the hitch this work is meant to remove. */
function usePreparedUnitSet(activeUnit: number, sceneRevealed: boolean) {
  const [prepared, setPrepared] = useState<Set<number>>(
    () => new Set([activeUnit]),
  );
  const preparedRef = useRef(prepared);

  useEffect(() => {
    if (preparedRef.current.has(activeUnit)) return;
    const next = new Set(preparedRef.current);
    next.add(activeUnit);
    preparedRef.current = next;
    setPrepared(next);
  }, [activeUnit]);

  useEffect(() => {
    if (!sceneRevealed) return;

    let cancelled = false;
    let idleHandle = 0;
    let delayHandle = 0;
    const idleWindow = window as Window & {
      requestIdleCallback?: Window["requestIdleCallback"];
      cancelIdleCallback?: Window["cancelIdleCallback"];
    };

    const schedule = () => {
      if (cancelled) return;
      if (isSceneTraveling()) {
        delayHandle = window.setTimeout(schedule, PLACARD_FALLBACK_DELAY_MS);
        return;
      }

      const prepareNext = () => {
        if (cancelled) return;
        if (isSceneTraveling()) {
          delayHandle = window.setTimeout(schedule, PLACARD_FALLBACK_DELAY_MS);
          return;
        }

        const nextUnit = nextPlacardToPrepare(
          activeUnit,
          UNITS.length,
          preparedRef.current,
        );
        if (nextUnit === undefined) return;

        const next = new Set(preparedRef.current);
        next.add(nextUnit);
        preparedRef.current = next;
        setPrepared(next);
        delayHandle = window.setTimeout(schedule, PLACARD_PREPARATION_GAP_MS);
      };

      if (idleWindow.requestIdleCallback) {
        idleHandle = idleWindow.requestIdleCallback(prepareNext, {
          timeout: PLACARD_IDLE_TIMEOUT_MS,
        });
      } else {
        delayHandle = window.setTimeout(prepareNext, PLACARD_FALLBACK_DELAY_MS);
      }
    };

    schedule();
    return () => {
      cancelled = true;
      window.clearTimeout(delayHandle);
      if (idleHandle && idleWindow.cancelIdleCallback) {
        idleWindow.cancelIdleCallback(idleHandle);
      }
    };
  }, [activeUnit, sceneRevealed]);

  return prepared;
}

export type PlacardBodies = Record<
  (typeof UNITS)[number]["slug"],
  React.ReactNode
>;

/** A desktop section's lightweight transition shell. Memoizing at this seam
 * means crossing one unit updates the outgoing and incoming shells while the
 * other five resident documents keep their React and scroll state untouched.
 * Delayed `visibility: hidden` lets the outgoing native glass finish its fade,
 * then removes it from backdrop compositing until it is active again. */
const DesktopUnitPanel = memo(function DesktopUnitPanel({
  active,
  interactive,
  returning,
  initial,
  mounted,
  label,
  slug,
  side,
  direction,
  reduceMotion,
  children,
}: {
  active: boolean;
  interactive: boolean;
  returning: boolean;
  initial: boolean;
  mounted: boolean;
  label: string;
  slug: (typeof UNITS)[number]["slug"];
  side: -1 | 0 | 1;
  direction: -1 | 1;
  reduceMotion: boolean;
  children: React.ReactNode;
}) {
  const duration = active ? SWAP_IN_MS : SWAP_OUT_MS;
  const delay = active && !returning ? SWAP_OUT_MS : 0;
  const visibilityDelay = active ? 0 : SWAP_OUT_MS;
  return (
    <div
      data-stacks-desktop-panel={slug}
      data-stacks-active={active || undefined}
      data-stacks-initial-panel={initial || undefined}
      data-swap-direction={direction > 0 ? "next" : "previous"}
      className="absolute inset-0"
      style={
        {
          "--stacks-panel-opacity": active ? 1 : 0,
          "--stacks-panel-fade-duration": reduceMotion
            ? "0ms"
            : `${duration}ms`,
          "--stacks-panel-fade-delay": reduceMotion ? "0ms" : `${delay}ms`,
          "--stacks-panel-fade-easing": active
            ? "cubic-bezier(0.16, 1, 0.3, 1)"
            : "ease-out",
          transform: `translateX(${reduceMotion || active ? 0 : side * SWAP_DISTANCE_PX}px)`,
          visibility: active ? "visible" : "hidden",
          transitionProperty: "transform, visibility",
          transitionDuration: reduceMotion ? "0ms, 0ms" : `${duration}ms, 0ms`,
          transitionDelay: reduceMotion
            ? "0ms, 0ms"
            : `${delay}ms, ${visibilityDelay}ms`,
          transitionTimingFunction: active
            ? "cubic-bezier(0.16, 1, 0.3, 1), linear"
            : "ease-out, linear",
        } as React.CSSProperties
      }
    >
      <Panel active={active && interactive} mounted={mounted} label={label}>
        {children}
      </Panel>
    </div>
  );
});

/** The desktop document changes in the same direction as the horizontal
 * room. Once prepared, a document stays mounted: scrollTop, decoded media,
 * and focus registration survive a trip away and back. An
 * inactive document rests twelve pixels on the side of the active
 * one where it lives in the room; changing activeUnit naturally sends the
 * outgoing panel the opposite way while drawing the incoming one from its
 * travel direction. The wrapper moves but never fades: opacity is inherited
 * by descendants, so putting it here would turn this into a Backdrop Root and
 * cut every card off from the scene it needs to blur. */
function DesktopPanel({
  activeUnit,
  interactive,
  returning,
  bodies,
  preparedUnits,
}: {
  activeUnit: number;
  interactive: boolean;
  returning: boolean;
  bodies: PlacardBodies;
  preparedUnits: ReadonlySet<number>;
}) {
  const reduceMotion = useStacksReducedMotion();
  const [initialActiveUnit] = useState(activeUnit);
  const previousRef = useRef(activeUnit);
  const direction: 1 | -1 =
    activeUnit === previousRef.current || activeUnit > previousRef.current
      ? 1
      : -1;
  useEffect(() => {
    previousRef.current = activeUnit;
  }, [activeUnit]);

  return (
    <>
      {UNITS.map((unit, index) => {
        // Hiding the dock moves this whole document offscreen. Keep its
        // content visible throughout the slide; only section travel fades it.
        const active = index === activeUnit;
        const side = index < activeUnit ? -1 : index > activeUnit ? 1 : 0;
        return (
          <DesktopUnitPanel
            key={unit.slug}
            active={active}
            interactive={interactive}
            returning={returning}
            initial={index === initialActiveUnit}
            mounted={index === activeUnit || preparedUnits.has(index)}
            label={unit.label}
            slug={unit.slug}
            side={side}
            direction={direction}
            reduceMotion={reduceMotion}
          >
            {bodies[unit.slug]}
          </DesktopUnitPanel>
        );
      })}
    </>
  );
}

/** One surface for a content block, matching the card the shared sections
 * draw for themselves. About and Books build their bodies here rather than
 * reusing a site section, so they'd otherwise be the only placards with no
 * surface at all.
 *
 * The surface lives on this same element as its content. That is important:
 * native scrolling can never move the copy independently from its glass. */
function PlacardCard({ children }: { children: React.ReactNode }) {
  return (
    <div className="homepage-card-container w-full">
      <div
        data-placard-surface=""
        className="homepage-card-content rounded-3xl border border-foreground/[0.06] bg-muted/40 shadow-[0px_4px_15px_1px_rgba(0,0,0,0.07)] backdrop-blur-[24px]"
      >
        {children}
      </div>
    </div>
  );
}

/** The CC-BY authors owed a credit, read out of the roster the model
 * pipeline generates rather than typed here — scripts/stacks-models.mjs
 * writes public/models/LICENSES.json, and a prop the owner picks tomorrow
 * brings its author with it.
 *
 * Intl.ListFormat rather than join(", ") so the sentence stays a sentence at
 * every length: one name, two names joined by "and", and the serial comma
 * beyond that. It is deterministic for a fixed locale and list, so the
 * server and client render the same string. */
const AUTHOR_LIST = new Intl.ListFormat("en", {
  style: "long",
  type: "conjunction",
}).format(licenses.attributionRequired);
const AUDIO_AUTHOR_LIST = new Intl.ListFormat("en", {
  style: "long",
  type: "conjunction",
}).format(
  audioLicenses.stacksAttributionRequired.map((credit) => credit.author),
);

/** The full library. Production is the real subdomain; in dev it follows
 * whatever host the site is being served from. */
function booksHref() {
  return process.env.NODE_ENV === "production"
    ? "https://books.chappyasel.com"
    : devSubdomainUrl("books");
}

function bookNotesHref(bookId: string) {
  return `${booksHref()}${getBookPath(bookId)}`;
}

function BookStars({ rating }: { rating: number }) {
  return (
    <span
      role="img"
      aria-label={`${rating} out of 5 stars`}
      className="inline-flex gap-0.5"
    >
      {Array.from({ length: 5 }, (_, index) => (
        <StarIcon
          key={index}
          aria-hidden
          weight={index < rating ? "fill" : "duotone"}
          className={`size-3 ${index < rating ? "text-amber-600 dark:text-amber-400" : "text-foreground/15"}`}
        />
      ))}
    </span>
  );
}

export function BookPreviewRow({ book }: { book: HomepageBookPreview }) {
  const bookNotesActionLabel = useBookNotesActionLabel();
  const coverUrl = enhanceCoverUrl(book.coverUrl);
  const dates = book.finished
    ? (formatReadDates(book.started, book.finished) ??
      formatSingleReadDate(book.finished))
    : book.started
      ? `Started ${formatSingleReadDate(book.started)}`
      : null;
  const length = formatLength(book.audioLengthMin, book.pageCount);
  return (
    <Link
      href={bookNotesHref(book.id)}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={`${bookNotesActionLabel} for ${book.title} by ${book.author}`}
      onMouseEnter={() => requestBookPrefetch(book.id)}
      onFocus={() => requestBookPrefetch(book.id)}
      onPointerDown={() => requestBookPrefetch(book.id)}
      onClick={(event) => {
        if (
          event.defaultPrevented ||
          event.button !== 0 ||
          event.metaKey ||
          event.ctrlKey ||
          event.shiftKey ||
          event.altKey
        )
          return;
        event.preventDefault();
        requestBookPrefetch(book.id);
        const cover = event.currentTarget.querySelector(".book-preview-cover");
        recordModalOrigin(
          (cover ?? event.currentTarget).getBoundingClientRect(),
        );
        useStacks.getState().setPendingBookId(book.id);
      }}
      className="book-preview-row -mx-2 grid h-full items-start gap-4 rounded-xl px-2 text-left transition-colors duration-200 hover:bg-foreground/[0.06] focus-visible:bg-foreground/[0.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-foreground/45"
    >
      <div
        data-placard-media-highlight="raised"
        className="book-preview-cover relative aspect-[2/3] h-[var(--book-preview-cover-size)] w-full overflow-hidden rounded-[4px] bg-foreground/5"
        style={
          {
            "--book-preview-thickness": `${3.5 + 2 * bookLengthFraction(book.pageCount, book.audioLengthMin)}px`,
          } as CSSProperties
        }
      >
        {coverUrl ? (
          <Image
            src={coverUrl}
            alt=""
            fill
            sizes="96px"
            className="object-cover"
          />
        ) : (
          <div className="flex size-full items-center justify-center bg-gradient-to-br from-muted to-muted-foreground/10 p-1 text-center">
            <span className="line-clamp-3 text-[8px] font-semibold leading-tight text-muted-foreground">
              {book.title}
            </span>
          </div>
        )}
      </div>
      <div data-book-preview-details="" className="min-w-0 self-start">
        <p className="book-preview-title homepage-card-body truncate font-serif font-semibold text-foreground">
          {book.title}
        </p>
        <p className="homepage-card-meta mt-px truncate text-muted-foreground">
          {book.author}
        </p>
        {book.rating !== null ? (
          <div className="homepage-card-meta mt-1 text-muted-foreground">
            <BookStars rating={book.rating} />
          </div>
        ) : null}
        {length ? (
          <p className="book-preview-detail mt-0.5 truncate text-muted-foreground">
            {length}
          </p>
        ) : null}
        {dates ? (
          <p className="book-preview-detail mt-0.5 truncate text-muted-foreground">
            {dates}
          </p>
        ) : null}
      </div>
    </Link>
  );
}

function BookLedger({
  books,
  recent = false,
}: {
  books: HomepageBookPreview[];
  recent?: boolean;
}) {
  return (
    <div className="book-ledger-container">
      <div className="book-ledger-grid">
        {books.map((book, index) => (
          <div
            key={book.id}
            className={
              recent && index >= 5 ? "book-recent-overflow" : undefined
            }
          >
            <BookPreviewRow book={book} />
          </div>
        ))}
      </div>
    </div>
  );
}

/** Separate cards for analytics, current reading, recent reading, and subjects.
 * The current reading card appears only when books are in progress. The animated shelf
 * remains on the flat fallback; the 3D home uses its added vertical room for
 * information instead of repeating the shelf. */
function BooksPlacard({
  bookPlacard,
}: {
  bookPlacard: StacksData["bookPlacard"];
}) {
  const href = booksHref();
  return (
    <BookCoverSizeGroup>
      <PlacardLinkCard
        href={href}
        label="Browse Book Notes reading stats"
        newTab
        mobileCompact
      >
        <BookStatsCard data={bookPlacard} />
      </PlacardLinkCard>
      {bookPlacard.current.length > 0 ? (
        <PlacardNestedLinkCard
          href={href}
          label="Browse Book Notes for currently reading books"
          newTab
        >
          <PlacardCardHeading
            icon={BookOpenTextIcon}
            className="mb-1 min-[1200px]:mb-0.5"
          >
            Currently reading
          </PlacardCardHeading>
          <BookLedger books={bookPlacard.current} />
        </PlacardNestedLinkCard>
      ) : null}
      <PlacardNestedLinkCard
        href={href}
        label="Browse Book Notes for recently read books"
        newTab
      >
        <PlacardCardHeading
          icon={ClockCounterClockwiseIcon}
          className="mb-1 min-[1200px]:mb-0.5"
        >
          Recently read
        </PlacardCardHeading>
        <BookLedger books={bookPlacard.recent} recent />
      </PlacardNestedLinkCard>
      <PlacardNestedLinkCard
        href={href}
        label="Browse favorite book subjects"
        newTab
      >
        <PlacardCardHeading icon={TagIcon}>
          Favorite subjects
        </PlacardCardHeading>
        <BookSubjectCards subjects={bookPlacard.subjects} libraryHref={href} />
      </PlacardNestedLinkCard>
    </BookCoverSizeGroup>
  );
}

/* ── Where the room stops, and therefore where the sheet starts ──────────
 *
 * Portrait frames the room badly. The camera is built around a landscape
 * unit, so on a 390x844 phone the bookcase finishes about two thirds of the
 * way down and the rest is bare floor — the owner's "it's hard to see the
 * bottom part", which is really "there is nothing down there". That void is
 * what the peek sheet fills, so the peek height is not a taste number. It is
 * the void, measured.
 *
 * The projection below is exact rather than eyeballed. CameraRig parks the
 * camera at (unitX, pose.y, pose.z) and aims it at (unitX, LOOK.y, LOOK.z),
 * so camera and target share a vertical plane and the angle between the view
 * axis and the ray to any point on that plane is simply the difference of two
 * pitches. A perspective camera then maps an angle theta off its axis to
 * tan(theta) / tan(halfFov) of a half-viewport.
 *
 * `pose` comes from cameraForAspect, which is the same function the rig uses,
 * so this follows the camera instead of assuming portrait — a landscape phone
 * (still under the md breakpoint, so still on the sheet) gets the wide pose's
 * much smaller void and lands on the floor clamp below.
 */

/** The resting look target. CameraRig damps look.y toward -0.08 with the
 * pointer centred, and its z is fixed. */
/** Header geometry is fixed across all detents; see mobileSheetGeometry. */
/** Near-viewport documents snap to the viewport cap instead of leaving an
 * accidental sliver above the sheet. Short documents remain content-sized. */
const SHEET_MAX_SNAP_PX = 44;
const SHEET_HEIGHT_EPSILON_PX = 0.5;

/** Height of the empty floor below the bookcase, in px — the peek height. */
function peekHeightFor(width: number, height: number): number {
  return mobileSheetPeekHeight(width, height);
}

/** Viewport height and the peek height derived from it, re-measured on
 * resize and orientation change. Measured rather than declared in `dvh`
 * because the sheet has to agree with the CANVAS, and the canvas takes its
 * height from the same `fixed inset-0` box this reads. */
/**
 * The iOS app's tab bar floats over the room's bottom edge. The app sets
 * this on <html>, in px, so the sheet rests above the bar as a card rounded
 * on all four corners instead of running behind it. Unset on the website.
 */
const APP_BOTTOM_INSET_VAR = "--app-bottom-inset";

function readAppBottomInset() {
  const value = getComputedStyle(document.documentElement).getPropertyValue(
    APP_BOTTOM_INSET_VAR,
  );
  return Math.max(0, Number.parseFloat(value) || 0);
}

function useSheetMetrics() {
  const [metrics, setMetrics] = useState<{
    vw: number;
    vh: number;
    peek: number;
    /** Room the app's tab bar takes at the bottom; 0 on the website. */
    inset: number;
  } | null>(null);
  useEffect(() => {
    const update = () => {
      const vw = window.innerWidth;
      const inset = readAppBottomInset();
      const vh = window.innerHeight - inset;
      // Width matters as much as height: cameraForAspect switches poses at
      // 0.75, and the two poses put the bookcase's feet in very different
      // places.
      setMetrics((prev) =>
        prev?.vw === vw && prev.vh === vh && prev.inset === inset
          ? prev
          : { vw, vh, peek: peekHeightFor(vw, vh), inset },
      );
    };
    update();
    window.addEventListener("resize", update);
    window.addEventListener("orientationchange", update);
    return () => {
      window.removeEventListener("resize", update);
      window.removeEventListener("orientationchange", update);
    };
  }, []);
  return metrics;
}

/** How far a touch has to travel before it is a drag rather than a tap. */
const DRAG_ARM_PX = 6;
/** Travel that commits the sheet to the next detent in that direction. */
const DRAG_STEP_PX = 72;
/** px/ms that commits regardless of distance. 0.6 is 600 px/s, about the
 * slowest thing that still reads as a flick rather than a placement. */
const FLING = 0.6;
/** The harder fling that skips a detent — expanded straight out to the chip.
 * Measured before assuming: an unhurried 180px pull down the sheet runs at
 * ~1.8 px/ms, so the first cut's 1.6 sent an ordinary collapse all the way to
 * dismissed. A skip has to be an obvious throw, and it also has to travel far
 * enough to mean it, hence the distance floor as well. */
const FLING_SKIP = 2.6;
const FLING_SKIP_MIN_PX = 120;
/** Minimum gap between velocity samples, and the pause after which the last
 * one is stale. */
const VELOCITY_SAMPLE_MS = 6;
const VELOCITY_STALE_MS = 100;
const SHEET_SPRING = {
  type: "spring" as const,
  stiffness: 420,
  damping: 42,
  mass: 0.9,
};
/** Backstop only. The swap normally lands when the exit animation reports
 * itself finished, because a TIMER cannot know when that is: measured on the
 * real page, a unit change costs a 149ms main-thread stall (the arriving
 * placard mounting), and React does not even render the fade until it is
 * over — so a 170ms timer fired with the content still at opacity 0.80, a
 * hard cut with a dip in it. Waiting for the animation instead gets a clean
 * 0.04 in both the warm and the cold case. This exists so a tab that never
 * paints (backgrounded, no rAF, no completion callback) cannot strand the
 * placard invisible. */

/** In an app build that draws Home's card natively (`nativeCard.ts`), this
 * stands in for the sheets: it tells the app which unit to show and how tall
 * the card rests, takes its swipes as travel, and frames the camera around
 * the card's top edge as the sheet does. */
function NativeCardBridge({
  activeUnit,
  golfFocused,
  swipeToAdjacentUnit,
}: {
  activeUnit: number;
  golfFocused: boolean;
  swipeToAdjacentUnit: (direction: -1 | 1) => boolean;
}) {
  const metrics = useSheetMetrics();
  const modalOpen = useStacks((s) => s.modalOpen);
  const dismissed = useStacks((s) => s.sheetDismissed);
  const unit = UNITS[activeUnit];
  const [covered, setCovered] = useState(false);
  useEffect(() => {
    const root = document.documentElement;
    const sync = () => setCovered(roomCoversCard(root));
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(root, {
      attributes: true,
      attributeFilter: ROOM_COVER_ATTRIBUTES,
    });
    return () => observer.disconnect();
  }, []);
  const away = golfFocused || modalOpen || covered || !unit;
  const peek = metrics?.peek ?? 0;
  const vh = metrics?.vh ?? 0;

  useEffect(() => {
    if (!metrics) return;
    postRoomCard({
      card:
        away || !unit
          ? null
          : {
              unit: unit.slug,
              label: unit.label,
              index: activeUnit,
              peek,
              dismissed,
            },
    });
  }, [metrics, away, unit, activeUnit, peek, dismissed]);

  const swipeRef = useRef(swipeToAdjacentUnit);
  swipeRef.current = swipeToAdjacentUnit;
  const frame = useNativeCardFraming({ peek, vh, away });
  useEffect(() => {
    window.chappyNativeCard = {
      travel: (direction) => swipeRef.current(direction),
      frame,
      setDismissed: (next) => {
        if (useStacks.getState().sheetDismissed !== next)
          setStacksSheetDismissed(next);
      },
      visionRide: () => void activateVisionRide(),
      goTo: (hash) => {
        const index = unitIndexFromHash(hash);
        const { travelTo, modalOpen } = useStacks.getState();
        if (index === null || !travelTo || modalOpen) return;
        window.history.pushState(
          null,
          "",
          unitUrl(index, window.location.search),
        );
        travelTo(index);
      },
    };
    return () => {
      delete window.chappyNativeCard;
      publishPanelFraming(null);
      postRoomCard({ card: null });
    };
  }, [frame]);

  return null;
}

/** Mobile bottom sheet with three detents.
 *
 *   PEEK       resting default. The sheet sits in the floor void under the
 *              bookcase, showing the unit title and the first slice of its
 *              placard, and the room above it stays fully live.
 *   EXPANDED   full height, scrollable.
 *   DISMISSED  off-screen, leaving the chip — the way to get the sheet
 *              entirely out of the room.
 *
 * Only EXPANDED is a store state. Peek and dismissed both map to the store's
 * `panelState: "closed"`, and that is deliberate rather than a shortcut:
 * `panelBusy()` freezes travel and every input bridge, and peek must not
 * freeze anything. The sheet is resting in space the room was not using, so
 * swiping the world above it still travels. `dismissed` is therefore shared
 * React state owned by PlacardLayer rather than store state: all resident
 * sections keep the same viewing detent, while the store keeps meaning
 * exactly what it meant before — "the panel owns the viewport".
 *
 * The sheet is always mounted and its content frame is content-height up to a
 * viewport-safe cap; the three detents are three values of a translateY. The
 * material shell extends farther below the viewport, but never participates
 * in measurement. That is what lets one continuous drag run from expanded to
 * dismissed without reflowing the text on every gesture frame.
 *
 * WHICH GESTURE WINS. Three vertical drags compete on a phone:
 *
 *   1. ScrollBridges re-maps a vertical swipe into lateral world travel. It
 *      listens on drei's scroll container, which is NOT an ancestor of this
 *      sheet, so a touch that starts on the sheet never reaches it — the two
 *      are separated by geometry, not by a guard. Above the sheet the swipe
 *      travels; on the sheet it does not. That is also why peek has to leave
 *      panelState alone: the freeze is what would break travel above.
 *   2. The inner scroller. In PEEK it is `overflow: hidden`, so there is
 *      nothing in the sheet that could want a vertical drag and the sheet
 *      takes all of them: up expands, down dismisses. In EXPANDED the
 *      scroller wins, with one exception.
 *   3. That exception is the pull-down, which is the gesture this file
 *      already had: a downward drag that BEGINS with the content at
 *      scrollTop 0. It used to dismiss; it now collapses to peek, and only a
 *      long pull or a hard fling carries through to dismissed. Arming on
 *      scrollTop at touchstart rather than during the move is what keeps it
 *      from stealing the tail of a flick that scrolled up to the top.
 *
 * Close paths: the chevron, the X, a downward drag, and browser back — the
 * ones that leave EXPANDED all funnel through history.back() → popstate →
 * "closing", so the pushed history entry is always consumed. */
const MobileUnitPanel = memo(function MobileUnitPanel({
  body,
  unitIndex,
  active,
  side,
  dismissed,
  setDismissed,
  swipeToAdjacentUnit,
  horizontalWheel,
}: {
  body: React.ReactNode;
  unitIndex: number;
  active: boolean;
  side: -1 | 0 | 1;
  dismissed: boolean;
  setDismissed: (dismissed: boolean) => void;
  swipeToAdjacentUnit: (direction: -1 | 1) => boolean;
  horizontalWheel: ReturnType<typeof wheelStepGesture>;
}) {
  const modalOpen = useStacks((s) => s.modalOpen);
  const bookModalReturning = useStacks((s) => s.bookModalReturning);
  const artifactHandoffPhase = useStacks(
    (s) => s.modelArtifactHandoff?.phase ?? null,
  );
  const panelState = useStacks((s) => s.panelState);
  const unit = UNITS[unitIndex]!;
  const metrics = useSheetMetrics();
  // A tall panel beside the room rather than a sheet under it. An app that
  // sets a tab bar's inset without drawing the card keeps its sheet.
  const beside =
    !!metrics && !metrics.inset && cardBesideRoom(metrics.vw, metrics.vh);
  const sheetGeometry = mobileSheetGeometry(
    panelState,
    beside ? cardBesideWidthPx(metrics.vw) : (metrics?.vw ?? 0),
  );
  const expanded = sheetGeometry.expanded;
  const reduceMotion = useStacksReducedMotion();
  const sheetHeaderPx = sheetGeometry.headerPx;

  // Each unit owns a resident sheet. The previous shared sheet swapped its
  // body first, learned the new scrollHeight on a later ResizeObserver frame,
  // then corrected translateY on a third frame. That race produced the large
  // one-frame jumps captured by the mobile stress trace. Resident sheets keep
  // their own body, measurement, scroll position and title; section travel
  // only crossfades/translates complete already-measured cards, as desktop
  // does. Nothing inside a sheet changes identity during the transition.
  const shownSlug = unit.slug;

  const scrollRef = useRef<HTMLDivElement>(null);
  const materialRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const contentFrameRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const headerButtonRef = useRef<HTMLButtonElement>(null);
  const headerTitleRef = useRef<HTMLDivElement>(null);
  const chipRef = useRef<HTMLButtonElement>(null);
  const focusChipOnRevealRef = useRef(false);
  const wheelDetentLockRef = useRef(0);
  // Mobile keeps one translucent material surface to make text readable over
  // the rendered room. Inner cards retain their contrasting fills but not a
  // second backdrop blur, and the sheet owns the scroll-edge dissolve.
  // In the iOS app the card holds still above the tab bar: it stays at its
  // resting height, its content scrolls inside it, and it takes the tab
  // bar's dark glass in both themes (Owner, 2026-12-08). Beside the room it
  // holds still too, at the window's height.
  const inApp = (metrics?.inset ?? 0) > 0;
  const pinned = inApp || beside;
  const scrollFade = useMobileSheetScrollFade(
    scrollRef,
    (expanded || pinned) && active,
    pinned ? MOBILE_CARD_BLEED_PX : 0,
    beside,
  );

  // One scroller serves seven placards and all three detents, so its
  // scrollTop outlives both the document in it and the pose it was set in.
  // Reset it whenever what is being read changes identity:
  //
  //  • A UNIT change swaps the body for a different document, where the old
  //    offset points at nothing in particular. It also clamps silently —
  //    travelling from Musings (3310px of content) to Systems (1078px) left
  //    the reader 295px down a placard they never opened.
  //  • Leaving EXPANDED, because showing the title and the opening lines is
  //    the whole job of peek. Collapsing at scrollTop 485 put the middle of a
  //    paragraph in the peek window with no heading above it.
  //
  // The cost is that re-expanding starts at the top rather than where you
  // left off, and that is the deliberate half of the trade: peek is a window
  // onto this same scroller, so it cannot both hold your place and be a
  // preview of the opening. Peek being readable at a glance wins — it is the
  // state the visitor is in by default.
  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = 0;
  }, [expanded, shownSlug]);

  // The sheet is only as tall as the document it contains, capped below the
  // safe-area top. A short placard therefore reads as a deliberate card
  // instead of a nearly empty full-screen layer. Height changes while PEEKED
  // are paired with an immediate y correction in a layout effect below, so
  // the visible title window remains fixed even as the off-screen body swaps.
  const vh = metrics?.vh ?? 0;
  const peek = beside ? vh - 2 * CARD_BESIDE_GAP_PX : (metrics?.peek ?? 0);
  // Above the app's tab bar the sheet is a floating card: rounded all round,
  // its material ending at its own bottom edge rather than past the screen's.
  const bottomInset = beside ? CARD_BESIDE_GAP_PX : (metrics?.inset ?? 0);
  const floating = pinned;
  const materialOverscan = floating ? 0 : mobileSheetMaterialOverscan(vh);
  const sheetCap = `100dvh - env(safe-area-inset-top, 0px) - ${beside ? `${CARD_BESIDE_GAP_PX}px` : "1.25rem"} - ${bottomInset}px`;
  const sheetCorners = floating ? "rounded-[30px]" : "rounded-t-[30px]";
  const sheetPlace = beside
    ? ""
    : "left-0 right-0 mx-auto w-[calc(100%-2.5rem)] max-w-[700px]";
  const besidePlace = beside
    ? {
        left: `calc(env(safe-area-inset-left, 0px) + ${CARD_BESIDE_GAP_PX}px)`,
        width: CARD_BESIDE_WIDTH,
      }
    : null;
  const [naturalHeight, setNaturalHeight] = useState(0);
  useLayoutEffect(() => {
    const content = contentRef.current;
    const scroll = scrollRef.current;
    if (!content || !scroll) return;
    const measure = () => {
      const style = getComputedStyle(scroll);
      const padding =
        Number.parseFloat(style.paddingTop) +
        Number.parseFloat(style.paddingBottom);
      const next = Math.ceil(
        sheetHeaderPx + content.scrollHeight + padding - MOBILE_CARD_BLEED_PX,
      );
      setNaturalHeight((previous) =>
        Math.abs(previous - next) < SHEET_HEIGHT_EPSILON_PX ? previous : next,
      );
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(content);
    for (const child of Array.from(content.children)) ro.observe(child);
    const mo = new MutationObserver(measure);
    mo.observe(content, { childList: true, subtree: true });
    return () => {
      ro.disconnect();
      mo.disconnect();
    };
  }, [shownSlug, metrics, sheetHeaderPx]);
  const contentHeight = Math.max(peek, naturalHeight || peek);
  const requestedHeight = pinned
    ? peek
    : vh && contentHeight >= vh - SHEET_MAX_SNAP_PX
      ? vh
      : contentHeight;
  // The content frame may be shorter than requestedHeight because max-height
  // clears the dynamic viewport and its safe area. The material shell is
  // deliberately taller, so drag detents and camera coverage measure this
  // inner frame rather than the shell.
  const [heightMeasurement, setHeightMeasurement] =
    useState<MobileSheetHeightMeasurement | null>(null);
  useEffect(() => {
    const frame = contentFrameRef.current;
    if (!frame) return;
    const measure = () => {
      const next = frame.getBoundingClientRect().height;
      setHeightMeasurement((previous) => {
        if (
          previous?.requestedHeight === requestedHeight &&
          Math.abs(previous.renderedHeight - next) < SHEET_HEIGHT_EPSILON_PX
        )
          return previous;
        return { requestedHeight, renderedHeight: next };
      });
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(frame);
    return () => ro.disconnect();
  }, [requestedHeight]);
  const renderedHeight = mobileSheetRenderedHeight(
    requestedHeight,
    heightMeasurement,
  );
  // Starts off the bottom of the screen, so the sheet's first move is to rise
  // into peek with the room rather than to drop out of a full-screen pose it
  // was never in.
  const y = useMotionValue(
    typeof window === "undefined" ? 0 : window.innerHeight,
  );
  // End the filtered material at the viewport. Extending its blur below the
  // room can pull the pale page background into the visible bottom edge.
  // Keep the same moving top and safe-area cap as the content frame, including
  // upward overdrag, while the material's bottom stays fixed on screen.
  // Floating above the app's tab bar, the content slid down to peek would
  // show below the card's bottom edge, where the screen's edge used to hide
  // it; clip it to the card's rounded outline instead.
  const floatingClip = useTransform(() =>
    floating
      ? `inset(0px 0px ${Math.max(0, y.get())}px 0px round 30px)`
      : "none",
  );
  const visibleMaterialHeight = useTransform(
    () =>
      `max(0px, calc(min(${requestedHeight}px, ${sheetCap}) - ${y.get()}px))`,
  );
  // A dismissed sheet still has to stay mounted: its content is the source
  // for the animated chip label, and reopening should return to the same
  // physical sheet rather than construct a new one at the bottom edge. Keep
  // a separate opacity channel so a late content-height measurement cannot
  // expose that parked sheet for one frame. About and Talks are tall enough
  // to make that stale-height frame cover the viewport; the shorter units
  // happened to hide the bug below the fold.
  const sheetOpacity = useMotionValue(1);
  const [sheetParked, setSheetParked] = useState(false);
  const [sheetDragging, setSheetDragging] = useState(false);
  const sheetParkedRef = useRef(false);
  const parkSheet = useCallback(
    (parked: boolean) => {
      sheetParkedRef.current = parked;
      setSheetParked(parked);

      const panel = panelRef.current;
      panel?.toggleAttribute("data-sheet-parked", parked);
      panel?.classList.toggle("invisible", parked);
      panel?.classList.toggle("visible", !parked);

      // Every resident reacts to the shared detent, but only the active one may
      // paint glass. Re-showing all seven here stacks seven translucent fills
      // into an opaque white slab and can expose a tall inactive shell above a
      // short active sheet.
      const material = materialRef.current;
      const materialHidden = parked || !active;
      material?.toggleAttribute("data-sheet-parked", parked);
      material?.classList.toggle("invisible", materialHidden);
      material?.classList.toggle("visible", !materialHidden);
    },
    [active],
  );
  // A book modal takes the viewport, so the sheet gets out of its way rather
  // than sitting behind it at z-40. The hidden reading room does the same:
  // its reveal is a whole-bay scene change, and leaving the Book Notes sheet
  // over it made the finished room look like background decoration. Unlike a
  // user dismissal, this temporary hide does not leave a chip behind; closing
  // the case restores the exact sheet detent the visitor had before.
  const artifactReturning =
    artifactHandoffPhase === "crossfading-out" ||
    artifactHandoffPhase === "returning";
  const artifactPreviewOpen = artifactHandoffPhase !== null;
  const overlayReturning = artifactReturning || bookModalReturning;
  const hidden = mobileSheetHidden({
    dismissed,
    modalOpen,
    artifactReturning: overlayReturning,
  });
  // The sheet may be visible behind the outgoing viewer, but the modal keeps
  // ownership of input until its return animation has fully completed.
  const interactive = active && !hidden && !modalOpen;
  // The collapsed chip is resident for the same reason as the sheet. Framer's
  // declarative entrance briefly reapplied its `initial` opacity on the render
  // where the sheet became parked (measured as 1 → 0 → 1 on one frame). A
  // stable pair of motion values has exactly one writer and therefore cannot
  // replay merely because some neighboring state committed.
  const chipOpacity = useMotionValue(0);
  const chipY = useMotionValue(12);
  const chipVisibility = useMotionValue<"visible" | "hidden">("hidden");
  // Exactly one resident may own the chip: the active one. The DISMISSED
  // detent itself is shared above the residents, because it is a viewing
  // preference: section travel changes the chip's content, not its pose.
  const chipActive = mobileSheetChipActive({
    active,
    hidden,
    modalOpen,
    sheetParked,
  });
  useEffect(() => {
    // A section change is not a chip dismissal. The outgoing resident must
    // relinquish the single mobile chip slot synchronously, otherwise its
    // 120ms exit can paint over the incoming resident sheet. The active
    // resident still gets the full fade/slide choreography below when the
    // visitor explicitly dismisses or restores it.
    if (!active) {
      chipOpacity.stop();
      chipY.stop();
      chipOpacity.set(0);
      chipY.set(8);
      chipVisibility.set("hidden");
      return;
    }
    if (chipActive) {
      chipVisibility.set("visible");
      chipOpacity.set(0);
      chipY.set(12);
      const fade = animate(chipOpacity, 1, {
        duration: reduceMotion ? 0 : 0.18,
        delay: reduceMotion ? 0 : 0.04,
        ease: "easeOut",
      });
      const travel = animate(chipY, 0, {
        duration: reduceMotion ? 0 : 0.22,
        delay: reduceMotion ? 0 : 0.04,
        ease: [0.16, 1, 0.3, 1],
      });
      if (focusChipOnRevealRef.current) {
        focusChipOnRevealRef.current = false;
        requestAnimationFrame(() => chipRef.current?.focus());
      }
      return () => {
        fade.stop();
        travel.stop();
      };
    }
    const fade = animate(chipOpacity, 0, {
      duration: reduceMotion ? 0 : 0.12,
      ease: "easeOut",
      onComplete: () => chipVisibility.set("hidden"),
    });
    const travel = animate(chipY, 8, {
      duration: reduceMotion ? 0 : 0.12,
      ease: "easeOut",
    });
    return () => {
      fade.stop();
      travel.stop();
    };
  }, [active, chipActive, chipOpacity, chipVisibility, chipY, reduceMotion]);
  const pose =
    expanded && (!modalOpen || overlayReturning)
      ? "expanded"
      : hidden
        ? "hidden"
        : "peek";
  const restY = mobileSheetRestY(pose, renderedHeight, peek);
  const restRef = useRef(restY);
  restRef.current = restY;
  // The shade over the room follows the sheet's travel, read off `y` every
  // frame it changes (see mobileSheetDimOpacity). Not a Framer animation of
  // its own: the drag already moves the sheet 1:1 and the spring already
  // finishes it, so the dim inherits both by being a function of position.
  const peekRestY = mobileSheetRestY("peek", renderedHeight, peek);
  const dimOpacity = useMotionValue(0);
  // The glass samples the dimmed room. Divide its resting brightness by
  // the light remaining under the 30% light / 10% dark scrim so expansion
  // does not darken the sheet. Use the scrim's motion value through dragging
  // and settling, including a cancelled drag back to peek.
  const sheetLightBrightness = useTransform(
    dimOpacity,
    (progress) => 1.18 / (1 - 0.3 * progress),
  );
  const sheetDarkBrightness = useTransform(
    dimOpacity,
    (progress) => 0.94 / (1 - 0.1 * progress),
  );
  const sheetWhiteFill = useTransform(
    dimOpacity,
    (progress) => 0.28 + 0.08 * progress,
  );
  useEffect(() => {
    const update = () => {
      dimOpacity.set(
        active ? mobileSheetDimOpacity(y.get(), peekRestY, expanded) : 0,
      );
    };
    update();
    return y.on("change", update);
  }, [active, dimOpacity, expanded, peekRestY, y]);
  const settle = useCallback(() => {
    animate(y, restRef.current, SHEET_SPRING);
  }, [y]);
  const poseRef = useRef<typeof pose | null>(null);
  useEffect(() => {
    // Before the viewport is measured every detent is zero, which is the
    // expanded pose — animating to it would flash a full-screen sheet.
    if (!metrics) return;
    const changedPose = poseRef.current !== pose;
    poseRef.current = pose;
    // `parkSheet` changes identity with resident ownership. If that interrupts
    // a hidden transition, restart the physical park even though the semantic
    // pose itself is unchanged; otherwise its completion callback is lost.
    const interruptedHiddenPark = pose === "hidden" && !sheetParkedRef.current;
    if (changedPose || interruptedHiddenPark) {
      parkSheet(false);
      if (pose === "hidden") {
        const travel = animate(y, restRef.current, SHEET_SPRING);
        if (modalOpen && !artifactPreviewOpen) {
          // The modal owns the whole viewport. There is no sheet-to-chip
          // handoff to show, so retire the sheet immediately behind it. An
          // artifact preview keeps its handoff phase and uses the animated
          // branch below so the visible sheet does not blink away on tap.
          sheetOpacity.set(0);
          parkSheet(true);
          return () => travel.stop();
        }
        // Fade only after the downward travel is legible. The chip begins its
        // own entrance at the same beat, so the two read as one handoff rather
        // than a full sheet blinking into an unrelated control.
        const fade = animate(sheetOpacity, 0, {
          duration: reduceMotion ? 0 : 0.18,
          delay: reduceMotion ? 0 : 0.08,
          ease: "easeOut",
          onComplete: () => {
            parkSheet(true);
            // Content can resize while this is travelling. Once the sheet is
            // invisible, adopt the latest endpoint atomically so no later
            // measurement can expose a stale sliver.
            y.stop();
            y.set(restRef.current);
          },
        });
        return () => {
          travel.stop();
          fade.stop();
        };
      }
      sheetOpacity.set(1);
      settle();
      return;
    }
  }, [
    metrics,
    artifactPreviewOpen,
    modalOpen,
    parkSheet,
    pose,
    reduceMotion,
    settle,
    sheetOpacity,
    y,
  ]);
  // A content swap may change the off-screen shell height. Correct its y in a
  // layout effect, before paint, so the constant-height peek window and its
  // grabber never jump. Only real detent changes deserve an animated spring.
  // While a dismissal is travelling, leave its endpoint alone; once parked,
  // snap the invisible box to the latest height.
  const heightPoseRef = useRef<typeof pose | null>(null);
  useLayoutEffect(() => {
    const changedPose = heightPoseRef.current !== pose;
    heightPoseRef.current = pose;
    if (changedPose) return;
    if (!metrics || pose === "expanded") return;
    if (pose === "hidden" && !sheetParkedRef.current) return;
    y.stop();
    y.set(restY);
  }, [metrics, pose, restY, y]);

  // The sheet stays MOUNTED at every width — the 1200px utility is a display
  // rule, not a conditional render — so anything this component publishes about
  // the screen has to be gated on the mobile layout actually being the one
  // in force. Without this the desktop scene would be recentred around a
  // sheet that is `display: none`, since CameraRig treats any non-zero
  // coverage as authoritative and drops its own fallback.
  const [narrow, setNarrow] = useState(true);
  useEffect(() => {
    const mq = window.matchMedia(STACKS_MOBILE_QUERY);
    const sync = () => setNarrow(mq.matches);
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);

  // How much of the viewport the sheet is covering, for CameraRig's frustum
  // offset: the room is centred in what the sheet has LEFT, not in the
  // canvas. Published off the motion value's change stream rather than off
  // React state, because the detents are only three of the values a drag
  // passes through and the whole point is that the scene tracks the finger.
  // The shared publisher updates the camera ref and the illustration transform
  // without a React render. Clamped at the top because the drag deliberately
  // overshoots above full height (the resisted branch in the gesture).
  useEffect(() => {
    if (!active) return;
    const publish = (value: number) => {
      const coverage = mobileSheetPublishedCoverage({
        narrow: narrow && !beside,
        viewportHeight: vh,
        renderedHeight,
        sheetY: value,
        peekHeight: peek,
        modalOpen,
      });
      publishPanelFraming({
        coverage,
        expansion:
          narrow && !beside && !modalOpen
            ? mobileSheetDimOpacity(value, peekRestY, expanded)
            : 0,
      });
    };
    publish(y.get());
    const unsubscribe = y.on("change", publish);
    return () => {
      unsubscribe();
      publishPanelFraming(null);
    };
  }, [
    active,
    beside,
    modalOpen,
    y,
    vh,
    narrow,
    peek,
    renderedHeight,
    peekRestY,
    expanded,
  ]);

  // Opening from anywhere lands on expanded, so a unit tapped in the room
  // while the sheet was dismissed comes back to peek when it closes rather
  // than vanishing again.
  useEffect(() => {
    if (active && expanded) setDismissed(false);
  }, [active, expanded, setDismissed]);

  // A window turned or widened with the sheet expanded has no expanded pose to
  // show, and an open panel would hold the room still.
  useEffect(() => {
    if (active && expanded && beside) closeStacksPanel();
  }, [active, expanded, beside]);

  // Any press in the exposed room collapses an expanded sheet. Only the
  // room: a press on a surface presented over the world (a document sheet,
  // the book modal, the photo viewer) is not a press in the room, and the
  // close is a history.back() that would pop that surface instead. See
  // roomPress.ts for the exclusions.
  useEffect(() => {
    if (!active || !expanded) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!pressLandsInRoom(event.target)) return;
      closeStacksPanel();
    };
    window.addEventListener("pointerdown", onPointerDown, { capture: true });
    return () =>
      window.removeEventListener("pointerdown", onPointerDown, {
        capture: true,
      });
  }, [active, expanded]);

  // "opening" and "closing" are the intervals where the sheet is between
  // detents, and they used to be resolved by framer — onLayoutAnimationComplete
  // promoted "opening", AnimatePresence's onExitComplete settled "closing".
  // Neither fires now: the sheet no longer morphs out of the chip and no
  // longer unmounts to collapse. So the transitional states are resolved on
  // the clock instead, at roughly the spring's settling time. Doing it here
  // rather than off the animation's finished promise keeps it deterministic —
  // a promise that a resize or a second gesture interrupts would strand
  // panelState mid-transition, and travel is frozen the whole time it is.
  useEffect(() => {
    if (panelState !== "opening" && panelState !== "closing") return;
    const settled = panelState === "opening" ? "open" : "closed";
    const timeout = setTimeout(() => {
      const s = useStacks.getState();
      if (s.panelState === panelState) s.setPanelState(settled);
    }, 280);
    return () => clearTimeout(timeout);
  }, [panelState]);

  // Widening past the md breakpoint with the panel up strands the frozen
  // travel state — fold the panel immediately.
  useEffect(() => {
    const mq = window.matchMedia(STACKS_DESKTOP_QUERY);
    const onChange = () => {
      if (mq.matches && useStacks.getState().panelState !== "closed") {
        useStacks.getState().setPanelState("closed");
      }
    };
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  // Each of these can refuse — openStacksPanel bails while a modal is up or
  // while a previous close is still unwinding, closeStacksPanel bails unless
  // the sheet is actually expanded. A refusal leaves `restY` where it was, so
  // nothing would re-run the settle effect and a half-finished drag would be
  // left stranded mid-screen. Spring it back by hand in exactly that case.
  const expand = useCallback(() => {
    setDismissed(false);
    if (pinned) return;
    const before = useStacks.getState().panelState;
    openStacksPanel();
    if (useStacks.getState().panelState === before) settle();
  }, [pinned, setDismissed, settle]);
  const collapse = useCallback(() => {
    setDismissed(false);
    closeStacksPanel();
    if (useStacks.getState().panelState === "closed") settle();
  }, [setDismissed, settle]);
  const dismiss = useCallback(() => {
    focusChipOnRevealRef.current = Boolean(
      panelRef.current?.contains(document.activeElement),
    );
    setDismissed(true);
    closeStacksPanel(); // no-op unless we are leaving expanded
  }, [setDismissed]);
  const restoreFromChip = useCallback(() => {
    // Restore visibility while the sheet is still parked entirely below the
    // viewport. The following state change springs it into peek; doing these
    // in the opposite order creates a one-frame invisible response to tap.
    chipOpacity.stop();
    chipY.stop();
    chipOpacity.set(0);
    chipVisibility.set("hidden");
    parkSheet(false);
    sheetOpacity.set(1);
    setDismissed(false);
    // Move focus into the restored sheet without painting a focus ring on a
    // row that is not a visible control (Chromium honours focusVisible).
    requestAnimationFrame(() =>
      (headerButtonRef.current ?? headerTitleRef.current)?.focus({
        preventScroll: true,
        focusVisible: false,
      } as FocusOptions & { focusVisible: boolean }),
    );
  }, [
    chipOpacity,
    chipVisibility,
    chipY,
    parkSheet,
    setDismissed,
    sheetOpacity,
  ]);

  // ONE title per sheet, and it is the unit's own name.
  //
  // The header prints `unit.label`, and the body's first heading is hidden
  // only when it says the same thing. This used to HOIST that heading into
  // the header instead, because the labels and the sections disagreed —
  // "Training" over a body that said "Weightlifting" — but the labels now
  // come from the sections' own markup, so there is nothing left to reconcile.
  // Systems now follows that same contract: its shared h1 matches the
  // rail/sheet label, while its two card h2s retain their own destination names.
  //
  // Matching rather than hoisting degrades correctly: a body whose heading
  // matches loses the duplicate, a body with no heading (About) keeps the
  // label, and a container keeps its own name with every sub-heading intact.
  //
  // Marking the node and hiding it from CSS leaves the body's own markup
  // alone, which matters because these headings come from the shared site
  // sections that the desktop dock still renders in full.
  const title = unit.label;
  const ShownIcon = unit.icon;
  const bodyRepeatsTitle = placardBodyRepeatsTitle(shownSlug);
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const norm = (s: string) => s.replace(/\s+/g, " ").trim().toLowerCase();
    const apply = () => {
      // This copy lives inside a draggable sheet, so an image is content, not
      // a separate native drag source. Set the HTML behavior as well as the
      // WebKit CSS below; dynamically populated carousels are covered by the
      // same subtree observer.
      for (const draggable of el.querySelectorAll("img, a"))
        draggable.setAttribute("draggable", "false");
      const first = el.querySelector(".placard-section-heading, h1, h2");
      const dup = !!first && norm(first.textContent ?? "") === norm(title);
      for (const h of el.querySelectorAll(".placard-section-heading, h1, h2")) {
        const duplicate = dup && h === first;
        h.toggleAttribute("data-dup-title", duplicate);
        // Card titles are h2 beneath Systems' h1 on the flat page.
        // In the mobile sheet its own h2 replaces that h1, so expose the card
        // titles as level-three headings without weakening the flat outline.
        if ((h.tagName === "H1" || h.tagName === "H2") && !duplicate) {
          h.setAttribute("role", "heading");
          h.setAttribute("aria-level", "3");
          h.setAttribute("data-sheet-subheading", "");
        } else if (h.hasAttribute("data-sheet-subheading")) {
          h.removeAttribute("role");
          h.removeAttribute("aria-level");
          h.removeAttribute("data-sheet-subheading");
        }
      }
    };
    apply();
    // A section swap can commit before its shared body has populated.
    // Attributes are deliberately NOT watched: this writes one, and watching
    // them would feed the observer its own output.
    const mo = new MutationObserver(apply);
    mo.observe(el, { childList: true, subtree: true });
    return () => mo.disconnect();
  }, [shownSlug, title]);

  // Track whether content extends past peek for the sheet's gesture handling.
  const [peekOverflows, setPeekOverflows] = useState(true);
  useEffect(() => {
    const el = scrollRef.current;
    if (!el || !peek) return;
    // Two elements in here are the full height of the scroller no matter what
    // is in them, and measuring either gives a number that can never be less
    // than the viewport it is being compared against:
    //   • the SCROLLER, because scrollHeight is floored at client height;
    //   • the BODY wrapper, because `min-h-full` is what centres a short
    //     placard when the sheet is expanded.
    // Both have been that bug already. So descend past the wrapper and
    // measure the real content, falling back to the scroller's own children
    // if the wrapper is not there.
    const contentOf = () => {
      const body = el.querySelector(".placard-body") ?? el;
      const kids = Array.from(body.children);
      if (!kids.length) return 0;
      // The content's own EXTENT, top to bottom — deliberately not measured
      // from the scroller's origin. Once the sheet is expanded the wrapper
      // centres a short placard, which would fold half the leading whitespace
      // into a from-the-origin measurement and flip this answer purely
      // because the sheet opened.
      let top = Infinity;
      let bottom = -Infinity;
      for (const k of kids) {
        const r = k.getBoundingClientRect();
        top = Math.min(top, r.top);
        bottom = Math.max(bottom, r.bottom);
      }
      return bottom - top;
    };
    const update = () => {
      // The bleed padding sits above the body window. Subtract only padding
      // inside that window so the extra hover room cannot change peek fit.
      const paddingTop = Number.parseFloat(getComputedStyle(el).paddingTop);
      const available =
        peek - sheetHeaderPx - (paddingTop - MOBILE_CARD_BLEED_PX);
      setPeekOverflows(contentOf() > available + 4);
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    const body = el.querySelector(".placard-body") ?? el;
    for (const child of Array.from(body.children)) ro.observe(child);
    // A section swap and async card media can both change the real extent.
    const mo = new MutationObserver(update);
    mo.observe(el, { childList: true, subtree: true });
    return () => {
      ro.disconnect();
      mo.disconnect();
    };
  }, [peek, shownSlug, sheetHeaderPx]);

  // The drag. Hand-rolled and non-passive rather than framer's drag: framer
  // sets touch-action:none on the element it drags, which kills the inner
  // scroll outright.
  //
  // It listens for BOTH touch and mouse, and the mouse half is the fix for
  // "the sheet has a drag but doesn't seem to work". Measured before
  // changing anything (scratchpad placard/drag.js, real CDP input rather
  // than synthesised events): a touch drag on the grabber, on the header and
  // on the body all already tracked the finger exactly 1:1 (-300px of pull
  // moved the sheet -300.00px) and snapped to expanded. A MOUSE drag on the
  // same grabber moved it 0px, because nothing here listened for one. The
  // sheet renders below the md breakpoint, which is a narrow desktop window
  // as well as a phone, and that is where a pointer with no touch lands.
  //
  // Pointer Events would cover both in one path, but they cannot: stopping
  // the browser's own scrolling under a pointer drag needs touch-action:
  // none, which is exactly the thing that would kill the inner scroller.
  // Touch events can preventDefault per move instead, so the touch half
  // keeps them and the mouse half is added alongside.
  useEffect(() => {
    const panel = panelRef.current;
    if (!panel || !metrics) return;
    let startY = 0;
    let lastY = 0;
    let startX = 0;
    let lastX = 0;
    // Velocity is sampled on its own clock rather than per move. Two touchmoves
    // can land in the same millisecond — a coalesced burst, or anything
    // dispatching them synchronously — and dividing by a sub-millisecond dt
    // turns a 24px step into hundreds of px/ms, which read as a throw and sent
    // an ordinary collapse straight out to the chip.
    let sampleY = 0;
    let sampleT = 0;
    let velocity = 0; // px/ms, positive downward
    let velocityX = 0;
    let base = 0;
    let owned: boolean | null = null; // null until the drag arms
    let axis: "horizontal" | "vertical" | null = null;
    let sampleX = 0;
    // Whether the gesture STARTED over the scroller. Read at arm time instead
    // of the live target: the pointer can cross out of the scroller inside the
    // 6px before the drag arms, and asking where it is now rather than where
    // it began hands an expanded-sheet gesture down the wrong branch.
    let startInScroller = false;
    let startScrollerAtTop = false;
    // The scroller the gesture began over, and whether reading has spent
    // its top pull (see mobileSheetGeometry's MOBILE_SHEET_TOP_PULL_REARM_PX).
    // The state lives on the scroller element itself so the touch, mouse and
    // wheel paths all read and write one flag.
    let startScroller: HTMLElement | null = null;
    let startTopPull: MobileSheetTopPull = "armed";
    let topPull = false;
    const topPullOf = (scroller: HTMLElement | null): MobileSheetTopPull =>
      scroller?.dataset.stacksTopPull === "spent" ? "spent" : "armed";

    /** Set the frame the gesture is measured against. */
    const begin = (
      clientX: number,
      clientY: number,
      ts: number,
      target: EventTarget | null,
    ) => {
      // The pinned card never takes a vertical gesture, so a scroll begun
      // while it springs back from the chip must not strand it mid-rise.
      if (!pinned) y.stop();
      startY = lastY = sampleY = clientY;
      startX = lastX = sampleX = clientX;
      sampleT = ts;
      velocity = 0;
      velocityX = 0;
      owned = null;
      axis = null;
      base = y.get();
      // Resolved once, at the start: whether the scroller is at its top is a
      // property of the gesture's origin, not of the frame it is asked in.
      const scroller =
        target instanceof Element
          ? target.closest("[data-stacks-scrollable]")
          : null;
      startInScroller = !!scroller;
      // Allow one physical pixel for fractional offsets and Safari's elastic
      // scroll bookkeeping. This is captured at gesture start so reaching the
      // top at the tail of an upward flick never transfers ownership mid-drag.
      startScrollerAtTop =
        scroller instanceof HTMLElement && scroller.scrollTop <= 1;
      startScroller = scroller instanceof HTMLElement ? scroller : null;
      startTopPull = topPullOf(startScroller);
      topPull = false;
    };
    /** Track the pointer 1:1. Returns whether the sheet took the gesture, so
     * the caller can suppress whatever the platform would otherwise do with
     * it — a native scroll on touch, a text selection on the mouse. */
    const move = (clientX: number, clientY: number, ts: number) => {
      const dy = clientY - startY;
      const dx = clientX - startX;
      if (owned === null) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) < DRAG_ARM_PX) return false;
        axis =
          Math.abs(dx) > Math.abs(dy) * MOBILE_SHEET_HORIZONTAL_DOMINANCE
            ? "horizontal"
            : "vertical";
        if (axis === "horizontal") {
          // The sheet owns its touch region. A committed sideways gesture
          // changes its Unit without leaking into World travel underneath.
          owned = true;
        } else {
          // Peek has no scroller to compete with. Expanded content remains
          // native except for a downward pull that began at its top boundary;
          // that familiar overscroll gesture collapses the sheet instead of
          // stretching a document that has nowhere left to go.
          // The pinned card never moves: its content just scrolls.
          topPull = expanded && startInScroller && startScrollerAtTop && dy > 0;
          owned = pinned ? false : !expanded || !startInScroller || topPull;
        }
      }
      if (!owned) return false;
      setSheetDragging(true);
      // 6ms is under one frame at 120Hz, so a real touch stream still samples
      // on every move while a same-tick burst samples on none of them.
      if (ts - sampleT >= VELOCITY_SAMPLE_MS) {
        velocity = (clientY - sampleY) / (ts - sampleT);
        velocityX = (clientX - sampleX) / (ts - sampleT);
        sampleY = clientY;
        sampleX = clientX;
        sampleT = ts;
      }
      lastY = clientY;
      lastX = clientX;
      if (axis === "horizontal") return true;
      // A spent top pull follows the finger with the overdrag resistance
      // instead of 1:1, so the sheet visibly holds rather than leaving.
      const next =
        base + (topPull ? mobileSheetTopPullY(dy, startTopPull) : dy);
      // Above full height there is nothing left to reveal, so resist and
      // clamp to the exact range covered by the material overscan.
      y.set(mobileSheetRubberBandY(next, metrics.vh));
      return true;
    };
    /** Snap to whichever detent the throw asked for. */
    const end = (ts: number) => {
      setSheetDragging(false);
      if (!owned) {
        owned = null;
        return false;
      }
      owned = null;
      // A finger that came to rest before lifting placed the sheet, it did not
      // throw it — so the velocity from before the pause must not carry.
      if (ts - sampleT > VELOCITY_STALE_MS) velocity = 0;
      if (ts - sampleT > VELOCITY_STALE_MS) velocityX = 0;
      if (axis === "horizontal") {
        const direction = mobileSheetHorizontalSwipeIntent({
          deltaX: lastX - startX,
          velocityX,
        });
        if (direction) swipeToAdjacentUnit(direction);
        else settle();
        axis = null;
        return true;
      }
      // After reading, a top pull collapses only as a deliberate flick;
      // released slower it springs back, however far it was dragged.
      if (
        topPull &&
        startTopPull === "spent" &&
        !mobileSheetSpentPullCommits(lastY - startY, velocity)
      ) {
        settle();
        return true;
      }
      const dy = lastY - startY;
      const committed =
        Math.abs(dy) > DRAG_STEP_PX || Math.abs(velocity) > FLING;
      if (!committed) {
        settle(); // stayed put; spring back to where it was
        return true;
      }
      if (dy < 0) {
        // Nothing above peek to go to, either because the sheet is already
        // full height or because the placard already fits in the peek window.
        if (expanded || !peekOverflows) settle();
        else expand();
        return true;
      }
      // Downward. From expanded a long pull or a hard throw skips peek and
      // goes straight out, which is what a flick off a full sheet means.
      const skip =
        dy > metrics.vh * 0.45 ||
        (velocity > FLING_SKIP && dy > FLING_SKIP_MIN_PX);
      if (expanded && !skip) collapse();
      else dismiss();
      return true;
    };

    const onTouchStart = (e: TouchEvent) => {
      const t = e.touches[0];
      if (!t) return;
      begin(t.clientX, t.clientY, e.timeStamp || performance.now(), e.target);
    };
    const onTouchMove = (e: TouchEvent) => {
      const t = e.touches[0];
      if (!t) return;
      if (move(t.clientX, t.clientY, e.timeStamp || performance.now())) {
        e.preventDefault();
      }
    };
    const onTouchEnd = (e: TouchEvent) => {
      end(e.timeStamp || performance.now());
      if (interactiveCardFor(e.target))
        window.getSelection()?.removeAllRanges();
    };
    /** A cancelled touch is not a completed gesture, and routing it through
     * `end` made it one: an incoming call, a system edge-swipe or the browser
     * taking the stream over would run the commit logic and expand, collapse
     * or dismiss the sheet on the visitor's behalf. Cancellation means put it
     * back. */
    const onTouchCancel = () => {
      if (owned) settle();
      owned = null;
      axis = null;
      setSheetDragging(false);
    };

    // Trackpad and wheel input use the same content-boundary contract as
    // touch: scroll deeper from peek to expand, or scroll above the top of an
    // expanded document to collapse. ScrollBridges deliberately lets events
    // from the mobile panel reach this listener instead of moving the world.
    let wheelIntentState: MobileSheetWheelIntentState | null = null;
    const onWheel = (event: WheelEvent) => {
      horizontalWheel(event, active);
      if (event.ctrlKey) return;
      if (
        Math.abs(event.deltaX) >
        Math.abs(event.deltaY) * MOBILE_SHEET_HORIZONTAL_DOMINANCE
      ) {
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      // The pinned card has no detents: a vertical wheel just scrolls it.
      if (pinned) return;
      const scroller = scrollRef.current;
      const target = event.target;
      if (!scroller || !(target instanceof Node) || !scroller.contains(target))
        return;
      const deltaY =
        event.deltaMode === WheelEvent.DOM_DELTA_LINE
          ? event.deltaY * 32
          : event.deltaMode === WheelEvent.DOM_DELTA_PAGE
            ? event.deltaY * metrics.vh
            : event.deltaY;
      const intent = mobileSheetScrollIntent({
        expanded,
        canExpand: peekOverflows,
        scrollTop: scroller.scrollTop,
        deltaY,
      });
      const at = event.timeStamp || performance.now();
      const accumulated = accumulateMobileSheetWheelIntent({
        state: wheelIntentState,
        intent,
        deltaY,
        at,
        lockedUntil: wheelDetentLockRef.current,
      });
      wheelIntentState = accumulated.state;
      if (!accumulated.consume) return;
      event.preventDefault();
      event.stopPropagation();
      if (!accumulated.committed) return;
      wheelDetentLockRef.current = at + MOBILE_SHEET_WHEEL_COOLDOWN_MS;
      if (accumulated.committed === "expand") expand();
      else if (topPullOf(scroller) === "spent") {
        // A wheel has no release velocity to judge, so after reading the
        // first boundary scroll only re-arms and the next one collapses.
        scroller.dataset.stacksTopPull = "armed";
      } else collapse();
    };

    // Reading spends the top pull. Scroll does not bubble, so listen in the
    // capture phase on the panel and mark whichever scroller reported.
    const onScroll = (event: Event) => {
      const scroller = event.target;
      if (
        !(scroller instanceof HTMLElement) ||
        !scroller.matches("[data-stacks-scrollable]")
      )
        return;
      const next = mobileSheetTopPullAfterScroll(
        topPullOf(scroller),
        scroller.scrollTop,
      );
      if (next === "spent") scroller.dataset.stacksTopPull = "spent";
    };

    // ── The mouse half ────────────────────────────────────────────────
    // Same gesture, different plumbing. The move and up listeners go on the
    // window rather than the panel so a drag that leaves the sheet — which
    // is most of them, since the sheet is what is being moved out from under
    // the cursor — keeps tracking.
    let mouseDown = false;
    let dragged = false;
    const onMouseDown = (e: MouseEvent) => {
      if (e.button !== 0) return;
      mouseDown = true;
      dragged = false;
      begin(e.clientX, e.clientY, e.timeStamp || performance.now(), e.target);
    };
    const onMouseMove = (e: MouseEvent) => {
      if (!mouseDown) return;
      if (!move(e.clientX, e.clientY, e.timeStamp || performance.now())) return;
      // preventDefault does not stop a selection that has already started, so
      // clear it and turn selection off for the rest of the drag.
      if (!dragged) {
        dragged = true;
        panel.style.userSelect = "none";
        window.getSelection()?.removeAllRanges();
      }
      e.preventDefault();
    };
    const onMouseUp = (e: MouseEvent) => {
      if (!mouseDown) return;
      mouseDown = false;
      panel.style.userSelect = "";
      end(e.timeStamp || performance.now());
    };
    // A drag that started on a link or a card must not also open it. The
    // click lands after mouseup, so swallow exactly the one that follows a
    // gesture the sheet took.
    const onClickCapture = (e: MouseEvent) => {
      if (!dragged) return;
      dragged = false;
      e.preventDefault();
      e.stopPropagation();
    };

    // CSS should be enough, but iOS can still create a range on the second
    // tap of a transformed link. Cancel selection before it starts and clear
    // any range Safari manages to create at touchend. Reading text outside a
    // whole-card link keeps the browser's normal selection behavior.
    const interactiveCardFor = (target: EventTarget | null) => {
      const element =
        target instanceof Element
          ? target
          : target instanceof Node
            ? target.parentElement
            : null;
      return element?.closest("[data-tilt-card-interactive]") ?? null;
    };
    const onSelectStart = (event: Event) => {
      if (!interactiveCardFor(event.target)) return;
      event.preventDefault();
      window.getSelection()?.removeAllRanges();
    };
    const onContextMenu = (event: Event) => {
      if (interactiveCardFor(event.target)) event.preventDefault();
    };

    panel.addEventListener("touchstart", onTouchStart, { passive: true });
    panel.addEventListener("touchmove", onTouchMove, { passive: false });
    panel.addEventListener("touchend", onTouchEnd, { passive: true });
    panel.addEventListener("touchcancel", onTouchCancel, { passive: true });
    panel.addEventListener("wheel", onWheel, { passive: false });
    panel.addEventListener("scroll", onScroll, {
      capture: true,
      passive: true,
    });
    panel.addEventListener("mousedown", onMouseDown);
    panel.addEventListener("click", onClickCapture, { capture: true });
    panel.addEventListener("selectstart", onSelectStart);
    panel.addEventListener("contextmenu", onContextMenu);
    window.addEventListener("mousemove", onMouseMove, { passive: false });
    window.addEventListener("mouseup", onMouseUp);
    return () => {
      panel.removeEventListener("touchstart", onTouchStart);
      panel.removeEventListener("touchmove", onTouchMove);
      panel.removeEventListener("touchend", onTouchEnd);
      panel.removeEventListener("touchcancel", onTouchCancel);
      panel.removeEventListener("wheel", onWheel);
      panel.removeEventListener("scroll", onScroll, { capture: true });
      panel.removeEventListener("mousedown", onMouseDown);
      panel.removeEventListener("click", onClickCapture, { capture: true });
      panel.removeEventListener("selectstart", onSelectStart);
      panel.removeEventListener("contextmenu", onContextMenu);
      window.removeEventListener("mousemove", onMouseMove);
      window.removeEventListener("mouseup", onMouseUp);
      panel.style.userSelect = "";
    };
  }, [
    active,
    horizontalWheel,
    metrics,
    expanded,
    pinned,
    peekOverflows,
    y,
    settle,
    expand,
    collapse,
    dismiss,
    swipeToAdjacentUnit,
  ]);

  // One frame of nothing rather than one frame of a full-screen sheet: the
  // detents are derived from a measured viewport, and before that measurement
  // every one of them is zero.
  if (!metrics) return null;

  return (
    <div className="min-[1200px]:hidden">
      {/* The shade rides the sheet: a finger sliding it up brings the dim in
          with it and a slide down takes it away, so it never pops in after
          release the way a state-keyed fade did. The outer element carries
          the chrome's overlay rules (StacksHome fades every dim out under a
          modal or Field Notes with a CSS transition); the per-frame value
          lives on its child so that transition cannot smear it. */}
      {active && (
        <div
          data-stacks-mobile-panel-dim=""
          className="pointer-events-none fixed inset-0 z-30"
        >
          <motion.div
            className="stacks-sheet-scene-dim absolute inset-0 bg-black/30 dark:bg-black/10"
            style={{ opacity: dimOpacity }}
          />
        </div>
      )}
      {/* The glass is a sibling of the fading content, never its child. An
          opacity below one on any ancestor makes a backdrop root; when the
          material lived inside the crossfade below, browsers could not sample
          the room until that opacity reached exactly one, so the blur popped
          in on the final frame. The resident material switches immediately
          between identical aligned surfaces while only their contents fade. */}
      {/* Drift belongs to viewport-sized carriers, separate from the sheet's
          gesture transforms and CSS overlay transitions. Keep the glass's
          carrier opaque so it can continue sampling the room behind it. */}
      <div
        data-stacks-mobile-sheet-drift=""
        data-app-card={inApp ? "" : undefined}
        className="pointer-events-none fixed inset-0 z-40"
      >
        <motion.div
          ref={materialRef}
          aria-hidden
          data-stacks-sheet-material=""
          data-stacks-mobile-intro="sheet"
          data-home-glass="sheet"
          data-app-card={inApp ? "" : undefined}
          data-card-beside={beside ? "" : undefined}
          data-sheet={expanded ? "expanded" : hidden ? "dismissed" : "peek"}
          data-stacks-panel-unit={shownSlug}
          style={
            {
              ...besidePlace,
              bottom: bottomInset,
              height: visibleMaterialHeight,
              "--sheet-light-brightness": sheetLightBrightness,
              "--sheet-dark-brightness": sheetDarkBrightness,
              "--sheet-white-fill": sheetWhiteFill,
            } as MotionStyle
          }
          className={`stacks-sheet pointer-events-none fixed z-40 ${sheetPlace} overflow-hidden ${sheetCorners} shadow-[0px_-4px_18px_rgba(0,0,0,0.055)] ${
            active && !sheetParked ? "visible" : "invisible"
          }`}
        ></motion.div>
      </div>
      {/* Section opacity belongs to content alone. This layer intentionally
          contains no backdrop-filter, so its crossfade cannot interrupt the
          continuously rendered glass above. */}
      <motion.div
        data-stacks-mobile-sheet-drift=""
        data-app-card={inApp ? "" : undefined}
        aria-hidden={!active}
        animate={{ opacity: active ? 1 : 0 }}
        transition={{ duration: reduceMotion ? 0 : active ? 0.22 : 0.12 }}
        className="pointer-events-none fixed inset-0 z-[41]"
      >
        <motion.div
          ref={panelRef}
          data-stacks-mobile-panel=""
          data-stacks-mobile-intro="sheet"
          data-app-card={inApp ? "" : undefined}
          data-stacks-panel={active ? "" : undefined}
          data-stacks-panel-unit={shownSlug}
          data-sheet={expanded ? "expanded" : hidden ? "dismissed" : "peek"}
          data-swap-direction={side < 0 ? "previous" : "next"}
          onDragStart={(event) => {
            // Safari makes images and anchors native drag sources. In a bottom
            // sheet that gesture competes with the sheet itself and leaves a
            // ghost card under the finger. Taps remain links; only native drag
            // behavior is suppressed.
            if ((event.target as Element).closest("img, a"))
              event.preventDefault();
          }}
          // No `transition` prop here on purpose. `y` is a MotionValue driven
          // imperatively by `animate(y, …, SHEET_SPRING)` in the gesture code,
          // and there is no declarative `animate` prop for a transition to
          // govern — one used to sit here and controlled nothing, which reads
          // like the spring lives here when it does not.
          style={{
            y,
            ...besidePlace,
            opacity: sheetOpacity,
            bottom: bottomInset - materialOverscan,
            height: requestedHeight + materialOverscan,
            clipPath: floatingClip,
            maxHeight: `calc(${sheetCap} + ${materialOverscan}px)`,
          }}
          animate={{ x: reduceMotion || active ? 0 : side * SWAP_DISTANCE_PX }}
          transition={{ duration: reduceMotion ? 0 : active ? 0.22 : 0.12 }}
          // Never unmounted, only translated — see the header comment. Off the
          // bottom it must also be out of the tab order and out of the way of
          // taps on the room, which `inert` and pointer-events do between them.
          inert={!interactive}
          aria-hidden={!interactive}
          // Inset from both edges and capped, so the room runs down either side
          // of the sheet instead of being guillotined by it — and so the top
          // corners can stay rounded at every detent. They used to square off
          // at full height, which was right when the sheet went edge to edge
          // (two rounded corners at the very top of the screen framed slivers
          // of a room the sheet had just replaced) and is wrong now that it
          // never does. `left/right-0 + mx-auto` rather than a translate,
          // because the transform is already carrying the drag.
          //
          // The frosting is the sibling above. This layer owns interaction,
          // content geometry and the section crossfade, but no backdrop.
          className={`fixed z-40 ${sheetPlace} ${sheetCorners} ${
            interactive ? "pointer-events-auto" : "pointer-events-none"
          } ${sheetParked ? "invisible" : "visible"}`}
        >
          <div
            ref={contentFrameRef}
            className="relative flex min-h-0 w-full flex-col"
            style={{
              height: requestedHeight,
              maxHeight: `calc(${sheetCap})`,
            }}
          >
            {/* The grabber is the whole discoverability story for the drag, and
            it is why the sheet does not need a caption explaining itself.
            There is no chevron beside it any more: a button that duplicated
            the gesture earned its space only while the gesture was in doubt. */}
            {!pinned && (
              <button
                type="button"
                aria-label={
                  expanded ? "Collapse section panel" : "Expand section panel"
                }
                onClick={expanded ? collapse : expand}
                className="stacks-sheet-grabber absolute inset-x-0 top-0 z-20 flex h-4 w-full items-start justify-center rounded-t-[30px] pt-[5px] outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-foreground/45"
              >
                {/* iOS's sheet grabber: 36 by 5, flat, a faint ink, 5px down. */}
                <span
                  aria-hidden
                  data-sheet-dragging={sheetDragging ? "" : undefined}
                  className={`h-[5px] rounded-full transition-[width,background-color] duration-150 ease-out motion-reduce:transition-none ${
                    sheetDragging
                      ? "w-10 bg-foreground/45"
                      : "w-9 bg-foreground/30"
                  }`}
                />
              </button>
            )}
            <div
              data-stacks-mobile-intro="header"
              // The row is the title's 1.5 line box plus a constant 11px above
              // and below, so it grows with the title (MOBILE_SHEET_TITLE_CLAMP,
              // 20px on phones to 34px at the 700px sheet) and the padding
              // never changes. mobileSheetGeometry budgets the same growth.
              className="relative z-10 flex h-[calc(1.5em+22px)] translate-y-1 items-center justify-between px-2"
              style={{
                fontSize: beside
                  ? `${MOBILE_SHEET_TITLE_MIN_PX / 16}rem`
                  : MOBILE_SHEET_TITLE_CLAMP,
              }}
            >
              {/* Hoisted out of the body — see the effect above. It fades with
              the body it names, so a section change never shows one
              placard's title over another's content. */}
              {pinned ? (
                <div
                  ref={headerTitleRef}
                  tabIndex={-1}
                  data-stacks-swap-part="header"
                  className="flex h-full min-w-0 flex-1 items-center gap-2.5 pl-4 text-left text-[color:color-mix(in_srgb,hsl(var(--foreground)),black_35%)] decoration-foreground/20 decoration-2 underline-offset-[0.2em] outline-none data-[keyboard-focus]:underline dark:text-[color:color-mix(in_srgb,hsl(var(--foreground)),white_35%)]"
                >
                  <ShownIcon
                    aria-hidden
                    weight="bold"
                    className="size-[1.1em] shrink-0"
                  />
                  <h2 className="truncate font-serif text-[1em] font-semibold leading-normal">
                    {title}
                  </h2>
                </div>
              ) : (
                <button
                  ref={headerButtonRef}
                  onFocus={(event) => {
                    if (event.currentTarget.matches(":focus-visible"))
                      event.currentTarget.dataset.keyboardFocus = "";
                  }}
                  onBlur={(event) => {
                    delete event.currentTarget.dataset.keyboardFocus;
                  }}
                  onPointerDown={(event) => {
                    delete event.currentTarget.dataset.keyboardFocus;
                  }}
                  type="button"
                  aria-label={`${expanded ? "Collapse" : "Expand"} ${title} section panel`}
                  onClick={expanded ? collapse : expand}
                  data-stacks-swap-part="header"
                  // Title and icon size in em of the header's font-size above.
                  // Ink: the cards' foreground reads lighter here because it
                  // sits on the sheet's darker, busier glass rather than a card
                  // fill (measured identical, rgb 46 40 36), so the header
                  // mixes 35% toward black, toward white in dark mode. No ring:
                  // this is the sheet's grabber row, not a visible control, and
                  // the ring showed on the programmatic focus after a tap.
                  // Only focus arriving through keyboard navigation underlines. A
                  // later scene shortcut must not decorate a pointer-focused title.
                  className="flex h-full min-w-0 flex-1 items-center gap-2.5 pl-4 text-left text-[color:color-mix(in_srgb,hsl(var(--foreground)),black_35%)] decoration-foreground/20 decoration-2 underline-offset-[0.2em] outline-none data-[keyboard-focus]:underline dark:text-[color:color-mix(in_srgb,hsl(var(--foreground)),white_35%)]"
                >
                  <ShownIcon
                    aria-hidden
                    weight="bold"
                    className="size-[1.1em] shrink-0"
                  />
                  <h2 className="truncate font-serif text-[1em] font-semibold leading-normal">
                    {title}
                  </h2>
                </button>
              )}
              {/* The close control keeps its 44px phone target and grows
                  with the title past that: 51px wide with a 27px glyph at
                  the 34px title. Plain foreground: a step lighter than the
                  title's ink, darker than the muted grey it had. */}
              <button
                type="button"
                aria-label="Close"
                onClick={dismiss}
                className="flex h-full w-[max(2.75rem,1.5em)] shrink-0 items-center justify-center rounded-full text-foreground focus-visible:ring-2 focus-visible:ring-foreground/45"
              >
                <XIcon className="size-[max(1.25rem,0.8em)]" weight="bold" />
              </button>
            </div>
            {/* Fade the cards into the sheet's glass without filtering the
                material again or introducing an overlay edge. */}
            <div
              data-stacks-mobile-intro="body"
              className="relative min-h-0 flex-1"
            >
              <motion.div
                ref={scrollRef}
                tabIndex={interactive ? 0 : -1}
                onKeyDown={handleSectionBoundaryKey}
                aria-label={`${title} section content`}
                // Only tagged while it can actually scroll. The attribute is what
                // ScrollBridges' wheel handler bails on, and leaving it on an
                // `overflow: hidden` element would deaden a third of the screen
                // to the wheel on a narrow desktop window for no reason.
                data-stacks-scrollable={expanded || pinned ? "" : undefined}
                data-peek-overflow={
                  !expanded && !pinned && peekOverflows ? "" : undefined
                }
                // Expanded content scrolls natively until a downward pull
                // begins at scrollTop 0. The gesture arbiter then hands that
                // boundary pull to the sheet so it can collapse toward peek.
                className={`stacks-scroll placard-scroll absolute inset-x-0 bottom-0 px-5 pb-6 font-serif text-foreground ${
                  expanded || pinned ? "overflow-y-auto" : "overflow-hidden"
                }`}
                style={{
                  top: -MOBILE_CARD_BLEED_PX,
                  paddingTop: MOBILE_CARD_BLEED_PX,
                  scrollPaddingTop: MOBILE_SCROLL_FADE_PX,
                  maskImage: scrollFade.mask,
                  WebkitMaskImage: scrollFade.mask,
                }}
              >
                {/* Short placards sit centred once the sheet is at full height,
                which is the same thing the desktop dock does and for the same
                reason. Book Notes is 236px of content: pinned to the top of an
                844px sheet it left five sixths of the screen empty and read as
                a panel that had failed to load. Centred it reads as a short
                section, which is what it is.

                Only while EXPANDED. Peek must stay top-aligned — showing the
                title and the opening lines is its entire job — and on a tall
                placard `justify-center` is a no-op either way, since the
                content already exceeds the container. */}
                <div
                  ref={contentRef}
                  data-stacks-swap-part="body"
                  data-duplicate-section-title={
                    bodyRepeatsTitle ? "" : undefined
                  }
                  className="placard-body flex flex-col justify-start"
                >
                  {body}
                </div>
              </motion.div>
            </div>
          </div>
        </motion.div>
      </motion.div>
      <motion.button
        ref={chipRef}
        type="button"
        data-stacks-chip={active && chipActive ? "" : undefined}
        data-home-glass="pill"
        data-swap-direction={side < 0 ? "previous" : "next"}
        onClick={restoreFromChip}
        whileTap={reduceMotion ? undefined : { scale: 0.97 }}
        onTapStart={() => chipRef.current?.setAttribute("data-pressed", "")}
        onTap={() => chipRef.current?.removeAttribute("data-pressed")}
        onTapCancel={() => chipRef.current?.removeAttribute("data-pressed")}
        onBlur={() => chipRef.current?.removeAttribute("data-pressed")}
        inert={!active || !chipActive}
        aria-hidden={!active || !chipActive}
        style={{
          opacity: chipOpacity,
          y: chipY,
          visibility: chipVisibility,
          // Above the app's tab bar, like the sheet it stands in for, with
          // room enough that the two pills read as separate controls.
          ...(inApp ? { bottom: bottomInset + 8 } : null),
        }}
        className={`stacks-chip fixed inset-x-0 bottom-[max(0.75rem,env(safe-area-inset-bottom))] z-40 mx-auto flex h-11 w-fit max-w-[80vw] items-center gap-2 overflow-hidden rounded-full border px-4 font-serif text-sm font-semibold text-foreground ${
          active && chipActive ? "pointer-events-auto" : "pointer-events-none"
        }`}
      >
        <span
          data-stacks-swap-part="chip"
          className="relative z-10 flex min-w-0 items-center gap-2"
        >
          <ShownIcon aria-hidden weight="bold" className="size-4 shrink-0" />
          <span className="truncate">{title}</span>
        </span>
        <CaretUpIcon
          className="relative z-10 size-3.5 shrink-0"
          weight="bold"
        />
      </motion.button>
    </div>
  );
});

/** Units whose body opens with a heading that repeats the sheet's title, which
 * the sheet hides (`data-duplicate-section-title`). */
export function placardBodyRepeatsTitle(slug: string) {
  return (
    slug === "books" ||
    slug === "training" ||
    slug === "systems" ||
    slug === "talks" ||
    slug === "projects" ||
    slug === "blog"
  );
}

/** The placard layer's stylesheet, shared with the app's card page. */
export const PLACARD_LAYER_CSS = `
        /* No scrollbar gutter: with the panel gone the track would draw a
           grey rule straight down the scene. Mobile has a sheet-edge fade;
           desktop uses the generous viewport-edge padding as its affordance. */
        .stacks-scroll { scrollbar-width: none; -ms-overflow-style: none; }
        .stacks-scroll::-webkit-scrollbar { width: 0; height: 0; display: none; }
        /* Desktop cards keep their authored fill, border, shadow, and
           backdrop-filter on the content element itself. Native scrolling
           therefore composites each card as one inseparable surface. */
        @media (min-width: 1200px) {
          /* One gap for peer cards and the title above them: 16px + 30%.
             Explicit stack classes leave each card's internal spacing alone. */
          [data-stacks-desktop-panel] .placard-card-stack {
            gap: 1.3rem;
          }
          /* Restore the material strength of the former desktop plates on the
             native surfaces. The explicit marker excludes nested language
             pills, so only the card-sized glass receives the wide scene blur.

             The light plate needs a luminance floor. brightness() multiplies,
             so trees behind the lower Book Notes rows came out a mid grey
             within a couple of stops of the ink while sky behind the stats
             card went blank white. contrast(0.55) pulls both ends toward mid
             grey before brightness lifts the band, and the fill finishes the
             lift: dark scene ~0.27 -> ~0.50, sky ~0.98 -> ~0.86. Frosted
             glass scatters and compresses, so this also reads more like
             glass. Dark mode is left as authored; it looked fine. */
          [data-stacks-desktop-panel] [data-placard-surface] {
            background-color: rgb(255 255 255 / 0.22) !important;
            backdrop-filter: blur(80px) saturate(0.35) contrast(0.55) brightness(1.35) !important;
            -webkit-backdrop-filter: blur(80px) saturate(0.35) contrast(0.55) brightness(1.35) !important;
          }
          .dark [data-stacks-desktop-panel] [data-placard-surface] {
            background-color: rgb(0 0 0 / 0.05) !important;
            backdrop-filter: blur(80px) saturate(0.22) brightness(0.60) !important;
            -webkit-backdrop-filter: blur(80px) saturate(0.22) brightness(0.60) !important;
          }
        }
        /* ── The sheet ────────────────────────────────────────────────
           These are the shipped native-glass values on every input type. The
           explicit diagnostic paper mode overrides them below. The sheet is
           the only mobile backdrop filter; nested cards do not add another
           live blur. */
        .stacks-sheet,
        .stacks-chip {
          --sheet-fill: rgb(255 255 255 / 0.16);
          background-color: var(--sheet-fill);
          backdrop-filter: blur(42px) saturate(0.28) brightness(1.18);
          -webkit-backdrop-filter: blur(42px) saturate(0.28) brightness(1.18);
        }
        .stacks-sheet {
          --sheet-fill: rgb(255 255 255 / var(--sheet-white-fill, 0.28));
          --placard-edge-bottom-y: 0px;
          backdrop-filter: blur(42px) saturate(0.28) brightness(var(--sheet-light-brightness, 1.18));
          -webkit-backdrop-filter: blur(42px) saturate(0.28) brightness(var(--sheet-light-brightness, 1.18));
          /* The sheet is anchored below the viewport, so its soft shadow
             falls upward into the room rather than below the panel. */
          box-shadow:
            0 -5px 12px -3px rgb(0 0 0 / 0.16),
            0 -14px 36px -6px rgb(0 0 0 / 0.30) !important;
        }
        /* The chip stands alone on the vignetted meadow at the bottom edge,
           where the ground behind it measures about 8% luminance, so the
           sheet's multiplicative brightness has nothing to lift and the fill
           is all there is. At the shared 16% it read as a dark olive pill
           with the ink barely off it (L 0.30 on a phone capture). 56% white
           puts the chip at L 0.61, in step with the sheet's cards, while
           the blur still lets the meadow tint it. */
        html:not(.dark) .stacks-chip {
          --sheet-fill: rgb(255 255 255 / 0.56);
          backdrop-filter: blur(42px) saturate(0.28) brightness(1.34);
          -webkit-backdrop-filter: blur(42px) saturate(0.28) brightness(1.34);
        }
        /* Mobile's first resident sheet settles after the navigation begins.
           The material and interaction layers move together, while the
           header and body fade independently above the sibling glass. All
           seven resident sheets run this once, so changing sections later
           uses only the existing directional swap. */
        @media (width < 1200px) {
          [data-stacks-mobile-intro="sheet"] {
            translate: 0 18px;
          }
          [data-stacks-mobile-intro="header"],
          [data-stacks-mobile-intro="body"] {
            opacity: 0;
          }
          [data-stacks-mobile-intro="header"] {
            translate: 0 4px;
          }
          [data-stacks-mobile-intro="body"] {
            translate: 0 6px;
          }
          .stacks-world-shell[data-revealed]
            [data-stacks-mobile-intro="sheet"] {
            animation: stacks-mobile-sheet-in 480ms
              var(--stacks-ease, ease-out) 540ms both;
          }
          .stacks-world-shell[data-revealed]
            [data-stacks-mobile-intro="header"] {
            animation: stacks-mobile-sheet-header-in 360ms
              var(--stacks-ease, ease-out) 610ms both;
          }
          .stacks-world-shell[data-revealed]
            [data-stacks-mobile-intro="body"] {
            animation: stacks-mobile-sheet-body-in 420ms
              var(--stacks-ease, ease-out) 660ms both;
          }
          .stacks-world-shell[data-load-path="warm"][data-revealed]
            [data-stacks-mobile-intro="sheet"] {
            animation-duration: 340ms;
            animation-delay: 220ms;
          }
          .stacks-world-shell[data-load-path="warm"][data-revealed]
            [data-stacks-mobile-intro="header"] {
            animation-duration: 260ms;
            animation-delay: 270ms;
          }
          .stacks-world-shell[data-load-path="warm"][data-revealed]
            [data-stacks-mobile-intro="body"] {
            animation-duration: 300ms;
            animation-delay: 310ms;
          }
        }
        @keyframes stacks-mobile-sheet-in {
          from { translate: 0 18px; }
          to { translate: 0 0; }
        }
        @keyframes stacks-mobile-sheet-header-in {
          from { opacity: 0; translate: 0 4px; }
          to { opacity: 1; translate: 0 0; }
        }
        @keyframes stacks-mobile-sheet-body-in {
          from { opacity: 0; translate: 0 6px; }
          to { opacity: 1; translate: 0 0; }
        }
        .stacks-chip {
          box-shadow: var(--placard-media-shadow) !important;
        }
        /* Keep both colors: white separates the indicator from dark glass,
           while the dark outer ring separates it from bright glass and sky.
           The white outline alone has too little contrast on the light pill. */
        .stacks-chip:focus-visible {
          outline: 2px solid white;
          outline-offset: 2px;
          box-shadow: 0 0 0 6px rgb(24 24 24), var(--placard-media-shadow) !important;
        }
        .stacks-chip:is(:active, [data-pressed]) {
          background-color: color-mix(in srgb, var(--sheet-fill), hsl(var(--foreground)) 12%);
        }
        @media (prefers-reduced-motion: reduce) {
          [data-stacks-desktop-panel] {
            transform: none !important;
            transition: none !important;
          }
          /* Card surfaces precede their foreground siblings. Keep this local:
             an unqualified parent :has() invalidates unrelated resident UI. */
          [data-stacks-desktop-panel] [data-placard-surface],
          [data-stacks-desktop-panel] [data-placard-surface] ~ :not([data-placard-surface]),
          [data-stacks-desktop-panel] .placard-section-heading,
          [data-stacks-desktop-panel] .stacks-quotes,
          [data-stacks-desktop-panel] .placard-sections h1 {
            transition: none !important;
          }
          [data-stacks-swap-part] {
            opacity: 1 !important;
            transform: none !important;
            transition: none !important;
          }
          [data-stacks-mobile-intro] {
            opacity: 1 !important;
            translate: 0 0 !important;
            animation: none !important;
          }
          [data-stacks-desktop-panel][data-stacks-initial-panel]
            .placard-section-heading,
          [data-stacks-desktop-panel][data-stacks-initial-panel]
            .placard-sections h1,
          [data-stacks-desktop-panel][data-stacks-initial-panel]
            .stacks-quotes,
          [data-stacks-desktop-panel][data-stacks-initial-panel]
            [data-placard-surface],
          [data-stacks-desktop-panel][data-stacks-initial-panel]
            [data-placard-surface] ~ :not([data-placard-surface]) {
            opacity: var(--stacks-panel-opacity) !important;
            translate: 0 0 !important;
            animation: none !important;
          }
        }
        .dark .stacks-sheet,
        .dark .stacks-chip {
          --sheet-fill: rgb(0 0 0 / 0);
          backdrop-filter: blur(32px) saturate(0.45) brightness(0.94);
          -webkit-backdrop-filter: blur(32px) saturate(0.45) brightness(0.94);
        }
        .dark .stacks-sheet {
          backdrop-filter: blur(32px) saturate(0.45) brightness(var(--sheet-dark-brightness, 0.94));
          -webkit-backdrop-filter: blur(32px) saturate(0.45) brightness(var(--sheet-dark-brightness, 0.94));
          box-shadow:
            0 -5px 12px -3px rgb(0 0 0 / 0.26),
            0 -14px 36px -6px rgb(0 0 0 / 0.55) !important;
        }
        /* The app's card wears the tab bar's dark glass at night too: the
           day shell's tint and backdrop (mobileSheetLightMaterial.ts) rather
           than the clear night shell, so card and bar read as one material.
           Above the bar it is rounded all round, so its shadow falls evenly. */
        .dark [data-stacks-glass-mode="native"] .stacks-sheet[data-app-card] {
          --sheet-fill: rgb(24 32 36 / 0.38);
          background-color: var(--sheet-fill);
          backdrop-filter: blur(24px) saturate(1.5) brightness(0.62);
          -webkit-backdrop-filter: blur(24px) saturate(1.5) brightness(0.62);
        }
        .stacks-sheet:is([data-app-card], [data-card-beside]) {
          box-shadow:
            0 4px 14px -4px rgb(0 0 0 / 0.22),
            0 10px 32px -8px rgb(0 0 0 / 0.30) !important;
        }
        .dark .stacks-chip {
          /* Same bottom-edge problem at night: the clear fill over the dark
             meadow left the chip within a stop of the ground (L 0.07 against
             0.06). A 6% white fill and a touch of lift bring it to the
             sheet's own night glass (L 0.12) without turning it grey. */
          --sheet-fill: rgb(255 255 255 / 0.06);
          backdrop-filter: blur(32px) saturate(0.45) brightness(1.05);
          -webkit-backdrop-filter: blur(32px) saturate(0.45) brightness(1.05);
        }
        /* Section headings and copy outside cards follow the panel width.
           Card text uses the shared homepage-card typography classes. */
        .placard-scroll {
          --ps: clamp(0.875rem, calc(0.718rem + 0.645vw), 1rem);
        }
        @media (min-width: 1200px) {
          .placard-scroll { --ps: calc(0.4375rem + var(--pw, 31rem) * 0.0141); }
        }
        /* Preserve the panel scale for remaining utility-sized text. */
        .placard-scroll .text-xs { font-size: calc(var(--ps) * 0.857); line-height: 1.333; }
        .placard-scroll .text-sm { font-size: var(--ps); line-height: 1.5; }
        .placard-scroll .text-base { font-size: calc(var(--ps) * 1.143); line-height: 1.5; }
        .placard-scroll .text-lg { font-size: calc(var(--ps) * 1.286); line-height: 1.556; }
        .placard-scroll .text-xl { font-size: calc(var(--ps) * 1.429); line-height: 1.4; }
        .placard-scroll .text-2xl { font-size: calc(var(--ps) * 1.714); line-height: 1.333; }
        /* Book Notes lives in two very different shells: the full-width
           mobile sheet and the much narrower desktop dock. Viewport media
           queries cannot describe either one's usable card width, so the
           ledger makes its own inline size available to
           container queries. Once the ledger has 25rem of actual content,
           stacking rating, length, and dates gives two compact rows enough
           room without shrinking the type back to the old 8–9px scale. */
        .book-ledger-container { container-type: inline-size; }
        .book-ledger-grid {
          --book-ledger-row-padding: 0.625rem;
          display: grid;
          grid-template-columns: minmax(0, 1fr);
        }
        .book-preview-row {
          padding-block: var(--book-ledger-row-padding);
        }
        .book-ledger-grid > div:nth-child(n + 2) {
          border-top: 1px solid hsl(var(--foreground) / 0.06);
        }
        .book-preview-cover[data-placard-media-highlight] {
          transform: perspective(700px) rotateY(-3deg) translateZ(0);
          transform-origin: left center;
          box-shadow:
            calc(var(--book-preview-thickness) / 2) 0 0 rgb(255 255 255 / 0.22),
            var(--placard-media-shadow);
          transition: transform 240ms ease, box-shadow 240ms ease;
        }
        .book-preview-row:hover .book-preview-cover,
        .book-preview-row:focus-visible .book-preview-cover {
          transform: perspective(700px) rotateY(-10deg) scale(1.025) translateZ(4px);
          box-shadow:
            var(--book-preview-thickness) 0 0 rgb(255 255 255 / 0.26),
            var(--placard-media-shadow);
        }
        @media (prefers-reduced-motion: reduce) {
          .book-preview-row .book-preview-cover {
            transform: none;
            transition: none;
          }
        }
        @container (min-width: 25rem) {
          .book-ledger-grid {
            grid-template-columns: repeat(2, minmax(0, 1fr));
            column-gap: 1.5rem;
          }
          .book-ledger-grid > div:nth-child(2) {
            border-top: 0;
          }
          .book-preview-row {
            gap: 0.875rem;
          }
          .book-recent-overflow { display: block; }
        }
        @container (max-width: 24.999rem) {
          .book-recent-overflow { display: none; }
        }
        .placard-sections section { margin-top: 0; }
        .placard-sections .mt-20 { margin-top: 0; }
        /* The routine card owns a compact four-stop track. Keep its markers
           on the same row inside the narrow dock so the connecting line and
           chronology cannot split into two unrelated pairs. */
        .placard-scroll [data-routine-timeline] {
          grid-template-columns: repeat(4, minmax(0, 1fr));
        }
        /* The placard's own scale for the shared sections: display sizes
           chosen for a full-width section overflow a reading column. Held
           above the map by specificity, deliberately. */
        @media (min-width: 1200px) {
          .placard-scroll .placard-sections h1,
          .placard-scroll .placard-section-heading {
            color: hsl(var(--foreground)) !important;
            font-size: calc(var(--ps) * 1.786) !important;
            line-height: 1.25;
            text-shadow: 0 1px 2px rgb(0 0 0 / 0.28) !important;
          }
          .placard-scroll .placard-sections h1 svg,
          .placard-scroll .placard-section-heading svg {
            width: calc(var(--ps) * 1.786) !important;
            height: calc(var(--ps) * 1.786) !important;
            filter: drop-shadow(0 1px 1px rgb(0 0 0 / 0.24));
          }
          /* Desktop section titles sit on the scene rather than their cards.
             Keep their white light-mode ink, without a halo or icon shadow. */
          html:not(.dark) [data-stacks-desktop-panel] .placard-sections h1,
          html:not(.dark) [data-stacks-desktop-panel] .placard-section-heading {
            color: rgb(255 255 255 / 0.94) !important;
          }
        }
        .placard-scroll .placard-sections .text-2xl,
        .placard-scroll .placard-sections .sm\\:text-3xl,
        .placard-scroll .placard-sections .md\\:text-3xl { font-size: calc(var(--ps) * 1.286); line-height: 1.333; }
        /* Mobile's sheet is the single backdrop-sampling surface. Its cards
           keep a stronger translucent fill for separation, but do not stack
           another expensive blur on top of the sheet. Desktop is deliberately
           excluded: there each card owns and moves with its native glass. */
        @media (width < 1200px) {
          [data-stacks-mobile-panel] .book-ledger-grid {
            --book-ledger-row-padding: 0.5rem;
          }
          [data-stacks-mobile-panel] .book-preview-row {
            gap: 0.75rem;
          }
          [data-stacks-mobile-panel] [data-placard-media]:not([data-placard-media="card-cover"]) {
            aspect-ratio: 16 / 9;
            height: auto !important;
            overflow: hidden;
            border-radius: 1rem;
          }
          [data-stacks-mobile-panel] [data-placard-media]:not([data-placard-media="card-cover"]) > img {
            width: 100% !important;
            height: 100% !important;
            object-fit: cover;
          }
          /* Scale the headline and stats with the card's content width,
             while keeping their minimum sizes readable on phones. */
          [data-stacks-mobile-panel] [data-mobile-compact-stats] {
            grid-template-columns: minmax(0, 1fr) auto;
            --placard-headline: clamp(2.75rem, 17cqw, 4.5rem);
            --placard-stat: clamp(1.4rem, 4.5cqw, 2rem);
          }
          [data-stacks-mobile-panel] [data-mobile-compact-stats] > :first-child {
            min-height: 9rem;
            padding-right: 0.75rem;
          }
          [data-stacks-mobile-panel] [data-mobile-compact-stats] > [data-placard-stats] {
            padding-left: 0.75rem;
          }
          [data-stacks-mobile-panel] [data-mobile-compact-stats] [data-year-bars] {
            --placard-year-bar-max: 34px;
            height: 3.125rem;
          }
          /* The tablet-width sheet is wide enough for the split form
             (globals.css, data-placard-split). The headline loses the
             phone's cap and fills the row, the row grows so the three stats
             keep their spread, and the bars stand beside the headline at
             the row's height instead of the phone's 34px. */
          @container (min-width: 38rem) {
            /* On the left column, not the grid: a container query never
               matches the query container itself, only its descendants, and
               the grid is the container. The headline inherits it. */
            [data-stacks-mobile-panel] [data-mobile-compact-stats][data-placard-split] > :first-child {
              --placard-headline: clamp(2.75rem, 17cqw, 6.5rem);
              min-height: 11rem;
            }
            [data-stacks-mobile-panel] [data-mobile-compact-stats][data-placard-split] [data-year-bars] {
              --placard-year-bar-max: 6rem;
              height: 7rem;
            }
            /* The calendar back in the left column (globals.css) keeps the
               sheet's column gutter. */
            [data-stacks-mobile-panel] [data-mobile-compact-stats][data-placard-chart-row] > [data-placard-chart] {
              padding-right: 0.75rem;
            }
          }
          /* WebKit otherwise starts a native ghost-image drag before the
             sheet can claim the vertical gesture. The dragstart guard on the
             panel is the behavioral backstop; this prevents the gesture from
             being offered in the first place. */
          [data-stacks-mobile-panel] img,
          [data-stacks-mobile-panel] a {
            -webkit-user-drag: none;
          }
          [data-stacks-mobile-panel] img {
            -webkit-user-select: none !important;
            user-select: none !important;
          }
          /* Suppress whole-card link previews while keeping card prose
             selectable. Image selection is handled in globals.css. */
          [data-stacks-mobile-panel] [data-tilt-card-interactive] {
            -webkit-touch-callout: none;
          }
          .placard-scroll {
            --cover-card-radius: 1.25rem;
          }
          .placard-scroll [class*="backdrop-blur"] {
            border-radius: var(--cover-card-radius) !important;
          }
          .placard-scroll [class*="backdrop-blur"] {
            background-color: hsl(var(--muted) / 0.20) !important;
            backdrop-filter: none !important;
            -webkit-backdrop-filter: none !important;
          }
          /* The expanded-state scrim darkens the room in both themes. Give
             the light sheet more white resistance, then temper the cards so
             they do not wash out as their new base gets lighter.

             This is the fallback fill, not what a light card wears: the
             sheet's own material sets [data-placard-surface] from
             mobileSheetLightMaterial.ts, on a more specific selector. What
             is left here is everything else inside the scroller that
             happens to carry a backdrop-blur class. */
          html:not(.dark) .placard-scroll [class*="backdrop-blur"] {
            background-color: rgb(244 241 234 / 0.34) !important;
          }
          /* Mirror that separation in dark mode. */
          .dark .placard-scroll [class*="backdrop-blur"] {
            background-color: rgb(0 0 0 / 0.42) !important;
          }
          /* The sheet runs to the physical bottom of the screen, so the last
             line of a fully expanded placard would otherwise sit under the
             home indicator. Only the sheet's scroller — the desktop dock has
             no edge to clear. */
          [data-stacks-mobile-panel] .placard-scroll {
            padding-bottom: max(1.5rem, calc(env(safe-area-inset-bottom) + 0.75rem));
          }
          /* A body heading that only repeats the sheet's own title. Marked
             from JS by text match — see the effect in MobileUnitPanel. */
          [data-stacks-mobile-panel] [data-dup-title] { display: none; }
          /* Shared full-page sections author their own h1. When that title
             exactly matches the resident sheet header, mark the body
             structurally so the duplicate cannot flash before the observer
             runs. */
          [data-stacks-mobile-panel] [data-duplicate-section-title] .placard-sections h1:first-of-type {
            display: none;
          }
          /* Book Notes authors its title as a direct h2 above its linked
             card rather than inside the placard-sections wrapper. The same structural
             repeat marker covers that variant without depending on an
             observer racing the first paint. */
          [data-stacks-mobile-panel] [data-duplicate-section-title] > :first-child > h2:first-child {
            display: none;
          }
          /* A subsection title belongs below the sheet title in the type
             hierarchy. Shared page sections use display sizes outside the
             sheet; mobile normalises them without touching desktop. */
          [data-stacks-mobile-panel] .placard-sections h1,
          [data-stacks-mobile-panel] .placard-section-heading {
            color: hsl(var(--foreground)) !important;
            font-size: 1rem !important;
            line-height: 1.35 !important;
            text-shadow: none !important;
          }
          [data-stacks-mobile-panel] .placard-sections h1 svg,
          [data-stacks-mobile-panel] .placard-section-heading svg {
            width: 1.125rem !important;
            height: 1.125rem !important;
            filter: none !important;
          }
        }
        /* Hover tint follows the scene background; edges are shared in globals.css. */
        html:not(.dark) .placard-scroll [data-placard-link]:hover [data-placard-surface],
        html:not(.dark) .placard-scroll [data-placard-link]:focus-visible [data-placard-surface],
        html:not(.dark) .placard-scroll a:hover [data-placard-surface],
        html:not(.dark) .placard-scroll a[data-placard-surface]:hover,
        html:not(.dark) .placard-scroll a:focus-visible [data-placard-surface],
        html:not(.dark) .placard-scroll a[data-placard-surface]:focus-visible {
          background-color: rgb(235 232 225 / 0.44) !important;
        }
        .dark .placard-scroll [data-placard-link]:hover [data-placard-surface],
        .dark .placard-scroll [data-placard-link]:focus-visible [data-placard-surface],
        .dark .placard-scroll a:hover [data-placard-surface],
        .dark .placard-scroll a[data-placard-surface]:hover,
        .dark .placard-scroll a:focus-visible [data-placard-surface],
        .dark .placard-scroll a[data-placard-surface]:focus-visible {
          background-color: rgb(255 255 255 / 0.05) !important;
        }
        @media (min-width: 1200px) {
          html:not(.dark) [data-stacks-desktop-panel] [data-placard-link]:hover [data-placard-surface],
          html:not(.dark) [data-stacks-desktop-panel] [data-placard-link]:focus-visible [data-placard-surface],
          html:not(.dark) [data-stacks-desktop-panel] a:hover [data-placard-surface],
          html:not(.dark) [data-stacks-desktop-panel] a[data-placard-surface]:hover,
          html:not(.dark) [data-stacks-desktop-panel] a:focus-visible [data-placard-surface],
          html:not(.dark) [data-stacks-desktop-panel] a[data-placard-surface]:focus-visible {
            /* Sits above the 0.22 resting fill so hover still lightens. */
            background-color: rgb(255 255 255 / 0.30) !important;
          }
          .dark [data-stacks-desktop-panel] [data-placard-link]:hover [data-placard-surface],
          .dark [data-stacks-desktop-panel] [data-placard-link]:focus-visible [data-placard-surface],
          .dark [data-stacks-desktop-panel] a:hover [data-placard-surface],
          .dark [data-stacks-desktop-panel] a[data-placard-surface]:hover,
          .dark [data-stacks-desktop-panel] a:focus-visible [data-placard-surface],
          .dark [data-stacks-desktop-panel] a[data-placard-surface]:focus-visible {
            background-color: rgb(0 0 0 / 0.12) !important;
          }
        }
        @media (width < 1200px) {
          /* The dark mobile sheet is nearly clear, so its cards need more
             separation than their desktop counterparts. Hover lifts that
             dark fill by only two percentage points, keeping the feedback
             visible without flashing a pale wash over the card. */
          .dark .placard-scroll [data-placard-link]:hover [data-placard-surface],
          .dark .placard-scroll [data-placard-link]:focus-visible [data-placard-surface],
          .dark .placard-scroll a:hover [data-placard-surface],
          .dark .placard-scroll a[data-placard-surface]:hover,
          .dark .placard-scroll a:focus-visible [data-placard-surface],
          .dark .placard-scroll a[data-placard-surface]:focus-visible {
            background-color: rgb(0 0 0 / 0.40) !important;
          }
        }
        /* Fade the visual pieces, never the section that contains them.
           A surface may fade itself after sampling the room, but opacity on
           an ancestor would make that ancestor a Backdrop Root and leave the
           nested glass with nothing useful to blur. Cards with a flat glass
           background therefore fade that background and each foreground
           sibling independently; cards that own their glass fade as one. */
        @media (min-width: 1200px) {
          [data-stacks-desktop-panel] [data-placard-surface],
          [data-stacks-desktop-panel] [data-placard-surface] ~ :not([data-placard-surface]),
          [data-stacks-desktop-panel] .placard-section-heading,
          [data-stacks-desktop-panel] .stacks-quotes,
          [data-stacks-desktop-panel] .placard-sections h1 {
            opacity: var(--stacks-panel-opacity);
            transition-property: opacity;
            transition-duration: var(--stacks-panel-fade-duration);
            transition-delay: var(--stacks-panel-fade-delay);
            transition-timing-function: var(--stacks-panel-fade-easing);
          }
          [data-stacks-desktop-panel] [data-placard-surface] {
            transition-property: opacity, background-color, border-color, box-shadow;
            transition-duration:
              var(--stacks-panel-fade-duration),
              var(--placard-material-duration, 200ms),
              var(--placard-material-duration, 200ms),
              var(--placard-material-duration, 200ms);
            transition-delay: var(--stacks-panel-fade-delay), 0ms, 0ms, 0ms;
            transition-timing-function:
              var(--stacks-panel-fade-easing), ease-out, ease-out, ease-out;
          }
          /* Only the document that owned the dock on first paint receives the
             entrance. The marker stays on that resident panel, but backwards
             fill releases opacity after the animation so later section swaps
             continue to use the transition variables above. */
          .stacks-world-shell[data-revealed]
            [data-stacks-desktop-panel][data-stacks-initial-panel]
            .placard-section-heading,
          .stacks-world-shell[data-revealed]
            [data-stacks-desktop-panel][data-stacks-initial-panel]
            .placard-sections h1 {
            animation: stacks-desktop-placard-heading-in 400ms
              var(--stacks-ease, ease-out) 640ms backwards;
          }
          .stacks-world-shell[data-revealed]
            [data-stacks-desktop-panel][data-stacks-initial-panel]
            .stacks-quotes,
          .stacks-world-shell[data-revealed]
            [data-stacks-desktop-panel][data-stacks-initial-panel]
            [data-placard-surface],
          .stacks-world-shell[data-revealed]
            [data-stacks-desktop-panel][data-stacks-initial-panel]
            [data-placard-surface] ~ :not([data-placard-surface]) {
            animation: stacks-desktop-placard-card-in 480ms
              var(--stacks-ease, ease-out) 700ms backwards;
          }
          .stacks-world-shell[data-load-path="warm"][data-revealed]
            [data-stacks-desktop-panel][data-stacks-initial-panel]
            .placard-section-heading,
          .stacks-world-shell[data-load-path="warm"][data-revealed]
            [data-stacks-desktop-panel][data-stacks-initial-panel]
            .placard-sections h1 {
            animation-duration: 280ms;
            animation-delay: 280ms;
          }
          .stacks-world-shell[data-load-path="warm"][data-revealed]
            [data-stacks-desktop-panel][data-stacks-initial-panel]
            .stacks-quotes,
          .stacks-world-shell[data-load-path="warm"][data-revealed]
            [data-stacks-desktop-panel][data-stacks-initial-panel]
            [data-placard-surface],
          .stacks-world-shell[data-load-path="warm"][data-revealed]
            [data-stacks-desktop-panel][data-stacks-initial-panel]
            [data-placard-surface] ~ :not([data-placard-surface]) {
            animation-duration: 320ms;
            animation-delay: 320ms;
          }
        }
        @keyframes stacks-desktop-placard-heading-in {
          from { opacity: 0; translate: 0 8px; }
          to { opacity: 1; translate: 0 0; }
        }
        @keyframes stacks-desktop-placard-card-in {
          from { opacity: 0; translate: 0 10px; }
          to { opacity: 1; translate: 0 0; }
        }
        /* Kill the page-level scroll reveal inside the resident placards.
           Those bodies spend most of their life invisible/inert, so a
           viewport observer does not represent their actual activation and
           can leave them permanently in the reveal state. Worse,
           motion-blur-in-sm settles on
           filter: blur(0) grayscale(0), which is NOT filter: none, and that
           made every wrapper a permanent backdrop root — the real reason
           half the cards never blurred. Kill the animation itself rather
           than chasing the properties it leaves behind; targeting the motion
           class also covers touch, where the old perspective-based selector
           matched nothing at all. */
        .placard-scroll [class*="intersect:motion-"] {
          animation: none !important;
          filter: none !important;
          opacity: 1 !important;
        }
        /* Resident sections are revealed by panel activation, not the flat
           page's viewport animation, so clear its resting transform too. */
        .placard-scroll [class*="intersect:motion-"] {
          transform: none !important;
        }
        ${PLACARD_PAPER_SURFACE_CSS}
        ${MOBILE_SHEET_LIGHT_MATERIAL_CSS}
`;

/** Every unit's placard document. The room's dock and sheet show them, and
 * so does the iOS app's native card (`/app/card`). */
export function usePlacardBodies(
  bookPlacard: StacksData["bookPlacard"],
  slots: StacksSlots,
) {
  // The document library is immutable while the visitor travels. Keeping the
  // exact React elements stable lets the memoized desktop and mobile shells
  // update ownership without reconciling every card, chart and image again.
  return useMemo<PlacardBodies>(
    () => ({
      about: (
        <PlacardCard>
          <div className="flex items-start justify-between">
            <div className="homepage-card-body">{slots.aboutIntro}</div>
          </div>
          <div className="flex flex-col items-center gap-2 pt-4">
            {slots.contact}
          </div>
          <div className="sr-only">
            <button
              type="button"
              // The app's card page forwards this to the room (app/card).
              data-vision-ride-entry=""
              onClick={() => void activateVisionRide()}
            >
              Put on Apple Vision Pro
            </button>
            <a
              href={APPLE_VISION_PRO_URL}
              target="_blank"
              rel="noopener noreferrer"
            >
              Apple Vision Pro product page
            </a>
          </div>
          {/* Known photo-source links are mirrored into the DOM because canvas
            raycast targets have no focus order or accessible name. */}
          {PHOTO_SOURCES.length > 0 && (
            <nav aria-label="Photo sources" className="sr-only">
              <ul>
                {PHOTO_SOURCES.map((p) => (
                  <li key={p.href}>
                    <a href={p.href} target="_blank" rel="noopener noreferrer">
                      {p.label} — source post
                    </a>
                  </li>
                ))}
              </ul>
            </nav>
          )}
          {/* CC-BY attribution for the props. It stays off the glass, because
            the visible line was clutter in a room that has no other
            captions, but it is real text now rather than an HTML comment
            inside a hidden div. A comment is not content: it is not read by
            assistive tech, not surfaced by find-in-page, and not indexed, so
            the attribution was in the file without being anywhere a person
            could reach it. Same sr-only treatment as the photo sources
            directly above, and for the same reason.

            The roster link is the part the licence actually leans on. CC-BY
            4.0 lets the conditions be met by pointing at a resource holding
            the required information, and public/models/LICENSES.json ships
            and is served, so this is a real anchor rather than a path
            written out in prose.

            The names come from that same generated file, so a prop the
            owner picks tomorrow credits its author without anyone
            remembering to edit this line. */}
          <p className="sr-only">
            {`3D props include CC-BY work by ${AUTHOR_LIST}. `}
            <a href="/models/LICENSES.json">
              The full roster of models and their licences is published at
              /models/LICENSES.json
            </a>
            {`. Scene audio includes CC-BY work by ${AUDIO_AUTHOR_LIST}. `}
            <a href="/audio/LICENSES.json">
              The full audio credit roster is published at /audio/LICENSES.json
            </a>
            .
          </p>
        </PlacardCard>
      ),
      books: (
        // Heading above the card, which is what every other unit does — the
        // shared sections all render their h1 on the scene and the card below
        // it, and Books was the only one wearing its title inside the frame.
        //
        // Each peer card is a link, so its authored shadow and
        // focus state stay attached to the same native surface as its content.
        // Nothing inside is separately interactive, so the anchors do not
        // swallow nested controls.
        // The HEADING is linked too, not just the cards. He asked for two
        // things that only look contradictory: the title outside the cards like
        // every other section, and "clicking anywhere on the book notes section"
        // going to the library. Wrapping the cards alone satisfies the first and
        // quietly fails the second — the title stays dead, which is exactly the
        // part of "anywhere" a person aims at. The h2 remains the semantic
        // section heading; the anchor is its interactive text, not its replacement.
        <div className="placard-card-stack flex flex-col gap-3">
          <h2 className="placard-section-heading w-fit text-xl font-semibold text-foreground">
            <Link
              href={booksHref()}
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Browse the whole library at books.chappyasel.com"
              className="flex items-center gap-2 rounded-lg focus-visible:ring-2 focus-visible:ring-foreground/45"
            >
              <BooksIcon weight="bold" className="size-6 shrink-0" />
              Book Notes
            </Link>
          </h2>
          <BooksPlacard bookPlacard={bookPlacard} />
        </div>
      ),
      training: <div className="placard-sections">{slots.training}</div>,
      talks: <div className="placard-sections">{slots.talks}</div>,
      projects: <div className="placard-sections">{slots.projects}</div>,
      blog: <div className="placard-sections">{slots.blog}</div>,
      systems: (
        <div className="placard-sections placard-card-stack flex flex-col gap-4">
          {slots.systems}
          {/* Quotes sit below the document cards as ordinary reading text. */}
          <div className="stacks-quotes">{slots.quotes}</div>
        </div>
      ),
    }),
    [bookPlacard, slots],
  );
}

export default function PlacardLayer({
  data,
  slots,
  sceneRevealed,
}: {
  data: StacksData;
  slots: StacksSlots;
  sceneRevealed: boolean;
}) {
  const settledActiveUnit = useStacks((s) => s.activeUnit);
  const swipeToAdjacentUnit = useSheetNavigation();
  // All resident panels share the same gesture, including momentum after
  // navigation moves the next panel under the pointer.
  const horizontalWheel = useMemo(
    () => wheelStepGesture(swipeToAdjacentUnit),
    [swipeToAdjacentUnit],
  );
  const unitMapPreview = useStacks((s) => s.unitMapPreview);
  const activeUnit = unitMapPreview ?? settledActiveUnit;
  const golfFocused = useStacks((s) => s.golfFocused);
  const preparedUnits = usePreparedUnitSet(activeUnit, sceneRevealed);
  const modalOpen = useStacks((s) => s.modalOpen);
  const bookModalReturning = useStacks((s) => s.bookModalReturning);
  const mobileDismissed = useStacks((s) => s.sheetDismissed);
  // Both renders are empty until mounted (the sheets wait for a measured
  // viewport), so reading the attribute in the initializer can't mismatch.
  const [nativeCard] = useState(hasNativeCard);
  const reduceMotion = useStacksReducedMotion();
  const performanceSettings = useScenePerformanceSettings();
  const coarseTouchCapability = useTapFirstCapability();
  const glassMode = effectivePlacardGlassMode(
    performanceSettings.placardGlassMode,
    coarseTouchCapability,
  );
  const [detailsHidden, setDetailsHidden] = useState(false);
  const desktopDockRef = useRef<HTMLDivElement>(null);
  const skipInitialFocusPersist = useRef(true);
  useEffect(() => {
    setDetailsHidden(readFocusMode(window.sessionStorage));
  }, []);
  useEffect(() => {
    // Do not overwrite a stored hidden state with the server-safe initial
    // `false` before the hydration read above has had a chance to apply it.
    if (skipInitialFocusPersist.current) {
      skipInitialFocusPersist.current = false;
      return;
    }
    writeFocusMode(window.sessionStorage, detailsHidden);
  }, [detailsHidden]);
  // `\` is the same switch as the arrow at the column's edge (chromeKeys.ts).
  // On the narrow layout, where there is no column, it dismisses and
  // restores the sheet instead, which is what that layout calls hiding the
  // details.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const intent = chromeKeyIntent(
        chromeKeyEventFrom(event, isEditableShortcutTarget(event.target)),
        chromeHidden(),
      );
      if (intent !== "details") return;
      event.preventDefault();
      if (window.matchMedia(STACKS_DESKTOP_QUERY).matches) {
        setDetailsHidden((hidden) => !hidden);
        return;
      }
      setStacksSheetDismissed(!useStacks.getState().sheetDismissed);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  useDesktopDetailsBoundary(desktopDockRef, detailsHidden || golfFocused);
  // An app that sets a tab bar's inset without drawing the card keeps the
  // sheet under the room (`beside` in MobileUnitPanel).
  const sheetInApp = !!useSheetMetrics()?.inset && !nativeCard;
  // A card beside the room gives its width back while it is away.
  const cardAway = mobileDismissed || golfFocused || sheetInApp;
  useLayoutEffect(() => {
    const root = document.documentElement;
    root.toggleAttribute(CARD_AWAY_ATTRIBUTE, cardAway);
    return () => root.removeAttribute(CARD_AWAY_ATTRIBUTE);
  }, [cardAway]);
  // Resident cards own content, measurement and scroll position. Their
  // three-position sheet pose remains one global preference, so dismissing
  // Book Notes and travelling to Weightlifting yields a Weightlifting chip,
  // never a new sheet plus the stale Book Notes chip. Zustand owns this detent
  // so free roam can control the same physical sheet.
  // The document library is immutable while the visitor travels. Keeping the
  // exact React elements stable lets the memoized desktop and mobile shells
  // update ownership without reconciling every card, chart and image again.
  const bodies = usePlacardBodies(data.bookPlacard, slots);

  return (
    <div
      className="stacks-placard-layer font-serif text-foreground"
      data-stacks-glass-mode={glassMode}
      data-stacks-glass-preference={performanceSettings.placardGlassMode}
      data-stacks-glass-status={glassMode}
    >
      <p className="sr-only" aria-live="polite" aria-atomic="true">
        {golfFocused ? "Golf" : UNITS[activeUnit]?.label} section
      </p>
      <style>{PLACARD_LAYER_CSS}</style>
      {/* Desktop: resident right dock, crossfaded by activeUnit. Wider now
          that no container has to look comfortable at that width — the
          scene keeps the left, the reading column takes the right.
          `--pw` and the width it drives are one expression on purpose; the
          type below is derived from the same value, so the column and its
          contents cannot scale apart. */}
      <div
        ref={desktopDockRef}
        id="stacks-desktop-details"
        data-stacks-desktop-dock
        data-hidden={detailsHidden ? "true" : "false"}
        data-retracted={detailsHidden || golfFocused || undefined}
        aria-hidden={detailsHidden || modalOpen || golfFocused}
        inert={detailsHidden || modalOpen || golfFocused}
        className="absolute bottom-0 top-0 z-20 hidden min-[1200px]:block"
        style={
          {
            pointerEvents: "none",
            "--pw": "clamp(27rem, 22.5vw + 13rem, 40rem)",
            width: "var(--pw)",
            // The gutter is a clamp for the same reason the width is: it
            // was right-5 stepping to lg:right-8, so the whole column
            // jumped 12px sideways at 1024 while you were resizing.
            "--stacks-details-gutter": "clamp(1.25rem, 0.6rem + 1.1vw, 2rem)",
            right: "var(--stacks-details-gutter)",
          } as React.CSSProperties
        }
      >
        <DesktopPanel
          activeUnit={activeUnit}
          interactive={!detailsHidden && !modalOpen && !golfFocused}
          returning={bookModalReturning}
          bodies={bodies}
          preparedUnits={preparedUnits}
        />
      </div>
      {/* Keep the glass tooltip outside the arrow's animated transform.
          Backdrop filters sample only within their nearest compositing root;
          nesting it under the scaling button left the text behind it sharp. */}
      <div
        data-stacks-details-toggle-shell=""
        data-retracted={golfFocused || undefined}
        inert={golfFocused}
        className="group absolute right-1.5 z-30 hidden size-11 min-[1200px]:block"
        style={{ top: "calc(50% - 1.375rem)" }}
      >
        {!coarseTouchCapability && (
          <span
            id="stacks-details-tooltip"
            role="tooltip"
            className={`${tooltipSurfaceClassName} pointer-events-none absolute right-full top-1/2 -mr-1.5 -translate-y-1/2 overflow-hidden font-normal opacity-0 backdrop-blur-xl backdrop-saturate-150 transition-[opacity,transform] duration-200 group-focus-within:opacity-100 group-hover:opacity-100 motion-reduce:transition-none`}
          >
            <span className="grid whitespace-nowrap">
              {/* Reserve the longer label's natural width during the swap. */}
              <span
                aria-hidden="true"
                className="invisible col-start-1 row-start-1 flex items-center gap-1.5"
              >
                <span>Show details</span>
                <Keycap>{"\\"}</Keycap>
              </span>
              <AnimatePresence initial={false}>
                <motion.span
                  key={detailsHidden ? "show" : "hide"}
                  className="col-start-1 row-start-1 flex items-center gap-1.5"
                  initial={{ opacity: 0, y: detailsHidden ? 5 : -5 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: detailsHidden ? -5 : 5 }}
                  transition={{
                    duration: reduceMotion ? 0 : 0.18,
                    ease: [0.16, 1, 0.3, 1],
                  }}
                >
                  <span>{detailsHidden ? "Show details" : "Hide details"}</span>
                  <Keycap aria-hidden="true">{"\\"}</Keycap>
                </motion.span>
              </AnimatePresence>
            </span>
          </span>
        )}
        <button
          type="button"
          data-stacks-details-toggle=""
          aria-label={detailsHidden ? "Show details" : "Hide details"}
          aria-describedby={
            coarseTouchCapability ? undefined : "stacks-details-tooltip"
          }
          aria-controls="stacks-desktop-details"
          aria-expanded={!detailsHidden}
          onClick={() => setDetailsHidden((hidden) => !hidden)}
          className="flex size-11 items-center justify-center text-white/65 transition-[color,transform] duration-300 hover:scale-[1.08] hover:text-white focus-visible:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60 motion-reduce:transition-none"
        >
          <motion.span
            aria-hidden="true"
            className="drop-shadow-[0_1px_3px_rgba(0,0,0,0.62)]"
            animate={{
              rotate: detailsHidden ? 180 : 0,
              x: detailsHidden ? -1 : 1,
            }}
            transition={
              reduceMotion
                ? { duration: 0 }
                : { type: "spring", stiffness: 310, damping: 22, mass: 0.7 }
            }
          >
            <CaretRightIcon aria-hidden="true" size={22} weight="bold" />
          </motion.span>
        </button>
      </div>
      {/* Mobile mirrors desktop's resident-panel ownership: every section
          keeps its own measured sheet, and complete cards crossfade/translate
          rather than swapping content inside one size-changing shell. */}
      {nativeCard ? (
        <NativeCardBridge
          activeUnit={activeUnit}
          golfFocused={golfFocused}
          swipeToAdjacentUnit={swipeToAdjacentUnit}
        />
      ) : (
        UNITS.map((unit, index) => (
          <MobileUnitPanel
            key={unit.slug}
            body={
              index === activeUnit || preparedUnits.has(index)
                ? bodies[unit.slug]
                : null
            }
            unitIndex={index}
            active={!golfFocused && index === activeUnit}
            side={index < activeUnit ? -1 : index > activeUnit ? 1 : 0}
            dismissed={mobileDismissed}
            setDismissed={setStacksSheetDismissed}
            swipeToAdjacentUnit={swipeToAdjacentUnit}
            horizontalWheel={horizontalWheel}
          />
        ))
      )}
    </div>
  );
}
