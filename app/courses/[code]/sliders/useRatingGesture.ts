"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { KeyboardEvent, PointerEvent, RefObject } from "react";
import { MAX, MIN, entersZone, keyStep, zoneFor, type Scale, type Zone } from "@/lib/dial";
import {
  IDLE,
  blocksTouchScroll,
  gestureStep,
  type GestureEffects,
  type GestureEvent,
  type GestureState,
  type PointerKind,
  type Resolver,
} from "@/lib/rating-gesture";
import { valueText } from "@/lib/slider";

export type SliderProps = {
  id: string; // "rate-difficulty", "rate-<lecturerId>-engagement"
  label: string;
  hint: string;
  value: number | null;
  /** Null only when a cancelled touch or pen drag puts the control back to not rated. */
  onChange: (value: number | null) => void;
  scale?: Scale; // default "quality"
  ends?: { low: string; high: string };
};

/** A pointer position and the bounding box of the input element (event.currentTarget), measured at the event. */
export type PointerSample = { x: number; y: number; rect: DOMRect };

export type InputSpec = { valueAt: (p: PointerSample) => number | null };

export type InputHandlers = {
  onPointerDown: (e: PointerEvent<HTMLElement>) => void;
  onPointerMove: (e: PointerEvent<HTMLElement>) => void;
  onPointerUp: (e: PointerEvent<HTMLElement>) => void;
  onPointerCancel: (e: PointerEvent<HTMLElement>) => void;
  onLostPointerCapture: (e: PointerEvent<HTMLElement>) => void;
};

export type SliderElementProps = {
  id: string;
  role: "slider";
  tabIndex: 0;
  "aria-labelledby": string; // `${id}-label`
  "aria-describedby": string; // `${id}-hint`
  "aria-valuemin": number; // MIN
  "aria-valuemax": number; // MAX
  "aria-valuenow": number; // value ?? 5
  "aria-valuetext": string; // valueText(value, scale)
  onKeyDown: (e: KeyboardEvent<HTMLDivElement>) => void;
};

export type RatingGesture = {
  value: number | null;
  scale: Scale;
  rated: boolean;
  zone: Zone | null; // zoneFor(value, scale)
  pressed: boolean; // a pointer is down on the control
  following: boolean; // a drag is rating live: the face turns its position transitions off
  sliderProps: SliderElementProps;
  /** The pointer handlers for the input element. One pointer at a time. */
  bind: (spec: InputSpec) => InputHandlers;
};

// The time of the last scroll anywhere. Scroll events do not bubble, so one listener on the
// document in the capture phase sees scrolls of the page and of every element that scrolls on
// its own (a dialog, later). It is installed when the module loads because it must already be
// listening when the scroll happens, before any finger touches a control. One listener serves
// every control. The guard is for the server render.
let lastScrollAt = -Infinity;
if (typeof document !== "undefined") {
  document.addEventListener(
    "scroll",
    () => {
      lastScrollAt = performance.now();
    },
    { capture: true, passive: true },
  );
}

/** What the browser calls a pointer, narrowed to the three kinds the rules know. */
function pointerKind(type: string): PointerKind {
  return type === "touch" || type === "pen" ? type : "mouse";
}

/**
 * Everything the pointer and the keyboard do to a rating control: the pointer rules in
 * lib/rating-gesture.ts, the keys, the zone effects and the aria values. The control
 * (FaceSlider) supplies only what it draws and where on it a pointer means which value.
 *
 * `fx` is the control's own ref to the element the tremble and the bounce play on. It must be a
 * child of the input element, never the input element or an ancestor of it: pointer positions
 * are measured from the input element, which must not move.
 *
 * `input` is the control's ref to the input element itself. The hook listens to `touchmove` on
 * it, which React's own onTouchMove cannot do: that one is passive and cannot stop a scroll.
 *
 * What this returns holds no ref, on purpose. The React compiler's lint treats an object as a
 * ref once any part of it is used as one (passed to `ref=`), and then flags every later read of
 * it during render (`g.rated`, `g.bind(…)`). So the control owns the fx ref and passes it in, and
 * the role="slider" element is found from the event (`closest`) instead of through a ref. The
 * refs this hook keeps (`stateRef`, `committed`, `fx`) are read only inside event handlers and
 * effects; `bind()` only creates the handlers.
 */
