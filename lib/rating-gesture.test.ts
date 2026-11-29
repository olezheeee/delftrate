import { describe, expect, it } from "vitest";
import {
  IDLE,
  TAP_QUIET_MS,
  TAP_SLOP,
  dragValue,
  gestureStep,
  type GestureContext,
  type GestureEvent,
  type GestureState,
  type PointerKind,
  type Resolver,
} from "./rating-gesture";

const ctx = (committed: number | null = null, lastScrollAt = -Infinity): GestureContext => ({
  committed,
  lastScrollAt,
});

function ev(
  type: GestureEvent["type"],
  pointer: PointerKind,
  x: number,
  y = 0,
  extra: Partial<GestureEvent> = {},
): GestureEvent {
  return { type, id: 1, pointer, button: 0, x, y, at: 1000, ...extra };
}

// Absolute: x from 0 to 200 is the value 0 to 10, in whole units.
const absolute: Resolver = {
  mode: "absolute",
  at: (x) => Math.round(Math.min(200, Math.max(0, x)) / 20),
};
// Relative: 12 px to a unit, a drag to the right raises it. A tap rates 7.
const relative: Resolver = { mode: "relative", pxPerUnit: 12, direction: 1, tapAt: () => 7 };
const relativeNoTap: Resolver = { mode: "relative", pxPerUnit: 12, direction: 1, tapAt: () => null };
const button: Resolver = { mode: "button", next: (c) => (c === null ? 5 : c + 0.5) };

/** Runs events one after another, with one resolver and one context, and collects the effects. */
function run(resolver: Resolver, events: GestureEvent[], context: GestureContext = ctx(), from: GestureState = IDLE) {
  let state = from;
  const all = [];
  for (const event of events) {
    const step = gestureStep(state, event, resolver, context);
    state = step.state;
    all.push(step.effects);
  }
  return { state, effects: all };
}

describe("down: who may start", () => {
  it("ignores a mouse button other than the main one", () => {
    for (const mode of [absolute, relative, button]) {
      const r = gestureStep(IDLE, ev("down", "mouse", 40, 0, { button: 2 }), mode, ctx());
      expect(r.state).toBe(IDLE);
      expect(r.effects).toEqual({});
    }
  });
  it("ignores a Ctrl+click of a mouse (the context menu on a Mac)", () => {
    for (const mode of [absolute, relative, button]) {
      const r = gestureStep(IDLE, ev("down", "mouse", 40, 0, { ctrlKey: true }), mode, ctx());
      expect(r.state).toBe(IDLE);
      expect(r.effects).toEqual({});
    }
  });
  it("ignores a pen barrel button, but not a touch whatever its button says", () => {
    expect(gestureStep(IDLE, ev("down", "pen", 40, 0, { button: 5 }), absolute, ctx()).state).toBe(IDLE);
    expect(gestureStep(IDLE, ev("down", "touch", 40, 0, { button: -1 }), absolute, ctx()).state.pending).not.toBeNull();
  });
  it("ignores a second pointer while one is pending", () => {
    const first = gestureStep(IDLE, ev("down", "touch", 40), absolute, ctx());
    const second = gestureStep(first.state, ev("down", "touch", 100, 0, { id: 2 }), absolute, ctx());
    expect(second.state).toBe(first.state);
    expect(second.effects).toEqual({});
  });
  it("ignores a second pointer while one drags", () => {
    const first = gestureStep(IDLE, ev("down", "mouse", 40), absolute, ctx());
    const second = gestureStep(first.state, ev("down", "touch", 100, 0, { id: 2 }), absolute, ctx());
    expect(second.state).toBe(first.state);
    expect(second.effects).toEqual({});
  });
});

describe("down: button mode", () => {
  it("ignores a second pointer while a touch on a button is pending", () => {
    const first = gestureStep(IDLE, ev("down", "touch", 5), button, ctx(6));
    const second = gestureStep(first.state, ev("down", "mouse", 5, 0, { id: 2 }), button, ctx(6));
    expect(second.state).toBe(first.state);
    expect(second.effects).toEqual({});
  });
  it("commits next(committed) for a mouse and focuses, without a drag", () => {
    const r = gestureStep(IDLE, ev("down", "mouse", 5), button, ctx(6));
    expect(r.effects).toEqual({ commit: 6.5, focus: true });
    expect(r.state).toEqual(IDLE);
  });
  it("makes a touch pending and rates nothing yet", () => {
    const r = gestureStep(IDLE, ev("down", "touch", 5), button, ctx(6));
    expect(r.state.pending).toMatchObject({ id: 1, pointer: "touch", base: 6 });
    expect(r.effects).toEqual({});
  });
  it("makes a pen pending and captures it", () => {
    const r = gestureStep(IDLE, ev("down", "pen", 5), button, ctx());
    expect(r.state.pending?.pointer).toBe("pen");
    expect(r.effects).toEqual({ capture: true });
  });
});

