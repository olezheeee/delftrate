"use client";

import { useRef, type CSSProperties } from "react";
import { valueFromSlots } from "@/lib/slider";
import { SliderTile } from "./SliderTile";
import { useRatingGesture, type SliderProps } from "./useRatingGesture";
import styles from "./MeterSlider.module.css";

const SLOTS = 21; // slot 0 is the value 0, slot k is k x 0.5
const STAGGER_MS = 4; // as the dial's ticks: 20 x 4ms = 80ms before the last bar lights

// Rounded to two decimals: the server and the browser must render the same text.
const round2 = (n: number) => Math.round(n * 100) / 100;

// The height of each slot in percent: the floor is a fixed 4px (in CSS), the 20 bars rise from
// 20% to 100%. Computed once, so the numbers are the same text on the server and in the browser.
const HEIGHTS = Array.from({ length: SLOTS }, (_, k) => (k === 0 ? 0 : round2(20 + (80 * (k - 1)) / 19)));

/** C · Meter: a floor stub and 20 bars of rising height that light up to the value. */
export function MeterSlider(props: SliderProps) {
  // The element the zone tremble and bounce play on (a child of the input, which must not move).
  const fx = useRef<HTMLDivElement>(null);
  const g = useRatingGesture(props, fx);
  // The highest lit slot. A rating of 0 lights only the floor.
  const top = g.value === null ? -1 : Math.round(g.value * 2);

  return (
    <SliderTile gesture={g} {...props} styleName="meter" tag="C · Meter">
      <div
        className={styles.input}
        data-slider-input="main"
        {...g.bind({
          mode: "absolute",
          valueAt: (p) => valueFromSlots(p.x, p.rect.left, p.rect.width, SLOTS),
        })}
      >
        <div ref={fx} className={styles.fx}>
          {HEIGHTS.map((h, k) => {
            const lit = g.rated && k <= top;
            const cls = [
              styles.slot,
              k === 0 ? styles.floor : "",
              lit ? styles.lit : "",
              lit && k === top ? styles.peak : "",
            ]
              .filter(Boolean)
              .join(" ");
            return (
              <span
                key={k}
                className={cls}
                style={
                  {
                    ...(k === 0 ? null : { "--h": `${h}%` }),
                    // Lit bars light one after another; they go dark all at once. A live drag
                    // has no delay, or the meter would lag behind the finger.
                    transitionDelay: lit && !g.following ? `${k * STAGGER_MS}ms` : "0ms",
                  } as CSSProperties
                }
              />
            );
          })}
        </div>
      </div>
    </SliderTile>
  );
}
