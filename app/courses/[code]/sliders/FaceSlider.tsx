"use client";

import { useRef, type CSSProperties } from "react";
import { faceShape, valueFromTrack } from "@/lib/slider";
import { useRatingGesture, type SliderProps } from "./useRatingGesture";
import { SliderTile } from "./SliderTile";
import styles from "./FaceSlider.module.css";

// Two decimals, so the server and the browser write the same text. "+ 0" turns -0 into 0.
const round2 = (n: number) => Math.round(n * 100) / 100 + 0;

/*
 * A face whose look follows the value: press across it, the left edge is 0 and the right edge
 * is 10. A thin line under the face carries a dot, so it is clear that the place you press sets
 * the face. The mouth and the brows change at once (a path's d does not transition reliably);
 * only the pupils slide, as translated groups.
 */
export function FaceSlider(props: SliderProps) {
  // The element the zone tremble and bounce play on (a child of the input, which must not move).
  const fx = useRef<HTMLDivElement>(null);
  const g = useRatingGesture(props, fx);
  const { value, scale, rated, following } = g;
  const shape = faceShape(value, scale);
  const { asleep, mood, look, sweat, glow } = shape;

  const worry = Math.max(0, -mood);
  const browY = round2(26 - 4 * worry);
  const mouthY = round2(55 + 12 * mood);
  const pupilX = round2(1.8 * look);

  const headClass = [styles.head, asleep ? styles.headAsleep : "", glow ? styles.glow : ""].filter(Boolean).join(" ");
  const inputClass = following ? `${styles.input} ${styles.following}` : styles.input;
  // How far across the line the dot sits, 0 to 1.
  const dotStyle = value === null ? undefined : ({ "--f": round2(value / 10) } as CSSProperties);

  return (
    <SliderTile gesture={g} {...props} styleName="face" tag="B · Face">
      <div
        className={inputClass}
        data-slider-input="main"
        {...g.bind({
          mode: "absolute",
          valueAt: (p) => valueFromTrack(p.x, p.rect.left, p.rect.width, 8),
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
                <circle cx="38" cy="34" r="4.5" className={styles.eye} />
                <circle cx="62" cy="34" r="4.5" className={styles.eye} />
                <g className={styles.pupil} style={{ transform: `translateX(${pupilX}px)` }}>
                  <circle cx="38" cy="34.5" r="2.2" />
                  <circle cx="62" cy="34.5" r="2.2" />
                </g>
                <path d={`M31 26 L44 ${browY}`} className={styles.brow} />
                <path d={`M69 26 L56 ${browY}`} className={styles.brow} />
              </>
            )}
            <path
              d={`M36 55 Q50 ${mouthY} 64 55`}
              className={asleep ? `${styles.mouth} ${styles.mouthAsleep}` : styles.mouth}
            />
            {sweat ? <path d="M80 22 q4 7 0 9 q-4 -2 0 -9 z" className={styles.sweat} /> : null}
            {glow ? (
              <>
                <ellipse cx="30" cy="46" rx="5" ry="3" className={styles.blush} />
                <ellipse cx="70" cy="46" rx="5" ry="3" className={styles.blush} />
              </>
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
