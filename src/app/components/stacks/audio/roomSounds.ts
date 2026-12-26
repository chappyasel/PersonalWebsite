// What the room's props sound like: every effect file with its level, which
// material each prop is made of, and which sound a tap or a landing makes.
// Pure data and pure functions; SceneSoundscape.tsx does the playing.
//
// Every file is a recording of the real thing. Generated effects shipped first
// and the owner heard them as fake (2026-12-26), so a thing that makes no noise
// in life (a zoom, a scroll, nightfall) stays silent, and so does a prop with
// no recording.
//
// The files in public/audio/stacks/fx are loudness-matched, so `level` alone
// is the mix. Anchors: a golf strike plays at 0.9 and the birds sit near
// 0.035. Picking a prop up, heard over and over, stays lowest.
import { SPIN_MAX_HAND_SPEED } from "../scene/spinHandle";

type RoomState = "lamp" | "book" | "album";

type RoomSound = {
  level: number;
  /** Announces a change of this state, so it ends whatever the last change
   * left waiting for its file. */
  state?: RoomState;
  /** Makes sense only until this state changes. */
  within?: RoomState;
  /** How late it may start when its file is still on the way. */
  lateMs?: number;
  /** Recorded takes. The same one never plays twice running. */
  takes?: 2 | 3 | 4;
  cooldownMs?: number;
  /** How much a play may differ from the last. A steady sound is a note or
   * part of a show, so only its level and a hair of its pitch move. A loose
   * one, like anything handled or dropped, also runs shorter or longer. */
  variation?: "steady" | "loose";
  /** Asking again starts it over instead of being ignored. */
  restarts?: true;
  /** Runs for as long as the motion behind it does (createGlobeSpinVoice). */
  loops?: true;
  /** Fetched when first needed rather than soon after the first gesture:
   * long shows, and sounds behind one particular prop. */
  onDemand?: true;
};

/** Props that speak when pressed. Pressed again, they start over. */
const STEADY_VOICE = {
  cooldownMs: 200,
  onDemand: true,
  restarts: true,
  variation: "steady",
} as const;
const LOOSE_VOICE = { ...STEADY_VOICE, variation: "loose" } as const;

export const ROOM_SOUNDS = {
  // Picking up, by material.
  "take-book": { level: 0.24, takes: 3 },
  "take-paper": { level: 0.2, takes: 4 },
  "take-wood": { level: 0.22, takes: 3 },
  "take-iron": { level: 0.32, takes: 2 },
  "take-metal": { level: 0.2, takes: 4 },
  "take-glass": { level: 0.2, takes: 4 },
  "take-ceramic": { level: 0.22, takes: 2 },
  "take-plastic": { level: 0.22 },
  "take-pills": { level: 0.24 },
  "take-bag": { level: 0.2, takes: 4 },
  "take-plant": { level: 0.2, takes: 3 },
  "take-soft": { level: 0.22, takes: 2 },
  "take-can": { level: 0.2, takes: 2 },
  // Landing, by material. These are the loudest a landing gets; impactGain
  // scales them down by speed.
  "drop-book": { level: 0.6, takes: 4 },
  "drop-paper": { level: 0.35, takes: 4 },
  "drop-wood": { level: 0.5, takes: 4 },
  "drop-iron": { level: 0.8, takes: 3 },
  "drop-metal": { level: 0.42 },
  "drop-glass": { level: 0.45, takes: 4 },
  "drop-ceramic": { level: 0.5, takes: 4 },
  "drop-plastic": { level: 0.5 },
  "drop-pills": { level: 0.45 },
  "drop-bag": { level: 0.42, takes: 4 },
  "drop-plant": { level: 0.5, takes: 4 },
  "drop-dice": { level: 0.4, takes: 3 },
  "drop-ball": { level: 0.45, takes: 3 },
  "drop-basketball": { level: 0.6, takes: 4 },
  "drop-soft": { level: 0.45, takes: 3 },
  "drop-can": { level: 0.42, takes: 2 },
  "drop-grass": { level: 0.45, takes: 4 },
  // Props with a voice of their own.
  "lamp-on": { level: 0.36, state: "lamp" },
  "lamp-off": { level: 0.32, state: "lamp" },
  "alarm-clock": { level: 0.3, ...STEADY_VOICE },
  "clock-chime": { level: 0.42, ...STEADY_VOICE },
  "tea-stir": { level: 0.28, ...LOOSE_VOICE },
  shaker: { level: 0.34, takes: 3, ...LOOSE_VOICE },
  harmonica: { level: 0.34, ...STEADY_VOICE },
  lighthouse: { level: 0.36, ...STEADY_VOICE },
  "camera-shutter": { level: 0.32, onDemand: true, variation: "steady" },
  "globe-spin": { level: 0.45, onDemand: true, loops: true },
  "chair-sit": { level: 0.36, cooldownMs: 500 },
  // The downswing lasts 140 ms, so later than this it would follow the strike.
  "club-swing": { level: 0.36, lateMs: 120 },
  // The bridge's fireworks, and leaving through the sea globe.
  fireworks: { level: 0.5, cooldownMs: 700, onDemand: true },
  // The first crack shows a quarter second in, too soon to start a download.
  "glass-crack": { level: 0.42 },
  "glass-break": { level: 0.7 },
  "sea-rise": { level: 0.5, onDemand: true, variation: "steady" },
  // Things opening and closing.
  "book-open": { level: 0.36, takes: 2, state: "book" },
  "book-close": { level: 0.34, state: "book" },
  "album-open": { level: 0.34, onDemand: true, state: "album" },
  "album-close": { level: 0.32, onDemand: true, state: "album" },
  "page-turn": { level: 0.3, onDemand: true, within: "album" },
  "stamp-place": { level: 0.3, takes: 4, onDemand: true, within: "album" },
} as const satisfies Record<string, RoomSound>;

