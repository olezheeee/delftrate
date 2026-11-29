"use client";

import { useRef } from "react";
import { FACE_INSET, faceShape, fillLevelY, moodStep, mouthPath, round2, valueFromTrack } from "@/lib/slider";
import { useRatingGesture, type SliderProps } from "./useRatingGesture";
import { SliderTile } from "./SliderTile";
import { FaceLine } from "./FaceLine";
import styles from "./FillFaceSlider.module.css";

/*
 * An outlined face that fills with coloured liquid from the bottom, like a level: a little at 0
 * (so the lowest rating is still a face with some liquid, not an empty ring), full at 10, with a
 * slowly moving wave on top. The level is the main signal; small white
 * features on top carry the mood.
 */
export function FillFaceSlider(props: SliderProps) {
  // The element the zone tremble and bounce play on (a child of the input, which must not move).
  const fx = useRef<HTMLDivElement>(null);
  const g = useRatingGesture(props, fx);
  const { value, scale, following } = g;
  const { asleep, mood, sweat, glow } = faceShape(value, scale);
  const y = fillLevelY(value);
  const clipId = `${props.id}-fill`;
  const step = moodStep(mood);
  const inputClass = following ? `${styles.input} ${styles.following}` : styles.input;
  const ringClass = asleep ? styles.ringAsleep : [styles.ring, glow ? styles.glow : ""].filter(Boolean).join(" ");

  return (
    <SliderTile gesture={g} {...props} styleName="face-fill" tag="E · Fill">
      <div
        className={inputClass}
        data-slider-input="main"
        {...g.bind({ valueAt: (p) => valueFromTrack(p.x, p.rect.left, p.rect.width, FACE_INSET) })}
      >
        <div ref={fx} className={styles.fx}>
          <svg viewBox="0 0 100 80" className={styles.svg} aria-hidden="true">
            <defs>
              <clipPath id={clipId}>
                <circle cx="50" cy="40" r="30.75" />
              </clipPath>
            </defs>
            {asleep ? null : <circle cx="50" cy="40" r="32" className={styles.back} />}
            {asleep ? null : (
              <g clipPath={`url(#${clipId})`}>
                <g className={styles.level} style={{ transform: `translateY(${y}px)` }}>
                  <g className={styles.wave}>
                    <path
                      d="M-50 0 q12.5 -4 25 0 t25 0 t25 0 t25 0 t25 0 t25 0 t25 0 t25 0 V80 H-50 Z"
                      className={styles.liquid}
                    />
                  </g>
                  {glow ? (
                    <>
                      <circle cx="40" cy="18" r="2" className={`${styles.bubble} ${styles.b1}`} />
                      <circle cx="54" cy="24" r="1.5" className={`${styles.bubble} ${styles.b2}`} />
                      <circle cx="62" cy="14" r="2.5" className={`${styles.bubble} ${styles.b3}`} />
                    </>
                  ) : null}
                </g>
              </g>
            )}
            <circle cx="50" cy="40" r="32" className={ringClass} />
            {asleep ? (
              <>
                <path d="M33 35 Q38 38.5 43 35" className={styles.lid} />
                <path d="M57 35 Q62 38.5 67 35" className={styles.lid} />
                <path d="M38 52 L62 52" className={styles.lid} />
              </>
            ) : (
              <g className={styles.features}>
                <circle cx="39" cy="35" r="3.5" />
                <circle cx="61" cy="35" r="3.5" />
                {step <= -1 ? (
                  <>
                    <path d="M32 27 L44 23.5" className={styles.brow} />
                    <path d="M68 27 L56 23.5" className={styles.brow} />
                  </>
                ) : null}
                <path d={mouthPath(50, 52, 11, round2(10 * mood))} className={styles.mouth} />
              </g>
            )}
            {sweat ? <path d="M80 22 q4 7 0 9 q-4 -2 0 -9 z" className={styles.sweat} /> : null}
          </svg>
        </div>
        <FaceLine value={value} following={following} />
      </div>
    </SliderTile>
  );
}
