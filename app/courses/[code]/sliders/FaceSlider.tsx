"use client";

import { useRef, type CSSProperties } from "react";
import { FACE_INSET, FACE_STARS, faceShape, round2, valueFromTrack } from "@/lib/slider";
import { useRatingGesture, type SliderProps } from "./useRatingGesture";
import { SliderTile } from "./SliderTile";
import styles from "./FaceSlider.module.css";

/*
 * A face whose look follows the value: press across it, the left edge is 0 and the right edge
 * is 10. A thin line under the face carries a dot, so it is clear that the place you press sets
 * the face. The mouth and the brows change at once (a path's d does not transition reliably);
 * only the pupils slide, as translated groups.
 */
export function FaceSlider(props: SliderProps) {
  // The element the zone tremble and bounce play on (a child of the input, which must not move).
  const fx = useRef<HTMLDivElement>(null);
  // The input element, for the touchmove listener that keeps a decided drag from scrolling.
  const input = useRef<HTMLDivElement>(null);
  const g = useRatingGesture(props, fx, input);
  const { value, scale, rated, following } = g;
  const shape = faceShape(value, scale);
  const { asleep, mood, look, sweat, stars } = shape;

  const worry = Math.max(0, -mood);
  const browY = round2(26 - 4 * worry);
  const mouthY = round2(55 + 12 * mood);
  const pupilX = round2(1.8 * look);

  // The glow and the blush come with the stars, at the best end of each scale. On quality that is
  // the green top zone (9.5 and 10), as before; on Difficulty and Exam level it is on purpose also
  // the easiest end (0 and 0.5), where the face now lights up in the blue of its tone.
  const headClass = [styles.head, asleep ? styles.headAsleep : "", stars ? styles.glow : ""].filter(Boolean).join(" ");
  const inputClass = following ? `${styles.input} ${styles.following}` : styles.input;
  // How far across the line the dot sits, 0 to 1.
  const dotStyle = value === null ? undefined : ({ "--f": round2(value / 10) } as CSSProperties);

  return (
    <SliderTile gesture={g} {...props}>
      <div
        ref={input}
        className={inputClass}
        data-slider-input="main"
        {...g.bind({
          valueAt: (p) => valueFromTrack(p.x, p.rect.left, p.rect.width, FACE_INSET),
        })}
      >
        <div ref={fx} className={styles.fx}>
          <svg viewBox="0 0 100 80" className={styles.svg} aria-hidden="true">
            <circle cx="50" cy="40" r="32" className={headClass} />
            {asleep ? (
              <>
                <path d="M33 35 Q38 38.5 43 35" className={styles.lid} />
                <path d="M57 35 Q62 38.5 67 35" className={styles.lid} />
                <text x="74" y="18" className={styles.z}>
                  z
                </text>
              </>
            ) : (
              <>
                {stars ? (
                  <g className={styles.starEyes}>
                    <path d={FACE_STARS.eyes[0]} />
                    <path d={FACE_STARS.eyes[1]} />
                  </g>
                ) : (
                  <>
                    <circle cx="38" cy="34" r="4.5" className={styles.eye} />
                    <circle cx="62" cy="34" r="4.5" className={styles.eye} />
                    <g className={styles.pupil} style={{ transform: `translateX(${pupilX}px)` }}>
                      <circle cx="38" cy="34.5" r="2.2" />
                      <circle cx="62" cy="34.5" r="2.2" />
                    </g>
                  </>
                )}
                <path d={`M31 26 L44 ${browY}`} className={styles.brow} />
                <path d={`M69 26 L56 ${browY}`} className={styles.brow} />
              </>
            )}
            <path
              d={`M36 55 Q50 ${mouthY} 64 55`}
              className={asleep ? `${styles.mouth} ${styles.mouthAsleep}` : styles.mouth}
            />
            {sweat ? <path d="M80 22 q4 7 0 9 q-4 -2 0 -9 z" className={styles.sweat} /> : null}
            {stars ? (
              <>
                <ellipse cx="30" cy="46" rx="5" ry="3" className={styles.blush} />
                <ellipse cx="70" cy="46" rx="5" ry="3" className={styles.blush} />
              </>
            ) : null}
            {/* Rendered only while stars is true, so the entrance plays once on entry; moving
                between the two best values keeps these mounted and plays nothing. */}
            {stars ? (
              <g className={styles.sparkles}>
                <path d={FACE_STARS.sparkles[0]} className={styles.spark1} />
                <path d={FACE_STARS.sparkles[1]} className={styles.spark2} />
                <path d={FACE_STARS.sparkles[2]} className={styles.spark3} />
              </g>
            ) : null}
          </svg>
        </div>
        <span className={styles.line} aria-hidden="true">
          {rated ? <span className={styles.dot} style={dotStyle} /> : null}
        </span>
      </div>
    </SliderTile>
  );
}
