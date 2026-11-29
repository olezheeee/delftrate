import type { CSSProperties, ReactNode } from "react";
import { captionFor, dialColour } from "@/lib/dial";
import { UNRATED_CAPTION, allCaptions, formatValue } from "@/lib/slider";
import type { RatingGesture } from "./useRatingGesture";
import styles from "./SliderTile.module.css";

/*
 * How a style is written on top of this tile (the input element carries data-slider-input="main"):
 *
 *   export function BarSlider(props: SliderProps) {
 *     const fx = useRef<HTMLDivElement>(null);
 *     const g = useRatingGesture(props, fx);
 *     return (
 *       <SliderTile gesture={g} {...props} styleName="bar" tag="A · Bar">
 *         <div className={styles.input} data-slider-input="main"
 *              {...g.bind({ mode: "absolute", valueAt: (p) => valueFromTrack(p.x, p.rect.left, p.rect.width, 11) })}>
 *           <div ref={fx} className={styles.fx}>…</div>
 *         </div>
 *       </SliderTile>
 *     );
 *   }
 */

export type SliderStyleName = "bar" | "face" | "meter" | "knob" | "tape" | "stepper";

export function SliderTile(props: {
  gesture: RatingGesture;
  id: string;
  label: string;
  hint: string;
  ends?: { low: string; high: string };
  styleName: SliderStyleName;
  tag: string; // "A · Bar"; trial only
  /** False when the control shows the number itself (knob, tape, stepper). Default true. */
  showValue?: boolean;
  /** The control: it contains the element with data-slider-input="main". */
  children: ReactNode;
}) {
  const { gesture, id, label, hint, ends, styleName, tag, showValue = true, children } = props;
  const { value, scale, rated, pressed } = gesture;

  const tileClass = [styles.tile, rated ? "" : styles.unrated, pressed ? styles.pressed : ""]
    .filter(Boolean)
    .join(" ");
  // The colour of the value, which the control and the number both use.
  const tileStyle = value === null ? undefined : ({ "--tone": dialColour(value, scale) } as CSSProperties);

  return (
    <div className={tileClass} data-slider-style={styleName} data-rated={rated ? "true" : "false"} style={tileStyle}>
      <div className={styles.head}>
        <span className={styles.tag} aria-hidden="true">
          {tag}
        </span>
        <div className={styles.label} id={`${id}-label`}>
          {label}
        </div>
        <div className={styles.hint} id={`${id}-hint`}>
          {hint}
        </div>
      </div>
      <div className={styles.slider} {...gesture.sliderProps}>
        <div className={styles.control}>{children}</div>
        <div className={styles.readout}>
          {showValue ? (
            // Keyed on the value so the pop plays again at each change.
            <span key={value ?? "none"} className={rated ? `${styles.value} ${styles.pop}` : styles.value}>
              {value === null ? "–" : formatValue(value)}
            </span>
          ) : null}
          <span className={styles.captions}>
            {/* Every caption, stacked and invisible, so the tile is as tall as the longest. */}
            {allCaptions(scale, ends).map((caption) => (
              <span key={caption} className={styles.ghost} aria-hidden="true">
                {caption}
              </span>
            ))}
            <span className={styles.caption}>{value === null ? UNRATED_CAPTION : captionFor(value, scale, ends)}</span>
          </span>
        </div>
      </div>
    </div>
  );
}