describe("down: absolute mode", () => {
  it("rates at once for a mouse, captures, focuses and presses", () => {
    const r = gestureStep(IDLE, ev("down", "mouse", 100), absolute, ctx());
    expect(r.effects).toEqual({ commit: 5, capture: true, focus: true, pressed: true });
    expect(r.state.drag).toEqual({ id: 1, pointer: "mouse", originX: 100, base: 5 });
    expect(r.state.undo).toBeNull();
    expect(r.state.pending).toBeNull();
  });
  it("starts a mouse drag without a rating when the press resolves to nothing", () => {
    const nothing: Resolver = { mode: "absolute", at: () => null };
    const r = gestureStep(IDLE, ev("down", "mouse", 100), nothing, ctx());
    expect(r.effects).toEqual({ capture: true, focus: true, pressed: true });
    expect(r.state.drag).not.toBeNull();
  });
  it("makes a touch pending and rates nothing", () => {
    const r = gestureStep(IDLE, ev("down", "touch", 100), absolute, ctx());
    expect(r.effects).toEqual({});
    expect(r.state.pending).toMatchObject({ id: 1, x: 100, at: 1000 });
    expect(r.state.drag).toBeNull();
  });
  it("makes a pen pending, captured, and rates nothing", () => {
    const r = gestureStep(IDLE, ev("down", "pen", 100), absolute, ctx());
    expect(r.effects).toEqual({ capture: true });
    expect(r.state.pending?.pointer).toBe("pen");
  });
});

describe("down: relative mode", () => {
  it("makes every pointer pending and rates nothing", () => {
    for (const pointer of ["mouse", "touch", "pen"] as const) {
      const r = gestureStep(IDLE, ev("down", pointer, 100), relative, ctx());
      expect(r.state.pending?.pointer).toBe(pointer);
      expect(r.effects.commit).toBeUndefined();
    }
  });
  it("captures a mouse and a pen, not a touch, and presses for a mouse only", () => {
    expect(gestureStep(IDLE, ev("down", "mouse", 100), relative, ctx()).effects).toEqual({ capture: true, pressed: true });
    expect(gestureStep(IDLE, ev("down", "pen", 100), relative, ctx()).effects).toEqual({ capture: true });
    expect(gestureStep(IDLE, ev("down", "touch", 100), relative, ctx()).effects).toEqual({});
  });
  it("takes the base from the committed value, or 5 when unrated", () => {
    expect(gestureStep(IDLE, ev("down", "touch", 100), relative, ctx(3.5)).state.pending?.base).toBe(3.5);
    expect(gestureStep(IDLE, ev("down", "touch", 100), relative, ctx(null)).state.pending?.base).toBe(5);
  });
});

describe("move: a drag under way", () => {
  it("rates live and marks the drag as following", () => {
    const { effects } = run(absolute, [ev("down", "mouse", 100), ev("move", "mouse", 140)]);
    expect(effects[1]).toEqual({ following: true, commit: 7 });
  });
  it("ignores a move of another pointer", () => {
    const down = gestureStep(IDLE, ev("down", "mouse", 100), absolute, ctx());
    const move = gestureStep(down.state, ev("move", "mouse", 140, 0, { id: 2 }), absolute, ctx());
    expect(move.state).toBe(down.state);
    expect(move.effects).toEqual({});
  });
  it("does not commit a null value but still follows", () => {
    const nothing: Resolver = { mode: "absolute", at: () => null };
    const down = gestureStep(IDLE, ev("down", "mouse", 100), nothing, ctx());
    expect(gestureStep(down.state, ev("move", "mouse", 140), nothing, ctx()).effects).toEqual({ following: true });
  });
  it("measures a relative drag from the x where the pointer went down", () => {
    // Down at x 300, unrated (base 5), then 36 px right at 12 px per unit: 5 + 3 = 8.
    const { effects } = run(relative, [
      ev("down", "mouse", 300),
      ev("move", "mouse", 320),
      ev("move", "mouse", 336),
    ]);
    expect(effects[2]).toMatchObject({ commit: 8, following: true });
  });
  it("reaches 10 with a 60 px drag at 12 px per unit from 5, direction 1", () => {
    const { effects } = run(relative, [ev("down", "mouse", 0), ev("move", "mouse", 60)]);
    expect(effects[1]).toMatchObject({ commit: 10 });
  });
  it("goes down with direction -1: 20 px per unit, 60 px gives 2", () => {
    const flipped: Resolver = { mode: "relative", pxPerUnit: 20, direction: -1, tapAt: () => null };
    const { effects } = run(flipped, [ev("down", "mouse", 0), ev("move", "mouse", 60)]);
    expect(effects[1]).toMatchObject({ commit: 2 });
  });
  it("counts a button as having no drag value", () => {
    expect(dragValue({ originX: 0, base: 5 }, 50, 0, button)).toBeNull();
  });
});

