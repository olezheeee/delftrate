/**
 * Pure maths shared by the face slider variations: a position across the face and the shapes the
 * faces take. No React and no DOM, so it is all testable.
 */
import { MAX, MIN, STEP, bandFor, captionFor, snap, zoneFor, type Scale } from "./dial";

/** Two decimals, so the server and the browser write the same text. "+ 0" turns -0 into 0. */
export const round2 = (n: number) => Math.round(n * 100) / 100 + 0;

export const UNRATED_CAPTION = "Not rated yet";

/** "7" or "7.5", as the dial writes it. */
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
  /** True in the "top" zone. */
  glow: boolean;
};

/** The face of a value: quality is happy when high, hardness is unhappy when high. */
export function faceShape(value: number | null, scale: Scale): FaceShape {
  if (value === null) return { asleep: true, mood: 0, look: 0, sweat: false, glow: false };
  const t = (value - 5) / 5;
  const zone = zoneFor(value, scale);
  return {
    asleep: false,
    mood: round2(scale === "quality" ? t : -t),
    look: round2(t),
    sweat: zone === "extreme",
    glow: zone === "top",
  };
}

/** The px kept free at each end of a face's input box, so 0 and 10 are reachable. */
export const FACE_INSET = 8;

export type MoodStep = -2 | -1 | 0 | 1 | 2;

/** Five clear steps of a mood: >= 0.6 → 2, >= 0.2 → 1, > -0.2 → 0, > -0.6 → -1, else -2. */
export function moodStep(mood: number): MoodStep {
  if (mood >= 0.6) return 2;
  if (mood >= 0.2) return 1;
  if (mood > -0.2) return 0;
  if (mood > -0.6) return -1;
  return -2;
}

/** A mouth curve: from (cx - halfWidth, y) to (cx + halfWidth, y), control point (cx, y + bend).
 *  bend > 0 is a smile (y points down). */
export function mouthPath(cx: number, y: number, halfWidth: number, bend: number): string {
  const r = round2;
  return `M${r(cx - halfWidth)} ${r(y)} Q${r(cx)} ${r(y + bend)} ${r(cx + halfWidth)} ${r(y)}`;
}

/** Variation B: how the jelly head is scaled about its bottom centre, and how much it melts. */
export function blobShape(mood: number): { sx: number; sy: number; melt: number } {
  const up = Math.max(0, mood);
  const down = Math.max(0, -mood);
  return {
    sx: round2(1 + 0.3 * down - 0.08 * up),
    sy: round2(1 - 0.42 * down + 0.12 * up),
    melt: round2(down),
  };
}

export type LineEyes = "arc" | "dot" | "worried" | "squeeze";

/** Variation C: the eye kind by moodStep (2 arc, 1 and 0 dot, -1 worried, -2 squeeze),
 *  and the mouth: bend = r(18 * mood), halfWidth = r(22 + 4 * mood). */
export function lineFace(mood: number): { eyes: LineEyes; bend: number; halfWidth: number } {
  const step = moodStep(mood);
  const eyes: LineEyes = step === 2 ? "arc" : step >= 0 ? "dot" : step === -1 ? "worried" : "squeeze";
  return { eyes, bend: round2(18 * mood), halfWidth: round2(22 + 4 * mood) };
}

export type RowFace = { at: number; mood: number; lift: number };

/** Variation D: five faces at at = i / 4 (i = 0..4). Mood: quality (i - 2) / 2, hardness
 *  -(i - 2) / 2. lift = value === null ? 0 : r(max(0, 1 - |value - 2.5 * i| / 2.5)). */
export function rowFaces(value: number | null, scale: Scale): RowFace[] {
  return [0, 1, 2, 3, 4].map((i) => {
    const q = (i - 2) / 2;
    return {
      at: i / 4,
      mood: round2(scale === "quality" ? q : -q),
      lift: value === null ? 0 : round2(Math.max(0, 1 - Math.abs(value - 2.5 * i) / 2.5)),
    };
  });
}

/** Variation E: the y of the liquid's top in a 0 0 100 80 viewBox (the face is clipped at
 *  r 30.75 about (50, 40), so it holds liquid from y 70.75 up to 9.25). 64 at 0, so the lowest
 *  rating still shows a little liquid under the face; 8 at 10, full; 72 (none) when unrated:
 *  r(64 - 5.6 * value). */
export function fillLevelY(value: number | null): number {
  return value === null ? 72 : round2(64 - 5.6 * value);
}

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

/** Variation F: the mouth of the glossy face (viewBox 0 0 100 80). */
export function glossMouth(mood: number): {
  d: string;
  filled: boolean;
  tongue: { cy: number; rx: number; ry: number } | null;
} {
  const r = round2;
  const s = moodStep(mood);
  if (s >= 1) {
    const hw = r(10 + 6 * mood);
    const depth = r(28 * mood);
    return {
      d: `M${r(50 - hw)} 47 Q50 ${r(47 + depth)} ${r(50 + hw)} 47 Z`,
      filled: true,
      tongue: s === 2 ? { cy: r(47 + depth / 2), rx: r(hw * 0.6), ry: r(depth * 0.3) } : null,
    };
  }
  if (s === 0) return { d: mouthPath(50, 50, 9, r(8 * mood)), filled: false, tongue: null };
  const hw = r(9 - 3 * mood);
  const depth = r(20 * mood);
  return { d: `M${r(50 - hw)} 56 Q50 ${r(56 + depth)} ${r(50 + hw)} 56 Z`, filled: true, tongue: null };
}
