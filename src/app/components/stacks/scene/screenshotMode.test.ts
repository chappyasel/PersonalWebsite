import {
  GOLF_STOP_POSITION,
  GOLF_UNIT_INDEX,
  UNITS,
  UNIT_COUNT,
} from "../data";
import { afterEach, describe, expect, it } from "vitest";

import {
  SCREENSHOT_DOLLY_MAX,
  SCREENSHOT_DOLLY_MIN,
  SCREENSHOT_FOV_DEFAULT,
  SCREENSHOT_FOV_MAX,
  SCREENSHOT_GOLF_STOP,
  SCREENSHOT_GOLF_UNITS,
  SCREENSHOT_GRASS_LIFT_MAX,
  SCREENSHOT_GRASS_MAX,
  SCREENSHOT_MODE_DEFAULT,
  SCREENSHOT_STOPS,
  SCREENSHOT_TILT_DEFAULT,
  SCREENSHOT_TILT_MAX,
  SCREENSHOT_TILT_MIN,
  SCREENSHOT_UNIT,
  SCREENSHOT_UNIT_COUNT,
  clampScreenshotDolly,
  clampScreenshotTilt,
  screenshotDollyKeyDelta,
  screenshotFovFromValue,
  screenshotModeController,
  screenshotModeFromSearch,
  screenshotModeUrl,
  screenshotShowsGolf,
  screenshotSoloUnits,
  screenshotStopFromValue,
  screenshotTiltRadians,
  searchPinsQuality,
} from "./screenshotMode";

const key = {
  key: "[",
  shiftKey: false,
  metaKey: false,
  ctrlKey: false,
  altKey: false,
  defaultPrevented: false,
  editableTarget: false,
} as const;

