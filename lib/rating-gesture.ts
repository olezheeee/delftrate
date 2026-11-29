/**
 * The pointer rules of the rating dial as a state machine, so every slider style follows them
 * and they can be tested without a browser. The comments say why each rule exists; they were
 * learned on the dial (BeamDial.tsx), which this file ports for three kinds of input.
 */
import { classifyTouch, tapCounts } from "./dial";
import { UNRATED_BASE, valueFromDrag } from "./slider";

export const TAP_SLOP = 8; // px a pointer may move and still be a tap
// Ms after a scroll in which a touch does not rate. A fling sends a scroll event about every
// frame, so its last one is always well inside this.
export const TAP_QUIET_MS = 150;

export type PointerKind = "mouse" | "touch" | "pen";

export type GestureEvent = {
  type: "down" | "move" | "up" | "cancel" | "lost"; // lost = lostpointercapture
  id: number; // pointerId
  pointer: PointerKind;
  button: number; // PointerEvent.button (0 main; ignored for touch)
  x: number; // clientX
  y: number; // clientY
  at: number; // performance.now() at the event
  /** PointerEvent.buttons: which buttons are held now. Only read on a mouse move; absent means held. */
  buttons?: number;
  /** Ctrl held at a mouse down: on a Mac that is a right click (the context menu), not a press. */
  ctrlKey?: boolean;
  /**
   * For "lost" only: true when the capture was lost by an element inside the input element, not
   * by the input element itself (the event bubbled up to it). See onLost.
   */
  fromChild?: boolean;
};

export type Resolver =
  /** The value is where the pointer is (a track, bars, a face). */
  | { mode: "absolute"; at: (x: number, y: number) => number | null }
  /** The value moves with the drag distance (a knob, a tape, a scrub). `tapAt` is what a tap rates, or null for nothing. */
  | {
      mode: "relative";
      pxPerUnit: number;
      direction: 1 | -1;
      tapAt: (x: number, y: number, current: number | null) => number | null;
    }
  /** A tap or a mouse press gives next(current) (a stepper's − and +). No drag. */
  | { mode: "button"; next: (current: number | null) => number };

export type GestureState = {
  /** A press that is not decided yet: a touch or pen (any mode), or a mouse in relative mode. `base` is the value at down (UNRATED_BASE when unrated). */
  pending: { id: number; pointer: PointerKind; x: number; y: number; at: number; base: number } | null;
  /** The drag under way. `originX` is the x where the pointer went down. */
  drag: { id: number; pointer: PointerKind; originX: number; base: number } | null;
  /** For a touch or pen drag: the value before it, and whether a move of it has rated. */
  undo: { id: number; value: number | null; changed: boolean } | null;
};
export const IDLE: GestureState = { pending: null, drag: null, undo: null };

export type GestureContext = {
  committed: number | null; // the value as last committed (the hook's record, not the prop)
  lastScrollAt: number; // performance.now() of the last scroll anywhere; -Infinity if none
};

export type GestureEffects = {
  commit?: number; // rate this (never null)
  restore?: { value: number | null }; // put this back (a cancelled touch/pen drag that had rated)
  capture?: boolean; // setPointerCapture(event.id) on the input element
  release?: boolean; // release that pointer's capture if held
  focus?: boolean; // focus the role="slider" element without scrolling
  pressed?: boolean; // set the pressed flag to this
  following?: boolean; // set the following flag to this
};

type Step = { state: GestureState; effects: GestureEffects };

/** The value a drag stands for at a pointer position. A button has no drag. */
export function dragValue(
  drag: { originX: number; base: number },
  x: number,
  y: number,
  resolver: Resolver,
): number | null {
  if (resolver.mode === "absolute") return resolver.at(x, y);
  if (resolver.mode === "relative") {
    return valueFromDrag(drag.base, x - drag.originX, resolver.pxPerUnit, resolver.direction);
  }
  return null;
}

export function gestureStep(
  state: GestureState,
  event: GestureEvent,
  resolver: Resolver,
  ctx: GestureContext,
): Step {
  switch (event.type) {
    case "down":
      return onDown(state, event, resolver, ctx);
    case "move":
      return onMove(state, event, resolver, ctx);
    case "up":
    case "cancel":
      return onRelease(state, event, resolver, ctx);
    case "lost":
      return onLost(state, event);
  }
}

