"use client";

import { useRef } from "react";
import { STEP } from "@/lib/dial";
import { formatValue, stepBy } from "@/lib/slider";
import { useRatingGesture, type SliderProps } from "./useRatingGesture";
import { SliderTile } from "./SliderTile";
import styles from "./StepperSlider.module.css";

/*
 * A big number you can scrub sideways, with a minus and a plus pad under it. The pads are not
 * buttons (the tile sits in a form, inside a slider): the keyboard and screen readers use the
 * slider itself, so the pads are hidden from them. A tap on the number rates nothing.
 */
export function StepperSlider(props: SliderProps) {
  // The element the zone tremble and bounce play on (a child of the input, which must not move).
  const fx = useRef<HTMLSpanElement>(null);
  const g = useRatingGesture(props, fx);
  const { value, rated } = g;

  return (
    <SliderTile gesture={g} {...props} styleName="stepper" tag="F · Stepper" showValue={false}>
      <div className={styles.wrap}>
        <div
          className={styles.scrub}
          data-slider-input="main"
          {...g.bind({ mode: "relative", pxPerUnit: 15, direction: 1, tapAt: null })}
        >
          <span className={styles.arrow} aria-hidden="true">
            ‹
          </span>
          <span ref={fx} className={rated ? styles.number : `${styles.number} ${styles.numberUnrated}`}>
            {value === null ? "–" : formatValue(value)}
          </span>
          <span className={styles.arrow} aria-hidden="true">
            ›
          </span>
        </div>
        <div className={styles.pads}>
          <span
            className={value === 0 ? `${styles.pad} ${styles.padEdge}` : styles.pad}
            aria-hidden="true"
            data-slider-input="minus"
            {...g.bind({ mode: "button", next: (current) => stepBy(current, -STEP) })}
          >
            −
          </span>
          <span
            className={value === 10 ? `${styles.pad} ${styles.padEdge}` : styles.pad}
            aria-hidden="true"
            data-slider-input="plus"
            {...g.bind({ mode: "button", next: (current) => stepBy(current, STEP) })}
          >
            +
          </span>
        </div>
      </div>
    </SliderTile>
  );
}
