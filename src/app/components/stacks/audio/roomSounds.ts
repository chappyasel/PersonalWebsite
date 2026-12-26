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
  /** Recorded takes, used in turn so a repeat never sounds copied. */
  takes?: 2;
  cooldownMs?: number;
  /** Fetched when first needed rather than soon after the first gesture:
   * long shows, and sounds behind one particular prop. */
  onDemand?: true;
};

export const ROOM_SOUNDS = {
  // Picking up, by material.
  "take-book": { level: 0.24, takes: 2 },
  "take-paper": { level: 0.2, takes: 2 },
  "take-wood": { level: 0.22, takes: 2 },
  "take-iron": { level: 0.32, takes: 2 },
  "take-metal": { level: 0.2, takes: 2 },
  "take-glass": { level: 0.2, takes: 2 },
  "take-ceramic": { level: 0.22 },
  "take-plastic": { level: 0.22 },
  "take-pills": { level: 0.24 },
  "take-bag": { level: 0.2, takes: 2 },
  "take-plant": { level: 0.2, takes: 2 },
  "take-soft": { level: 0.22, takes: 2 },
  "take-can": { level: 0.2 },
  // Landing, by material. These are the loudest a landing gets; impactGain
  // scales them down by speed.
  "drop-book": { level: 0.6, takes: 2 },
  "drop-paper": { level: 0.35, takes: 2 },
  "drop-wood": { level: 0.5, takes: 2 },
  "drop-iron": { level: 0.8, takes: 2 },
  "drop-metal": { level: 0.42 },
  "drop-glass": { level: 0.45, takes: 2 },
  "drop-ceramic": { level: 0.5, takes: 2 },
  "drop-plastic": { level: 0.5 },
  "drop-pills": { level: 0.45 },
  "drop-bag": { level: 0.42, takes: 2 },
  "drop-plant": { level: 0.5, takes: 2 },
  "drop-dice": { level: 0.4, takes: 2 },
  "drop-ball": { level: 0.45, takes: 2 },
  "drop-basketball": { level: 0.6, takes: 2 },
  "drop-soft": { level: 0.45, takes: 2 },
  "drop-can": { level: 0.42, takes: 2 },
  "drop-grass": { level: 0.45 },
  // Props with a voice of their own.
  "lamp-on": { level: 0.36, state: "lamp" },
  "lamp-off": { level: 0.32, state: "lamp" },
  "alarm-clock": { level: 0.3, cooldownMs: 1_600, onDemand: true },
  "clock-chime": { level: 0.42, cooldownMs: 1_500, onDemand: true },
  "tea-stir": { level: 0.28, cooldownMs: 900, onDemand: true },
  shaker: { level: 0.34, cooldownMs: 500, onDemand: true },
  harmonica: { level: 0.34, cooldownMs: 900, onDemand: true },
  lighthouse: { level: 0.36, cooldownMs: 2_500, onDemand: true },
  "camera-shutter": { level: 0.32, onDemand: true },
  "globe-spin": { level: 0.24, cooldownMs: 700, onDemand: true },
  "chair-sit": { level: 0.36, cooldownMs: 500 },
  // The downswing lasts 140 ms, so later than this it would follow the strike.
  "club-swing": { level: 0.36, lateMs: 120 },
  // The bridge's fireworks, and leaving through the sea globe.
  fireworks: { level: 0.5, cooldownMs: 700, onDemand: true },
  // The first crack shows a quarter second in, too soon to start a download.
  "glass-crack": { level: 0.42 },
  "glass-break": { level: 0.7 },
  "sea-rise": { level: 0.5, onDemand: true },
  // Things opening and closing.
  "book-open": { level: 0.36, takes: 2, state: "book" },
  "book-close": { level: 0.34, state: "book" },
  "album-open": { level: 0.34, onDemand: true, state: "album" },
  "album-close": { level: 0.32, onDemand: true, state: "album" },
  "page-turn": { level: 0.3, onDemand: true, within: "album" },
  "stamp-place": { level: 0.3, takes: 2, onDemand: true, within: "album" },
} as const satisfies Record<string, RoomSound>;

export type RoomSoundName = keyof typeof ROOM_SOUNDS;

export const ROOM_SOUND_NAMES = Object.keys(ROOM_SOUNDS) as RoomSoundName[];

/** A sound pressed again this soon is the same event reported twice. */
export const DEFAULT_COOLDOWN_MS = 70;

export const roomSound = (name: RoomSoundName): RoomSound => ROOM_SOUNDS[name];

export function roomSoundFiles(name: RoomSoundName): string[] {
  const base = `/audio/stacks/fx/${name}`;
  return roomSound(name).takes === 2
    ? [`${base}.ogg`, `${base}-b.ogg`]
    : [`${base}.ogg`];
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
const IMPACT_FULL_SPEED = 4.5;

/** 0 to 1. Loudness follows speed, with a floor so a gentle set-down is
 * still heard. */
export function impactGain(speed: number) {
  if (!(speed >= IMPACT_MIN_SPEED)) return 0;
  const t = Math.min(
    1,
    (speed - IMPACT_MIN_SPEED) / (IMPACT_FULL_SPEED - IMPACT_MIN_SPEED),
  );
  return 0.22 + 0.78 * t ** 0.8;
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