function onDown(state: GestureState, e: GestureEvent, resolver: Resolver, ctx: GestureContext): Step {
  const nothing: Step = { state, effects: {} };
  // Only the main button rates: not the right mouse button, nor a pen's barrel button (2) or
  // eraser (5). A finger has no buttons to tell apart.
  if (e.pointer !== "touch" && e.button !== 0) return nothing;
  // A Mac reports a Ctrl+click as the main button, but it opens the context menu.
  if (e.pointer === "mouse" && e.ctrlKey) return nothing;
  // A second pointer (another finger, or the mouse of a touchscreen laptop), while one drags
  // or is still being decided, is ignored.
  if (state.pending !== null || state.drag !== null) return nothing;

  const base = ctx.committed ?? UNRATED_BASE;
  const pending = { id: e.id, pointer: e.pointer, x: e.x, y: e.y, at: e.at, base };

  if (resolver.mode === "button") {
    if (e.pointer === "mouse") return { state, effects: { commit: resolver.next(ctx.committed), focus: true } };
    // The browser's implicit capture is kept for a finger; the pen of a graphics tablet is not
    // captured that way, so it is captured here, or a pen that slides off and lifts would leave
    // its record behind for good.
    return { state: { ...state, pending }, effects: e.pointer === "pen" ? { capture: true } : {} };
  }

  if (resolver.mode === "absolute") {
    if (e.pointer === "mouse") {
      // A mouse rates where it presses.
      const value = resolver.at(e.x, e.y);
      const effects: GestureEffects = { capture: true, focus: true, pressed: true };
      if (value !== null) effects.commit = value;
      return {
        state: { pending: null, drag: { id: e.id, pointer: e.pointer, originX: e.x, base }, undo: null },
        effects,
      };
    }
    // A finger that lands may only be scrolling the page, so nothing is rated on the way down.
    return { state: { ...state, pending }, effects: e.pointer === "pen" ? { capture: true } : {} };
  }

  // Relative: the value depends on how far the pointer moves, so every pointer waits to see
  // whether it is a tap or a drag.
  const effects: GestureEffects = {};
  if (e.pointer !== "touch") effects.capture = true;
  if (e.pointer === "mouse") effects.pressed = true;
  return { state: { ...state, pending }, effects };
}

function onMove(state: GestureState, e: GestureEvent, resolver: Resolver, ctx: GestureContext): Step {
  const { pending, drag } = state;

  // A mouse that moves without the main button held has let go of it, or lost its up somewhere.
  // Its press is over, or every hover (or a drag with only another button held) would rate.
  const record = drag ?? pending;
  if (record && record.id === e.id && record.pointer === "mouse" && e.buttons !== undefined && (e.buttons & 1) === 0) {
    return { state: IDLE, effects: { release: true, pressed: false, following: false } };
  }

  if (drag) {
    if (e.id !== drag.id) return { state, effects: {} };
    const value = dragValue(drag, e.x, e.y, resolver);
    // Marked only when the move really rates, so a cancel after moves that rated nothing new
    // does not call onChange at all. It compares with the value as last committed: the prop can
    // lag behind a fast drag whose updates have not rendered.
    const undo =
      state.undo?.id === e.id && value !== null && value !== ctx.committed
        ? { ...state.undo, changed: true }
        : state.undo;
    const effects: GestureEffects = { following: true };
    if (value !== null) effects.commit = value;
    return { state: { ...state, undo }, effects };
  }

  if (!pending || pending.id !== e.id) return { state, effects: {} };
  const dx = e.x - pending.x;
  const dy = e.y - pending.y;

  if (pending.pointer === "mouse") {
    // Only the relative mode keeps a mouse pending. Past the slop sideways it is a drag; a mouse
    // cannot be scrolling, so it rates at once. A mostly vertical move changes nothing a drag
    // could measure (only x counts), so it would only commit the base: an unrated control would
    // be rated 5 by a wobble. So it ends the press instead, without rating, as a touch would.
    const kind = classifyTouch(dx, dy, TAP_SLOP);
    if (kind === "undecided") return { state, effects: {} };
    // The capture taken at down is let go too: no record is left for the later up to release it.
    if (kind === "scroll") return { state: { ...state, pending: null }, effects: { pressed: false, release: true } };
    const started = { id: pending.id, pointer: pending.pointer, originX: pending.x, base: pending.base };
    const effects: GestureEffects = { focus: true, following: true };
    const value = dragValue(started, e.x, e.y, resolver);
    if (value !== null) effects.commit = value;
    return { state: { pending: null, drag: started, undo: null }, effects };
  }

  const kind = classifyTouch(dx, dy, TAP_SLOP);
  if (kind === "undecided") return { state, effects: {} };
  // Decided: it can no longer become a tap.
  const cleared = { ...state, pending: null };
  if (kind === "drag" && resolver.mode !== "button") {
    // A touch or pen drag rates from its next move on: the move that decided it was a drag
    // might still turn into a scroll of the page, and a scroll must leave the value as it was.
    return {
      state: {
        pending: null,
        drag: { id: pending.id, pointer: pending.pointer, originX: pending.x, base: pending.base },
        undo: { id: pending.id, value: ctx.committed, changed: false },
      },
      effects: { capture: true, focus: true, pressed: true },
    };
  }
  // A scroll, or a drag of a button: left to the browser, nothing is rated. A pen was captured at
  // down, so that capture is let go, or its moves would keep coming here until it lifts.
  return { state: cleared, effects: pending.pointer === "pen" ? { release: true } : {} };
}

