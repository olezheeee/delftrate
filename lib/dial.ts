/**
 * Pure maths of a rating from 0 to 10: steps, bands and captions, the zone at the top of a scale
 * and its colours, and the touch rules the rating gesture uses.
 */
import { loadColour, teachColour } from "./calendar";

export const STEP = 0.5;
export const MIN = 0;
export const MAX = 10;

export type Band = "Poor" | "Weak" | "Fine" | "Good" | "Excellent";
export type HardnessBand = "Very easy" | "Easy" | "Moderate" | "Hard" | "Very hard";
/** "quality": higher is better (interest, the professor). "hardness": higher is harder. */
export type Scale = "quality" | "hardness";

/** Nearest multiple of STEP, clamped to MIN..MAX. */
export function snap(value: number): number {
  const clamped = Math.min(MAX, Math.max(MIN, value));
  return Math.round(clamped / STEP) * STEP;
}

/** The value a key leads to, or null for keys a rating control does not handle. */
export function keyStep(value: number | null, key: string): number | null {
  let delta: number;
  switch (key) {
    case "ArrowRight":
    case "ArrowUp":
      delta = STEP;
      break;
    case "ArrowLeft":
    case "ArrowDown":
      delta = -STEP;
      break;
    case "PageUp":
      delta = 1;
      break;
    case "PageDown":
      delta = -1;
      break;
    case "Home":
      return MIN;
    case "End":
      return MAX;
    default:
      return null;
  }
  if (value === null) return 5;
  return snap(value + delta);
}

/** Below this a value is in the lowest band; from HIGH_FROM it is in the highest. */
export const LOW_BELOW = 3;
export const HIGH_FROM = 9;

export function band(value: number): Band {
  if (value < LOW_BELOW) return "Poor";
  if (value < 5) return "Weak";
  if (value < 7) return "Fine";
  if (value < HIGH_FROM) return "Good";
  return "Excellent";
}

/** The word for a rating. Difficulty and exam level are not good or bad, only hard or easy. */
export function bandFor(value: number, scale: Scale): Band | HardnessBand {
  if (scale === "quality") return band(value);
  if (value < LOW_BELOW) return "Very easy";
  if (value < 5) return "Easy";
  if (value < 7) return "Moderate";
  if (value < HIGH_FROM) return "Hard";
  return "Very hard";
}

/**
 * The visible caption under a rating. The lowest and highest bands can have a line of their own
 * (`ends`); the middle bands, and a criterion without `ends`, keep the plain words of bandFor.
 */
export function captionFor(value: number, scale: Scale, ends?: { low: string; high: string }): string {
  if (ends) {
    if (value < LOW_BELOW) return ends.low;
    if (value >= HIGH_FROM) return ends.high;
  }
  return bandFor(value, scale);
}

/**
 * Whether a tap may rate. A finger put down to stop a page that is still scrolling goes down
 * and up without moving, just like a tap, and must not rate. So a tap counts only if nothing
 * scrolled in the `quiet` ms before it went down, or at any time after (`lastScrollAt` later
 * than `downAt`). Times are in ms on one clock; `lastScrollAt` is -Infinity if nothing has
 * scrolled yet.
 */
export function tapCounts(downAt: number, lastScrollAt: number, quiet: number): boolean {
  return downAt - lastScrollAt >= quiet;
}

/**
 * What a touch that has moved (dx, dy) pixels since it landed is doing. Under `slop` it is still
 * undecided (it may yet be a tap); past it, a mostly sideways move is a drag across the control and
 * anything else is a scroll of the page, which must not rate. The band allows only vertical
 * panning, so the browser does not scroll a mostly sideways swipe; should it scroll anyway, it
 * cancels the pointer, and the control then puts back the value it had before the drag.
 */
export function classifyTouch(dx: number, dy: number, slop: number): "undecided" | "drag" | "scroll" {
  if (Math.hypot(dx, dy) < slop) return "undecided";
  return Math.abs(dx) > Math.abs(dy) ? "drag" : "scroll";
}

/** The zone at the top of a scale: "extreme" for hardness from 9 ("Very hard"), "top" for quality from 9.5. */
export type Zone = "extreme" | "top";
// The same boundary as the "Very hard" caption, so the red zone and the caption never part.
export const EXTREME_FROM = HIGH_FROM;
export const TOP_FROM = 9.5;
/** A clear red for a very hard subject, and a green for the best ratings. */
export const EXTREME_COLOUR = "rgb(244 98 88)";
export const TOP_COLOUR = "rgb(120 220 150)";

/** The zone a value is in, or null (also for a value not rated, null). */
export function zoneFor(value: number | null, scale: Scale): Zone | null {
  if (value === null) return null;
  if (scale === "hardness") return value >= EXTREME_FROM ? "extreme" : null;
  return value >= TOP_FROM ? "top" : null;
}

/** The colour of a rated value: loadColour(value) for "hardness", teachColour(value) for "quality"; the zone colour inside a zone. */
export function dialColour(value: number, scale: Scale): string {
  const zone = zoneFor(value, scale);
  if (zone === "extreme") return EXTREME_COLOUR;
  if (zone === "top") return TOP_COLOUR;
  return scale === "hardness" ? loadColour(value) : teachColour(value);
}

/** True when a change from `previous` (null: not rated yet) to `next` moves the value into its zone from outside it. Moving within the zone, or out of it, is false. */
export function entersZone(previous: number | null, next: number, scale: Scale): boolean {
  return zoneFor(next, scale) !== null && zoneFor(previous, scale) === null;
}
