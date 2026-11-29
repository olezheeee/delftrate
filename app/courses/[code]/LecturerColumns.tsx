"use client";

// The lecturer part of the rating dialog: first the student says who taught them, then one
// column of three dials per lecturer chosen. The card owns the choice and the values. On the
// Pack 21 trial page each lecturer instead gets a name and one row of three trial sliders.
import { PROFESSOR_CRITERIA } from "@/lib/course-sheet";
import { lecturerKey } from "@/lib/rating-choice";
import { BeamDial } from "./BeamDial";
import { TrialRow } from "./sliders/TrialRow";
import { TrialSlider } from "./sliders/TrialSlider";
import styles from "./LecturerColumns.module.css";

type Lecturer = { id: string; name: string };

export function LecturerColumns({
  lecturers,
  chosen,
  onToggle,
  rating,
  onRate,
  trial,
}: {
  lecturers: Lecturer[];
  chosen: ReadonlySet<string>;
  onToggle: (id: string) => void;
  rating: Readonly<Record<string, number>>;
  /** Null puts that dial back to not rated (a touch drag the browser cancelled to scroll). */
  onRate: (key: string) => (value: number | null) => void;
  /** A design trial (Pack 21): rows of trial sliders instead of columns of dials. */
  trial?: "sliders";
}) {
  // A course without lecturers is rated on the subject alone.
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
      ) : trial === "sliders" ? (
        <div className={styles.rows}>
          {shown.map((lecturer) => (
            <section key={lecturer.id} className={styles.lecturerRow} aria-labelledby={`lecturer-${lecturer.id}`}>
              <h4 className={`${styles.rowName} ${styles.body2}`} id={`lecturer-${lecturer.id}`}>
                {lecturer.name}
              </h4>
              <TrialRow>
                {PROFESSOR_CRITERIA.map((criterion) => {
                  const key = lecturerKey(lecturer.id, criterion.key);
                  return (
                    <TrialSlider
                      key={key}
                      criterion={criterion.key}
                      id={`rate-${lecturer.id}-${criterion.key}`}
                      label={criterion.label}
                      hint={criterion.hint}
                      value={rating[key] ?? null}
                      onChange={onRate(key)}
                      ends={{ low: criterion.low, high: criterion.high }}
                    />
                  );
                })}
              </TrialRow>
            </section>
          ))}
        </div>
      ) : (
        <div className={styles.scroll}>
          {/* Each column is a subgrid of the four rows, so the dials line up across columns. */}
          <div
            className={styles.columns}
            style={{ "--count": shown.length } as React.CSSProperties}
            data-more={shown.length > 3 ? "" : undefined}
          >
            {shown.map((lecturer) => (
              <section key={lecturer.id} className={styles.column} aria-labelledby={`lecturer-${lecturer.id}`}>
                <h4 className={`${styles.name} ${styles.body2}`} id={`lecturer-${lecturer.id}`}>
                  {lecturer.name}
                </h4>
                {PROFESSOR_CRITERIA.map((criterion) => {
                  const key = lecturerKey(lecturer.id, criterion.key);
                  return (
                    <div key={key} className={styles.cell}>
                      <BeamDial
                        id={`rate-${lecturer.id}-${criterion.key}`}
                        label={criterion.label}
                        hint={criterion.hint}
                        value={rating[key] ?? null}
                        onChange={onRate(key)}
                        ends={{ low: criterion.low, high: criterion.high }}
                      />
                    </div>
                  );
                })}
              </section>
            ))}
          </div>
        </div>
      )}
    </>
  );
}
