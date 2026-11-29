"use client";

import { useLayoutEffect, useRef, useState } from "react";
import type { CSSProperties, KeyboardEvent, PointerEvent } from "react";
import {
  MAX,
  MIN,
  angleForValue,
  bandFor,
  captionFor,
  beamShape,
  dialColour,
  entersZone,
  zoneFor,
  type Scale,
  type Zone,
  classifyTouch,
  keyStep,
  tapCounts,
  valueFromPoint,
} from "@/lib/dial";
import styles from "./BeamDial.module.css";

const CX = 100;
const CY = 100;
const R = 80;
const BAND_R = 68;
// The band is invisible, so it can be as thick as the finger needs. 64 units is about 28px when
// the dial renders 90px wide (a narrow phone); the old 36 was only about 16px.
const BAND_WIDTH = 64;
const BEAM_LENGTH = 74;
const TICK_COUNT = 21;
const TAP_SLOP = 8; // px a finger may move and still count as a tap
const STAGGER_MS = 4; // 20 ticks x 4ms = 80ms, plus the 300ms transition: under 400ms

// Rounded to two decimals: the server and the browser may differ in the last digit of a
// cosine, and the drawing they each render has to be the same text.
function polar(radius: number, value: number) {
  const a = (angleForValue(value) * Math.PI) / 180;
  const round = (n: number) => Math.round(n * 100) / 100;
  return { x: round(CX + radius * Math.cos(a)), y: round(CY + radius * Math.sin(a)) };
}

function wedge(halfWidth: number, length: number): string {
  const h = (halfWidth * Math.PI) / 180;
  const x = (length * Math.cos(h)).toFixed(2);
  const y = (length * Math.sin(h)).toFixed(2);
  return `M0 0 L${x} -${y} L${x} ${y} Z`;
}

const ARC_PATH = (() => {
  const a = polar(BAND_R, MIN);
  const b = polar(BAND_R, MAX);
  return `M${a.x} ${a.y} A${BAND_R} ${BAND_R} 0 0 1 ${b.x} ${b.y}`;
})();

const TICKS = Array.from({ length: TICK_COUNT }, (_, i) => {
  const v = i / 2;
  const len = v % 5 === 0 ? 14 : Number.isInteger(v) ? 10 : 6;
  return { v, from: polar(R, v), to: polar(R - len, v) };
});

const LABELS = [
  { text: "0", x: 9, y: 104 },
  { text: "5", x: 100, y: 11 },
  { text: "10", x: 191, y: 104 },
];

// Ms after a scroll in which a tap does not rate. A fling sends a scroll event about every
// frame, so its last one is always well inside this.
const TAP_QUIET_MS = 150;
let lastScrollAt = -Infinity;
// Scroll events do not bubble, so one listener on the document in the capture phase sees scrolls
// of the page and of every element that scrolls on its own (a dialog, later). It is installed
// when the module loads because it must already be listening when the scroll happens, before any
// finger touches a dial. One listener serves every dial. The guard is for the server render.
if (typeof document !== "undefined") {
  document.addEventListener(
    "scroll",
    () => {
      lastScrollAt = performance.now();
    },
    { capture: true, passive: true },
  );
}

function format(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(1);
}

