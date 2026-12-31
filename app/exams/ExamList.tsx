// The ranked list of the exams page. A subject with a preparation page is a link; the others say that
// theirs is still to come.
import type { CSSProperties } from "react";
import { loadColour, tenth } from "@/lib/calendar";
import type { ExamRow } from "@/lib/exams";
import styles from "./Exams.module.css";

export function ExamList({ rows }: { rows: readonly ExamRow[] }) {
  return (
    <>
      <p className={styles.key}>Hardest exam first, by the exam level students gave. Out of 10.</p>
      <ol className={styles.list}>
        {rows.map((row, index) => (
          <li key={`${row.code} ${row.name}`} style={{ "--i": index } as CSSProperties}>
            {row.prepare ? (
              // A plain <a>, not next/link: the target is a static file in public/, not a route.
              <a href={row.prepare} className={styles.row}>
                <Row row={row} rank={index + 1} />
                <span className={styles.go}>Prepare</span>
              </a>
            ) : (
              <div className={styles.row} data-empty="">
                <Row row={row} rank={index + 1} />
                <span className={styles.soon}>Coming soon</span>
              </div>
            )}
          </li>
        ))}
      </ol>
    </>
  );
}

function Row({ row, rank }: { row: ExamRow; rank: number }) {
  const { level } = row;
  const notes = [
    row.elective ? "elective" : "",
    level?.whole ? "rating of the whole course" : "",
    level?.early ? "early rating" : "",
  ].filter(Boolean);
  return (
    <>
      <span className={styles.rank} aria-hidden="true">
        {level ? rank : "–"}
      </span>
      <span className={styles.text}>
        <b>{row.name}</b>
        <small>{[row.code, ...notes].join(" · ")}</small>
      </span>
      {level ? (
        <span
          className={styles.level}
          style={{ "--tone": loadColour(level.value), "--share": `${Math.min(Math.max(level.value, 0), 10) * 10}%` } as CSSProperties}
        >
          <span className={styles.sr}>Exam level </span>
          <b>
            {level.early ? "~" : ""}
            {tenth(level.value)}
          </b>
          <i aria-hidden="true" />
        </span>
      ) : (
        <span className={styles.none}>Not rated yet</span>
      )}
    </>
  );
}