export type RoomSoundName = keyof typeof ROOM_SOUNDS;

export const ROOM_SOUND_NAMES = Object.keys(ROOM_SOUNDS) as RoomSoundName[];

/** A sound pressed again this soon is the same event reported twice. */
export const DEFAULT_COOLDOWN_MS = 70;

export const roomSound = (name: RoomSoundName): RoomSound => ROOM_SOUNDS[name];

export function roomSoundFiles(name: RoomSoundName): string[] {
  return ["", "-b", "-c", "-d"]
    .slice(0, roomSound(name).takes ?? 1)
    .map((take) => `/audio/stacks/fx/${name}${take}.ogg`);
}

/** The sounds that no longer make sense once this one is called for. One still
 * waiting for its file must not play after it: an album closed quickly would
 * otherwise be heard closing, then opening. */
export function soundsEndedBy(name: RoomSoundName): RoomSoundName[] {
  const { state } = roomSound(name);
  return ROOM_SOUND_NAMES.filter((other) => {
    if (other === name) return false;
    const sound = roomSound(other);
    return (
      state !== undefined && (sound.state === state || sound.within === state)
    );
  });
}

/** A prop that has landed is no longer being picked up. Tied to the landing
 * itself, because a tap on a ball or a die borrows its landing sound. */
export const TAKE_SOUNDS = ROOM_SOUND_NAMES.filter((name) =>
  name.startsWith("take-"),
);

/** Loaded quietly after the first gesture, most often heard first. */
export const PREFETCHED_FILES = ROOM_SOUND_NAMES.filter(
  (name) => !roomSound(name).onDemand,
)
  .flatMap((name) => roomSoundFiles(name).map((file, take) => ({ file, take })))
  .sort((a, b) => a.take - b.take)
  .map(({ file }) => file);

export type SoundMaterial =
  | "book"
  | "paper"
  | "wood"
  | "iron"
  | "metal"
  | "glass"
  | "ceramic"
  | "plastic"
  | "pills"
  | "bag"
  | "plant"
  | "dice"
  | "soft"
  | "can"
  | "ball"
  | "basketball"
  | "golf-ball"
  | "club"
  | "water";

/** First match wins. Prop ids are stable strings (Field Notes and analytics
 * key on them too), so the material lives here instead of on every prop. */
