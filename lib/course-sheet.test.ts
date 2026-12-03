import { describe, expect, it } from "vitest";
import { buildCourseSheet, withStartProfessor } from "./course-sheet";
import { combinedScore } from "./score";
import type { ProfessorStatsRow, SubjectStatsRow } from "./score";

const COURSE = "c";

function subject(votes: number, values: [number, number, number] | null): SubjectStatsRow {
  return {
    course_id: COURSE,
    difficulty: values?.[0] ?? null,
    exam_level: values?.[1] ?? null,
    interest: values?.[2] ?? null,
    difficulty_votes: votes,
    exam_level_votes: votes,
    interest_votes: votes,
    votes,
    enough_votes: values !== null,
    averages_shown: values !== null,
  };
}

function professor(id: string, votes: number, value: number | null, hidden = false): ProfessorStatsRow {
  return {
    course_id: COURSE,
    professor_id: id,
    hidden,
    engagement: value,
    understanding: value,
    approachability: value,
    engagement_votes: votes,
    understanding_votes: votes,
    approachability_votes: votes,
    votes,
    enough_votes: value !== null,
    averages_shown: value !== null,
  };
}

const ADA = { id: "a", name: "Ada", hidden: false };
const BOB = { id: "b", name: "Bob", hidden: false };

describe("the course sheet", () => {
  it("shows the averages and the combined score once both blocks have enough votes", () => {
    const sheet = buildCourseSheet([ADA], subject(12, [8, 8, 6]), [professor("a", 10, 9)]);
    expect(sheet.subject).toEqual({
      votes: 12,
      averages: { difficulty: 8, exam_level: 8, interest: 6 },
      early: null,
      load: 8,
    });
    expect(sheet.professors).toHaveLength(1);
    expect(sheet.professors[0]).toMatchObject({ id: "a", name: "Ada", votes: 10, teach: 9 });
    // 0.65 * 8 + 0.23 * (10 - 9) + 0.12 * (10 - 6)
    expect(sheet.professors[0].combined?.score).toBeCloseTo(5.91);
    expect(sheet.professors[0].combined?.verdict).toBe("hard-well-taught");
  });

  it("gives the vote count and no numbers while a block is below the minimum", () => {
    const sheet = buildCourseSheet([ADA], subject(9, null), [professor("a", 4, null)]);
    expect(sheet.subject).toEqual({ votes: 9, averages: null, early: null, load: null });
    expect(sheet.professors[0]).toMatchObject({ votes: 4, averages: null, teach: null, combined: null });
  });

  it("shows nothing early for rows from before the early averages migration (no averages_shown)", () => {
    const oldSubject = { ...subject(4, null), averages_shown: undefined } as unknown as SubjectStatsRow;
    const oldProfessor = { ...professor("a", 3, null), averages_shown: undefined } as unknown as ProfessorStatsRow;
    const sheet = buildCourseSheet([ADA], oldSubject, [oldProfessor]);
    expect(sheet.subject).toEqual({ votes: 4, averages: null, early: null, load: null });
    expect(sheet.professors[0]).toMatchObject({ averages: null, early: null, earlyScore: null, combined: null });
  });

  it("has no combined score while only one of the two blocks has enough votes", () => {
    expect(buildCourseSheet([ADA], subject(9, null), [professor("a", 10, 9)]).professors[0].combined).toBeNull();
    expect(buildCourseSheet([ADA], subject(10, [5, 5, 5]), [professor("a", 9, null)]).professors[0].combined).toBeNull();
  });

  it("starts on the best rated professor with enough votes", () => {
    const sheet = buildCourseSheet([ADA, BOB], subject(10, [5, 5, 5]), [professor("a", 10, 7), professor("b", 10, 9)]);
    expect(sheet.professors.map((p) => p.name)).toEqual(["Ada", "Bob"]);
    expect(sheet.startProfessorId).toBe("b");
  });

  it("starts on the first professor when none has enough votes, and on nobody without professors", () => {
    expect(buildCourseSheet([BOB, ADA], null, []).startProfessorId).toBe("a");
    const empty = buildCourseSheet([], null, []);
    expect(empty).toEqual({ subject: { votes: 0, averages: null, early: null, load: null }, professors: [], startProfessorId: null });
  });

  it("leaves a hidden professor out, also when an admin receives the row", () => {
    const hidden = { id: "h", name: "Hidden", hidden: true };
    const sheet = buildCourseSheet([ADA, hidden], subject(10, [5, 5, 5]), [
      professor("a", 10, 6),
      professor("h", 10, 10, true),
    ]);
    expect(sheet.professors.map((p) => p.id)).toEqual(["a"]);
    expect(sheet.startProfessorId).toBe("a");
  });

  it("starts on the professor the address asks for, if that professor is visible", () => {
    const hidden = { id: "h", name: "Hidden", hidden: true };
    const sheet = buildCourseSheet([ADA, BOB, hidden], subject(10, [5, 5, 5]), [
      professor("a", 10, 7),
      professor("b", 10, 9),
    ]);
    expect(withStartProfessor(sheet, "a").startProfessorId).toBe("a");
    expect(withStartProfessor(sheet, "b").startProfessorId).toBe("b");
    expect(withStartProfessor(sheet, "h")).toBe(sheet);
    expect(withStartProfessor(sheet, "nobody")).toBe(sheet);
    expect(withStartProfessor(sheet, undefined)).toBe(sheet);
    expect(withStartProfessor(sheet, ["a", "b"])).toBe(sheet);
  });
});