describe("screenshot mode", () => {
  afterEach(() => screenshotModeController.reset());

  it("is off without the parameter and off for an explicit zero", () => {
    expect(screenshotModeFromSearch("")).toEqual(SCREENSHOT_MODE_DEFAULT);
    expect(screenshotModeFromSearch("?screenshot=0").enabled).toBe(false);
    expect(screenshotModeFromSearch("?screenshot=false").enabled).toBe(false);
    expect(screenshotModeFromSearch("?screenshot-dolly=3").enabled).toBe(false);
  });

  it("reads the camera setup with the switch and clamps its ranges", () => {
    expect(screenshotModeFromSearch("?screenshot=1")).toEqual({
      ...SCREENSHOT_MODE_DEFAULT,
      enabled: true,
    });
    expect(
      screenshotModeFromSearch(
        "?screenshot=1&screenshot-dolly=2.5&screenshot-fov=28&screenshot-tilt=3.25",
      ),
    ).toEqual({
      ...SCREENSHOT_MODE_DEFAULT,
      enabled: true,
      dolly: 2.5,
      fov: 28,
      tilt: 3.25,
    });
    expect(
      screenshotModeFromSearch("?screenshot=1&screenshot-dolly=40").dolly,
    ).toBe(SCREENSHOT_DOLLY_MAX);
    // A negative dolly steps in closer than the stop, down to the floor.
    expect(
      screenshotModeFromSearch("?screenshot=1&screenshot-dolly=-2").dolly,
    ).toBe(-2);
    expect(
      screenshotModeFromSearch("?screenshot=1&screenshot-dolly=-9").dolly,
    ).toBe(SCREENSHOT_DOLLY_MIN);
    expect(
      screenshotModeFromSearch("?screenshot=1&screenshot-tilt=20").tilt,
    ).toBe(SCREENSHOT_TILT_MAX);
    expect(
      screenshotModeFromSearch("?screenshot=1&screenshot-tilt=-20").tilt,
    ).toBe(SCREENSHOT_TILT_MIN);
    // A lens the URL cannot read is the default lens, not the room's: only
    // the word asks for the composition's own.
    expect(
      screenshotModeFromSearch("?screenshot=1&screenshot-fov=90").fov,
    ).toBe(SCREENSHOT_FOV_DEFAULT);
    expect(
      screenshotModeFromSearch("?screenshot=1&screenshot-fov=wide").fov,
    ).toBe(SCREENSHOT_FOV_DEFAULT);
    expect(
      screenshotModeFromSearch("?screenshot=1&screenshot-fov=composition").fov,
    ).toBeNull();
  });

  it("opens on the owner's header setup, with every default inside its range", () => {
    expect(SCREENSHOT_MODE_DEFAULT).toMatchObject({
      fov: 45,
      grassLift: 0.06,
      grassVariation: 0.6,
      tilt: 2,
    });
    expect(SCREENSHOT_MODE_DEFAULT.dolly).toBeGreaterThan(SCREENSHOT_DOLLY_MIN);
    expect(SCREENSHOT_MODE_DEFAULT.dolly).toBeLessThan(SCREENSHOT_DOLLY_MAX);
    expect(SCREENSHOT_MODE_DEFAULT.fov).toBeLessThan(SCREENSHOT_FOV_MAX);
    expect(SCREENSHOT_MODE_DEFAULT.tilt).toBeGreaterThan(SCREENSHOT_TILT_MIN);
    expect(SCREENSHOT_MODE_DEFAULT.tilt).toBeLessThan(SCREENSHOT_TILT_MAX);
    expect(SCREENSHOT_MODE_DEFAULT.grassLift).toBeLessThan(
      SCREENSHOT_GRASS_LIFT_MAX,
    );
    expect(SCREENSHOT_MODE_DEFAULT.grassVariation).toBeLessThan(
      SCREENSHOT_GRASS_MAX,
    );
  });

  it("reads the lawn values with the switch and clamps them", () => {
    const lawn = screenshotModeFromSearch(
      "?screenshot=1&screenshot-grass-lift=0.3&screenshot-grass-variation=9&screenshot-grass-patches=0",
    );
    expect(lawn.grassPatches).toBe(0);
    expect(screenshotModeFromSearch("?screenshot=1").grassPatches).toBe(1);
    expect(lawn.grassLift).toBe(0.3);
    expect(lawn.grassVariation).toBe(SCREENSHOT_GRASS_MAX);
    expect(
      screenshotModeFromSearch("?screenshot=1&screenshot-grass-lift=tall")
        .grassLift,
    ).toBe(SCREENSHOT_MODE_DEFAULT.grassLift);
    screenshotModeController.seed(screenshotModeFromSearch("?screenshot=1"));
    screenshotModeController.setGrassLift(-1);
    expect(screenshotModeController.getSnapshot().grassLift).toBe(0);
    screenshotModeController.setGrassVariation(0.25);
    expect(screenshotModeController.getSnapshot().grassVariation).toBe(0.25);
    screenshotModeController.setGrassPatches(0.5);
    expect(screenshotModeController.getSnapshot().grassPatches).toBe(0.5);
  });

  it("keeps the portrait only when asked, and says so in the URL", () => {
    expect(screenshotModeFromSearch("?screenshot=1").portrait).toBe(false);
    expect(
      screenshotModeFromSearch("?screenshot=1&screenshot-portrait=1").portrait,
    ).toBe(true);
    expect(
      screenshotModeFromSearch("?screenshot=1&screenshot-portrait=0").portrait,
    ).toBe(false);
    // Without the switch the flag means nothing: the room shows the portrait
    // anyway.
    expect(screenshotModeFromSearch("?screenshot-portrait=1")).toEqual(
      SCREENSHOT_MODE_DEFAULT,
    );
    const url = screenshotModeUrl("https://chappyasel.com/", {
      ...SCREENSHOT_MODE_DEFAULT,
      enabled: true,
      portrait: true,
    });
    expect(new URL(url).searchParams.get("screenshot-portrait")).toBe("1");
    expect(
      screenshotModeUrl("https://chappyasel.com/", {
        ...SCREENSHOT_MODE_DEFAULT,
        enabled: true,
      }),
    ).not.toContain("portrait");
    screenshotModeController.seed(screenshotModeFromSearch("?screenshot=1"));
    screenshotModeController.setPortrait(true);
    expect(screenshotModeController.getSnapshot().portrait).toBe(true);
  });

  it("treats an unreadable dolly as the default rather than NaN", () => {
    expect(clampScreenshotDolly(Number.NaN)).toBe(0);
    expect(
      screenshotModeFromSearch("?screenshot=1&screenshot-dolly=far").dolly,
    ).toBe(0);
    expect(screenshotFovFromValue("")).toBeNull();
    expect(screenshotFovFromValue(33)).toBe(33);
    expect(clampScreenshotTilt(Number.NaN)).toBe(SCREENSHOT_TILT_DEFAULT);
    expect(screenshotTiltRadians(2)).toBeCloseTo(Math.PI / 90);
  });

  it("lets an explicit quality parameter win over the Cinematic+ default", () => {
    expect(searchPinsQuality("?screenshot=1")).toBe(false);
    expect(searchPinsQuality("?screenshot=1&quality=cinematic")).toBe(true);
    expect(searchPinsQuality("?quality=auto")).toBe(true);
  });

  it("writes a URL that reproduces the setup and strips it when off", () => {
    const on = screenshotModeUrl("https://chappyasel.com/?debug=1", {
      ...SCREENSHOT_MODE_DEFAULT,
      enabled: true,
      dolly: 2.5,
      fov: 28,
      tilt: 3.25,
    });
    expect(new URL(on).searchParams.get("debug")).toBe("1");
    expect(new URL(on).searchParams.get("screenshot")).toBe("1");
    expect(new URL(on).searchParams.get("screenshot-dolly")).toBe("2.5");
    expect(new URL(on).searchParams.get("screenshot-fov")).toBe("28");
    expect(new URL(on).searchParams.get("screenshot-tilt")).toBe("3.25");
    const defaults = screenshotModeUrl("https://chappyasel.com/", {
      ...SCREENSHOT_MODE_DEFAULT,
      enabled: true,
    });
    expect(defaults).toBe("https://chappyasel.com/?screenshot=1");
    const lawn = screenshotModeUrl("https://chappyasel.com/", {
      ...SCREENSHOT_MODE_DEFAULT,
      enabled: true,
      grassLift: 0.3,
      grassVariation: 0.2,
      grassPatches: 0,
    });
    expect(new URL(lawn).searchParams.get("screenshot-grass-patches")).toBe(
      "0",
    );
    expect(new URL(lawn).searchParams.get("screenshot-grass-lift")).toBe("0.3");
    expect(new URL(lawn).searchParams.get("screenshot-grass-variation")).toBe(
      "0.2",
    );
    const roomLens = screenshotModeUrl("https://chappyasel.com/", {
      ...SCREENSHOT_MODE_DEFAULT,
      enabled: true,
      fov: null,
    });
    expect(new URL(roomLens).searchParams.get("screenshot-fov")).toBe(
      "composition",
    );
    const off = screenshotModeUrl(on, SCREENSHOT_MODE_DEFAULT);
    expect(off).toBe("https://chappyasel.com/?debug=1");
  });

  it("steps the dolly with the bracket keys, four steps under Shift, and nothing else", () => {
    expect(screenshotDollyKeyDelta(key)).toBe(0.25);
    expect(screenshotDollyKeyDelta({ ...key, key: "]" })).toBe(-0.25);
    expect(screenshotDollyKeyDelta({ ...key, key: "{", shiftKey: true })).toBe(
      1,
    );
    expect(screenshotDollyKeyDelta({ ...key, key: "}", shiftKey: true })).toBe(
      -1,
    );
    expect(screenshotDollyKeyDelta({ ...key, key: "h" })).toBeNull();
    expect(screenshotDollyKeyDelta({ ...key, metaKey: true })).toBeNull();
    expect(
      screenshotDollyKeyDelta({ ...key, editableTarget: true }),
    ).toBeNull();
    expect(
      screenshotDollyKeyDelta({ ...key, defaultPrevented: true }),
    ).toBeNull();
  });

  it("keeps the live store inside the same bounds as the URL", () => {
    screenshotModeController.seed(screenshotModeFromSearch("?screenshot=1"));
    screenshotModeController.nudgeDolly(100);
    expect(screenshotModeController.getSnapshot().dolly).toBe(
      SCREENSHOT_DOLLY_MAX,
    );
    screenshotModeController.nudgeDolly(-100);
    expect(screenshotModeController.getSnapshot().dolly).toBe(
      SCREENSHOT_DOLLY_MIN,
    );
    screenshotModeController.setFov(90);
    expect(screenshotModeController.getSnapshot().fov).toBeNull();
    screenshotModeController.setFov(60);
    expect(screenshotModeController.getSnapshot().fov).toBe(60);
    screenshotModeController.setFov(30);
    expect(screenshotModeController.getSnapshot().fov).toBe(30);
    screenshotModeController.setTilt(100);
    expect(screenshotModeController.getSnapshot().tilt).toBe(
      SCREENSHOT_TILT_MAX,
    );
    screenshotModeController.setTilt(-2.5);
    expect(screenshotModeController.getSnapshot().tilt).toBe(-2.5);
    screenshotModeController.reset();
    expect(screenshotModeController.getSnapshot()).toEqual(
      SCREENSHOT_MODE_DEFAULT,
    );
  });
});

