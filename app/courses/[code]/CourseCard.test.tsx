import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { CourseRanks } from "@/lib/course-insights";
import { buildCourseSheet } from "@/lib/course-sheet";
import type { CourseDetails } from "@/lib/course-sheet-data";
import type { ProfessorStatsRow, SubjectStatsRow } from "@/lib/score";
import { CourseCard } from "./CourseCard";

vi.mock("next/link", () => ({
  default: ({ href, children, className }: { href: string; children: ReactNode; className?: string }) => (
    <a href={href} className={className}>
      {children}
    </a>
  ),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {}, push: () => {}, replace: () => {} }) }));
vi.mock("./actions", () => ({ submitRating: async () => ({ ok: true }) }));

const course: CourseDetails = {
  id: "c",
  code: "CSE9",
  name: "Early Course",
  programme: "CSE",
  year: 1,
  quarters: [1],
  firstCohort: null,
  previous: null,
  elective: false,
  taughtInParallel: false,
};
const NO_RANKS: CourseRanks = { available: true, score: {}, professor: {}, lighterLoad: null };

function subjectRow(votes: number, values: [number, number, number] | null, early: boolean): SubjectStatsRow {
  return {
    course_id: "c",
    difficulty: values?.[0] ?? null,
    exam_level: values?.[1] ?? null,
    interest: values?.[2] ?? null,
    difficulty_votes: votes,
    exam_level_votes: votes,
    interest_votes: votes,
    votes,
    enough_votes: values !== null && !early,
    averages_shown: values !== null,
  };
}

function professorRow(votes: number, value: number | null, early: boolean): ProfessorStatsRow {
  return {
    course_id: "c",
    professor_id: "p",
    hidden: false,
    engagement: value,
    understanding: value,
    approachability: value,
    engagement_votes: votes,
    understanding_votes: votes,
    approachability_votes: votes,
    votes,
    enough_votes: value !== null && !early,
    averages_shown: value !== null,
  };
}

function render(subject: SubjectStatsRow, professor: ProfessorStatsRow): string {
  const sheet = buildCourseSheet([{ id: "p", name: "Dr. P", hidden: false }], subject, [professor]);
  return renderToStaticMarkup(
    <CourseCard
      course={course}
      sheet={sheet}
      resources={null}
      booklets={{ knowledge: null, exams: null }}
      ranks={NO_RANKS}
      parts={[]}
      ownRating={{ subject: null, parts: {}, professors: {}, best: null }}
      lock={null}
    />,
  ).replace(/<!-- -->/g, "");
}

describe("the course card with early ratings", () => {
  it("shows an early headline, early bars without a chart and rank notes, but no verdict", () => {
    // Early subject (4 votes, an admin's exact 6.25 is shown as 6.5), full professor.
    const html = render(subjectRow(4, [6.25, 7, 5], true), professorRow(10, 8, false));
    expect(html).toContain("Difficulty · early rating");
    expect(html).toContain("Early rating · 4 votes");
    expect(html).toContain("Early difficulty with Dr. P");
    expect(html).toContain("Ranked from 5 votes");
    expect(html).not.toContain("Hard, but well taught");
    expect(html).not.toContain("Smooth ride");
    expect(html).not.toContain("Manageable solo");
    expect(html).not.toContain("Brace yourself");
    // The rounded value, never the exact one.
    expect(html).toContain("6.5");
    expect(html).not.toContain("6.3");
    // No bar is a button that opens a chart (there are no vote details below 5 votes).
    expect(html).not.toContain("aria-expanded");
  });

  it("shows a question mark, not a dash, on the rank tiles of early blocks", () => {
    const html = render(subjectRow(4, [6, 7, 5], true), professorRow(3, 8, true));
    const tiles = html.slice(html.indexOf('aria-label="Ranks"'), html.indexOf("</ul>", html.indexOf('aria-label="Ranks"')));
    expect(tiles).toContain("Ranked from 5 votes");
    const values = [...tiles.matchAll(/<span aria-hidden="true">([^<]*)<\/span>/g)].map((m) => m[1]);
    expect(values).toEqual(["?", "?", "?"]);
  });

  it("shows the plain headline and no early text when both blocks are full", () => {
    const html = render(subjectRow(10, [6, 7, 5], false), professorRow(10, 8, false));
    expect(html).toContain("Difficulty · higher is harder");
    expect(html).not.toContain("early rating");
    expect(html).not.toContain("Early rating");
    expect(html).not.toContain("Ranked from 5 votes");
  });

  it("waits for votes below 3 and shows no early text", () => {
    const html = render(subjectRow(2, null, false), professorRow(2, null, false));
    expect(html).toContain("No difficulty score yet");
    expect(html).not.toContain("Early rating");
  });

  it("shows an early professor with a full subject", () => {
    const html = render(subjectRow(10, [6, 7, 5], false), professorRow(3, 8, true));
    expect(html).toContain("Difficulty · early rating");
    expect(html).toContain("Early rating · 3 votes");
    expect(html).not.toContain("Difficulty · higher is harder");
  });
});
