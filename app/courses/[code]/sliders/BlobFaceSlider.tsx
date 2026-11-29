"use client";

import { useRef } from "react";
import { FACE_INSET, blobShape, faceShape, mouthPath, moodStep, round2, starPath, valueFromTrack } from "@/lib/slider";
import { useRatingGesture, type SliderProps } from "./useRatingGesture";
import { SliderTile } from "./SliderTile";
import { FaceLine } from "./FaceLine";
import styles from "./BlobFaceSlider.module.css";

/*
 * B · Blob: a glossy jelly whose whole shape carries the mood. Happy it stands tall and round,
 * unhappy it squashes wide and flat and melts into a puddle. Eyes and mouth squash with it.
 */
export function BlobFaceSlider(props: SliderProps) {
  // The element the zone tremble and bounce play on (a child of the input, which must not move).
  const fx = useRef<HTMLDivElement>(null);
  const g = useRatingGesture(props, fx);
  const { value, scale, following } = g;
  const { asleep, mood, sweat, glow } = faceShape(value, scale);
  const { sx, sy, melt } = asleep ? { sx: 1, sy: 1, melt: 0 } : blobShape(mood);
  const step = moodStep(mood);
  const inputClass = following ? `${styles.input} ${styles.following}` : styles.input;
  const bodyClass = glow ? `${styles.body} ${styles.glow}` : styles.body;

  return (
    <SliderTile gesture={g} {...props} styleName="face-blob" tag="B · Blob">
      <div
        className={inputClass}
        data-slider-input="main"
        {...g.bind({ valueAt: (p) => valueFromTrack(p.x, p.rect.left, p.rect.width, FACE_INSET) })}
      >
        <div ref={fx} className={styles.fx}>
          <svg viewBox="0 0 100 80" className={styles.svg} aria-hidden="true">
            {!asleep && melt > 0 ? (
              <ellipse
                cx="50"
                cy="73"
                rx={round2(30 * sx + 10 * melt)}
                ry={round2(1 + 3 * melt)}
                className={styles.puddle}
              />
            ) : null}
            <g className={bodyClass} style={{ transform: `scale(${sx}, ${sy})` }}>
              <circle cx="50" cy="42" r="30" className={asleep ? styles.jellyAsleep : styles.jelly} />
              {asleep ? (
                <>
                  <path d="M34 40 Q40 43.5 46 40" className={styles.lid} />
                  <path d="M54 40 Q60 43.5 66 40" className={styles.lid} />
                  <path d={mouthPath(50, 53, 7, 0)} className={styles.lid} />
                </>
              ) : (
                <>
                  <ellipse cx="40" cy="26" rx="10" ry="5.5" transform="rotate(-25 40 26)" className={styles.shine} />
                  <ellipse cx="40" cy="40" rx="3.5" ry={step <= -2 ? 3 : 4.5} className={styles.ink} />
                  <ellipse cx="60" cy="40" rx="3.5" ry={step <= -2 ? 3 : 4.5} className={styles.ink} />
                  <circle cx="41.2" cy="38.4" r="1.2" className={styles.catch} />
                  <circle cx="61.2" cy="38.4" r="1.2" className={styles.catch} />
                  {step <= -1 ? (
                    <>
                      <path d="M34 34 L45 30.5" className={styles.brow} />
                      <path d="M66 34 L55 30.5" className={styles.brow} />
                    </>
                  ) : null}
                  {step >= 1 ? (
                    <>
                      <ellipse cx="31" cy="49" rx="4" ry="2.5" className={styles.cheek} />
                      <ellipse cx="69" cy="49" rx="4" ry="2.5" className={styles.cheek} />
                    </>
                  ) : null}
                  <path d={mouthPath(50, 53, 9, round2(8 * mood))} className={styles.mouth} />
                </>
              )}
            </g>
            {sweat ? (
              <>
                {/* Above the shoulders of the widest squash (x 11 to 89 at mood -1, top at y 37). */}
                <path d="M86 18 q4 7 0 9 q-4 -2 0 -9 z" className={styles.sweat} />
                <path d="M15 26 q3 5 0 7 q-3 -2 0 -7 z" className={styles.sweat} />
              </>
            ) : null}
            {glow ? <path d={starPath(84, 14, 7, 2.2, 4)} className={styles.sparkle} /> : null}
          </svg>
        </div>
        <FaceLine value={value} following={following} />
      </div>
    </SliderTile>
  );
}
