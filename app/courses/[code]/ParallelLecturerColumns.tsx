"use client";

// The lecturer step for a course where many lecturers teach the same material at the same time: first one
// choice, the best lecturer you have been to, rated with the usual three sliders, then optionally any number
// of further lecturers. The card owns the choice and the values.
import { useId } from "react";
import { LecturerRow } from "./LecturerColumns";
import styles from "./ParallelLecturerColumns.module.css";

type Lecturer = { id: string; name: string };

export function ParallelLecturerColumns({
  lecturers,
  best,
  onPickBest,
  own,
  onToggleOwn,
  savedBest,
  named,
  rating,
  onRate,
}: {
  lecturers: Lecturer[];
  best: string | null;
  onPickBest: (id: string) => void;
  /** Further lecturers ticked; never contains `best`. */
  own: ReadonlySet<string>;
  onToggleOwn: (id: string) => void;
  /** The best lecturer of the student's saved rating, if any. */
  savedBest: string | null;
  /** Every lecturer of the course, to name a saved best lecturer this page does not offer (a part page). Defaults to `lecturers`. */
  named?: Lecturer[];
  rating: Readonly<Record<string, number>>;
  /** Null puts that control back to not rated (a touch drag the browser cancelled to scroll). */
  onRate: (key: string) => (value: number | null) => void;
}) {
  const groupName = useId();
  const ownTitleId = useId();
  // A course without lecturers has no lecturer part: it cannot be rated yet, because a rating needs a
  // professor.
  if (lecturers.length === 0) return null;

  const bestLecturer = lecturers.find((lecturer) => lecturer.id === best);
  const savedLecturer = (named ?? lecturers).find((lecturer) => lecturer.id === savedBest);
  // Say it when posting moves the "best" mark to someone else, so it is not a surprise.
  const changed = bestLecturer && savedLecturer && savedLecturer.id !== bestLecturer.id;
  const others = lecturers.filter((lecturer) => lecturer.id !== best);
  // Course order, whatever order the set was filled in.
  const shownOwn = others.filter((lecturer) => own.has(lecturer.id));

  return (
    <>
      <fieldset className={styles.group}>
        <legend className={`${styles.legend} ${styles.body2}`}>Choose the best lecturer you have been to.</legend>
        <p className={`${styles.hint} ${styles.caption}`}>One choice. You rate this lecturer.</p>
        <div className={styles.choice}>
          {lecturers.map((lecturer) => (
            <label key={lecturer.id} className={`${styles.pill} ${styles.body2}`}>
              <input
                type="radio"
                className={styles.radio}
                name={groupName}
                value={lecturer.id}
                checked={best === lecturer.id}
                onChange={() => onPickBest(lecturer.id)}
              />
              {lecturer.name}
            </label>
          ))}
        </div>
      </fieldset>
      {!bestLecturer ? (
        <p className={`${styles.note} ${styles.body2}`}>Choose the best lecturer to rate them.</p>
      ) : (
        <>
          {changed ? (
            <p className={`${styles.change} ${styles.body2}`}>
              {`Your best lecturer was ${savedLecturer.name}. Posting makes ${bestLecturer.name} your best lecturer.`}
            </p>
          ) : null}
          <div className={styles.rows}>
            <LecturerRow lecturer={bestLecturer} rating={rating} onRate={onRate} caption="Best lecturer" />
          </div>
          {others.length > 0 ? (
            <>
              <h3 className={`${styles.heading} ${styles.body2}`} id={ownTitleId}>
                Select your own lecturer if you want to rate them as well.
              </h3>
              <p className={`${styles.hint} ${styles.caption}`}>Optional. Tap any lecturer who taught you.</p>
              <div className={styles.choice} role="group" aria-labelledby={ownTitleId}>
                {others.map((lecturer) => (
                  <button
                    key={lecturer.id}
                    type="button"
                    className={`${styles.toggle} ${styles.body2}`}
                    aria-pressed={own.has(lecturer.id)}
                    onClick={() => onToggleOwn(lecturer.id)}
                  >
                    {lecturer.name}
                  </button>
                ))}
              </div>
              {shownOwn.length > 0 ? (
                <div className={styles.rows}>
                  {shownOwn.map((lecturer) => (
                    <LecturerRow key={lecturer.id} lecturer={lecturer} rating={rating} onRate={onRate} />
                  ))}
                </div>
              ) : null}
            </>
          ) : null}
        </>
      )}
    </>
  );
}
