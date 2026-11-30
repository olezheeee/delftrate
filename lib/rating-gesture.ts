/**
 * The pointer rules of the rating control as a state machine, so the face slider follows them
 * and they can be tested without a browser. The comments say why each rule exists; they were
 * learned on the old rating dial (removed in Pack 21), which this file ports for one kind of input: a position across the control.
 */
import { classifyTouch, tapCounts } from "./dial";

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

/** The value is where the pointer is (a face across its width). Null: nothing to rate there. */
export type Resolver = { at: (x: number, y: number) => number | null };

export type GestureState = {
  /** A press that is not decided yet: a touch or pen (a mouse rates at once, so it is never pending). */
  pending: { id: number; pointer: PointerKind; x: number; y: number; at: number } | null;
  /**
   * The drag under way. A touch or pen drag also keeps where it landed and whether it blocks the
   * page from scrolling yet (see blocksTouchScroll).
   */
  drag: { id: number; pointer: PointerKind; start?: { x: number; y: number }; blocking?: boolean } | null;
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

/**
 * Whether the page must not scroll under the finger right now. A drag that is clearly sideways
 * owns the finger: iOS could otherwise still start a pan later and take the drag away. A drag
 * that is only a little more sideways than up or down (a swipe up that starts at a slant) is
 * left to the browser, which may still scroll it and cancel the pointer, so the value from
 * before comes back. A mouse never scrolls by dragging, so it is never blocked.
 */
export function blocksTouchScroll(state: GestureState): boolean {
  return state.drag !== null && state.drag.pointer !== "mouse" && state.drag.blocking === true;
}

/**
 * Whether a touch or pen drag that has moved (dx, dy) since it landed is clearly sideways: past
 * the tap slop, and more than twice as far across as up or down.
 */
export function clearlySideways(dx: number, dy: number): boolean {
  return Math.hypot(dx, dy) >= TAP_SLOP && Math.abs(dx) > 2 * Math.abs(dy);
}

export function gestureStep(
  state: GestureState,
  event: GestureEvent,
  resolver: Resolver,
  ctx: GestureContext,
): Step {
  switch (event.type) {
    case "down":
      return onDown(state, event, resolver);
    case "move":
      return onMove(state, event, resolver, ctx);
    case "up":
    case "cancel":
      return onRelease(state, event, resolver, ctx);
    case "lost":
      return onLost(state, event);
  }
}

function onDown(state: GestureState, e: GestureEvent, resolver: Resolver): Step {
  const nothing: Step = { state, effects: {} };
  // Only the main button rates: not the right mouse button, nor a pen's barrel button (2) or
  // eraser (5). A finger has no buttons to tell apart.
  if (e.pointer !== "touch" && e.button !== 0) return nothing;
  // A Mac reports a Ctrl+click as the main button, but it opens the context menu.
  if (e.pointer === "mouse" && e.ctrlKey) return nothing;
  // A second pointer (another finger, or the mouse of a touchscreen laptop), while one drags
  // or is still being decided, is ignored.
  if (state.pending !== null || state.drag !== null) return nothing;

  const pending = { id: e.id, pointer: e.pointer, x: e.x, y: e.y, at: e.at };

  if (e.pointer === "mouse") {
    // A mouse rates where it presses.
    const value = resolver.at(e.x, e.y);
    const effects: GestureEffects = { capture: true, focus: true, pressed: true };
    if (value !== null) effects.commit = value;
    return { state: { pending: null, drag: { id: e.id, pointer: e.pointer }, undo: null }, effects };
  }
  // A finger that lands may only be scrolling the page, so nothing is rated on the way down. The
  // browser's implicit capture is kept for a finger; the pen of a graphics tablet is not captured
  // that way, so it is captured here, or a pen that slides off and lifts would leave its record
  // behind for good.
  return { state: { ...state, pending }, effects: e.pointer === "pen" ? { capture: true } : {} };
}

function onMove(state: GestureState, e: GestureEvent, resolver: Resolver, ctx: GestureContext): Step {
  const { pending, drag } = state;

  // A mouse that moves without the main button held has let go of it, or lost its up somewhere.
  // Its press is over, or every hover (or a drag with only another button held) would rate.
  if (drag && drag.id === e.id && drag.pointer === "mouse" && e.buttons !== undefined && (e.buttons & 1) === 0) {
    return { state: IDLE, effects: { release: true, pressed: false, following: false } };
  }

  if (drag) {
    if (e.id !== drag.id) return { state, effects: {} };
    // Once blocking has started it stays for the rest of the drag: handing the finger back to
    // the browser in the middle of a drag, after a wobble, would scroll the page under it.
    const blocking =
      drag.blocking === true ||
      (drag.start !== undefined && clearlySideways(e.x - drag.start.x, e.y - drag.start.y));
    const moved = blocking === (drag.blocking === true) ? drag : { ...drag, blocking };
    const value = resolver.at(e.x, e.y);
    // Marked only when the move really rates, so a cancel after moves that rated nothing new
    // does not call onChange at all. It compares with the value as last committed: the prop can
    // lag behind a fast drag whose updates have not rendered.
    const undo =
      state.undo?.id === e.id && value !== null && value !== ctx.committed
        ? { ...state.undo, changed: true }
        : state.undo;
    const effects: GestureEffects = { following: true };
    if (value !== null) effects.commit = value;
    return { state: { ...state, drag: moved, undo }, effects };
  }

  if (!pending || pending.id !== e.id) return { state, effects: {} };
  const dx = e.x - pending.x;
  const dy = e.y - pending.y;

  const kind = classifyTouch(dx, dy, TAP_SLOP);
  if (kind === "undecided") return { state, effects: {} };
  // Decided: it can no longer become a tap.
  const cleared = { ...state, pending: null };
  if (kind === "drag") {
    // A touch or pen drag rates from its next move on: the move that decided it was a drag
    // might still turn into a scroll of the page, and a scroll must leave the value as it was.
    return {
      state: {
        pending: null,
        drag: {
          id: pending.id,
          pointer: pending.pointer,
          start: { x: pending.x, y: pending.y },
          blocking: clearlySideways(dx, dy),
        },
        undo: { id: pending.id, value: ctx.committed, changed: false },
      },
      effects: { capture: true, focus: true, pressed: true },
    };
  }
  // A scroll: left to the browser, nothing is rated. A pen was captured at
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
    // As on the old dial, every tap and every drag that ends here focuses the control, also when it
    // rates nothing (the resolver gave null).
    effects.focus = true;
    const value = resolver.at(e.x, e.y);
    if (value !== null) effects.commit = value;
  }
  return { state: next, effects };
}

function onLost(state: GestureState, e: GestureEvent): Step {
  // A finger (and a pen on a touchscreen) is captured by the element it lands on, which is often
  // a part drawn inside the input element (a piece of a face's svg). When a drag
  // starts, or a pen goes down, the input element takes the capture over, and the part's own
  // lostpointercapture bubbles up to the input. That capture was never ours, and the pointer
  // goes on: it must not end the drag that has just begun.
  if (e.fromChild) return { state, effects: {} };
  // The browser took the pointer away without an up or a cancel: the press, or the drag, is
  // over. The capture is already gone, so there is nothing to release.
  const effects: GestureEffects = {};
  let next = state;
  if (state.pending?.id === e.id) {
    next = { ...next, pending: null };
  }
  if (state.drag?.id === e.id) {
    next = { ...next, drag: null, undo: null };
    effects.pressed = false;
    effects.following = false;
  }
  return { state: next, effects };
}
