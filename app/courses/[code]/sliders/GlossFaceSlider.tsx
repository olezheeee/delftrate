"use client";

import { useRef } from "react";
import { FACE_INSET, faceShape, glossMouth, moodStep, starPath, valueFromTrack } from "@/lib/slider";
import { useRatingGesture, type SliderProps } from "./useRatingGesture";
import { SliderTile } from "./SliderTile";
import { FaceLine } from "./FaceLine";
import styles from "./GlossFaceSlider.module.css";

/*
 * F · Gloss: a glossy ball drawn with svg gradients. The body takes the value colour, a white
 * highlight and a soft shadow make it look round, and the face has more character: an open
 * mouth with a tongue, blush, worried brows, a tear, star eyes and sparkles at the top.
 */
export function GlossFaceSlider(props: SliderProps) {
  // The element the zone tremble and bounce play on (a child of the input, which must not move).
  const fx = useRef<HTMLDivElement>(null);
  const g = useRatingGesture(props, fx);
  const { value, scale, following } = g;
  const { asleep, mood, sweat, glow } = faceShape(value, scale);
  const step = moodStep(mood);
  const mouth = glossMouth(mood);
  const t = mouth.tongue;
  const bodyId = `${props.id}-gloss-body`;
  const shineId = `${props.id}-gloss-shine`;
  const mouthId = `${props.id}-gloss-mouth`;

  return (
    <SliderTile gesture={g} {...props} styleName="face-gloss" tag="F · Gloss">
      <div
        className={styles.input}
        data-slider-input="main"
        {...g.bind({ valueAt: (p) => valueFromTrack(p.x, p.rect.left, p.rect.width, FACE_INSET) })}
      >
        <div ref={fx} className={styles.fx}>
          <svg viewBox="0 0 100 80" className={styles.svg} aria-hidden="true">
            <defs>
              <radialGradient id={bodyId} cx="0.38" cy="0.32" r="0.75">
                <stop offset="0" className={styles.stopLight} />
                <stop offset="0.55" className={styles.stopMid} />
                <stop offset="1" className={styles.stopDark} />
              </radialGradient>
              <linearGradient id={shineId} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" stopColor="#fff" stopOpacity="0.75" />
                <stop offset="1" stopColor="#fff" stopOpacity="0" />
              </linearGradient>
              {!asleep && t ? (
                <clipPath id={mouthId}>
                  <path d={mouth.d} />
                </clipPath>
              ) : null}
            </defs>
            <ellipse cx="50" cy="75" rx="22" ry="3.5" className={styles.shadow} />
            <circle
              cx="50"
              cy="38"
              r="31"
              fill={`url(#${bodyId})`}
              className={asleep ? `${styles.body} ${styles.bodyAsleep}` : styles.body}
            />
            <ellipse cx="40" cy="19" rx="15" ry="8" fill={`url(#${shineId})`} transform="rotate(-20 40 19)" />
            {asleep ? (
              <>
                <path d="M33 34 Q39 38 45 34" className={styles.lid} />
                <path d="M55 34 Q61 38 67 34" className={styles.lid} />
                <path d="M44 52 L56 52" className={styles.lid} />
              </>
            ) : (
              <>
                {glow ? (
                  <>
                    <path d={starPath(39, 34, 6.5, 2.8, 5)} className={styles.starEye} />
                    <path d={starPath(61, 34, 6.5, 2.8, 5)} className={styles.starEye} />
                  </>
                ) : step === 2 ? (
                  <>
                    <path d="M33 35 Q39 28 45 35" className={styles.arcEye} />
                    <path d="M55 35 Q61 28 67 35" className={styles.arcEye} />
                  </>
                ) : (
                  <>
                    <ellipse cx="39" cy="33" rx="3.6" ry="5" className={styles.eye} />
                    <ellipse cx="61" cy="33" rx="3.6" ry="5" className={styles.eye} />
                    <circle cx="40.3" cy="31" r="1.3" className={styles.catch} />
                    <circle cx="62.3" cy="31" r="1.3" className={styles.catch} />
                  </>
                )}
                {step <= -1 ? (
                  <>
                    <path d="M31 24 L44 20" className={styles.brow} />
                    <path d="M69 24 L56 20" className={styles.brow} />
                  </>
                ) : null}
                {step === -2 ? <path d="M37 40 q3 6 0 8 q-3 -2 0 -8 z" className={styles.tear} /> : null}
                {step >= 1 ? (
                  <>
                    <ellipse cx="28" cy="46" rx="5.5" ry="3.2" className={styles.blush} />
                    <ellipse cx="72" cy="46" rx="5.5" ry="3.2" className={styles.blush} />
                  </>
                ) : null}
                <path d={mouth.d} className={mouth.filled ? styles.mouthFill : styles.mouthLine} />
                {t ? (
                  <ellipse
                    cx="50"
                    cy={t.cy}
                    rx={t.rx}
                    ry={t.ry}
                    clipPath={`url(#${mouthId})`}
                    className={styles.tongue}
                  />
                ) : null}
              </>
            )}
            {sweat ? (
              <>
                <path d="M82 16 q5 8 0 11 q-5 -3 0 -11 z" className={styles.sweat} />
                <circle cx="81" cy="22" r="1" className={styles.catch} />
              </>
            ) : null}
            {glow ? (
              <>
                {/* Close to the ball's rim and with thick arms, so they still read at 73px wide. */}
                <path d={starPath(79, 11, 7, 2.8, 4)} className={styles.sparkle} />
                <path d={starPath(22, 15, 4.5, 1.9, 4)} className={styles.sparkle} />
              </>
            ) : null}
          </svg>
        </div>
        <FaceLine value={value} following={following} />
      </div>
    </SliderTile>
  );
}