describe("move: a mouse whose button is no longer held", () => {
  it("ends a mouse drag without rating, as if it had lifted where it last was", () => {
    const { state, effects } = run(absolute, [
      ev("down", "mouse", 100),
      ev("move", "mouse", 140, 0, { buttons: 1 }),
      ev("move", "mouse", 180, 0, { buttons: 0 }),
      ev("move", "mouse", 20, 0, { buttons: 0 }),
    ]);
    expect(effects[1].commit).toBe(7);
    expect(effects[2]).toEqual({ release: true, pressed: false, following: false });
    expect(effects[3]).toEqual({});
    expect(state).toEqual(IDLE);
  });
  it("ends a mouse drag when only another button is still held", () => {
    const { state, effects } = run(absolute, [ev("down", "mouse", 100), ev("move", "mouse", 140, 0, { buttons: 2 })]);
    expect(effects[1]).toEqual({ release: true, pressed: false, following: false });
    expect(state).toEqual(IDLE);
  });
  it("ends a pending relative mouse press", () => {
    const { state, effects } = run(relative, [ev("down", "mouse", 100), ev("move", "mouse", 130, 0, { buttons: 0 })]);
    expect(effects[1]).toEqual({ release: true, pressed: false, following: false });
    expect(state).toEqual(IDLE);
  });
  it("leaves a touch drag alone whatever buttons says", () => {
    const { effects } = run(absolute, [
      ev("down", "touch", 100, 100),
      ev("move", "touch", 120, 100, { buttons: 0 }),
      ev("move", "touch", 140, 100, { buttons: 0 }),
    ]);
    expect(effects[2].commit).toBe(7);
  });
});

describe("move: a mouse press that is not decided (relative)", () => {
  it("does nothing under the tap slop", () => {
    const down = gestureStep(IDLE, ev("down", "mouse", 100), relative, ctx());
    const move = gestureStep(down.state, ev("move", "mouse", 100 + TAP_SLOP - 1), relative, ctx());
    expect(move.state).toBe(down.state);
    expect(move.effects).toEqual({});
  });
  it("becomes a drag past the slop sideways, and rates at once", () => {
    const down = gestureStep(IDLE, ev("down", "mouse", 100), relative, ctx());
    const move = gestureStep(down.state, ev("move", "mouse", 109, 3), relative, ctx());
    expect(move.state.pending).toBeNull();
    expect(move.state.drag).toEqual({ id: 1, pointer: "mouse", originX: 100, base: 5 });
    expect(move.state.undo).toBeNull();
    expect(move.effects).toEqual({ focus: true, following: true, commit: 6 });
  });
  it("ends the press without rating when it moves mostly vertically past the slop", () => {
    const { state, effects } = run(relative, [
      ev("down", "mouse", 100, 100),
      ev("move", "mouse", 102, 112),
      ev("up", "mouse", 102, 112),
    ]);
    expect(effects[1]).toEqual({ pressed: false, release: true });
    expect(effects[2]).toEqual({});
    expect(state).toEqual(IDLE);
  });
  it("rates the distance moved so far at the moment it becomes a drag", () => {
    const { effects } = run(relative, [ev("down", "mouse", 100), ev("move", "mouse", 124)]);
    expect(effects[1]).toEqual({ focus: true, following: true, commit: 7 });
  });
});