// Early rows: shown from 3 votes, not yet 5.
const earlySubject = (values: [number, number, number], votes = 3): SubjectStatsRow => ({
  ...subject(votes, values),
  enough_votes: false,
  averages_shown: true,
});
const earlyProfessor = (id: string, votes: number, value: number): ProfessorStatsRow => ({
  ...professor(id, votes, value),
  enough_votes: false,
  averages_shown: true,
});

describe("early averages", () => {
  it("rounds an exact early row (an admin) to 0.5 and keeps averages null", () => {
    const sheet = buildCourseSheet([ADA], earlySubject([6.3, 7.8, 5.2]), [earlyProfessor("a", 4, 8.74)]);
    expect(sheet.subject.averages).toBeNull();
    expect(sheet.subject.early).toEqual({ difficulty: 6.5, exam_level: 8, interest: 5 });
    expect(sheet.subject.load).toBeNull();
    expect(sheet.professors[0].early).toEqual({ engagement: 8.5, understanding: 8.5, approachability: 8.5 });
    expect(sheet.professors[0].averages).toBeNull();
    expect(sheet.professors[0].combined).toBeNull();
  });

  it("scores an early subject with an early professor from the rounded inputs", () => {
    const sheet = buildCourseSheet([ADA], earlySubject([6.5, 8, 5]), [earlyProfessor("a", 3, 8.5)]);
    expect(sheet.professors[0].earlyScore).toBe(
      combinedScore({ difficulty: 6.5, exam_level: 8, interest: 5 }, { engagement: 8.5, understanding: 8.5, approachability: 8.5 }),
    );
  });

  it("scores an early subject with a full professor, and a full subject with an early professor", () => {
    const a = buildCourseSheet([ADA], earlySubject([6, 8, 5]), [professor("a", 10, 9)]).professors[0];
    expect(a.combined).toBeNull();
    expect(a.earlyScore).toBe(combinedScore({ difficulty: 6, exam_level: 8, interest: 5 }, { engagement: 9, understanding: 9, approachability: 9 }));
    const b = buildCourseSheet([ADA], subject(10, [6, 8, 5]), [earlyProfessor("a", 3, 7)]).professors[0];
    expect(b.combined).toBeNull();
    expect(b.earlyScore).not.toBeNull();
  });

  it("has no earlyScore when both are full (combined has it) and no early at 2 votes", () => {
    const full = buildCourseSheet([ADA], subject(10, [6, 8, 5]), [professor("a", 10, 9)]).professors[0];
    expect(full.earlyScore).toBeNull();
    expect(full.combined).not.toBeNull();
    const two: SubjectStatsRow = { ...subject(2, [6, 8, 5]), enough_votes: false, averages_shown: false };
    const sheet = buildCourseSheet([ADA], two, [{ ...professor("a", 2, 9), enough_votes: false, averages_shown: false }]);
    expect(sheet.subject.early).toBeNull();
    expect(sheet.professors[0].early).toBeNull();
    expect(sheet.professors[0].earlyScore).toBeNull();
  });

  it("starts on a full professor before an early one", () => {
    const sheet = buildCourseSheet([ADA, BOB], subject(10, [5, 5, 5]), [professor("a", 10, 6), earlyProfessor("b", 4, 10)]);
    expect(sheet.startProfessorId).toBe("a");
  });

  it("starts on the best early professor when no full one exists, by votes then id on a tie", () => {
    const best = buildCourseSheet([ADA, BOB], null, [earlyProfessor("a", 3, 6), earlyProfessor("b", 3, 9)]);
    expect(best.startProfessorId).toBe("b");
    const tie = buildCourseSheet([ADA, BOB], null, [earlyProfessor("a", 3, 8), earlyProfessor("b", 4, 8)]);
    expect(tie.startProfessorId).toBe("b");
    const id = buildCourseSheet([BOB, ADA], null, [earlyProfessor("a", 3, 8), earlyProfessor("b", 3, 8)]);
    expect(id.startProfessorId).toBe("a");
  });
});