const MATERIALS: ReadonlyArray<readonly [RegExp, SoundMaterial]> = [
  [/^(grab:(reading|pile|openbook)|book:|link:(pile|row|riser):)/, "book"],
  [/^(notebook:|grab:notebook:)/, "book"],
  [/^(grab:paper:|grab:trust-essay|link:routineboard)/, "paper"],
  [/^(action:training-figure:|artifact:lift-table|grab:sticker:)/, "paper"],
  [/^(frame:|grab:frame:|grab:photo:|link:photo:)/, "glass"],
  [/^(grab:barbell|grab:dumbbell:|link:plates:|bookend:)/, "iron"],
  [/^(grab:trophy|grab:tj-medallion|grab:harmonica|grab:kettle)/, "metal"],
  [/^(grab:microphone|egg:clock:alarm)/, "metal"],
  [
    /^(grab:bathroom-scale|grab:phone:|action:projects:|shimmer:apple)/,
    "glass",
  ],
  [/^(grab:mug|egg:tea|grab:lighthouse)/, "ceramic"],
  [/^grab:pills:/, "pills"],
  [/^(grab:shaker:|grab:mio:|grab:pre-x|grab:protein|grab:gorilla)/, "plastic"],
  [/^(grab:mac:|egg:pixel:|grab:pen:|grab:sticker-camera:)/, "plastic"],
  [/^grab:bag:/, "bag"],
  [/^grab:can:/, "can"],
  [/^grab:plant:/, "plant"],
  [/^(link:projects:dice:|(grab:)?golf-tee:)/, "dice"],
  [/^(grab:headphones|action:about:vision-ride|egg:chair)/, "soft"],
  [/^grab:basketball/, "basketball"],
  [/^grab:ball:/, "ball"],
  [/^golf-ball:/, "golf-ball"],
  [/^golf-club:/, "club"],
  [/^grab:coordination-research:/, "water"],
];

export function soundMaterial(id: string): SoundMaterial {
  if (id === "action:projects:mac") return "plastic";
  return MATERIALS.find(([pattern]) => pattern.test(id))?.[1] ?? "wood";
}

const TAKE_AS: Partial<Record<SoundMaterial, RoomSoundName | null>> = {
  ball: "take-soft",
  basketball: "take-soft",
  dice: null,
  "golf-ball": null,
  club: "take-metal",
  water: "take-glass",
};
const DROP_AS: Partial<Record<SoundMaterial, RoomSoundName>> = {
  "golf-ball": "drop-dice",
  club: "drop-metal",
  water: "drop-glass",
};

/** Null for the things too small to be heard leaving a shelf. */
export function takeSound(id: string): RoomSoundName | null {
  const material = soundMaterial(id);
  const as = TAKE_AS[material];
  return as === undefined ? (`take-${material}` as RoomSoundName) : as;
}

/** Earth and grass swallow the material; massRate keeps the weight. */
export function impactSound(id: string, ground: boolean): RoomSoundName {
  if (ground) return "drop-grass";
  const material = soundMaterial(id);
  return DROP_AS[material] ?? (`drop-${material}` as RoomSoundName);
}

/** Contacts slower than this are a prop settling, not landing. */
export const IMPACT_MIN_SPEED = 0.45;
/** A prop leaves the hand at up to 4 units a second and gains more falling,
 * so this is a hard throw that also drops to the floor. */
const IMPACT_FULL_SPEED = 6.5;

/** How hard a landing is: 0 for a set-down, 1 for a full throw. */
export function impactForce(speed: number) {
  return Math.min(
    1,
    Math.max(
      0,
      (speed - IMPACT_MIN_SPEED) / (IMPACT_FULL_SPEED - IMPACT_MIN_SPEED),
    ),
  );
}

/** 0 to 1. Loudness follows speed, with a floor so a gentle set-down is
 * still heard. */
export function impactGain(speed: number) {
  if (!(speed >= IMPACT_MIN_SPEED)) return 0;
  return 0.16 + 0.84 * impactForce(speed) ** 0.9;
}

export type Voicing = Readonly<{
  gain: number;
  rate: number;
  /** Everything above this is softened. Absent, the recording is untouched. */
  cutoffHz?: number;
  /** Share of the recording heard before it has faded. */
  length?: number;
}>;

/** A gentle touch is dull and a hard one is bright, as real objects are. */
const cutoffFor = (force: number) => 1_800 * 2 ** (force * 3.3);

/** How this one play differs from the recording. With a force it follows the
 * hit; without one it wanders, because no two touches are the same. */