describe("move: a touch or pen that is not decided", () => {
  it("does nothing under the slop", () => {
    const down = gestureStep(IDLE, ev("down", "touch", 100, 100), absolute, ctx());
    const move = gestureStep(down.state, ev("move", "touch", 103, 103), absolute, ctx());
    expect(move.state).toBe(down.state);
    expect(move.effects).toEqual({});
  });
  it("starts a drag on a sideways move, with an undo record, and does not rate on that move", () => {
    for (const resolver of [absolute, relative]) {
      const down = gestureStep(IDLE, ev("down", "touch", 100, 100), resolver, ctx(4));
      const move = gestureStep(down.state, ev("move", "touch", 120, 101), resolver, ctx(4));
      expect(move.effects).toEqual({ capture: true, focus: true, pressed: true });
      expect(move.state.pending).toBeNull();
      expect(move.state.drag).toMatchObject({ id: 1, originX: 100, base: 4 });
      expect(move.state.undo).toEqual({ id: 1, value: 4, changed: false });
    }
  });
  it("rates from the next move", () => {
    const { effects } = run(absolute, [
      ev("down", "touch", 100, 100),
      ev("move", "touch", 120, 100),
      ev("move", "touch", 140, 100),
    ]);
    expect(effects[1].commit).toBeUndefined();
    expect(effects[2]).toEqual({ following: true, commit: 7 });
  });
  it("leaves a mostly vertical move to the browser and can no longer tap", () => {
    const down = gestureStep(IDLE, ev("down", "touch", 100, 100), absolute, ctx());
    const move = gestureStep(down.state, ev("move", "touch", 102, 130), absolute, ctx());
    expect(move.effects).toEqual({});
    expect(move.state).toEqual(IDLE);
  });
  it("lets go of a pen's capture when its move is left to the browser", () => {
    const down = gestureStep(IDLE, ev("down", "pen", 100, 100), absolute, ctx());
    const move = gestureStep(down.state, ev("move", "pen", 102, 130), absolute, ctx());
    expect(move.effects).toEqual({ release: true });
    expect(move.state).toEqual(IDLE);
  });
  it("does the same for a pen", () => {
    const down = gestureStep(IDLE, ev("down", "pen", 100, 100), relative, ctx());
    const move = gestureStep(down.state, ev("move", "pen", 130, 100), relative, ctx());
    expect(move.state.drag?.pointer).toBe("pen");
    expect(move.state.undo).not.toBeNull();
  });
  it("leaves a vertical move of a button to the browser and rates nothing at lift", () => {
    const { state, effects } = run(button, [
      ev("down", "touch", 100, 100),
      ev("move", "touch", 101, 120),
      ev("up", "touch", 101, 120),
    ]);
    expect(effects[1]).toEqual({});
    expect(effects[2]).toEqual({});
    expect(state).toEqual(IDLE);
  });
  it("leaves a sideways drag of a button to the browser and rates nothing", () => {
    const { state, effects } = run(button, [ev("down", "touch", 100, 100), ev("move", "touch", 110, 100)]);
    expect(effects[1]).toEqual({});
    expect(state).toEqual(IDLE);
  });
  it("never rates a button touch that moved 10 px sideways, even when it lifts", () => {
    const { effects } = run(button, [
      ev("down", "touch", 100, 100),
      ev("move", "touch", 110, 100),
      ev("up", "touch", 110, 100),
    ]);
    expect(effects.some((e) => e.commit !== undefined)).toBe(false);
  });
});

