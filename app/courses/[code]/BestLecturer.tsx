// The "Best lecturer" block of the course card, for courses where several lecturers teach the
// same material and students pick the best one they have been to. It draws one bar per lecturer,
// names along the x axis where they fit. No state: it only shows what it gets.
import type { CSSProperties } from "react";
import type { BestLecturerTally } from "@/lib/best-lecturer";
import styles from "./BestLecturer.module.css";

function votesWord(count: number): string {
  return `${count} ${count === 1 ? "vote" : "votes"}`;
}

export function BestLecturer({
  tally,
  mine,
  lecturers,
}: {
  tally: BestLecturerTally;
  mine: string | null;
  lecturers?: { id: string; name: string }[];
}) {
  const { total, bars } = tally;
  const myName = mine ? lecturers?.find((lecturer) => lecturer.id === mine)?.name : undefined;
  // The longest bar is the full height; with no votes at all nothing is drawn.
  const max = bars ? Math.max(0, ...bars.map((bar) => bar.votes)) : 0;

  return (
    <section className={styles.block} aria-labelledby="best-lecturer-title">
      <div className={styles.head}>
        <h2 className="mono" id="best-lecturer-title">
          Best lecturer
        </h2>
      </div>
      {bars ? (
        <>
          <p className={styles.caption}>
            {`Who students chose as the best lecturer they have been to · ${votesWord(total)}`}
          </p>
          {/* The visible list is its own text alternative, so the bars are hidden from screen readers. */}
          <ol className={styles.list} data-fit={String(Math.min(bars.length, 11))}>
            {bars.map((bar) => (
              <li key={bar.id} data-mine={bar.id === mine ? "" : undefined}>
                <span className={styles.name}>{bar.name}</span>
                <span className={styles.count}>
                  {bar.votes}
                  <span className={styles.srOnly}>{bar.votes === 1 ? " vote" : " votes"}</span>
                </span>
                {bar.id === mine && <span className={styles.mine}>Your choice</span>}
                <span
                  className={styles.bar}
                  aria-hidden="true"
                  style={{ "--share": max > 0 ? bar.votes / max : 0 } as CSSProperties}
                />
              </li>
            ))}
          </ol>
        </>
      ) : (
        <>
          <p className={styles.note}>{`Not enough votes yet · ${votesWord(total)} so far`}</p>
          {myName && <p className={styles.note}>{`Your choice: ${myName}`}</p>}
        </>
      )}
    </section>
  );
}
