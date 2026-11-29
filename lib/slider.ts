/**
 * Pure maths shared by the rating slider styles: positions on a track, slots, relative drags,
 * knob angles and the shape of a face. No React and no DOM, so it is all testable.
 */
import { MAX, MIN, STEP, bandFor, captionFor, snap, zoneFor, type Point, type Scale } from "./dial";

export const UNRATED_CAPTION = "Not rated yet";
/** Where a relative drag, a stepper or a tape starts when nothing is rated yet. */
export const UNRATED_BASE = 5;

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

/** `slots` equal slots across the width; slot k (0-based) is the value k * 0.5. x is clamped. */
export function valueFromSlots(x: number, left: number, width: number, slots: number): number | null {
  if (!(width > 0) || !(slots >= 1)) return null;
  const k = Math.min(slots - 1, Math.max(0, Math.floor(((x - left) / width) * slots)));
  return snap(k * STEP);
}

/** A relative drag: the base moved by dx, `pxPerUnit` pixels to a unit, snapped and clamped. */
export function valueFromDrag(base: number, dx: number, pxPerUnit: number, direction: 1 | -1): number {
  return snap(base + (direction * dx) / pxPerUnit);
}

/** A knob's sweep: 0 sits at -135 degrees, 5 at 0 (12 o'clock), 10 at +135 (clockwise). */
export const KNOB_SWEEP = 270;
const HALF_SWEEP = KNOB_SWEEP / 2;

export function knobAngle(value: number): number {
  const v = Math.min(MAX, Math.max(MIN, value));
  return ((v - MIN) / (MAX - MIN)) * KNOB_SWEEP - HALF_SWEEP;
}

/**
 * The value a point on a knob stands for. The angle is 0 up and positive clockwise (y points
 * down on screen). Right at the centre the angle means nothing, so that gives null; in the gap
 * at the bottom the nearer end wins, and straight down goes to the top.
 */
export function valueFromKnobPoint(centre: Point, point: Point, deadRadius: number): number | null {
  const dx = point.x - centre.x;
  const dy = point.y - centre.y;
  if (Math.hypot(dx, dy) <= deadRadius) return null;
  const a = (Math.atan2(dx, -dy) * 180) / Math.PI;
  if (a < -HALF_SWEEP) return MIN;
  if (a > HALF_SWEEP) return MAX;
  return snap(((a + HALF_SWEEP) / KNOB_SWEEP) * (MAX - MIN) + MIN);
}

/** A stepper press: unrated starts at the middle (like the arrow keys of the dial). */
export function stepBy(value: number | null, delta: number): number {
  if (value === null) return UNRATED_BASE;
  return snap(value + delta);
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

// Two decimals, so the server and the browser draw the same text. "+ 0" turns -0 into 0.
const round2 = (n: number) => Math.round(n * 100) / 100 + 0;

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
