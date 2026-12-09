import { useStacks } from "../store";
import { createContext, useContext, useSyncExternalStore } from "react";

/** The resolved production plan plus any live Meadow override. Components
 * outside the provider fall back to the raw setting for isolated tests. */
export const SceneMeadowVisibilityContext = createContext<boolean | null>(null);

export type PlacardGlassMode = "auto" | "native" | "paper";
export type PracticalGlowMode = "aperture" | "halo" | "sprite";

export type ScenePerformanceSettings = Readonly<{
  /** Mount the shared effect composer. The reload-time `nopostfx` switch may
   * seed this off, but Scene Diagnostics remains the live control. */
  postprocessing: boolean;
  /** Keep the approved side-focus and color treatments in the composer. */
  sideTiltShift: boolean;
  colorGrade: boolean;
  /** Mount the complete meadow scene. */
  meadow: boolean;
  /** Allow authored full-resolution photo details to load after previews. */
  highResolutionPhotos: boolean;
  /** Skip the expensive half of Grabbable's frame work only after a distant
   * prop is provably back at its authored, non-hovered resting pose. */
  suspendSettledPropWork: boolean;
  /** Keep best-effort decoding/compilation from competing with a traverse. */
  pausePrewarmDuringTravel: boolean;
  /** Mount every role-sized unit visual before interaction so its textures,
   * materials, and geometry can be initialized behind the boot screen. */
  prewarmAllUnitVisuals: boolean;
  /** Add zero-intensity lights only as needed to keep the nearby-light shader
   * at one bounded point/spot count while the active shelf changes. */
  stableNeighborhoodLightShape: boolean;
  /** Expose real lights only for the active unit and its immediate neighbours.
   * Emissive fixture geometry and analytic meadow pools remain unchanged. */
  activeNeighborhoodLights: boolean;
  /** Give the far tuft LOD a compile-time-cheaper motion shader. */
  simplifiedFarMeadow: boolean;
  /** Preview what survival draws: the lowest meadow rung with butterflies,
   * petals and wildlife off. Learned quality never sees it. */
  survivalLawn: boolean;
  /** Native glass is the shipped default on every input type. Auto retains
   * the coarse-touch paper fallback only for performance comparisons. */
  placardGlassMode: PlacardGlassMode;
  /** Keep every unit resident while hiding and suspending work outside the
   * camera's active neighborhood. */
  virtualizeUnitWork: boolean;
  /** Halo feathers the real aperture in its own plane. Aperture removes that
   * shoulder; sprite keeps the former camera-facing billboard for A/Bs. */
  practicalGlowMode: PracticalGlowMode;
  /** Let each durable quality rung lower the desktop physical-pixel budget,
   * rather than allowing the shared ceiling to flatten the whole ladder. */
  effectiveDprLadder: boolean;
  /** Recover restrained local contrast after the DPR ladder lowers the
   * framebuffer resolution. Native-resolution frames remain untouched. */
  adaptiveSharpen: boolean;
  /** Shared landing compiler. Live overrides reset on reload. */
  insectLandingWorker: boolean;
  /** Independently remove the composer's costly spatial passes. */
  skipAmbientOcclusion: boolean;
  skipBloom: boolean;
  skipDepthOfField: boolean;
  /** Let ambient occlusion account for transparent surfaces. N8AO does this
   * by re-rendering every transparent object into two full-resolution
   * targets each frame (contact shades, pools, petals, wings, glass: 70 to
   * 150 draws at rest) and walking the whole scene graph three more times.
   * Off, occlusion is composited from the opaque depth alone, so a shade or
   * a leaf over a corner also carries the corner's darkening. Either value
   * is set explicitly on the pass, which also stops N8AO's own per-frame
   * scene walk that auto-detects transparency. The profile decides (on for
   * Cinematic and Showcase, off below); this setting only overrides it
   * once Scene Diagnostics or `?noaotransparency` has touched it. */
  ambientOcclusionTransparency: boolean;
  /** Let three clear every composer target before its pass draws. Every
   * pass in the chain either overwrites its whole target with a fullscreen
   * triangle or clears explicitly (the room render, SMAA edges, the photo
   * mask), so the automatic clear is redundant work on 39 targets a frame.
   * Off keeps the room pass clearing colour, depth and stencil itself. */
  composerAutoClear: boolean;
  /** Preserve a slow-frame signal observed during travel and apply it once
   * the camera settles, where the durable ladder can react safely. */
  rememberTravelDeclines: boolean;
  /** Split unusually dense meadow culling cells while preserving every
   * authored instance and quality-rung ordering. */
  populationBalancedMeadowTiles: boolean;
  /** Stop per-frame damp calculations for Lift groups already at rest. */
  suspendSettledHoverWork: boolean;
}>;

