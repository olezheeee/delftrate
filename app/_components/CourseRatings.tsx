// The ratings of a course as the calendar and the electives pop-up show them: the overall
// difficulty as "5.4/10", and under it two circles for the subject's load and the professor.
import type { CSSProperties } from "react";
import { difficultyColour, loadColour, teachColour, type CourseNumbers } from "@/lib/calendar";
import styles from "./CourseCalendar.module.css";

export const CIRCLES = [
  { kind: "score", name: "Difficulty" },
  { kind: "load", name: "Subject load" },
  { kind: "teach", name: "Professor" },
] as const satisfies readonly { kind: keyof CourseNumbers; name: string }[];

// One decimal, as on the course's own page. A full 10 is written without it: "10.0" does
// not fit in a small circle.
export function tenth(value: number): string {
  const text = value.toFixed(1);
  return text === "10.0" ? "10" : text;
}

// For a screen reader, which gets the numbers in the link's name instead of the circles.
export function ratingText(numbers: CourseNumbers): string {
  const parts = CIRCLES.flatMap(({ kind, name }) => {
    const value = numbers[kind];
    return value === null ? [] : [`${name.toLowerCase()} ${tenth(value)}`];
  });
  return parts.length > 0 ? `${parts.join(", ")} out of 10` : "not rated yet";
}


// The overall score on top; under it the subject's load and the professor.
export function Ratings({ numbers }: { numbers: CourseNumbers }) {
  return (
    <span className={styles.scores}>
      <Overall score={numbers.score} />
      <span className={styles.pair}>
        <Ring kind="load" value={numbers.load} />
        <Ring kind="teach" value={numbers.teach} />
      </span>
    </span>
  );
}

// The overall difficulty of the course, written as "5.4/10": the higher, the harder, and
// 10 is a course that is impossible to pass (the lowest it can be is 0, not 1). The number takes its own colour: the site's blue for an
// easy course, white in between, a warm tone for a hard one (difficultyColour), so the
// colour never says anything the number does not.
function Overall({ score }: { score: number | null }) {
  const text = score === null ? null : tenth(score);
  return (
    <span
      className={styles.overall}
      data-empty={text === null ? "" : undefined}
      title={
        text === null
          ? "Difficulty: too few votes so far"
          : `Difficulty: ${text} out of 10. Higher is harder.`
      }
      style={score === null ? undefined : ({ "--tone": difficultyColour(score) } as CSSProperties)}
    >
      <b aria-hidden="true">{text ?? "–"}</b>
      <span aria-hidden="true">/10</span>
    </span>
  );
}

// One circle: a ring filled as far as the number goes (out of 10), with the number inside.
// Empty with a dash while there are too few votes. The number takes the colour of what it
// says: blue for a light subject or a strong professor, warm for the opposite.
function Ring({ kind, value }: { kind: "load" | "teach"; value: number | null }) {
  const name = CIRCLES.find((circle) => circle.kind === kind)!.name;
  const text = value === null ? null : tenth(value);
  const title = text === null ? `${name}: too few votes so far` : `${name}: ${text} out of 10`;
  const colour = value === null ? null : kind === "load" ? loadColour(value) : teachColour(value);
  return (
    <span
      className={styles.ring}
      data-kind={kind}
      data-empty={text === null ? "" : undefined}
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
      <b aria-hidden="true">{text ?? "–"}</b>
    </span>
  );
}