describe("up: a tap", () => {
  it("rates where a touch lifted (absolute)", () => {
    const { effects, state } = run(absolute, [ev("down", "touch", 100, 100), ev("up", "touch", 102, 100)]);
    expect(effects[1]).toEqual({ commit: 5, focus: true, release: true, pressed: false, following: false });
    expect(state).toEqual(IDLE);
  });
  it("does not rate a touch within the quiet time of a scroll", () => {
    const events = [ev("down", "touch", 100, 100, { at: 1000 }), ev("up", "touch", 100, 100, { at: 1050 })];
    const { effects } = run(absolute, events, ctx(null, 1000 - TAP_QUIET_MS + 1));
    expect(effects[1]).toEqual({ release: true, pressed: false, following: false });
  });
  it("rates a touch exactly the quiet time after a scroll", () => {
    const events = [ev("down", "touch", 100, 100, { at: 1000 }), ev("up", "touch", 100, 100, { at: 1050 })];
    const { effects } = run(absolute, events, ctx(null, 1000 - TAP_QUIET_MS));
    expect(effects[1].commit).toBe(5);
  });
  it("does not rate a pen that stopped a scroll either", () => {
    const events = [ev("down", "pen", 100, 100, { at: 1000 }), ev("up", "pen", 100, 100, { at: 1050 })];
    const { effects } = run(absolute, events, ctx(null, 990));
    expect(effects[1].commit).toBeUndefined();
  });
  it("calls tapAt with the lift point and the committed value (relative)", () => {
    const seen: unknown[] = [];
    const resolver: Resolver = {
      mode: "relative",
      pxPerUnit: 12,
      direction: 1,
      tapAt: (x, y, current) => {
        seen.push([x, y, current]);
        return 3;
      },
    };
    const { effects } = run(resolver, [ev("down", "touch", 100, 100), ev("up", "touch", 101, 102)], ctx(6));
    expect(seen).toEqual([[101, 102, 6]]);
    expect(effects[1]).toMatchObject({ commit: 3, focus: true });
  });
  it("rates a relative mouse click that did not move past 8 px with tapAt", () => {
    const { effects, state } = run(relative, [ev("down", "mouse", 100), ev("move", "mouse", 104), ev("up", "mouse", 104)]);
    expect(effects[2]).toEqual({ commit: 7, focus: true, release: true, pressed: false, following: false });
    expect(state).toEqual(IDLE);
  });
  it("rates nothing when tapAt gives null, but still focuses, as the dial does", () => {
    const { effects } = run(relativeNoTap, [ev("down", "touch", 100, 100), ev("up", "touch", 100, 100)]);
    expect(effects[1]).toEqual({ focus: true, release: true, pressed: false, following: false });
  });
  it("neither rates nor focuses a tapped button that stopped a scroll", () => {
    const events = [ev("down", "touch", 100, 100, { at: 1000 }), ev("up", "touch", 100, 100, { at: 1040 })];
    const { effects } = run(button, events, ctx(4, 950));
    expect(effects[1]).toEqual({ release: true, pressed: false, following: false });
  });
  it("does not apply the quiet time of a scroll to a mouse", () => {
    const { effects } = run(relative, [ev("down", "mouse", 100), ev("up", "mouse", 100)], ctx(null, 999));
    expect(effects[1].commit).toBe(7);
  });
  it("commits next(committed) for a tapped button", () => {
    const { effects } = run(button, [ev("down", "touch", 100, 100), ev("up", "touch", 100, 100)], ctx(4));
    expect(effects[1]).toMatchObject({ commit: 4.5, focus: true });
  });
});

describe("up: the end of a drag", () => {
  it("rates where it lifted", () => {
    const { effects, state } = run(absolute, [ev("down", "mouse", 100), ev("up", "mouse", 180)]);
    expect(effects[1]).toEqual({ commit: 9, focus: true, release: true, pressed: false, following: false });
    expect(state).toEqual(IDLE);
  });
  it("rates the relative distance at the lift point", () => {
    const { effects } = run(relative, [ev("down", "mouse", 0), ev("move", "mouse", 20), ev("up", "mouse", 24)], ctx());
    expect(effects[2]).toMatchObject({ commit: 7 });
  });
  it("rates a relative touch drag from the down x, from its next move on", () => {
    // Down at 100 (unrated: base 5), decided at 110, then 60 px from the down x: 5 + 60 / 12 = 10.
    const { effects } = run(relative, [
      ev("down", "touch", 100, 100),
      ev("move", "touch", 110, 100),
      ev("move", "touch", 160, 100),
    ]);
    expect(effects[1].commit).toBeUndefined();
    expect(effects[2]).toEqual({ following: true, commit: 10 });
  });
  it("commits a relative drag at lift from the base at down, not from what the moves committed", () => {
    // Down unrated (base 5). The moves commit, so the hook's record is 8 by the lift. The lift
    // 24 px right of the down x is 5 + 2 = 7, not 8 + 2.
    const down = gestureStep(IDLE, ev("down", "touch", 100, 100), relative, ctx(null));
    const decided = gestureStep(down.state, ev("move", "touch", 110, 100), relative, ctx(null));
    const moved = gestureStep(decided.state, ev("move", "touch", 136, 100), relative, ctx(null));
    expect(moved.effects.commit).toBe(8);
    const up = gestureStep(moved.state, ev("up", "touch", 124, 100), relative, ctx(8));
    expect(up.effects).toEqual({ commit: 7, focus: true, release: true, pressed: false, following: false });
  });
  it("rates the lift of a touch drag even when the quiet time of a scroll has not passed", () => {
    const { effects } = run(
      absolute,
      [ev("down", "touch", 100, 100), ev("move", "touch", 120, 100), ev("up", "touch", 160, 100)],
      ctx(null, 999),
    );
    expect(effects[2].commit).toBe(8);
  });
});