type KeysWithValue<T, Value> = {
  [Key in keyof T]-?: T[Key] extends Value ? Key : never;
}[keyof T];

export type ScenePerformanceBooleanSetting = KeysWithValue<
  ScenePerformanceSettings,
  boolean
>;

export const DEFAULT_SCENE_PERFORMANCE_SETTINGS: ScenePerformanceSettings =
  Object.freeze({
    postprocessing: true,
    sideTiltShift: true,
    colorGrade: true,
    meadow: true,
    highResolutionPhotos: true,
    suspendSettledPropWork: true,
    pausePrewarmDuringTravel: true,
    prewarmAllUnitVisuals: true,
    stableNeighborhoodLightShape: true,
    activeNeighborhoodLights: true,
    simplifiedFarMeadow: true,
    survivalLawn: false,
    placardGlassMode: "native",
    virtualizeUnitWork: true,
    practicalGlowMode: "halo",
    effectiveDprLadder: true,
    adaptiveSharpen: true,
    insectLandingWorker: true,
    skipAmbientOcclusion: false,
    skipBloom: false,
    skipDepthOfField: false,
    ambientOcclusionTransparency: true,
    composerAutoClear: true,
    rememberTravelDeclines: true,
    populationBalancedMeadowTiles: true,
    suspendSettledHoverWork: true,
  });

export function scenePerformanceSettingsEqual(
  left: ScenePerformanceSettings,
  right: ScenePerformanceSettings,
) {
  return (Object.keys(left) as Array<keyof ScenePerformanceSettings>).every(
    (key) => Object.is(left[key], right[key]),
  );
}

export type ExpensivePostEffect = "ambientOcclusion" | "bloom" | "depthOfField";

export function postEffectEnabled(
  settings: ScenePerformanceSettings,
  effect: ExpensivePostEffect,
) {
  const setting = {
    ambientOcclusion: settings.skipAmbientOcclusion,
    bloom: settings.skipBloom,
    depthOfField: settings.skipDepthOfField,
  }[effect];
  return !setting;
}

export function practicalGlowSpriteEnabled(settings: ScenePerformanceSettings) {
  return settings.practicalGlowMode === "sprite";
}

export function effectivePlacardGlassMode(
  mode: PlacardGlassMode,
  paperFallback: boolean,
): Exclude<PlacardGlassMode, "auto"> {
  if (mode === "paper" || mode === "native") return mode;
  return paperFallback ? "paper" : "native";
}

export function practicalGlowHaloEnabled(settings: ScenePerformanceSettings) {
  return settings.practicalGlowMode === "halo";
}

/** RCAS is useful only while a finishing composer exists and the scene is
 * actually below the panel's native DPR. The amount rises with the missing
 * resolution but stays below full-strength RCAS to protect foliage and book
 * lettering from halos. */
export function adaptiveSharpenAmount(
  settings: ScenePerformanceSettings,
  renderScale: number,
  postprocessing: "full" | "finish" | "off",
) {
  if (!settings.adaptiveSharpen || postprocessing === "off") return 0;
  const finiteScale = Number.isFinite(renderScale) ? renderScale : 1;
  const deficit = 1 - Math.min(1, Math.max(0, finiteScale));
  if (deficit < 0.04) return 0;
  return Math.min(0.65, deficit * 1.55);
}

export function qualityDeclineDisposition(
  settings: ScenePerformanceSettings,
  moving: boolean,
  forced: boolean,
): "apply" | "queue" | "ignore" {
  if (forced) return "ignore";
  if (!moving) return "apply";
  return settings.rememberTravelDeclines ? "queue" : "ignore";
}

export function meadowTilePopulationLimit(
  settings: ScenePerformanceSettings,
): number | undefined {
  return settings.populationBalancedMeadowTiles ? 800 : undefined;
}

