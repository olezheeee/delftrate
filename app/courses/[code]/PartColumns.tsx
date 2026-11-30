"use client";

// The parts section of the rating dialog, for a course graded from separate exams: first the student says which
// parts they took, then for each part chosen its name and one row of three face sliders. The card owns the
// choice and the values. A part whose quarter has not finished yet (`closed`) is shown but cannot be chosen,
// with the day it opens, so a missing part never looks like a broken page.
import { formatDay } from "@/lib/academic-year";
import { SUBJECT_CRITERIA } from "@/lib/course-sheet";
import type { CoursePart } from "@/lib/course-parts";
import { partKey } from "@/lib/rating-choice";
import { FaceSlider } from "./sliders/FaceSlider";
import { TileRow } from "./sliders/TileRow";
import styles from "./PartColumns.module.css";

export function PartColumns({
  parts,
  chosen,
  onToggle,
  closed = {},
  rating,
  onRate,
}: {
  parts: CoursePart[];
  chosen: ReadonlySet<string>;
  onToggle: (id: string) => void;
  /** The parts that cannot be rated yet, mapped to the day they open (null when that day is not known). */
  closed?: Readonly<Record<string, string | null>>;
  rating: Readonly<Record<string, number>>;
  /** Null puts that control back to not rated (a touch drag the browser cancelled to scroll). */
  onRate: (key: string) => (value: number | null) => void;
}) {
  // A closed part is never shown with sliders, even if the choice somehow holds it.
  const shown = parts.filter((part) => chosen.has(part.id) && !(part.id in closed));
  return (
    <>
      <h3 className={`${styles.heading} ${styles.body2}`} id="which-parts-title">
        Which parts did you take?
      </h3>
      <p className={`${styles.hint} ${styles.caption}`}>
        {/* With a part greyed out, say why, so a lone open part does not read as the only part. */}
        {parts.some((part) => part.id in closed)
          ? "Tap every part you took. A part can be rated from the day after its exam week."
          : "Tap every part you took."}
      </p>
      <div className={styles.choice} role="group" aria-labelledby="which-parts-title">
        {parts.map((part) => {
          const isClosed = part.id in closed;
          const day = closed[part.id] ?? null;
          return (
            <button
              key={part.id}
              type="button"
              className={`${styles.toggle} ${styles.body2}`}
              aria-pressed={isClosed ? false : chosen.has(part.id)}
              disabled={isClosed}
              onClick={isClosed ? undefined : () => onToggle(part.id)}
            >
              {part.name}
              {/* The space keeps the name and the quarter apart in what a screen reader announces. */}{" "}
              <span className={`${styles.toggleCaption} ${styles.caption}`}>
                {isClosed ? `Q${part.quarter} · ${day === null ? "not yet" : `from ${formatDay(day)}`}` : `Q${part.quarter}`}
              </span>
            </button>
          );
        })}
      </div>
      {shown.length === 0 ? (
        <p className={`${styles.note} ${styles.body2}`}>Choose the parts you took to rate them.</p>
      ) : (
        <div className={styles.rows}>
          {shown.map((part) => (
            <section key={part.id} className={styles.partRow} aria-labelledby={`part-${part.id}`}>
              <h4 className={`${styles.rowName} ${styles.body2}`} id={`part-${part.id}`}>
                {part.name}
              </h4>
              {part.lecturers.length > 0 && !part.everyLecturer && (
                <p className={`${styles.rowWith} ${styles.caption}`}>
                  with {part.lecturers.map((lecturer) => lecturer.name).join(", ")}
                </p>
              )}
              <TileRow>
                {SUBJECT_CRITERIA.map((criterion) => {
                  const key = partKey(part.id, criterion.key);
                  return (
                    <FaceSlider
                      key={key}
                      id={`rate-part-${part.id}-${criterion.key}`}
                      label={criterion.label}
                      hint={criterion.hint}
                      value={rating[key] ?? null}
                      onChange={onRate(key)}
                      scale={criterion.key === "interest" ? "quality" : "hardness"}
                      ends={{ low: criterion.low, high: criterion.high }}
                    />
                  );
                })}
              </TileRow>
            </section>
          ))}
        </div>
      )}
    </>
  );
}
