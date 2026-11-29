/**
 * Pure maths of the face slider: a position across the face and the shape the face takes.
 * No React and no DOM, so it is all testable.
 */
import { MAX, MIN, STEP, TOP_FROM, bandFor, captionFor, snap, zoneFor, type Scale } from "./dial";

/** Two decimals, so the server and the browser write the same text. "+ 0" turns -0 into 0. */
export const round2 = (n: number) => Math.round(n * 100) / 100 + 0;

export const UNRATED_CAPTION = "Not rated yet";

// Where the two longest criterion names may break, with a hyphen, when a tile is too narrow for
// them (a 320px phone gives a tile about 73px). A soft hyphen shows only at a break, so wider
// tiles keep the whole word. The tile shows this text only to the eye and gives screen
// readers the plain name (SliderTile.tsx).
const LABEL_BREAKS: Readonly<Record<string, string>> = {
  Understanding: "Under\u00ADstanding",
  Approachability: "Approach\u00ADability",
};

/** A tile's label with soft hyphens at a syllable in the words too long for a narrow tile. */
export function tileLabel(label: string): string {
  return LABEL_BREAKS[label] ?? label;
}

/** "7" or "7.5", as the tile writes it. */
export function formatValue(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(1);
}

/** The aria-valuetext: "Not rated yet", or "7.5 out of 10, Hard" (bandFor, never the ends). */
export function valueText(value: number | null, scale: Scale): string {
  return value === null ? UNRATED_CAPTION : `${formatValue(value)} out of 10, ${bandFor(value, scale)}`;
}

/**
 * Every caption a tile can show, each once, in order of first appearance. The tile stacks them
 * invisibly so that it is always as tall as the longest, and never changes height.
 */
export function allCaptions(scale: Scale, ends?: { low: string; high: string }): string[] {
  const seen = new Set<string>([UNRATED_CAPTION]);
  for (let v = MIN; v <= MAX; v += STEP) seen.add(captionFor(v, scale, ends));
  return [...seen];
}

/**
 * Absolute position on a track. The usable part runs from left + inset to left + width - inset,
 * so a thumb that is wider than the track still reaches both ends; x outside it is clamped.
 */
export function valueFromTrack(x: number, left: number, width: number, inset = 0): number | null {
  const usable = width - 2 * inset;
  if (!(usable > 0)) return null;
  return snap(((x - left - inset) / usable) * MAX);
}

export type FaceShape = {
  /** Unrated: eyes closed, flat mouth. */
  asleep: boolean;
  /** -1 (most unhappy) … 1 (happiest). 0 when asleep. */
  mood: number;
  /** Where the pupils look, -1 (left, value 0) … 1 (right, value 10). 0 when asleep. */
  look: number;
  /** True in the "extreme" zone. */
  sweat: boolean;
  /** True at the best end of the scale: quality from TOP_FROM (9.5), hardness up to MAX - TOP_FROM (0.5). */
  stars: boolean;
};

/** The face of a value: quality is happy when high, hardness is unhappy when high. */
export function faceShape(value: number | null, scale: Scale): FaceShape {
  if (value === null) return { asleep: true, mood: 0, look: 0, sweat: false, stars: false };
  const t = (value - 5) / 5;
  const zone = zoneFor(value, scale);
  return {
    asleep: false,
    mood: round2(scale === "quality" ? t : -t),
    look: round2(t),
    sweat: zone === "extreme",
    stars: scale === "quality" ? value >= TOP_FROM : value <= MAX - TOP_FROM,
  };
}

/** The px kept free at each end of a face's input box, so 0 and 10 are reachable. */
export const FACE_INSET = 8;

/** A star with `points` tips, the first straight up, alternating outer and inner radius:
 *  vertex k (0 .. 2 * points - 1) at angle -90° + k * 180° / points.
 *  `M${x0} ${y0} L${x1} ${y1} … Z`, every coordinate r(...). */
export function starPath(cx: number, cy: number, outer: number, inner: number, points: number): string {
  const parts: string[] = [];
  for (let k = 0; k < 2 * points; k++) {
    const angle = ((-90 + (k * 180) / points) * Math.PI) / 180;
    const radius = k % 2 === 0 ? outer : inner;
    parts.push(`${k === 0 ? "M" : "L"}${round2(cx + radius * Math.cos(angle))} ${round2(cy + radius * Math.sin(angle))}`);
  }
  return `${parts.join(" ")} Z`;
}

/** The face's stars at the best rating (viewBox 0 0 100 80, head r 32 at (50, 40)):
 *  two five-point star eyes on the eyes' centres, and three four-point sparkles outside the head. */
export const FACE_STARS = {
  eyes: [starPath(38, 34, 6, 2.6, 5), starPath(62, 34, 6, 2.6, 5)],
  sparkles: [starPath(14, 16, 6, 1.8, 4), starPath(87, 20, 5, 1.5, 4), starPath(88, 58, 4, 1.2, 4)],
} as const;