export function unitRealLightsEnabled(
  settings: ScenePerformanceSettings,
  unitIndex: number,
  activeUnit: number,
) {
  return (
    !settings.activeNeighborhoodLights || Math.abs(unitIndex - activeUnit) <= 1
  );
}

export function shouldDeferScenePrewarm(
  settings: ScenePerformanceSettings,
  traveling: boolean,
) {
  return settings.pausePrewarmDuringTravel && traveling;
}

export function farMeadowShaderMode(settings: ScenePerformanceSettings) {
  return settings.simplifiedFarMeadow ? "simplified" : "full";
}

export function shouldSuspendSettledPropFrame({
  settings,
  phase,
  unitIndex,
  activeUnit,
  hovered,
  authoredParked,
  physicsParked,
  atAuthoredPose,
  nodSettled,
}: {
  settings: ScenePerformanceSettings;
  phase: string;
  unitIndex: number;
  activeUnit: number;
  hovered: boolean;
  authoredParked: boolean;
  physicsParked: boolean;
  atAuthoredPose: boolean;
  nodSettled: boolean;
}) {
  return (
    settings.suspendSettledPropWork &&
    phase === "rest" &&
    Math.abs(unitIndex - activeUnit) > 1 &&
    !hovered &&
    !authoredParked &&
    physicsParked &&
    atAuthoredPose &&
    nodSettled
  );
}

class ScenePerformanceController {
  private snapshot = DEFAULT_SCENE_PERFORMANCE_SETTINGS;
  private listeners = new Set<() => void>();
  private overrides = new Set<keyof ScenePerformanceSettings>();

  readonly getSnapshot = () => this.snapshot;

  readonly subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  update(patch: Partial<ScenePerformanceSettings>) {
    let overrideChanged = false;
    for (const key of Object.keys(patch) as Array<
      keyof ScenePerformanceSettings
    >) {
      overrideChanged ||= !this.overrides.has(key);
      this.overrides.add(key);
    }
    const next = { ...this.snapshot, ...patch };
    if (
      Object.keys(next).every((key) =>
        Object.is(
          next[key as keyof ScenePerformanceSettings],
          this.snapshot[key as keyof ScenePerformanceSettings],
        ),
      )
    ) {
      if (overrideChanged) {
        this.snapshot = Object.freeze({ ...this.snapshot });
        for (const listener of this.listeners) listener();
      }
      return;
    }
    this.snapshot = next;
    for (const listener of this.listeners) listener();
  }

  updateBoolean(key: ScenePerformanceBooleanSetting, value: boolean) {
    const overrideChanged = !this.overrides.has(key);
    this.overrides.add(key);
    if (this.snapshot[key] === value && !overrideChanged) return;
    this.snapshot = Object.freeze({ ...this.snapshot, [key]: value });
    for (const listener of this.listeners) listener();
  }

  isOverridden(key: keyof ScenePerformanceSettings) {
    return this.overrides.has(key);
  }

  hasOverrides() {
    return this.overrides.size > 0;
  }

  reset() {
    this.overrides.clear();
    if (this.snapshot === DEFAULT_SCENE_PERFORMANCE_SETTINGS) return;
    this.snapshot = DEFAULT_SCENE_PERFORMANCE_SETTINGS;
    for (const listener of this.listeners) listener();
  }
}

export const scenePerformanceController = new ScenePerformanceController();

export function useScenePerformanceSettings() {
  return useSyncExternalStore(
    scenePerformanceController.subscribe,
    scenePerformanceController.getSnapshot,
    scenePerformanceController.getSnapshot,
  );
}

export function useResolvedMeadowVisibility() {
  const resolved = useContext(SceneMeadowVisibilityContext);
  const settings = useScenePerformanceSettings();
  return resolved ?? settings.meadow;
}

export function useUnitRealLights(unitIndex: number) {
  const settings = useScenePerformanceSettings();
  const activeUnit = useStacks((state) => state.activeUnit);
  return unitRealLightsEnabled(settings, unitIndex, activeUnit);
}

let sceneTraveling = false;

export function setSceneTraveling(traveling: boolean) {
  sceneTraveling = traveling;
}

export function isSceneTraveling() {
  return sceneTraveling;
}

export function scenePrewarmDeferred() {
  return shouldDeferScenePrewarm(
    scenePerformanceController.getSnapshot(),
    sceneTraveling,
  );
}
