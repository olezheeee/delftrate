"use client";

import { useRef, type CSSProperties } from "react";
import { FACE_INSET, faceShape, mouthPath, round2, rowFaces, valueFromTrack } from "@/lib/slider";
import { useRatingGesture, type SliderProps } from "./useRatingGesture";
import { SliderTile } from "./SliderTile";
import { FaceLine } from "./FaceLine";
import styles from "./RowFaceSlider.module.css";

/*
 * Five small faces in a row, from sad to happy (happy to sad on hardness). The face under the
 * value grows and lights up in the value colour; its neighbours grow in part, like a dock. Each
 * face sits over the place that rates its value, so a press on a face picks it; only near the
 * ends is a grown face pushed inwards, so it stays inside the tile. The faces are a picture: the
 * press is read from the whole box, as on the other faces.
 */
export function RowFaceSlider(props: SliderProps) {
  // The element the zone tremble and bounce play on (a child of the input, which must not move).
  const fx = useRef<HTMLDivElement>(null);
  const g = useRatingGesture(props, fx);
  const { value, scale, following } = g;
  const { asleep, glow, sweat } = faceShape(value, scale);
  const inputClass = following ? `${styles.input} ${styles.following}` : styles.input;

  return (
    <SliderTile gesture={g} {...props} styleName="face-row" tag="D · Row">
      <div
        className={inputClass}
        data-slider-input="main"
        {...g.bind({ valueAt: (p) => valueFromTrack(p.x, p.rect.left, p.rect.width, FACE_INSET) })}
      >
        <div ref={fx} className={styles.fx}>
          {rowFaces(value, scale).map((f, i) => (
            <span
              key={i}
              className={!asleep && f.lift === 0 ? `${styles.face} ${styles.rest}` : styles.face}
              // --at: where the face's value sits across the box (0 to 1); --lift: how much it grows.
              style={{ "--at": f.at, "--lift": f.lift, zIndex: 1 + Math.round(f.lift * 10) } as CSSProperties}
            >
              <svg viewBox="0 0 40 40" className={styles.svg} aria-hidden="true">
                {asleep || f.lift === 0 ? (
                  <circle cx="20" cy="20" r="17" className={styles.base} />
                ) : (
                  <>
                    {/* Opaque, so a grown face covers the neighbours under it instead of crossing them. */}
                    <circle cx="20" cy="20" r="17" className={styles.under} />
                    <circle cx="20" cy="20" r="17" className={styles.base} />
                    <circle cx="20" cy="20" r="17" className={styles.lit} style={{ opacity: f.lift }} />
                  </>
                )}
                <g className={styles.features} style={{ opacity: round2(0.45 + 0.55 * f.lift) }}>
                  <circle cx="14" cy="16" r="3" />
                  <circle cx="26" cy="16" r="3" />
                  <path d={mouthPath(20, 26, 7, round2(7 * f.mood))} className={styles.mouth} />
                </g>
                {i === 4 && glow ? <ellipse cx="20" cy="1" rx="10" ry="2.5" className={styles.halo} /> : null}
                {i === 4 && sweat ? <path d="M34 6 q3 5 0 7 q-3 -2 0 -7 z" className={styles.sweat} /> : null}
              </svg>
            </span>
          ))}
        </div>
        <FaceLine value={value} following={following} />
      </div>
    </SliderTile>
  );
}
