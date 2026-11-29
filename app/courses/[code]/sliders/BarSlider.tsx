"use client";

import { useRef, type CSSProperties } from "react";
import { valueFromTrack } from "@/lib/slider";
import { SliderTile } from "./SliderTile";
import { useRatingGesture, type SliderProps } from "./useRatingGesture";
import styles from "./BarSlider.module.css";

// The thumb is 22px wide. The pointer is measured as if the track were that much shorter on each
// side, so the thumb's centre runs from 11px to width - 11px and the thumb never leaves the box.
const THUMB = 22;

// Rounded to two decimals: the server and the browser must render the same text.
const round2 = (n: number) => Math.round(n * 100) / 100;

/** A · Bar: a pill track with a glowing fill and a thumb under the pointer. */
export function BarSlider(props: SliderProps) {
  // The element the zone tremble and bounce play on (a child of the input, which must not move).
  const fx = useRef<HTMLDivElement>(null);
  const g = useRatingGesture(props, fx);
  // Unrated shows a ghost thumb in the middle, so the control is never empty.
  const f = round2((g.value ?? 5) / 10);
  const classes = [styles.fx, g.rated ? "" : styles.unrated, g.following ? styles.following : "", g.pressed ? styles.pressed : ""]
    .filter(Boolean)
    .join(" ");

  return (
    <SliderTile gesture={g} {...props} styleName="bar" tag="A · Bar">
      <div
        className={styles.input}
        data-slider-input="main"
        {...g.bind({
          mode: "absolute",
          valueAt: (p) => valueFromTrack(p.x, p.rect.left, p.rect.width, THUMB / 2),
        })}
      >
        <div ref={fx} className={classes} style={{ "--f": f } as CSSProperties}>
          <div className={styles.track}>{g.rated ? <div className={styles.fill} /> : null}</div>
          <div className={styles.thumb} />
        </div>
      </div>
    </SliderTile>
  );
}
