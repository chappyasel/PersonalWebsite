"use client";

import { devSubdomainUrl } from "../../../../lib/util";
import { emitSoundCue } from "../audio/soundCue";
import { recordFieldNoteEvent } from "../fieldNotes/progress";
import type * as THREE from "three";

import type { DynamicColliderProfile } from "./physicsColliders";

export type MassClass = "light" | "medium" | "heavy" | "massive";

export type MovableSpec = {
  massKg: number;
  massClass: MassClass;
  colliderProfile?: DynamicColliderProfile;
};

export type PortalSpec = {
  kind: "portal";
  /** The title line: where the Portal goes, or what the object is. */
  label: string;
  /** The outcome shown below the destination title, such as "Read article". */
  actionLabel?: string;
  /** Optional lines under the title: what the object stands for (a role, a
   * year). Each entry is its own line in the Portal Label; the title alone
   * still names the destination. */
  detail?: readonly string[];
  href?: string;
  run?: () => void;
  external: boolean;
};

export type ActionSpec = {
  kind: "action";
  /** What the stationary activation does, as a verb phrase ("Read book
   * notes", "Hit golf ball"). With a `title` it is the label's last line;
   * without one it is the whole label. */
  label: string;
  /** Optional title line naming the object the action concerns (a book's
   * title), with `detail` lines (its author) between it and the verb. */
  title?: string;
  detail?: readonly string[];
  run: () => void;
};

export type EggSpec = {
  kind: "egg";
  run: () => void;
  reducedMotion: "skip" | "state-only";
};

/** A scene object whose identity and context matter independently of its
 * activation. Unlike a Portal or Action, its label describes the object rather
 * than promising an outcome. */
export type ArtifactSpec = {
  kind: "artifact";
  label: string;
  run: () => void;
};

export type HoverResponseSpec = {
  kind: "lift" | "tilt" | "shimmer" | "none";
};

export type ProjectedLocalBounds = Readonly<{
  min: readonly [number, number, number];
  max: readonly [number, number, number];
}>;

/** Imperative seam used by the coarse-pointer arbiter. Grabbable remains the
 * owner of authored/solver motion; the DOM layer only decides when it begins. */
export type MovableController = {
  press: (event: PointerEvent) => boolean;
  pickup: (event: PointerEvent) => void;
  move: (event: PointerEvent) => void;
  startDepthGesture: (spanPx: number) => void;
  moveDepthGesture: (spanPx: number) => void;
  endDepthGesture: () => void;
  release: (
    event: PointerEvent,
    velocityMultiplier: number,
    cap: number,
  ) => void;
  cancel: (event?: PointerEvent) => void;
};

export type SceneInteractionSpec = {
  id: string;
  label?: string;
  showLabel?: boolean;
  /** False for registry-only geometry such as shelf planks that own insect
   * perches but must not compete with authored props for Touch Focus. */
  touchable?: boolean;
  /** Skip Touch Focus and run this interaction on the first stationary tap. */
  activateOnFirstTouch?: boolean;
  /** Require a selected preview on desktop too, for immersive local actions. */
  previewBeforeActivation?: boolean;
  root: THREE.Object3D;
  activeUnits: number[];
  touchPriority?: number;
  projectedLocalBounds?: ProjectedLocalBounds;
  /** The visible subtree moves relative to the root (a prop that flies to the
   * camera while its carrier stays on the shelf), so projection must measure
   * it on every call instead of trusting the once-measured local box. */
  liveBounds?: boolean;
  movable?: MovableSpec;
  movableController?: MovableController;
  /** What a press that moves past the tap threshold means on a prop that
   * cannot be carried (the near globe turns under the finger). The coarse
   * touch arbiter hands such a contact here instead of starting World travel
   * or cancelling it; the prop then owns the pointer stream until release. */
  dragIntent?: (event?: PointerEvent) => void;
  activation?: PortalSpec | ActionSpec | EggSpec | ArtifactSpec;
  hover?: HoverResponseSpec;
};

export type PropDestination =
  | "books"
  | "weightlifting"
  | "liarsdice"
  | "manual"
  | "systems"
  | "routine"
  | "blog"
  | "weight-log";

type Destination = Pick<PortalSpec, "label" | "external"> & {
  href: string;
  actionLabel: string;
};

/** One table owns destination titles, action wording, hrefs, and external
 * treatment. The title names the destination; a second line states the action. */
