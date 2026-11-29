"use client";

import { useRef, type CSSProperties } from "react";
import { MAX } from "@/lib/dial";
import { UNRATED_BASE, formatValue, valueFromDrag } from "@/lib/slider";
import { SliderTile } from "./SliderTile";
import { useRatingGesture, type SliderProps } from "./useRatingGesture";
import styles from "./TapeSlider.module.css";

const PX_PER_UNIT = 20;
// The width of the fade at each side of the window, as in TapeSlider.module.css.
const FADE = 16;
// A tick every half unit: 0, 0.5 … 10.
const TICKS = Array.from({ length: MAX * 2 + 1 }, (_, i) => i);

/**
 * E · Tape. A ruler tape slides under a fixed needle and the value stands large above it. It is
 * a relative control: the tape follows the finger, so dragging right brings smaller numbers to
 * the needle (direction -1), 20 px to a unit. A mouse starts rating after 8 px of movement, a
 * finger after a sideways move of 8 px (a vertical swipe scrolls the dialog). A click or a tap
 * without a move rates the tick under it; on the needle itself it rates what the needle shows
 * (5 when nothing is rated yet).
 */
export function TapeSlider(props: SliderProps) {
  // The element the zone tremble and bounce play on (a child of the input, which must not move).
  const fx = useRef<HTMLDivElement>(null);
  const g = useRatingGesture(props, fx);
  const { value, rated, following } = g;
  const shown = value ?? UNRATED_BASE;

  const cls = (...names: (string | false)[]) => names.filter(Boolean).join(" ");

  return (
    <SliderTile gesture={g} {...props} styleName="tape" tag="E · Tape" showValue={false}>
      <div className={styles.wrap}>
        <span className={cls(styles.number, !rated && styles.numberUnrated)}>
          {value === null ? "–" : formatValue(value)}
        </span>
        <div
          className={styles.input}
          data-slider-input="main"
          {...g.bind({
            mode: "relative",
            pxPerUnit: PX_PER_UNIT,
            direction: -1,
            // The needle is at the centre of the input, so the distance from it is how many
            // units away the tick under the pointer is. A tap in the fade at either side is
            // taken at the edge of the clear part, so it never rates a tick the eye cannot see.
            tapAt: (p, current) => {
              const x = Math.min(p.rect.right - FADE, Math.max(p.rect.left + FADE, p.x));
              return valueFromDrag(current ?? UNRATED_BASE, x - (p.rect.left + p.rect.width / 2), PX_PER_UNIT, 1);
            },
          })}
        >
          <div ref={fx} className={styles.fx}>
            <div
              className={cls(styles.strip, !rated && styles.stripUnrated, following && styles.following)}
              style={{ "--v": shown } as CSSProperties}
            >
              {TICKS.map((i) => (
                <span key={i} className={i % 2 === 0 ? styles.tick : `${styles.tick} ${styles.half}`} style={{ left: `${i * 10}px` }} />
              ))}
              {TICKS.filter((i) => i % 2 === 0).map((i) => (
                <span key={i} className={styles.label} style={{ left: `${i * 10}px` }}>
                  {i / 2}
                </span>
              ))}
            </div>
          </div>
          <div className={cls(styles.needle, !rated && styles.needleUnrated)} />
        </div>
      </div>
    </SliderTile>
  );
}
