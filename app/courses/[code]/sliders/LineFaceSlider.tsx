"use client";

import { useRef } from "react";
import { FACE_INSET, faceShape, lineFace, mouthPath, starPath, valueFromTrack } from "@/lib/slider";
import { useRatingGesture, type SliderProps } from "./useRatingGesture";
import { SliderTile } from "./SliderTile";
import { FaceLine } from "./FaceLine";
import styles from "./LineFaceSlider.module.css";

/*
 * C · Line: no head, only two eyes and a mouth as thick round strokes in the value colour.
 * The eyes change in four clear kinds (arcs, dots, worried dots with brows, > <).
 */
export function LineFaceSlider(props: SliderProps) {
  // The element the zone tremble and bounce play on (a child of the input, which must not move).
  const fx = useRef<HTMLDivElement>(null);
  const g = useRatingGesture(props, fx);
  const { value, scale, following } = g;
  const { asleep, mood, sweat, glow } = faceShape(value, scale);
  const { eyes, bend, halfWidth } = lineFace(mood);
  const inputClass = following ? `${styles.input} ${styles.following}` : styles.input;
  const strokesClass = glow ? `${styles.strokes} ${styles.glow}` : styles.strokes;

  return (
    <SliderTile gesture={g} {...props} styleName="face-line" tag="C · Line">
      <div
        className={inputClass}
        data-slider-input="main"
        {...g.bind({ valueAt: (p) => valueFromTrack(p.x, p.rect.left, p.rect.width, FACE_INSET) })}
      >
        <div ref={fx} className={styles.fx}>
          <svg viewBox="0 0 100 64" className={styles.svg} aria-hidden="true">
            {asleep ? (
              <>
                <path d="M27 22 L39 22" className={styles.blank} />
                <path d="M61 22 L73 22" className={styles.blank} />
                <path d="M36 46 L64 46" className={styles.blank} />
              </>
            ) : (
              <g className={strokesClass}>
                {eyes === "arc" ? (
                  <>
                    <path d="M25 25 Q33 13 41 25" />
                    <path d="M59 25 Q67 13 75 25" />
                  </>
                ) : null}
                {eyes === "dot" || eyes === "worried" ? (
                  <>
                    <circle cx="33" cy="22" r="5" className={styles.dotEye} />
                    <circle cx="67" cy="22" r="5" className={styles.dotEye} />
                  </>
                ) : null}
                {eyes === "worried" ? (
                  <>
                    <path d="M24 12 L40 7" className={styles.brow} />
                    <path d="M76 12 L60 7" className={styles.brow} />
                  </>
                ) : null}
                {eyes === "squeeze" ? (
                  <>
                    <path d="M27 15 L38 22 L27 29" />
                    <path d="M73 15 L62 22 L73 29" />
                  </>
                ) : null}
                <path d={mouthPath(50, 46, halfWidth, bend)} />
                {glow ? (
                  <>
                    <path d={starPath(9, 9, 6, 2, 4)} className={styles.sparkle} />
                    <path d={starPath(91, 9, 6, 2, 4)} className={styles.sparkle} />
                  </>
                ) : null}
                {sweat ? <path d="M86 4 q4 7 0 9 q-4 -2 0 -9 z" className={styles.sweat} /> : null}
              </g>
            )}
          </svg>
        </div>
        <FaceLine value={value} following={following} />
      </div>
    </SliderTile>
  );
}