export function destinationFor(to: PropDestination): Destination {
  const prod = process.env.NODE_ENV === "production";
  switch (to) {
    case "books":
      return {
        href: prod ? "https://books.chappyasel.com" : devSubdomainUrl("books"),
        label: "Chappy's Book Notes",
        actionLabel: "Browse book notes",
        external: false,
      };
    case "weightlifting":
      return {
        href: prod
          ? "https://weightlifting.chappyasel.com"
          : devSubdomainUrl("weightlifting"),
        label: "Chappy's Weightlifting",
        actionLabel: "View site",
        external: false,
      };
    case "liarsdice":
      return {
        href: "/liarsdice",
        label: "Liar's Dice",
        actionLabel: "Play game",
        external: false,
      };
    case "manual":
      return {
        href: "/manual",
        label: "Personal Manual",
        actionLabel: "Read manual",
        external: false,
      };
    case "systems":
      return {
        href: "/systems",
        label: "Personal Systems",
        actionLabel: "Read article",
        external: false,
      };
    case "routine":
      return {
        href: "/routine",
        label: "Core Daily Routine",
        actionLabel: "Read routine",
        external: false,
      };
    case "blog":
      return {
        href: "/musings",
        label: "Musings",
        actionLabel: "Browse articles",
        external: false,
      };
    case "weight-log":
      return {
        href: "/weight-log",
        label: "Chappy's Weight Log",
        actionLabel: "View weight log",
        external: false,
      };
  }
}

export function massClassFor(massKg: number): MassClass {
  if (massKg <= 1) return "light";
  if (massKg <= 5) return "medium";
  if (massKg <= 20) return "heavy";
  return "massive";
}

export const MASS_HANDLING = {
  light: {
    followLambda: 22,
    maxRaise: 1.5,
    minDrop: -1.5,
    throwTilt: 1,
  },
  medium: {
    followLambda: 18,
    maxRaise: 1,
    minDrop: -1.5,
    throwTilt: 0.8,
  },
  heavy: {
    followLambda: 13,
    maxRaise: 0.6,
    minDrop: -1.2,
    throwTilt: 0.45,
  },
  massive: {
    followLambda: 9,
    maxRaise: 0.25,
    minDrop: -0.5,
    throwTilt: 0.2,
  },
} as const;

const interactionParts = new Map<string, Map<symbol, SceneInteractionSpec>>();
const registrySubscribers = new Set<() => void>();

function publishRegistryChange() {
  for (const subscriber of registrySubscribers) subscriber();
}

export function subscribeSceneInteractions(subscriber: () => void) {
  registrySubscribers.add(subscriber);
  return () => registrySubscribers.delete(subscriber);
}

function composeInteraction(id: string): SceneInteractionSpec | null {
  const parts = interactionParts.get(id);
  if (!parts?.size) return null;
  const all = [...parts.values()];
  const movablePart = all.find((part) => part.movable);
  const activationPart = all.find((part) => part.activation);
  const hoverPart = all.find((part) => part.hover);
  return {
    id,
    label:
      all.find((part) => part.label)?.label ??
      (activationPart?.activation?.kind === "portal" ||
      activationPart?.activation?.kind === "action" ||
      activationPart?.activation?.kind === "artifact"
        ? activationPart.activation.label
        : id),
    showLabel: all.every((part) => part.showLabel !== false),
    touchable: all.some((part) => part.touchable !== false),
    activateOnFirstTouch: all.some((part) => part.activateOnFirstTouch),
    previewBeforeActivation: all.some((part) => part.previewBeforeActivation),
    // A carrier owns projection and touch hit-testing when a nested trigger
    // contributes activation separately (the alarm clock is the canonical
    // movable + egg case).
    root: movablePart?.root ?? activationPart?.root ?? all[0]!.root,
    activeUnits: [...new Set(all.flatMap((part) => part.activeUnits))],
    touchPriority: Math.max(...all.map((part) => part.touchPriority ?? 0)),
    projectedLocalBounds:
      movablePart?.projectedLocalBounds ??
      activationPart?.projectedLocalBounds ??
      all[0]?.projectedLocalBounds,
    liveBounds: all.some((part) => part.liveBounds),
    movable: movablePart?.movable,
    movableController: movablePart?.movableController,
    dragIntent: all.find((part) => part.dragIntent)?.dragIntent,
    activation: activationPart?.activation,
    hover: hoverPart?.hover,
  };
}

export function registerSceneInteraction(spec: SceneInteractionSpec) {
  const token = Symbol(spec.id);
  const parts =
    interactionParts.get(spec.id) ?? new Map<symbol, SceneInteractionSpec>();
  parts.set(token, spec);
  interactionParts.set(spec.id, parts);
  publishRegistryChange();
  return () => {
    const current = interactionParts.get(spec.id);
    current?.delete(token);
    if (!current?.size) interactionParts.delete(spec.id);
    publishRegistryChange();
  };
}

export function runSceneInteractionActivation(id: string) {
  const interaction = getSceneInteraction(id);
  const activation = interaction?.activation;
  if (!activation || !interaction) return false;
  const motionSkipped =
    activation.kind === "egg" &&
    activation.reducedMotion === "skip" &&
    typeof window !== "undefined" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (activation.kind === "portal") {
    if (!activation.run) return false;
    activation.run();
  } else {
    activation.run();
  }
  emitSoundCue({ type: "activated", id, motionSkipped });
  if (!motionSkipped) {
    recordFieldNoteEvent({
      type: "interaction-activated",
      interactionId: id,
      unitIndex: interaction.activeUnits[0] ?? null,
    });
  }
  return true;
}