export function BeamDial(props: {
  id: string;
  label: string;
  hint: string;
  value: number | null;
  /** Null only when a cancelled touch or pen drag puts the dial back to not rated. */
  onChange: (value: number | null) => void;
  /** Which words describe the value: "hardness" for difficulty and exam level. */
  scale?: Scale;
  /** Own lines for the lowest and highest band; the screen-reader text keeps the plain word. */
  ends?: { low: string; high: string };
}) {
  const { id, label, hint, value, onChange, scale = "quality", ends } = props;
  const [pressed, setPressed] = useState(false);
  const [following, setFollowing] = useState(false);
  const svgRef = useRef<SVGSVGElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  // The group that is shaken or bounced. The svg and the band must never move, because pointer
  // positions are measured from the svg, so the effects play on this group instead.
  const fxRef = useRef<SVGGElement>(null);

  const rated = value !== null;
  const labelId = `${id}-label`;
  const hintId = `${id}-hint`;

  // The value as last committed. React batches the updates of a fast drag, so a second move
  // can arrive before the new value has rendered; this record is current at once, so the dial
  // enters its zone only once. A value the parent sets takes over after each render.
  const committed = useRef(value);
  useLayoutEffect(() => {
    committed.current = value;
  }, [value]);

  function commit(next: number | null) {
    if (next === null) return;
    const previous = committed.current;
    if (previous !== null && next === previous) return;
    committed.current = next;
    // Only a user action gets here, so a value that the parent sets never plays an effect. A
    // first rating that lands in the zone (a first tap at 10) plays it too.
    if (entersZone(previous, next, scale)) playZoneEffect(zoneFor(next, scale));
    onChange(next);
  }

  // A short tremble when the dial reaches the extreme zone, a small bounce at the top. The
  // animation is played with the Web Animations API and not restarted by a key, because a
  // remount in the middle of a drag would drop the pointer capture.
  function playZoneEffect(zone: Zone | null) {
    if (zone === null) return;
    // With reduced motion the colour alone says it: no tremble, no bounce and no buzz.
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    // A phone only vibrates once the page has had a tap or a key press; before that (a first
    // gesture that is a drag) the call is refused with a console warning, so it is not made.
    // iPhones cannot vibrate from a web page at all.
    if (
      zone === "extreme" &&
      typeof navigator.vibrate === "function" &&
      navigator.userActivation?.hasBeenActive !== false
    ) {
      navigator.vibrate([12, 40, 12]);
    }
    const el = fxRef.current;
    if (!el || typeof el.animate !== "function") return;
    if (zone === "extreme") {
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

  function fromEvent(e: PointerEvent): number | null {
    const svg = svgRef.current;
    if (!svg) return null;
    const rect = svg.getBoundingClientRect();
    const scale = rect.width / 200;
    return valueFromPoint(
      { x: rect.left + CX * scale, y: rect.top + CY * scale },
      { x: e.clientX, y: e.clientY },
    );
  }

  // A finger that lands on the arc may only be scrolling the page, which must not count as a
  // rating. So for touch nothing happens on pointer down: a tap (little movement) or a
  // sideways drag rates, and an upward or downward swipe is left to the browser to scroll
  // (the band allows vertical panning). A pen pans the page like a finger, so it follows the
  // same rules. A mouse rates at once.
  const touchStart = useRef<{ id: number; x: number; y: number; at: number } | null>(null);
  // The pointer of the drag along the arc that is under way, or null. We keep our own record
  // because hasPointerCapture is no use here: browsers capture touch pointers implicitly on
  // pointer down, so it is already true on the first move of a scroll swipe. It is tied to one
  // pointer, so a second finger on the band never moves the dial.
  const dragging = useRef<number | null>(null);
  // The value a touch or pen drag started from, so that if the browser takes the gesture over to
  // scroll (it can still do so after we classed it as a drag) the dial can be put back exactly as
  // it was, unrated included. `changed` is set once a move of this drag has rated.
  const undo = useRef<{ id: number; value: number | null; changed: boolean } | null>(null);

  // A mouse rates where it presses. A touch or pen drag rates only from its next move on: the
  // move that decided it was a drag might still turn into a scroll of the page, and a scroll
  // must leave the dial as it was. So a touch or pen drag rates live from its next move, and if
  // the browser cancels it to scroll, `release` puts back the value from before the drag.
  function startDrag(e: PointerEvent<SVGPathElement>, rateNow: boolean) {
    dragging.current = e.pointerId;
    undo.current = rateNow ? null : { id: e.pointerId, value, changed: false };
    e.currentTarget.setPointerCapture(e.pointerId);
    wrapRef.current?.focus({ preventScroll: true });
    setPressed(true);
    if (rateNow) commit(fromEvent(e));
  }

  function onPointerDown(e: PointerEvent<SVGPathElement>) {
    // Only the main button rates: not the right mouse button, nor a pen's barrel button (2) or
    // eraser (5). A finger has no buttons to tell apart.
    if (e.pointerType !== "touch" && e.button !== 0) return;
    // A second pointer (another finger, or the mouse of a touchscreen laptop), while one drags
    // or is still being decided, is ignored.
    if (dragging.current !== null || touchStart.current !== null) return;
    if (e.pointerType === "touch" || e.pointerType === "pen") {
      // The browser's implicit capture is kept: it sends this finger's moves here even when it
      // slides off the band, so the gesture is always decided. It does not stop the page from
      // scrolling: a vertical swipe ends in pointercancel.
      // The pen of a graphics tablet is not captured that way, so it is captured here: without
      // it, a pen that slides off the band and lifts would leave its record behind for good.
      if (e.pointerType === "pen") e.currentTarget.setPointerCapture(e.pointerId);
      touchStart.current = { id: e.pointerId, x: e.clientX, y: e.clientY, at: performance.now() };
      return;
    }
    startDrag(e, true);
  }

  function onPointerMove(e: PointerEvent<SVGPathElement>) {
    if (dragging.current !== null) {
      if (e.pointerId !== dragging.current) return;
      setFollowing(true);
      const next = fromEvent(e);
      // Marked only when the move really rates, so a cancel after moves that rated nothing new
      // does not call onChange at all. It compares with the value as last committed, the same
      // test commit() makes: the prop can lag behind a fast drag whose updates have not rendered.
      if (undo.current?.id === e.pointerId && next !== null && next !== committed.current) {
        undo.current.changed = true;
      }
      commit(next);
      return;
    }
    const start = touchStart.current;
    if (!start || start.id !== e.pointerId) return;
    const kind = classifyTouch(e.clientX - start.x, e.clientY - start.y, TAP_SLOP);
    if (kind === "undecided") return;
    touchStart.current = null; // decided: it can no longer become a tap
    if (kind === "drag") startDrag(e, false); // sideways: a drag along the arc
    // "scroll": leave it to the browser; nothing is rated
  }

  function release(e: PointerEvent<SVGPathElement>) {
    // Each record is cleared only by its own pointer: another pointer lifting must not end the
    // drag or the undecided touch, or rate, and must not leave a record behind either.
    const start = touchStart.current;
    const tapped = start?.id === e.pointerId;
    const dragged = dragging.current === e.pointerId;
    if (!tapped && !dragged) return;
    // Only a cancelled drag that has already rated needs putting back.
    const restore =
      dragged && e.type === "pointercancel" && undo.current?.id === e.pointerId && undo.current.changed
        ? undo.current
        : null;
    if (tapped) touchStart.current = null;
    if (dragged) {
      dragging.current = null;
      undo.current = null;
    }
    // A finger put down to stop a scrolling page is not a tap that rates.
    const stoppedScroll = tapped && start !== null && !tapCounts(start.at, lastScrollAt, TAP_QUIET_MS);
    // A tap (the finger went down and up without moving far) rates where it lifted, and so does
    // the end of a drag, which may have been too short for a move of its own to rate. A cancel
    // (the browser taking over to scroll) never rates.
    if (e.type === "pointerup" && !stoppedScroll) {
      wrapRef.current?.focus({ preventScroll: true });
      commit(fromEvent(e));
    }
    // A touch or pen drag that the browser cancelled to scroll puts back the value from before it.
    // This calls onChange directly: commit() cannot pass null, and the zone effects played in
    // commit() must not play for a restore. `committed` is set here too: if the cancel arrives
    // before the last move's value has rendered, the prop ends where it already was, so the layout
    // effect that syncs `committed` does not run, and it would keep the dragged value; the next tap
    // at that same value would then be dropped as no change, and a zone entered again would not
    // play its effect. A tremble or bounce from the drag that is still playing is stopped, so the
    // dial does not shake while it shows the value it went back to. (Those animations hold no end
    // state, so even unstopped they leave nothing behind.)
    if (restore) {
      committed.current = restore.value;
      for (const animation of fxRef.current?.getAnimations?.() ?? []) animation.cancel();
      onChange(restore.value);
    }
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    setPressed(false);
    setFollowing(false);
  }

  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    // With Alt, Ctrl or Cmd the arrows are the browser's own shortcuts (back, forward).
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    const next = keyStep(value, e.key);
    if (next === null) return;
    e.preventDefault();
    commit(next);
  }

  const shape = beamShape(value ?? 0);
  const zone = zoneFor(value, scale);
  const tileClass = [
    styles.tile,
    pressed ? styles.pressed : "",
    rated ? "" : styles.unrated,
    zone === "extreme" ? styles.extreme : "",
  ]
    .filter(Boolean)
    .join(" ");
  // The colour of the value, which the ticks, the beam, the lamp and the number all use.
  const tileStyle = value === null ? undefined : ({ "--tone": dialColour(value, scale) } as CSSProperties);

  return (
    <div className={tileClass} style={tileStyle}>
      <div className={styles.label} id={labelId}>
        {label}
      </div>
      <div className={styles.hint} id={hintId}>
        {hint}
      </div>
      <div
        ref={wrapRef}
        className={styles.dial}
        role="slider"
        tabIndex={0}
        aria-labelledby={labelId}
        aria-describedby={hintId}
        aria-valuemin={MIN}
        aria-valuemax={MAX}
        // A slider must have a value: unrated, it is the middle, where the needle rests, and the
        // valuetext below says "Not rated yet", which is what screen readers announce.
        aria-valuenow={value ?? 5}
        aria-valuetext={value === null ? "Not rated yet" : `${format(value)} out of 10, ${bandFor(value, scale)}`}
        onKeyDown={onKeyDown}
      >
        <svg ref={svgRef} className={styles.svg} viewBox="0 0 200 116" aria-hidden="true">
          <g ref={fxRef} className={styles.fx}>
            {TICKS.map((t, i) => {
              const lit = value !== null && t.v <= value;
              return (
                <line
                  key={t.v}
                  className={lit ? `${styles.tick} ${styles.lit}` : styles.tick}
                  style={{ transitionDelay: lit ? `${i * STAGGER_MS}ms` : "0ms" }}
                  x1={t.from.x}
                  y1={t.from.y}
                  x2={t.to.x}
                  y2={t.to.y}
                />
              );
            })}
            {LABELS.map((l) => (
              <text key={l.text} className={styles.tickLabel} x={l.x} y={l.y} textAnchor="middle">
                {l.text}
              </text>
            ))}
            {/* The beam rotates around the lamp. Its CSS transform carries the move to the lamp
                as well, so the rotation origin is the same in every browser. */}
            {value === null ? (
                <g className={styles.ghost}>
                  <path d={wedge(10, BEAM_LENGTH)} className={styles.ghostWedge} />
                </g>
              ) : (
                <g
                  className={following ? `${styles.beam} ${styles.follow}` : styles.beam}
                  style={{ transform: `translate(${CX}px, ${CY}px) rotate(${angleForValue(value)}deg)` }}
                >
                  <path
                    d={wedge(shape.halfWidth, BEAM_LENGTH)}
                    className={styles.wedge}
                    style={{ fill: "var(--tone)", fillOpacity: shape.opacity }}
                  />
                  <path
                    d={wedge(shape.halfWidth / 2, BEAM_LENGTH)}
                    className={styles.wedge}
                    style={{ fill: "var(--tone)", fillOpacity: Math.min(1, shape.opacity + 0.1) }}
                  />
                </g>
              )}
            <g transform={`translate(${CX} ${CY})`}>
              <rect className={styles.base} x={-10} y={0} width={20} height={8} rx={2} />
              {value === MAX ? <circle className={styles.shine} r={7} /> : null}
              <circle className={styles.lamp} r={6} />
            </g>
          </g>
          <path
            className={styles.band}
            d={ARC_PATH}
            strokeWidth={BAND_WIDTH}
            fill="none"
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={release}
            onPointerCancel={release}
            onLostPointerCapture={(e) => {
              // The browser took the pointer away without an up or a cancel: the drag, or the
              // touch that was still being decided, is over.
              if (touchStart.current?.id === e.pointerId) touchStart.current = null;
              if (e.pointerId !== dragging.current) return;
              dragging.current = null;
              undo.current = null;
              setPressed(false);
              setFollowing(false);
            }}
          />
        </svg>
        <div className={styles.readout}>
          <span key={value ?? "none"} className={rated ? `${styles.value} ${styles.pop}` : styles.value}>
            {value === null ? "–" : format(value)}
          </span>
          <span className={styles.caption}>{value === null ? "Drag to rate" : captionFor(value, scale, ends)}</span>
        </div>
      </div>
    </div>
  );
}