function onRelease(state: GestureState, e: GestureEvent, resolver: Resolver, ctx: GestureContext): Step {
  // Each record is cleared only by its own pointer: another pointer lifting must not end the
  // drag or the undecided press, or rate, and must not leave a record behind either.
  const { pending, drag, undo } = state;
  const tapped = pending !== null && pending.id === e.id;
  const dragged = drag !== null && drag.id === e.id;
  if (!tapped && !dragged) return { state, effects: {} };

  const effects: GestureEffects = { release: true, pressed: false, following: false };

  // Only a cancelled drag that has already rated needs putting back.
  if (dragged && e.type === "cancel" && undo?.id === e.id && undo.changed) {
    effects.restore = { value: undo.value };
  }

  const next: GestureState = {
    pending: tapped ? null : state.pending,
    drag: dragged ? null : state.drag,
    undo: dragged ? null : state.undo,
  };

  // A tap rates where it lifted, and so does the end of a drag, which may have been too short
  // for a move of its own to rate. A cancel (the browser taking over to scroll) never rates.
  // A finger put down to stop a scrolling page is not a tap: it neither rates nor focuses.
  const stoppedScroll =
    tapped && pending.pointer !== "mouse" && !tapCounts(pending.at, ctx.lastScrollAt, TAP_QUIET_MS);
  if (e.type === "up" && !stoppedScroll) {
    // As on the dial, every tap and every drag that ends here focuses the control, also when it
    // rates nothing (a tap on the knob's cap, or on the stepper's number).
    effects.focus = true;
    let value: number | null = null;
    if (tapped) {
      if (resolver.mode === "absolute") value = resolver.at(e.x, e.y);
      else if (resolver.mode === "relative") value = resolver.tapAt(e.x, e.y, ctx.committed);
      else value = resolver.next(ctx.committed);
    } else if (drag) {
      // The start of the drag (`originX`, `base`) stays as it was at pointer down, whatever the
      // moves committed since.
      value = dragValue(drag, e.x, e.y, resolver);
    }
    if (value !== null) effects.commit = value;
  }
  return { state: next, effects };
}

function onLost(state: GestureState, e: GestureEvent): Step {
  // A finger (and a pen on a touchscreen) is captured by the element it lands on, which is often
  // a part drawn inside the input element (a thumb, a slot, a piece of an svg). When a drag
  // starts, or a pen goes down, the input element takes the capture over, and the part's own
  // lostpointercapture bubbles up to the input. That capture was never ours, and the pointer
  // goes on: it must not end the drag that has just begun.
  if (e.fromChild) return { state, effects: {} };
  // The browser took the pointer away without an up or a cancel: the press, or the drag, is
  // over. The capture is already gone, so there is nothing to release.
  const effects: GestureEffects = {};
  let next = state;
  if (state.pending?.id === e.id) {
    // A mouse in relative mode raised the pressed flag when it went down.
    if (state.pending.pointer === "mouse") effects.pressed = false;
    next = { ...next, pending: null };
  }
  if (state.drag?.id === e.id) {
    next = { ...next, drag: null, undo: null };
    effects.pressed = false;
    effects.following = false;
  }
  return { state: next, effects };
}
