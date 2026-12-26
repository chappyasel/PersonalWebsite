import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import {
  IMPACT_MIN_SPEED,
  PREFETCHED_FILES,
  ROOM_SOUND_NAMES,
  impactGain,
  impactSound,
  massRate,
  propVoice,
  roomSound,
  roomSoundFiles,
  soundMaterial,
  soundsEndedBy,
  takeSound,
} from "./roomSounds";

const publicDirectory = path.resolve(process.cwd(), "public");
const effects = path.join(publicDirectory, "audio/stacks/fx");
const size = (file: string) =>
  fs.statSync(path.join(publicDirectory, file)).size;

describe("room sound files", () => {
  it("ships exactly the files the catalogue names, as Ogg", () => {
    const named = ROOM_SOUND_NAMES.flatMap(roomSoundFiles).sort();
    const shipped = fs
      .readdirSync(effects)
      .filter((file) => !file.startsWith("."))
      .map((file) => `/audio/stacks/fx/${file}`)
      .sort();
    expect(shipped).toEqual(named);
    for (const file of named)
      expect(
        fs.readFileSync(path.join(publicDirectory, file)).subarray(0, 4),
      ).toEqual(Buffer.from("OggS"));
  });

  it("credits every file to a public-domain recording", () => {
    const { recordings } = JSON.parse(
      fs.readFileSync(
        path.join(publicDirectory, "audio/stacks/effects-credits.json"),
        "utf8",
      ),
    ) as { recordings: { files: string[]; license: string }[] };
    expect(recordings.flatMap(({ files }) => files).sort()).toEqual(
      ROOM_SOUND_NAMES.flatMap(roomSoundFiles).sort(),
    );
    for (const { license } of recordings) expect(license).toBe("CC0 1.0");
  });

  it("keeps the quiet download after the first gesture under 600 KB", () => {
    const bytes = (files: string[]) =>
      files.reduce((sum, file) => sum + size(file), 0);
    expect(bytes(PREFETCHED_FILES)).toBeLessThan(600_000);
    expect(bytes(ROOM_SOUND_NAMES.flatMap(roomSoundFiles))).toBeLessThan(
      1_100_000,
    );
  });

  it("fetches one take of everything before any second take", () => {
    const firstAlternate = PREFETCHED_FILES.findIndex((file) =>
      file.endsWith("-b.ogg"),
    );
    expect(
      PREFETCHED_FILES.slice(firstAlternate).every((file) =>
        file.endsWith("-b.ogg"),
      ),
    ).toBe(true);
  });

  it("keeps constant sounds under one-off ones", () => {
    const takes = ROOM_SOUND_NAMES.filter((name) => name.startsWith("take-"));
    for (const name of takes)
      expect(roomSound(name).level).toBeLessThanOrEqual(0.32);
  });
});

describe("which sound a prop makes", () => {
  it.each([
    ["grab:reading:abc", "book"],
    ["book:xyz", "book"],
    ["link:row:5:75:0", "book"],
    ["link:riser:1:abc", "book"],
    ["link:photo:a", "glass"],
    ["grab:barbell", "iron"],
    ["grab:dumbbell:training:left", "iron"],
    ["grab:pills:bottle:fish-oil", "pills"],
    ["grab:can:celsius", "can"],
    ["grab:mug", "ceramic"],
    ["grab:plant:musings", "plant"],
    ["action:projects:mac", "plastic"],
    ["action:projects:homework", "glass"],
    ["golf-ball:about-1", "golf-ball"],
    ["grab:sticker-camera:a", "plastic"],
    ["something:new", "wood"],
  ])("%s is %s", (id, material) => {
    expect(soundMaterial(id)).toBe(material);
  });

  it("resolves every material to a sound that exists", () => {
    const names = new Set<string>(ROOM_SOUND_NAMES);
    const ids = [
      "book:a",
      "grab:paper:1",
      "frame:a",
      "grab:barbell",
      "grab:trophy",
      "grab:mug",
      "grab:protein",
      "grab:pills:bottle:a",
      "grab:bag:a",
      "grab:can:a",
      "grab:plant:a",
      "link:projects:dice:a",
      "grab:headphones",
      "grab:basketball",
      "grab:ball:tennis",
      "golf-ball:a",
      "golf-club:a",
      "grab:coordination-research:about",
      "unknown",
    ];
    for (const id of ids) {
      const take = takeSound(id);
      if (take) expect(names).toContain(take);
      expect(names).toContain(impactSound(id, false));
    }
  });

  it("lets the meadow swallow the material", () => {
    expect(impactSound("grab:mug", true)).toBe("drop-grass");
    expect(impactSound("grab:barbell", true)).toBe("drop-grass");
  });

  it("picks up a die or a golf ball in silence", () => {
    expect(takeSound("link:projects:dice:a")).toBeNull();
    expect(takeSound("golf-ball:a")).toBeNull();
    expect(takeSound("golf-club:a")).toBe("take-metal");
  });

  it("gives the talking props their own voice and the rest none", () => {
    expect(propVoice("grab:harmonica:talks")).toBe("harmonica");
    expect(propVoice("egg:clock:floor")).toBe("clock-chime");
    expect(propVoice("egg:clock:alarm")).toBe("alarm-clock");
    expect(propVoice("grab:mug")).toBeNull();
  });
});

describe("sounds that end each other", () => {
  it.each([
    ["lamp-off", ["lamp-on"]],
    ["book-close", ["book-open"]],
    ["album-close", ["album-open", "page-turn", "stamp-place"]],
    ["page-turn", []],
    ["chair-sit", []],
  ] as const)("%s", (name, ended) => {
    expect(soundsEndedBy(name).sort()).toEqual([...ended].sort());
  });
});

describe("landing loudness", () => {
  it("is silent while a prop settles and grows with speed", () => {
    expect(impactGain(0)).toBe(0);
    expect(impactGain(IMPACT_MIN_SPEED - 0.01)).toBe(0);
    expect(impactGain(Number.NaN)).toBe(0);
    expect(impactGain(1)).toBeGreaterThan(impactGain(0.5));
    expect(impactGain(50)).toBe(1);
  });

  it("pitches heavy props down and light ones up, within a tone or so", () => {
    expect(massRate(60)).toBe(0.86);
    expect(massRate(1)).toBe(1);
    expect(massRate(0.05)).toBeGreaterThan(1.1);
    expect(massRate(0)).toBeLessThanOrEqual(1.16);
  });
});