describe("up and cancel: other pointers and records", () => {
  it("does nothing when another pointer lifts", () => {
    const down = gestureStep(IDLE, ev("down", "mouse", 100), absolute, ctx());
    for (const type of ["up", "cancel"] as const) {
      const r = gestureStep(down.state, ev(type, "touch", 50, 0, { id: 2 }), absolute, ctx());
      expect(r.state).toBe(down.state);
      expect(r.effects).toEqual({});
    }
  });
  it("keeps a second pointer ignored and its up ends nothing", () => {
    const first = gestureStep(IDLE, ev("down", "touch", 100, 100), absolute, ctx());
    const ignored = gestureStep(first.state, ev("down", "touch", 30, 100, { id: 2 }), absolute, ctx());
    const up2 = gestureStep(ignored.state, ev("up", "touch", 30, 100, { id: 2 }), absolute, ctx());
    expect(up2.effects).toEqual({});
    expect(up2.state.pending?.id).toBe(1);
  });
  it("does not change the state it was given", () => {
    const down = gestureStep(IDLE, ev("down", "mouse", 100), absolute, ctx());
    const before = JSON.stringify(down.state);
    gestureStep(down.state, ev("move", "mouse", 180), absolute, ctx());
    gestureStep(down.state, ev("up", "mouse", 180), absolute, ctx());
    expect(JSON.stringify(down.state)).toBe(before);
    expect(IDLE).toEqual({ pending: null, drag: null, undo: null });
  });
});

describe("cancel", () => {
  const drag = [
    ev("down", "touch", 100, 100),
    ev("move", "touch", 120, 100),
    ev("move", "touch", 140, 100),
  ];
  it("never rates", () => {
    const { effects } = run(absolute, [...drag, ev("cancel", "touch", 180, 100)]);
    expect(effects[3].commit).toBeUndefined();
    expect(effects[3].focus).toBeUndefined();
  });
  it("puts back not rated when the drag started unrated and a move rated", () => {
    const { effects, state } = run(absolute, [...drag, ev("cancel", "touch", 140, 100)], ctx(null));
    expect(effects[3]).toEqual({ restore: { value: null }, release: true, pressed: false, following: false });
    expect(state).toEqual(IDLE);
  });
  it("puts back the earlier value when there was one", () => {
    const { effects } = run(absolute, [...drag, ev("cancel", "touch", 140, 100)], ctx(3));
    expect(effects[3].restore).toEqual({ value: 3 });
  });
  it("restores nothing when the moves rated nothing new", () => {
    // The committed value is already what the drag resolves to (7), so no move changed it.
    const { effects } = run(absolute, [...drag, ev("cancel", "touch", 140, 100)], ctx(7));
    expect(effects[3]).toEqual({ release: true, pressed: false, following: false });
  });
  it("restores nothing when no move followed the deciding one", () => {
    const { effects } = run(absolute, [drag[0], drag[1], ev("cancel", "touch", 120, 100)], ctx(null));
    expect(effects[2].restore).toBeUndefined();
  });
  it("judges changed against the committed value, not the value at down", () => {
    // Down while 4 was committed. By the later moves the hook's record already holds 7, as it does
    // after a fast drag whose renders lag, so moves to 7 changed nothing.
    const first = gestureStep(IDLE, ev("down", "touch", 100, 100), absolute, ctx(4));
    const decided = gestureStep(first.state, ev("move", "touch", 120, 100), absolute, ctx(4));
    const moved = gestureStep(decided.state, ev("move", "touch", 140, 100), absolute, ctx(7));
    expect(moved.state.undo?.changed).toBe(false);
    const moved2 = gestureStep(moved.state, ev("move", "touch", 160, 100), absolute, ctx(7));
    expect(moved2.state.undo?.changed).toBe(true);
    const cancelled = gestureStep(moved2.state, ev("cancel", "touch", 160, 100), absolute, ctx(8));
    expect(cancelled.effects.restore).toEqual({ value: 4 });
  });
  it("puts back the value before a cancelled relative touch drag, null included", () => {
    const events = [
      ev("down", "touch", 100, 100),
      ev("move", "touch", 110, 100),
      ev("move", "touch", 160, 100),
      ev("cancel", "touch", 160, 100),
    ];
    expect(run(relative, events, ctx(null)).effects[3]).toEqual({
      restore: { value: null },
      release: true,
      pressed: false,
      following: false,
    });
  });
  it("never both restores and commits", () => {
    for (const type of ["up", "cancel"] as const) {
      const { effects } = run(absolute, [...drag, ev(type, "touch", 160, 100)]);
      expect(effects[3].restore !== undefined && effects[3].commit !== undefined).toBe(false);
    }
  });
  it("restores nothing for a mouse in relative mode either", () => {
    const { effects } = run(relative, [ev("down", "mouse", 100), ev("move", "mouse", 160), ev("cancel", "mouse", 160)]);
    expect(effects[2]).toEqual({ release: true, pressed: false, following: false });
  });
  it("never restores a mouse drag", () => {
    const { effects } = run(absolute, [ev("down", "mouse", 100), ev("move", "mouse", 160), ev("cancel", "mouse", 160)]);
    expect(effects[2]).toEqual({ release: true, pressed: false, following: false });
  });
  it("ends a pending press without rating", () => {
    const { effects, state } = run(absolute, [ev("down", "touch", 100, 100), ev("cancel", "touch", 100, 100)]);
    expect(effects[1]).toEqual({ release: true, pressed: false, following: false });
    expect(state).toEqual(IDLE);
  });
});

