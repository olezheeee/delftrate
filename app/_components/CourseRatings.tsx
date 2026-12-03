// The ratings of a course as the calendar and the electives pop-up show them: the overall
// difficulty as "5.4/10", and under it two circles for the subject's load and the professor.
import type { CSSProperties } from "react";
import { difficultyColour, loadColour, teachColour, tenth, type CourseNumbers } from "@/lib/calendar";
import styles from "./CourseCalendar.module.css";

export const CIRCLES = [
  { kind: "score", name: "Difficulty" },
  { kind: "load", name: "Subject load" },
  { kind: "teach", name: "Professor" },
] as const satisfies readonly { kind: keyof CourseNumbers; name: string }[];

// The numbers of a tile. `borrowed`: a part's tile that shows the difficulty and subject load
// of its whole course (see partNumbers in lib/calendar.ts).
type TileNumbers = CourseNumbers & { borrowed?: boolean };

// The overall score on top; under it the subject's load and the professor.
export function Ratings({ numbers }: { numbers: TileNumbers }) {
  const whole = numbers.borrowed === true;
  return (
    <span className={styles.scores}>
      <Overall score={numbers.score} whole={whole} noProfessor={numbers.noProfessor} early={numbers.scoreEarly === true} />
      <span className={styles.pair}>
        <Ring kind="load" value={numbers.load} whole={whole} early={numbers.loadEarly === true} />
        <Ring kind="teach" value={numbers.teach} noProfessor={numbers.noProfessor} early={numbers.teachEarly === true} />
      </span>
    </span>
  );
}

// The overall difficulty of the course, written as "5.4/10": the higher, the harder, and
// 10 is a course that is impossible to pass (the lowest it can be is 0, not 1). The number takes its own colour: the site's blue for an
// easy course, white in between, a warm tone for a hard one (difficultyColour), so the
// colour never says anything the number does not.
// `whole`: a part's tile that shows the number of its whole course.
// `noProfessor`: the difficulty needs a professor's score, and there is no professor to
// rate, so a dash stands where the question mark of too few votes would.
function Overall({
  score,
  whole = false,
  noProfessor = false,
  early: earlyFlag = false,
}: {
  score: number | null;
  whole?: boolean;
  noProfessor?: boolean;
  early?: boolean;
}) {
  const text = score === null || noProfessor ? null : tenth(score);
  // An early number (from fewer than 5 votes) is faded and has a "~" before it.
  const early = earlyFlag && text !== null;
  return (
    <span
      className={styles.overall}
      data-empty={text === null ? "" : undefined}
      data-early={early ? "" : undefined}
      title={
        noProfessor
          ? "Difficulty: none without a professor, and no professor is listed"
          : text === null
            ? "Difficulty: too few votes so far"
            : `Difficulty${whole ? " of the whole course" : ""}: ${text} out of 10${early ? ", an early rating from fewer than 5 votes" : ""}. Higher is harder.`
      }
      style={text === null || score === null ? undefined : ({ "--tone": difficultyColour(score) } as CSSProperties)}
    >
      <b aria-hidden="true">
        {early ? "~" : ""}
        {text ?? (noProfessor ? "–" : "?")}
      </b>
      <span aria-hidden="true">/10</span>
    </span>
  );
}

// One circle: a ring filled as far as the number goes (out of 10), with the number inside.
// Empty with a question mark while there are too few votes, and with a dash for the professor
// of a course that has none listed. The number takes the colour of what it says: blue for a
// light subject or a strong professor, warm for the opposite.
function Ring({
  kind,
  value: given,
  whole = false,
  noProfessor = false,
  early: earlyFlag = false,
}: {
  kind: "load" | "teach";
  value: number | null;
  whole?: boolean;
  noProfessor?: boolean;
  early?: boolean;
}) {
  const name = CIRCLES.find((circle) => circle.kind === kind)!.name;
  const absent = kind === "teach" && noProfessor;
  const value = absent ? null : given;
  const text = value === null ? null : tenth(value);
  const early = earlyFlag && text !== null;
  const title = absent
    ? `${name}: no professor listed`
    : text === null
      ? `${name}: too few votes so far`
      : `${name}${whole ? " of the whole course" : ""}: ${text} out of 10${early ? ", an early rating from fewer than 5 votes" : ""}`;
  const colour = value === null ? null : kind === "load" ? loadColour(value) : teachColour(value);
  return (
    <span
      className={styles.ring}
      data-kind={kind}
      data-empty={text === null ? "" : undefined}
      data-early={early ? "" : undefined}
      title={title}
      style={colour ? ({ "--tone": colour } as CSSProperties) : undefined}
    >
      <svg viewBox="0 0 36 36" aria-hidden="true">
        <circle className={styles.track} cx="18" cy="18" r="16" />
        {value !== null && (
          <circle
            className={styles.arc}
            cx="18"
            cy="18"
            r="16"
            // The circle counts as 100 long, so a 7.4 fills 74 of it.
            pathLength={100}
            strokeDasharray={`${Math.min(Math.max(value, 0), 10) * 10} 100`}
          />
        )}
      </svg>
      <b aria-hidden="true">{text ?? (absent ? "–" : "?")}</b>
    </span>
  );
}