describe("screenshot mode stops", () => {
  afterEach(() => screenshotModeController.reset());

  // screenshotMode.ts cannot import data.ts (Phosphor icons, React context),
  // so it keeps its own copy of the stops. These pin the copy to the scene.
  it("mirrors the scene's units and golf stop", () => {
    expect(SCREENSHOT_UNIT_COUNT).toBe(UNIT_COUNT);
    expect(SCREENSHOT_GOLF_STOP).toBe(GOLF_STOP_POSITION);
    expect(SCREENSHOT_GOLF_UNITS).toContain(GOLF_UNIT_INDEX);
    expect(
      SCREENSHOT_STOPS.filter(({ stop }) => !screenshotShowsGolf(stop)),
    ).toEqual(UNITS.map(({ label }, stop) => ({ stop, label })));
  });

  it("stands on About unless the URL names another shelf or golf", () => {
    expect(screenshotModeFromSearch("?screenshot=1").stop).toBe(
      SCREENSHOT_UNIT,
    );
    expect(
      screenshotModeFromSearch("?screenshot=1&screenshot-unit=4").stop,
    ).toBe(4);
    expect(
      screenshotModeFromSearch("?screenshot=1&screenshot-unit=golf").stop,
    ).toBe(SCREENSHOT_GOLF_STOP);
    for (const value of ["7", "-1", "2.5", "projects", ""]) {
      expect(screenshotStopFromValue(value)).toBe(SCREENSHOT_UNIT);
    }
    // Without the switch the parameter means nothing.
    expect(screenshotModeFromSearch("?screenshot-unit=4")).toEqual(
      SCREENSHOT_MODE_DEFAULT,
    );
  });

  it("keeps one shelf warm, or both shelves beside the golf green", () => {
    expect(screenshotSoloUnits(0)).toEqual([0]);
    expect(screenshotSoloUnits(6)).toEqual([6]);
    expect(screenshotSoloUnits(SCREENSHOT_GOLF_STOP)).toEqual([1, 2]);
  });

  it("writes the stop into the setup URL only when it is not About", () => {
    const on = { ...SCREENSHOT_MODE_DEFAULT, enabled: true };
    expect(screenshotModeUrl("https://chappyasel.com/", on)).toBe(
      "https://chappyasel.com/?screenshot=1",
    );
    expect(
      new URL(
        screenshotModeUrl("https://chappyasel.com/", { ...on, stop: 5 }),
      ).searchParams.get("screenshot-unit"),
    ).toBe("5");
    const golf = screenshotModeUrl("https://chappyasel.com/", {
      ...on,
      stop: SCREENSHOT_GOLF_STOP,
    });
    expect(new URL(golf).searchParams.get("screenshot-unit")).toBe("golf");
    expect(screenshotModeFromSearch(new URL(golf).search).stop).toBe(
      SCREENSHOT_GOLF_STOP,
    );
  });

  it("moves the live stop through the same rules as the URL", () => {
    screenshotModeController.seed(screenshotModeFromSearch("?screenshot=1"));
    screenshotModeController.setStop(4);
    expect(screenshotModeController.getSnapshot().stop).toBe(4);
    screenshotModeController.setStop(SCREENSHOT_GOLF_STOP);
    expect(screenshotModeController.getSnapshot().stop).toBe(
      SCREENSHOT_GOLF_STOP,
    );
    screenshotModeController.setStop(99);
    expect(screenshotModeController.getSnapshot().stop).toBe(SCREENSHOT_UNIT);
  });
});
