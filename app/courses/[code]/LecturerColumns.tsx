"use client";

// The lecturer part of the rating dialog: first the student says who taught them, then for each lecturer chosen
// their name and one row of three face sliders. The card owns the choice and the values.
import { PROFESSOR_CRITERIA } from "@/lib/course-sheet";
import { lecturerKey } from "@/lib/rating-choice";
import { FaceSlider } from "./sliders/FaceSlider";
import { TileRow } from "./sliders/TileRow";
import styles from "./LecturerColumns.module.css";

type Lecturer = { id: string; name: string };

// One lecturer's name and their three face sliders. The parallel-lecturer step reuses it, with a caption
// under the name for the best lecturer.
export function LecturerRow({
  lecturer,
  rating,
  onRate,
  caption,
}: {
  lecturer: Lecturer;
  rating: Readonly<Record<string, number>>;
  onRate: (key: string) => (value: number | null) => void;
  caption?: string;
}) {
  return (
    <section className={styles.lecturerRow} aria-labelledby={`lecturer-${lecturer.id}`}>
      <h4 className={`${styles.rowName} ${styles.body2}`} id={`lecturer-${lecturer.id}`}>
        {lecturer.name}
      </h4>
      {caption ? <p className={`${styles.rowCaption} ${styles.caption}`}>{caption}</p> : null}
      <TileRow>
        {PROFESSOR_CRITERIA.map((criterion) => {
          const key = lecturerKey(lecturer.id, criterion.key);
          return (
            <FaceSlider
              key={key}
              id={`rate-${lecturer.id}-${criterion.key}`}
              label={criterion.label}
              hint={criterion.hint}
              value={rating[key] ?? null}
              onChange={onRate(key)}
              ends={{ low: criterion.low, high: criterion.high }}
            />
          );
        })}
      </TileRow>
    </section>
  );
}

export function LecturerColumns({
  lecturers,
  chosen,
  onToggle,
  rating,
  onRate,
}: {
  lecturers: Lecturer[];
  chosen: ReadonlySet<string>;
  onToggle: (id: string) => void;
  rating: Readonly<Record<string, number>>;
  /** Null puts that control back to not rated (a touch drag the browser cancelled to scroll). */
  onRate: (key: string) => (value: number | null) => void;
}) {
  // A course without lecturers has no lecturer part: it cannot be rated yet, because a rating needs a
  // professor.
  if (lecturers.length === 0) return null;
  const shown = lecturers.filter((lecturer) => chosen.has(lecturer.id));
  return (
    <>
      <h3 className={`${styles.heading} ${styles.body2}`} id="who-taught-title">
        Who taught you this course?
      </h3>
      <p className={`${styles.hint} ${styles.caption}`}>Tap everyone who taught you.</p>
      <div className={styles.choice} role="group" aria-labelledby="who-taught-title">
        {lecturers.map((lecturer) => (
          <button
            key={lecturer.id}
            type="button"
            className={`${styles.toggle} ${styles.body2}`}
            aria-pressed={chosen.has(lecturer.id)}
            onClick={() => onToggle(lecturer.id)}
          >
            {lecturer.name}
          </button>
        ))}
      </div>
      {shown.length === 0 ? (
        <p className={`${styles.note} ${styles.body2}`}>Choose who taught you to rate them.</p>
      ) : (
        <div className={styles.rows}>
          {shown.map((lecturer) => (
            <LecturerRow key={lecturer.id} lecturer={lecturer} rating={rating} onRate={onRate} />
          ))}
        </div>
      )}
    </>
  );
}