export function voicing(
  name: RoomSoundName,
  force?: number,
  random: () => number = Math.random,
): Voicing {
  const wander = () => random() * 2 - 1;
  const { variation = /^(take|drop)-/.test(name) ? "loose" : undefined } =
    roomSound(name);
  const gain = 1 + 0.15 * wander();
  if (variation === "steady") return { gain, rate: 1 + 0.012 * wander() };
  const effort = force ?? 0.75 + 0.25 * wander();
  const lift = force === undefined ? 1 : 1 + 0.12 * (force - 0.5);
  return {
    gain,
    rate: lift * (1 + 0.07 * wander()),
    cutoffHz: cutoffFor(effort),
    ...(variation === "loose" && { length: 0.5 + 0.5 * effort }),
  };
}

/** Slower than this the globe turns without a sound, which keeps its own idle
 * drift silent. Radians per second. */
const GLOBE_SILENT_SPEED = 0.15;
/** A slow drag and a fast flick, as the hand turns the ball. The ball itself
 * tops out at SPIN_MAX_HAND_SPEED, which most swipes reach, so its speed alone
 * would make them all sound alike. Radians per second. */
const GLOBE_SLOW_HAND = 1.5;
const GLOBE_FAST_HAND = 16;
/** The hand's push fades at about the rate the ball coasts down. */
const GLOBE_PUSH_DECAY = 1.8;

/** The globe clatters on its axis as fast as it turns and as hard as it was
 * pushed, and runs down with it. Call the result once a frame, before the ball
 * takes up the hand's pending turn. */
export function createGlobeSpinVoice(random: () => number = Math.random) {
  let push = 0;
  let pitch = 1;
  let wasHeld = false;
  return (
    spin: Readonly<{ held: boolean; pending: number; velocity: number }>,
    seconds: number,
  ): Voicing | null => {
    if (spin.held && !wasHeld) pitch = 0.93 + 0.14 * random();
    wasHeld = spin.held;
    if (seconds > 0) {
      const hand = Math.abs(spin.pending) / Math.max(seconds, 1 / 240);
      const reach =
        Math.log(Math.max(hand, GLOBE_SLOW_HAND) / GLOBE_SLOW_HAND) /
        Math.log(GLOBE_FAST_HAND / GLOBE_SLOW_HAND);
      push = Math.max(
        push * Math.exp(-GLOBE_PUSH_DECAY * seconds),
        Math.min(1, reach),
      );
    }
    const speed = Math.abs(spin.velocity);
    if (!(speed >= GLOBE_SILENT_SPEED)) return null;
    const force =
      Math.min(1, speed / SPIN_MAX_HAND_SPEED) * (0.45 + 0.55 * push);
    return {
      gain: force ** 1.2,
      rate: pitch * (0.65 + 0.55 * force),
      cutoffHz: cutoffFor(force),
    };
  };
}

/** Heavier props of one material sound slightly lower, lighter ones higher. */
export function massRate(massKg: number) {
  return Math.min(1.16, Math.max(0.86, Math.max(0.01, massKg) ** -0.05));
}

const VOICES: ReadonlyArray<readonly [RegExp, RoomSoundName]> = [
  [/^grab:harmonica/, "harmonica"],
  [/^grab:lighthouse/, "lighthouse"],
  [/^grab:shaker:/, "shaker"],
  [/^grab:kettle/, "drop-metal"],
  [/^grab:basketball/, "drop-basketball"],
  [/^grab:ball:/, "drop-ball"],
  [/^link:projects:dice:/, "drop-dice"],
  [/^egg:clock:alarm/, "alarm-clock"],
  [/^egg:clock:/, "clock-chime"],
  [/^egg:tea/, "tea-stir"],
  [/^sky:goldengate/, "fireworks"],
];

/** A prop's own voice, when it has one. */
export function propVoice(id: string): RoomSoundName | null {
  return VOICES.find(([pattern]) => pattern.test(id))?.[1] ?? null;
}

/** The skyline is far away and fills the view, so its show plays unpanned. */
export const isSkySound = (id: string) => id.startsWith("sky:");

/** What a prop does once it has come up to the camera. */
export function approachVoice(id: string): RoomSoundName | null {
  if (id.startsWith("grab:sticker-camera:")) return "camera-shutter";
  return null;
}