describe("lost pointer capture", () => {
  it("clears a pending press without releasing", () => {
    const { state, effects } = run(absolute, [ev("down", "touch", 100, 100), ev("lost", "touch", 100, 100)]);
    expect(state).toEqual(IDLE);
    expect(effects[1]).toEqual({});
  });
  it("lowers the pressed flag of a relative mouse that was still pending", () => {
    const { state, effects } = run(relative, [ev("down", "mouse", 100), ev("lost", "mouse", 100)]);
    expect(state).toEqual(IDLE);
    expect(effects[1]).toEqual({ pressed: false });
  });
  it("ends a drag, lowers both flags and does not release", () => {
    const { state, effects } = run(absolute, [ev("down", "mouse", 100), ev("lost", "mouse", 100)]);
    expect(state).toEqual(IDLE);
    expect(effects[1]).toEqual({ pressed: false, following: false });
    expect(effects[1].release).toBeUndefined();
  });
  it("forgets the undo record too, so a later cancel restores nothing", () => {
    const { state } = run(absolute, [
      ev("down", "touch", 100, 100),
      ev("move", "touch", 120, 100),
      ev("move", "touch", 140, 100),
      ev("lost", "touch", 140, 100),
    ]);
    expect(state.undo).toBeNull();
    expect(state.drag).toBeNull();
  });
  it("ignores a capture lost by a part inside the input, and the drag goes on to rate", () => {
    // What a browser sends when a finger lands on the thumb and then drags: the thumb loses its
    // implicit capture to the input, and that event bubbles up to the input.
    for (const resolver of [absolute, relative]) {
      const { state, effects } = run(resolver, [
        ev("down", "touch", 100, 100),
        ev("move", "touch", 110, 100),
        ev("lost", "touch", 110, 100, { fromChild: true }),
        ev("move", "touch", 160, 100),
        ev("up", "touch", 160, 100),
      ]);
      expect(effects[2]).toEqual({});
      expect(effects[3].commit).toBe(resolver === absolute ? 8 : 10);
      expect(effects[4].commit).toBe(resolver === absolute ? 8 : 10);
      expect(state).toEqual(IDLE);
    }
  });
  it("keeps a pen pending when a part inside the input loses its capture on the way down", () => {
    const { effects } = run(button, [
      ev("down", "pen", 100, 100),
      ev("lost", "pen", 100, 100, { fromChild: true }),
      ev("up", "pen", 100, 100),
    ]);
    expect(effects[2].commit).toBe(5);
  });
  it("ignores another pointer", () => {
    const down = gestureStep(IDLE, ev("down", "mouse", 100), absolute, ctx());
    const lost = gestureStep(down.state, ev("lost", "mouse", 100, 0, { id: 2 }), absolute, ctx());
    expect(lost.state).toBe(down.state);
    expect(lost.effects).toEqual({});
  });
});
