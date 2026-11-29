"use client";

import { useRef, type CSSProperties } from "react";
import { formatValue, knobAngle, valueFromKnobPoint } from "@/lib/slider";
import { SliderTile } from "./SliderTile";
import { useRatingGesture, type SliderProps } from "./useRatingGesture";
import styles from "./KnobSlider.module.css";

// Numbers written into attributes and inline styles are rounded to two decimals, so the server
// and the browser render the same text. "+ 0" turns -0 into 0.
const round2 = (n: number) => Math.round(n * 100) / 100 + 0;

// The ring, from -135 degrees to +135 degrees through the top, radius 40 around (50, 50), in a
// viewBox of 100.
const ARC = "M21.72 78.28 A40 40 0 1 1 78.28 78.28";
// The cap in the middle, in the same units. A tap on it rates nothing, so the dead zone of a tap
// is exactly the drawn cap.
const CAP_R = 27;

/**
 * D · Knob. A ring with a 270 degree sweep around a cap that shows the number. It is a
 * relative control: the value follows the sideways distance dragged (12 px to a unit), so
 * precision does not depend on the width. A mouse starts rating after it has moved 8 px, a
 * finger after a sideways move of 8 px (a vertical swipe scrolls the dialog), and a click or a
 * tap without a move rates the angle it lands on. A tap on the cap does nothing.
 */
export function KnobSlider(props: SliderProps) {
  // The element the zone tremble and bounce play on (a child of the input, which must not move).
  const fx = useRef<HTMLDivElement>(null);
  const g = useRatingGesture(props, fx);
  const { value, rated, pressed, following } = g;

  const cls = (...names: (string | false)[]) => names.filter(Boolean).join(" ");

  return (
    <SliderTile gesture={g} {...props} styleName="knob" tag="D · Knob" showValue={false}>
      <div
        className={styles.input}
        data-slider-input="main"
        {...g.bind({
          mode: "relative",
          pxPerUnit: 12,
          direction: 1,
          // The svg fills the input and draws its square viewBox at the shorter side, centred, so
          // the centre of the input is the centre of the knob and 100 units are that side. The
          // cap is a dead zone, and so are the gap at the bottom and everything outside the knob's square (beside it on a
          // wide tile, where nothing is drawn): only a tap on the ring, or just around it, rates.
          tapAt: (p) => {
            const size = Math.min(p.rect.width, p.rect.height);
            const centre = { x: p.rect.left + p.rect.width / 2, y: p.rect.top + p.rect.height / 2 };
            const dx = p.x - centre.x;
            const dy = p.y - centre.y;
            if (Math.hypot(dx, dy) > size / 2) return null;
            // The open gap at the bottom of the ring (within 45 degrees of straight down) shows no
            // value, so a tap there rates nothing rather than one of the two ends.
            if (dy > 0 && Math.abs(dx) < dy) return null;
            return valueFromKnobPoint(centre, { x: p.x, y: p.y }, (CAP_R / 100) * size);
          },
        })}
      >
        <span className={styles.chevron} aria-hidden="true">
          ‹
        </span>
        <div ref={fx} className={styles.fx}>
          <svg viewBox="0 0 100 100" aria-hidden="true" className={styles.svg}>
            <path d={ARC} className={cls(styles.track, !rated && styles.trackUnrated)} />
            {value !== null ? (
              <path
                d={ARC}
                pathLength={100}
                className={cls(styles.arc, following && styles.following)}
                style={{ strokeDasharray: `${round2(value * 10)} 100` }}
              />
            ) : null}
            <circle cx={50} cy={50} r={CAP_R} className={cls(styles.cap, pressed && styles.capPressed)} />
            {/* The notch is drawn around the origin and its CSS transform carries the move to the
                centre as well, so the rotation origin is the same in every browser (as the
                dial's beam). */}
            {value !== null ? (
              <g
                className={cls(styles.notch, following && styles.following)}
                style={{ transform: `translate(50px, 50px) rotate(${round2(knobAngle(value))}deg)` } as CSSProperties}
              >
                {/* In the gap between the cap (27) and the inner edge of the ring (35.5), so it
                    never meets the number in the cap. */}
                <line x1={0} y1={-33} x2={0} y2={-30} />
              </g>
            ) : null}
          </svg>
          <span className={cls(styles.number, !rated && styles.numberUnrated)}>
            {value === null ? "–" : formatValue(value)}
          </span>
        </div>
        <span className={styles.chevron} aria-hidden="true">
          ›
        </span>
      </div>
    </SliderTile>
  );
}