export function getSceneInteraction(id: string | null) {
  return id ? composeInteraction(id) : null;
}

/**
 * Every root registered under `id`, not just the one `composeInteraction`
 * elects.
 *
 * One prop is often registered twice — `Grabbable` contributes the movable
 * part and a nested `SpinProp`/`EggTrigger` contributes the activation — and
 * composition has to pick a single carrier for projection and hit-testing, so
 * it prefers the movable one. That is right for pointing at a prop and wrong
 * for measuring it: the elected root can be a handle with no geometry under it,
 * and anything asking "where is the top of this prop" then gets an empty box.
 *
 * Measured on the live page: `egg:globe` reported no visible bounds at all, and
 * `grab:barbell` and `training:kettlebell-handle` reported them intermittently
 * — which is exactly how often a Perch on those props was reachable. Unioning
 * the parts is what makes the question answerable without changing which root
 * owns the interaction.
 */
export function sceneInteractionRoots(id: string) {
  const parts = interactionParts.get(id);
  if (!parts?.size) return [];
  return [...new Set([...parts.values()].map((part) => part.root))];
}

export function sceneInteractionInventory() {
  return [...interactionParts.keys()]
    .map(composeInteraction)
    .filter((spec): spec is SceneInteractionSpec => spec !== null);
}

export function portalDisplayLabel(portal: PortalSpec) {
  const base = portal.label.replace(/\s*↗\s*$/, "");
  return portal.external ? `${base} ↗` : base;
}

/** A label describes the primary stationary activation. Quiet eggs stay
 * undisclosed, but a local action is just as clickable as navigation and must
 * not lose its authored outcome merely because the same prop is movable. */
export function portalLabelActivation(
  spec: SceneInteractionSpec | null,
): PortalSpec | ActionSpec | null {
  if (spec?.showLabel === false) return null;
  return spec?.activation?.kind === "portal" ||
    spec?.activation?.kind === "action"
    ? spec.activation
    : null;
}

export function cursorForInteraction(
  id: string | null,
  dragging: string | null,
): "" | "grab" | "grabbing" | "pointer" {
  if (dragging) return "grabbing";
  if (id?.startsWith("golf-club:") || id?.startsWith("golf-ball:"))
    return "pointer";
  const spec = getSceneInteraction(id);
  if (!spec) return "";
  if (spec.activation) return "pointer";
  if (spec.movable) return "grab";
  return "";
}

export type ProjectedPortal = {
  x: number;
  y: number;
  behind: boolean;
};

export type ProjectedScreenPoint = readonly [number, number];

export type ProjectedSceneInteractionRect = {
  left: number;
  top: number;
  width: number;
  height: number;
  /** The object's front plane projected corner by corner, in the object's
   * own orientation: top-left, top-right, bottom-right, bottom-left. The
   * rect above is this quad's axis-aligned bounds; the quad carries the
   * rotation and perspective the rect flattens away, so a preview can
   * open FROM the pose the print is actually rendered in. */
  quad?: readonly [
    ProjectedScreenPoint,
    ProjectedScreenPoint,
    ProjectedScreenPoint,
    ProjectedScreenPoint,
  ];
};

type PortalProjectionResolver = (id: string) => ProjectedPortal | null;
type InteractionRectProjectionResolver = (
  id: string,
) => ProjectedSceneInteractionRect | null;
let projectionResolver: PortalProjectionResolver | null = null;
let interactionRectProjectionResolver: InteractionRectProjectionResolver | null =
  null;

/** The lazy scene installs its Three-dependent resolver after the renderer is
 * ready. This dependency-free bridge keeps `three` out of the DOM bundle. */
export function setPortalProjectionResolver(
  resolver: PortalProjectionResolver | null,
) {
  projectionResolver = resolver;
}

export function projectPortal(id: string): ProjectedPortal | null {
  return projectionResolver?.(id) ?? null;
}

export function setInteractionRectProjectionResolver(
  resolver: InteractionRectProjectionResolver | null,
) {
  interactionRectProjectionResolver = resolver;
}

export function projectSceneInteractionRect(
  id: string,
): ProjectedSceneInteractionRect | null {
  return interactionRectProjectionResolver?.(id) ?? null;
}

declare global {
  interface Window {
    __sceneInteractions?: () => Array<{
      id: string;
      units: number[];
      movable: boolean;
      activation: "portal" | "action" | "egg" | "artifact" | null;
      label: string | null;
    }>;
  }
}

if (process.env.NODE_ENV !== "production" && typeof window !== "undefined") {
  window.__sceneInteractions = () =>
    sceneInteractionInventory().map((spec) => ({
      id: spec.id,
      units: spec.activeUnits,
      movable: Boolean(spec.movable),
      activation: spec.activation?.kind ?? null,
      label:
        spec.activation?.kind === "portal"
          ? portalDisplayLabel(spec.activation)
          : spec.activation?.kind === "action" ||
              spec.activation?.kind === "artifact"
            ? spec.activation.label
            : null,
    }));
}