export function useRatingGesture(
  props: SliderProps,
  fx: RefObject<Element | null>,
  input: RefObject<HTMLElement | null>,
): RatingGesture {
  const { id, value, onChange, scale = "quality" } = props;
  const [pressed, setPressed] = useState(false);
  const [following, setFollowing] = useState(false);
  const stateRef = useRef<GestureState>(IDLE);

  const rated = value !== null;
  const zone = zoneFor(value, scale);

  // The value as last committed. React batches the updates of a fast drag, so a second move
  // can arrive before the new value has rendered; this record is current at once, so the
  // control enters its zone only once. A value the parent sets takes over after each render.
  const committed = useRef(value);
  useLayoutEffect(() => {
    committed.current = value;
  }, [value]);

  // Once a touch or pen drag is clearly sideways (see blocksTouchScroll), the browser must not
  // pan under the finger: a non-passive touchmove that cancels the scroll keeps the drag with
  // the control. A vertical swipe, or a drag at a slant, is not blocked, so it still scrolls.
  // The pointermove of a move comes before its touchmove, so the state is already up to date.
  useEffect(() => {
    const el = input.current;
    if (!el) return;
    function onTouchMove(event: TouchEvent) {
      if (event.cancelable && blocksTouchScroll(stateRef.current)) event.preventDefault();
    }
    el.addEventListener("touchmove", onTouchMove, { passive: false });
    return () => el.removeEventListener("touchmove", onTouchMove);
  }, [input]);

  function commit(next: number) {
    const previous = committed.current;
    if (previous !== null && next === previous) return;
    committed.current = next;
    // Only a user action gets here, so a value that the parent sets never plays an effect. A
    // first rating that lands in the zone (a first tap at 10) plays it too.
    if (entersZone(previous, next, scale)) playZoneEffect(zoneFor(next, scale));
    onChange(next);
  }

  // A short tremble when the control reaches the extreme zone, a small bounce at the top. The
  // animation is played with the Web Animations API and not restarted by a key, because a
  // remount in the middle of a drag would drop the pointer capture.
  function playZoneEffect(zoneReached: Zone | null) {
    if (zoneReached === null) return;
    // With reduced motion the colour alone says it: no tremble, no bounce and no buzz.
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    // A phone only vibrates once the page has had a tap or a key press; before that (a first
    // gesture that is a drag) the call is refused with a console warning, so it is not made.
    // iPhones cannot vibrate from a web page at all.
    if (
      zoneReached === "extreme" &&
      typeof navigator.vibrate === "function" &&
      navigator.userActivation?.hasBeenActive !== false
    ) {
      navigator.vibrate([12, 40, 12]);
    }
    const el = fx.current;
    if (!el || typeof el.animate !== "function") return;
    if (zoneReached === "extreme") {
      const x = [0, -1.5, 1.5, -1, 1, 0];
      el.animate(
        x.map((n) => ({ transform: `translateX(${n}px)` })),
        { duration: 320, easing: "ease-out" },
      );
    } else {
      el.animate(
        [1, 1.06, 0.98, 1.01, 1].map((n) => ({ transform: `scale(${n})` })),
        { duration: 500, easing: "ease-out" },
      );
    }
  }

  function applyEffects(e: PointerEvent<HTMLElement>, effects: GestureEffects) {
    if (effects.capture) e.currentTarget.setPointerCapture(e.pointerId);
    // Every input element sits inside the tile's role="slider" element.
    if (effects.focus) e.currentTarget.closest<HTMLElement>('[role="slider"]')?.focus({ preventScroll: true });
    if (effects.commit !== undefined) commit(effects.commit);
    // A touch or pen drag that the browser cancelled to scroll puts back the value from before
    // it. This calls onChange directly: commit() cannot pass null, and the zone effects played in
    // commit() must not play for a restore. `committed` is set here too: if the cancel arrives
    // before the last move's value has rendered, the prop ends where it already was, so the
    // layout effect that syncs `committed` does not run, and it would keep the dragged value;
    // the next tap at that same value would then be dropped as no change, and a zone entered
    // again would not play its effect. A tremble or bounce from the drag that is still playing
    // is stopped, so the control does not shake while it shows the value it went back to. (Those
    // animations hold no end state, so even unstopped they leave nothing behind.)
    if (effects.restore) {
      committed.current = effects.restore.value;
      for (const animation of fx.current?.getAnimations?.() ?? []) animation.cancel();
      onChange(effects.restore.value);
    }
    if (effects.release && e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    if (effects.pressed !== undefined) setPressed(effects.pressed);
    if (effects.following !== undefined) setFollowing(effects.following);
  }

  // `measure` gives the input element's box at this event. It is called only when a value is
  // worked out, at most once per event: a hover move over the control reads no layout.
  function resolverFor(spec: InputSpec, measure: () => DOMRect): Resolver {
    let rect: DOMRect | null = null;
    const sample = (x: number, y: number): PointerSample => ({ x, y, rect: (rect ??= measure()) });
    return { at: (x, y) => spec.valueAt(sample(x, y)) };
  }

  function handle(type: GestureEvent["type"], spec: InputSpec, e: PointerEvent<HTMLElement>) {
    const event: GestureEvent = {
      type,
      id: e.pointerId,
      pointer: pointerKind(e.pointerType),
      button: e.button,
      buttons: e.buttons,
      ctrlKey: e.ctrlKey,
      x: e.clientX,
      y: e.clientY,
      at: performance.now(),
      // A capture lost by a part inside the input element, bubbled up to it (see onLost).
      fromChild: e.target !== e.currentTarget,
    };
    // The box is measured at this event (when it is needed), so the resolver never uses a stale one.
    const target = e.currentTarget;
    const resolver = resolverFor(spec, () => target.getBoundingClientRect());
    const step = gestureStep(stateRef.current, event, resolver, {
      committed: committed.current,
      lastScrollAt,
    });
    stateRef.current = step.state;
    applyEffects(e, step.effects);
  }

  function bind(spec: InputSpec): InputHandlers {
    return {
      onPointerDown: (e) => handle("down", spec, e),
      onPointerMove: (e) => handle("move", spec, e),
      onPointerUp: (e) => handle("up", spec, e),
      onPointerCancel: (e) => handle("cancel", spec, e),
      onLostPointerCapture: (e) => handle("lost", spec, e),
    };
  }

  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    // With Alt, Ctrl or Cmd the arrows are the browser's own shortcuts (back, forward).
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    // From the value as last committed, not the prop: a key can land before a pointer's last
    // commit has rendered, and the step must start from what was rated.
    const next = keyStep(committed.current, e.key);
    if (next === null) return;
    e.preventDefault();
    commit(next);
  }

  return {
    value,
    scale,
    rated,
    zone,
    pressed,
    following,
    sliderProps: {
      id,
      role: "slider",
      tabIndex: 0,
      "aria-labelledby": `${id}-label`,
      "aria-describedby": `${id}-hint`,
      "aria-valuemin": MIN,
      "aria-valuemax": MAX,
      // A slider must have a value: unrated, it is the middle, and the valuetext says "Not
      // rated yet", which is what screen readers announce.
      "aria-valuenow": value ?? 5,
      "aria-valuetext": valueText(value, scale),
      onKeyDown,
    },
    bind,
  };
}
