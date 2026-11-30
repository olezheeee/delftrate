import { describe, expect, it } from "vitest";
import { programmeName } from "./auth/programmes";
import {
  MAX_LECTURERS,
  MAX_PARTS,
  NO_LECTURER,
  bestVoteErrorMessage,
  isRatingValue,
  parseRating,
  partOpenings,
  postResultMessage,
  ratingErrorMessage,
  ratingLock,
  ratingLockMessage,
  startingValues,
} from "./rating";

const COURSE = "123e4567-e89b-12d3-a456-426614174000";
const PROF = "A1B2C3D4-0000-4000-8000-000000000001";
const PROF2 = "a1b2c3d4-0000-4000-8000-000000000002";
const subject = () => ({ difficulty: 5, exam_level: 6.5, interest: 7 });
const lecturerValues = () => ({ engagement: 0, understanding: 10, approachability: 3.5 });
const lecturer = (professorId = PROF) => ({ professorId, values: lecturerValues() });
const input = (over: Record<string, unknown> = {}) => ({
  courseId: COURSE,
  subject: subject(),
  lecturers: [lecturer()],
  ...over,
});
const MISSING = "Rate every slider before posting.";
const RANGE = "Every value must be between 0 and 10, in half-point steps.";
const BROKEN = "This rating could not be saved. Reload the page and try again.";
const fail = (error: string) => ({ ok: false, error });
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

describe("isRatingValue", () => {
  it("accepts half steps from 0 to 10", () => {
    for (const v of [0, 0.5, 5, 9.5, 10]) expect(isRatingValue(v)).toBe(true);
  });
  it("rejects everything else", () => {
    for (const v of [-0.5, 10.5, 7.2, 7.25, NaN, Infinity, "5", null, undefined]) expect(isRatingValue(v)).toBe(false);
  });
});

describe("parseRating", () => {
  it("accepts one lecturer", () => {
    expect(parseRating(input())).toEqual({
      ok: true,
      data: { courseId: COURSE, subject: subject(), parts: [], lecturers: [lecturer()], bestProfessorId: null },
    });
  });
  it("accepts two lecturers in the order given", () => {
    const result = parseRating(input({ lecturers: [lecturer(PROF2), lecturer(PROF)] }));
    expect(result).toEqual({
      ok: true,
      data: { courseId: COURSE, subject: subject(), parts: [], lecturers: [lecturer(PROF2), lecturer(PROF)], bestProfessorId: null },
    });
  });
  it("drops extra keys everywhere", () => {
    const result = parseRating({
      ...input(),
      extra: 1,
      subject: { ...subject(), other: 4 },
      lecturers: [{ ...lecturer(), note: "x", values: { ...lecturerValues(), other: 4 } }],
    });
    expect(result).toEqual({
      ok: true,
      data: { courseId: COURSE, subject: subject(), parts: [], lecturers: [lecturer()], bestProfessorId: null },
    });
    if (result.ok) {
      expect(Object.keys(result.data)).toEqual(["courseId", "subject", "parts", "lecturers", "bestProfessorId"]);
      expect(Object.keys(result.data.subject ?? {})).toHaveLength(3);
      expect(Object.keys(result.data.lecturers[0])).toEqual(["professorId", "values"]);
      expect(Object.keys(result.data.lecturers[0].values)).toHaveLength(3);
    }
  });

  it("rejects input that is not an object", () => {
    for (const bad of [null, undefined, "x", 4, []]) expect(parseRating(bad)).toEqual(fail(BROKEN));
  });
  it("rejects a bad course id", () => {
    for (const bad of ["nope", "", 5, null, undefined, COURSE + "0"]) {
      expect(parseRating(input({ courseId: bad }))).toEqual(fail(BROKEN));
    }
  });
  it("rejects a subject that is not an object", () => {
    for (const bad of ["x", null, undefined, [], 3]) expect(parseRating(input({ subject: bad }))).toEqual(fail(BROKEN));
  });
  it("rejects lecturers that are not an array", () => {
    for (const bad of ["x", null, undefined, {}, 3]) expect(parseRating(input({ lecturers: bad }))).toEqual(fail(BROKEN));
  });
  it("rejects a bad professor id", () => {
    for (const bad of ["nope", "", 5, null, undefined, PROF + "0"]) {
      expect(parseRating(input({ lecturers: [{ professorId: bad, values: lecturerValues() }] }))).toEqual(fail(BROKEN));
    }
  });
  it("rejects an entry or its values that are not objects", () => {
    for (const bad of [null, "x", 4, []]) {
      expect(parseRating(input({ lecturers: [bad] }))).toEqual(fail(BROKEN));
      expect(parseRating(input({ lecturers: [{ professorId: PROF, values: bad }] }))).toEqual(fail(BROKEN));
    }
    expect(parseRating(input({ lecturers: [{ professorId: PROF }] }))).toEqual(fail(BROKEN));
  });
  it("accepts MAX_LECTURERS lecturers and rejects one more", () => {
    const many = (n: number) => Array.from({ length: n }, (_, i) => lecturer(uuid(i + 1)));
    expect(parseRating(input({ lecturers: many(MAX_LECTURERS) })).ok).toBe(true);
    expect(parseRating(input({ lecturers: many(MAX_LECTURERS + 1) }))).toEqual(fail(BROKEN));
  });
  it("rejects the same professor twice, whatever the letter case", () => {
    expect(parseRating(input({ lecturers: [lecturer(PROF), lecturer(PROF)] }))).toEqual(fail(BROKEN));
    expect(parseRating(input({ lecturers: [lecturer(PROF), lecturer(PROF.toLowerCase())] }))).toEqual(fail(BROKEN));
  });
  it("checks the shape of every entry before the values", () => {
    // The first entry misses its values and the second has none at all: a malformed entry wins.
    const incomplete = { professorId: PROF, values: {} };
    const malformed = { professorId: uuid(99), values: "6" };
    expect(parseRating(input({ lecturers: [incomplete, malformed] }))).toEqual(fail(BROKEN));
  });

  it("asks for a lecturer when the list is empty", () => {
    expect(NO_LECTURER).toBe("Choose at least one lecturer who taught you.");
    expect(parseRating(input({ lecturers: [] }))).toEqual(fail(NO_LECTURER));
    // Before the value checks.
    expect(parseRating(input({ lecturers: [], subject: {} }))).toEqual(fail(NO_LECTURER));
  });

  it.each(["difficulty", "exam_level", "interest"])("reports subject value %s missing", (key) => {
    const missing: Record<string, unknown> = subject();
    delete missing[key];
    expect(parseRating(input({ subject: missing }))).toEqual(fail(MISSING));
    expect(parseRating(input({ subject: { ...missing, [key]: null } }))).toEqual(fail(MISSING));
  });
  it.each(["engagement", "understanding", "approachability"])("reports lecturer value %s missing", (key) => {
    const missing: Record<string, unknown> = lecturerValues();
    delete missing[key];
    for (const values of [missing, { ...missing, [key]: null }]) {
      expect(parseRating(input({ lecturers: [lecturer(PROF), { professorId: PROF2, values }] }))).toEqual(fail(MISSING));
    }
  });
  it.each([-0.5, 10.5, 7.2, 7.25, NaN, Infinity, "5"])("rejects the value %s", (bad) => {
    expect(parseRating(input({ subject: { ...subject(), interest: bad } }))).toEqual(fail(RANGE));
    expect(
      parseRating(input({ lecturers: [lecturer(PROF), { professorId: PROF2, values: { ...lecturerValues(), engagement: bad } }] })),
    ).toEqual(fail(RANGE));
  });
});

describe("postResultMessage", () => {
  const names: Record<string, string> = { a: "Dr A", b: "Dr B", c: "Dr C", d: "Dr D" };
  const nameOf = (id: string) => names[id];
  const error = "Your rating could not be saved. Please try again in a moment.";
  it("confirms a saved rating", () => {
    expect(postResultMessage({ ok: true, saved: ["a", "b"] }, nameOf)).toBe("Your rating is saved.");
  });
  it("gives the error alone when the only lecturer failed or nothing was sent", () => {
    expect(postResultMessage({ ok: false, saved: [], notSaved: ["a"], error }, nameOf)).toBe(error);
    expect(postResultMessage({ ok: false, saved: [], notSaved: [], error }, nameOf)).toBe(error);
  });
  it("names the saved lecturer and the one that failed", () => {
    expect(postResultMessage({ ok: false, saved: ["a"], notSaved: ["b"], error }, nameOf)).toBe(
      `Your rating of Dr A is saved. Not saved for Dr B. ${error}`,
    );
  });
  it("says which lecturers were never sent", () => {
    expect(postResultMessage({ ok: false, saved: ["a"], notSaved: ["b", "c"], error }, nameOf)).toBe(
      `Your rating of Dr A is saved. Not saved for Dr B. ${error} Dr C was not sent yet, so post again to save that rating.`,
    );
    expect(postResultMessage({ ok: false, saved: [], notSaved: ["a", "b", "c"], error }, nameOf)).toBe(
      `Not saved for Dr A. ${error} Dr B and Dr C were not sent yet, so post again to save those ratings.`,
    );
  });
  it("joins three names with commas and and", () => {
    expect(postResultMessage({ ok: false, saved: ["a", "b", "c"], notSaved: ["d"], error }, nameOf)).toBe(
      `Your rating of Dr A, Dr B and Dr C is saved. Not saved for Dr D. ${error}`,
    );
  });
  it("names an unknown id as a lecturer no longer listed", () => {
    expect(postResultMessage({ ok: false, saved: ["a"], notSaved: ["zzz"], error }, nameOf)).toBe(
      `Your rating of Dr A is saved. Not saved for a lecturer no longer listed. ${error}`,
    );
  });
  it("copes with an empty notSaved after a save", () => {
    expect(postResultMessage({ ok: false, saved: ["a", "b"], notSaved: [], error }, nameOf)).toBe(
      `Your rating of Dr A and Dr B is saved. ${error}`,
    );
  });
});

describe("postResultMessage with bestNotSaved", () => {
  const nameOf = (id: string) => ({ a: "Dr A", b: "Dr B", c: "Dr C" })[id];
  const error = "Your rating could not be saved. Please try again in a moment.";
  it("says the ratings are saved but the best choice is not", () => {
    expect(postResultMessage({ ok: false, saved: ["a", "b"], notSaved: [], error, bestNotSaved: true }, nameOf)).toBe(
      `Your rating of Dr A and Dr B is saved, but your choice of best lecturer is not. ${error}`,
    );
  });
  it("adds the lecturers that were not sent yet", () => {
    expect(postResultMessage({ ok: false, saved: ["a"], notSaved: ["b"], error, bestNotSaved: true }, nameOf)).toBe(
      `Your rating of Dr A is saved, but your choice of best lecturer is not. ${error} Dr B was not sent yet, so post again to save that rating.`,
    );
    expect(postResultMessage({ ok: false, saved: ["a"], notSaved: ["b", "c"], error, bestNotSaved: true }, nameOf)).toBe(
      `Your rating of Dr A is saved, but your choice of best lecturer is not. ${error} Dr B and Dr C were not sent yet, so post again to save those ratings.`,
    );
  });
});

describe("bestVoteErrorMessage", () => {
  it("does not say the rating was not saved when the lecturer is no longer listed", () => {
    expect(bestVoteErrorMessage({ code: "23503", message: "insert or update violates foreign key constraint" })).toBe(
      "This lecturer is no longer listed for this course.",
    );
  });
  it("reads every other error as for a rating", () => {
    const error = { code: "22023", message: "This course does not take a best lecturer vote." };
    expect(bestVoteErrorMessage(error)).toBe(ratingErrorMessage(error));
    expect(bestVoteErrorMessage({ code: "XX000" })).toBe(ratingErrorMessage({ code: "XX000" }));
  });
});

describe("ratingErrorMessage for the best lecturer", () => {
  it("says the course no longer asks for a best lecturer", () => {
    expect(ratingErrorMessage({ code: "22023", message: "This course takes no best lecturer vote." })).toBe(
      "This course no longer asks for a best lecturer. Reload the page.",
    );
  });
  it("asks to rate the lecturer before choosing them", () => {
    expect(ratingErrorMessage({ code: "22023", message: "Rate this lecturer first." })).toBe(
      "Rate this lecturer before choosing them as the best.",
    );
  });
  it("gives the broken input sentence for a missing best lecturer", () => {
    expect(ratingErrorMessage({ code: "23502", message: "best lecturer is null" })).toBe(BROKEN);
    expect(ratingErrorMessage({ code: "23502", message: "other" })).toBe(MISSING);
  });
  it("keeps the old sentence of an existing 22023 case", () => {
    expect(ratingErrorMessage({ code: "22023", message: "Rate per part." })).toBe(
      "This course is now rated per part. Reload the page to rate its parts.",
    );
  });
});

describe("ratingErrorMessage", () => {
  it("maps every code", () => {
    expect(ratingErrorMessage({ code: "42501", message: "You can rate only courses of your own programme." })).toBe(
      "You can rate only courses of your own programme.",
    );
    expect(ratingErrorMessage({ code: "42501", message: "Sign in to rate a course." })).toBe("Sign in to rate a course.");
    expect(ratingErrorMessage({ code: "42501", message: "You can rate only courses of your own curriculum." })).toBe(
      "You can rate only courses of your own curriculum.",
    );
    expect(ratingErrorMessage({ code: "42501", message: "You can rate this course once it has finished." })).toBe(
      "You can rate this course once it has finished.",
    );
    expect(ratingErrorMessage({ code: "23502" })).toBe(MISSING);
    expect(ratingErrorMessage({ code: "23514" })).toBe(RANGE);
    expect(ratingErrorMessage({ code: "23503" })).toBe(
      "This lecturer is no longer listed for this course, so that rating was not saved.",
    );
  });
  it("falls back for anything else", () => {
    const fallback = "Your rating could not be saved. Please try again in a moment.";
    expect(ratingErrorMessage({ code: "42501", message: "Something else" })).toBe(fallback);
    expect(ratingErrorMessage({ code: "XX000", message: "boom" })).toBe(fallback);
    expect(ratingErrorMessage({})).toBe(fallback);
  });
});

describe("parseRating with a best lecturer", () => {
  it("accepts a post without the field and gives null", () => {
    expect(parseRating(input())).toMatchObject({ ok: true, data: { bestProfessorId: null } });
    expect(parseRating(input({ bestProfessorId: null }))).toMatchObject({ ok: true, data: { bestProfessorId: null } });
  });
  it("puts the best lecturer first and keeps the rest in the order sent", () => {
    const P3 = "a1b2c3d4-0000-4000-8000-000000000003";
    const result = parseRating(input({ lecturers: [lecturer(PROF), lecturer(PROF2), lecturer(P3)], bestProfessorId: P3 }));
    expect(result.ok && result.data.lecturers.map((l) => l.professorId)).toEqual([P3, PROF, PROF2]);
  });
  it("spells the best id as the lecturer's own id, whatever letter case was sent", () => {
    const result = parseRating(input({ lecturers: [lecturer(PROF2), lecturer(PROF)], bestProfessorId: PROF.toLowerCase() }));
    expect(result.ok && result.data.bestProfessorId).toBe(PROF);
  });
  it("refuses a best lecturer that was not sent", () => {
    expect(parseRating(input({ bestProfessorId: PROF2 }))).toEqual(fail(BROKEN));
  });
  it("refuses a best lecturer that is not a uuid", () => {
    expect(parseRating(input({ bestProfessorId: "nope" }))).toEqual(fail(BROKEN));
    expect(parseRating(input({ bestProfessorId: 5 }))).toEqual(fail(BROKEN));
  });
});

describe("startingValues", () => {
  const subject = { difficulty: 1, exam_level: 2, interest: 3 };
  const professor = { engagement: 4, understanding: 5, approachability: 6 };
  it("is empty for nothing", () => {
    expect(startingValues({ subject: null, parts: {}, professors: {}, best: null })).toEqual({});
  });
  it("reads the subject only", () => {
    expect(startingValues({ subject: subject, parts: {}, professors: {}, best: null })).toEqual(subject);
  });
  it("reads professors only", () => {
    expect(startingValues({ subject: null, parts: {}, professors: { p1: professor }, best: null })).toEqual({
      "p1:engagement": 4,
      "p1:understanding": 5,
      "p1:approachability": 6,
    });
  });
  it("reads both", () => {
    expect(startingValues({ subject, parts: {}, professors: { p1: professor, p2: professor }, best: null })).toEqual({
      ...subject,
      "p1:engagement": 4,
      "p1:understanding": 5,
      "p1:approachability": 6,
      "p2:engagement": 4,
      "p2:understanding": 5,
      "p2:approachability": 6,
    });
  });
});

describe("ratingLock", () => {
  const base = {
    userProgramme: "CSE",
    courseProgramme: "CSE",
    courseYear: 1,
    courseQuarters: [1],
    studentYear: 2,
    today: "2026-11-30",
    professorCount: 2,
  };
  it("checks the programme first, then whether it has finished, then the professors", () => {
    expect(ratingLock({ ...base, userProgramme: "AE", courseYear: 3, professorCount: 0 })).toEqual({
      kind: "other-programme",
    });
    expect(ratingLock({ ...base, courseYear: 3, professorCount: 0 })).toEqual({ kind: "later-year", year: 3 });
    expect(ratingLock({ ...base, professorCount: 0 })).toEqual({ kind: "no-professor" });
    expect(ratingLock(base)).toBeNull();
  });
  it("locks a course of a newer curriculum for students who started earlier", () => {
    const newer = { ...base, courseYear: 1, courseFirstCohort: 2026 };
    expect(ratingLock({ ...newer, studentYear: 2 })).toEqual({ kind: "other-curriculum", cohort: 2026 });
    expect(ratingLock({ ...newer, studentYear: 3 })).toEqual({ kind: "other-curriculum", cohort: 2026 });
    expect(ratingLock({ ...newer, userProgramme: "AE", studentYear: 2 })).toEqual({ kind: "other-programme" });
    // A year-1 student is in the cohort; the course is theirs once it has finished.
    expect(ratingLock({ ...newer, studentYear: 1, today: "2026-11-06" })).toEqual({ kind: "not-finished", from: "2026-11-07" });
    expect(ratingLock({ ...newer, studentYear: 1 })).toBeNull();
    expect(ratingLock({ ...base, courseFirstCohort: null })).toBeNull();
  });
  it("judges an older cohort by the course it replaced", () => {
    const cse21b = {
      ...base,
      courseYear: 2,
      courseQuarters: [1],
      courseFirstCohort: 2026,
      coursePrevious: { year: 2, quarters: [2] },
    };
    expect(ratingLock({ ...cse21b, studentYear: 3 })).toBeNull();
    expect(ratingLock({ ...cse21b, studentYear: 2 })).toEqual({ kind: "not-finished", from: "2027-01-30" });
    expect(ratingLock({ ...cse21b, studentYear: 2, today: "2027-01-30" })).toBeNull();
    expect(ratingLock({ ...cse21b, studentYear: 1 })).toEqual({ kind: "later-year", year: 2 });
    expect(ratingLock({ ...cse21b, studentYear: 2, coursePrevious: null })).toEqual({
      kind: "other-curriculum",
      cohort: 2026,
    });
  });
  it("opens a same-year course the day after its exam week", () => {
    const same = { ...base, courseYear: 2, studentYear: 2 };
    expect(ratingLock({ ...same, today: "2026-11-06" })).toEqual({ kind: "not-finished", from: "2026-11-07" });
    expect(ratingLock({ ...same, today: "2026-11-07" })).toBeNull();
  });
  it("uses the last quarter of the course", () => {
    const same = { ...base, courseYear: 2, studentYear: 2, courseQuarters: [1, 2] };
    expect(ratingLock(same)).toEqual({ kind: "not-finished", from: "2027-01-30" });
  });
  it("locks a same-year course with no quarters or outside the calendar, without a day", () => {
    const same = { ...base, courseYear: 2, studentYear: 2 };
    expect(ratingLock({ ...same, courseQuarters: [] })).toEqual({ kind: "not-finished", from: null });
    expect(ratingLock({ ...same, today: "2027-09-01" })).toEqual({ kind: "not-finished", from: null });
  });
  it("words the locks", () => {
    expect(ratingLockMessage({ kind: "other-programme" }, "CSE")).toBe(
      `You can rate only courses of your own programme. This one is part of ${programmeName("CSE")}.`,
    );
    expect(ratingLockMessage({ kind: "no-professor" }, "CSE")).toBe(
      "This course can be rated once a professor is listed for it.",
    );
    expect(ratingLockMessage({ kind: "not-finished", from: "2026-11-07" }, "CSE")).toBe(
      "You can rate this course from 7 November, after its exam week.",
    );
    expect(ratingLockMessage({ kind: "not-finished", from: null }, "CSE")).toBe(
      "You can rate this course once it has finished.",
    );
    expect(ratingLockMessage({ kind: "later-year", year: 3 }, "CSE")).toBe(
      "You can rate this course once you have taken it. It is a year-3 course.",
    );
  });

  it("says part instead of course on a part's page, and nothing else changes", () => {
    expect(ratingLockMessage({ kind: "not-finished", from: "2026-11-07" }, "AE", "part")).toBe(
      "You can rate this part from 7 November, after its exam week.",
    );
    expect(ratingLockMessage({ kind: "not-finished", from: null }, "AE", "part")).toBe(
      "You can rate this part once it has finished.",
    );
    expect(ratingLockMessage({ kind: "later-year", year: 2 }, "AE", "part")).toBe(
      "You can rate this part once you have taken it. It is a year-2 course.",
    );
    expect(ratingLockMessage({ kind: "no-professor" }, "AE", "part")).toBe(
      "This part can be rated once a professor is listed for it.",
    );
    for (const lock of [{ kind: "other-programme" }, { kind: "other-curriculum", cohort: 2024 }] as const) {
      expect(ratingLockMessage(lock, "AE", "part")).toBe(ratingLockMessage(lock, "AE"));
    }
  });
});

describe("parseRating with parts", () => {
  const PART = "bbbbbbbb-0000-4000-8000-000000000001";
  const PART2 = "bbbbbbbb-0000-4000-8000-000000000002";
  const part = (partId = PART) => ({ partId, values: subject() });
  const withParts = (over: Record<string, unknown> = {}) => input({ subject: null, parts: [part()], ...over });

  it("accepts parts without a subject", () => {
    expect(parseRating(withParts({ parts: [part(PART2), part()] }))).toEqual({
      ok: true,
      data: { courseId: COURSE, subject: null, parts: [part(PART2), part()], lecturers: [lecturer()], bestProfessorId: null },
    });
    expect(parseRating(withParts({ subject: undefined }))).toMatchObject({ ok: true });
  });
  it("treats missing parts as none", () => {
    const { parts, ...rest } = { ...input(), parts: [] };
    expect(parts).toEqual([]);
    expect(parseRating(rest)).toMatchObject({ ok: true, data: { parts: [] } });
  });
  it("refuses a subject next to parts", () => {
    expect(parseRating(withParts({ subject: subject() }))).toEqual(fail(BROKEN));
  });
  it("refuses a bad parts list", () => {
    for (const bad of ["x", 3, {}]) expect(parseRating(withParts({ parts: bad }))).toEqual(fail(BROKEN));
    const many = Array.from({ length: MAX_PARTS + 1 }, (_, i) => part(`bbbbbbbb-0000-4000-8000-${String(i).padStart(12, "0")}`));
    expect(parseRating(withParts({ parts: many }))).toEqual(fail(BROKEN));
  });
  it("refuses malformed or duplicate parts", () => {
    for (const bad of [null, "x", { partId: "nope", values: subject() }, { partId: PART }, { partId: PART, values: [] }]) {
      expect(parseRating(withParts({ parts: [bad] }))).toEqual(fail(BROKEN));
    }
    expect(parseRating(withParts({ parts: [part(), part(PART.toUpperCase())] }))).toEqual(fail(BROKEN));
  });
  it("needs every subject value of every part", () => {
    const { interest, ...missing } = subject();
    expect(interest).toBe(7);
    expect(parseRating(withParts({ parts: [part(), { partId: PART2, values: missing }] }))).toEqual(fail(MISSING));
    expect(parseRating(withParts({ parts: [{ partId: PART, values: { ...subject(), interest: null } }] }))).toEqual(fail(MISSING));
  });
  it("refuses a part value out of range", () => {
    expect(parseRating(withParts({ parts: [{ partId: PART, values: { ...subject(), interest: 10.5 } }] }))).toEqual(fail(RANGE));
  });
  it("still needs a lecturer", () => {
    expect(parseRating(withParts({ lecturers: [] }))).toEqual(fail(NO_LECTURER));
  });
  it("drops extra keys in part values", () => {
    const result = parseRating(withParts({ parts: [{ partId: PART, extra: 1, values: { ...subject(), other: 4 } }] }));
    expect(result).toMatchObject({ ok: true, data: { parts: [part()] } });
  });
  it("keeps parts empty when there are none", () => {
    expect(parseRating(input({ parts: [] }))).toMatchObject({ ok: true, data: { parts: [], subject: subject() } });
    expect(parseRating(input({ parts: [], subject: null }))).toEqual(fail(BROKEN));
  });
});

describe("part messages and starting values", () => {
  it("explains part errors", () => {
    expect(ratingErrorMessage({ code: "23503", message: "This part does not belong to this course." })).toBe(
      "This part is no longer listed for this course, so that rating was not saved.",
    );
    expect(ratingErrorMessage({ code: "22023", message: "This course is rated per part." })).toBe(
      "This course is now rated per part. Reload the page to rate its parts.",
    );
    expect(ratingErrorMessage({ code: "22023", message: "other" })).toBe(
      "Your rating could not be saved. Please try again in a moment.",
    );
  });
  it("writes saved parts under their part keys", () => {
    const values = startingValues({
      subject: null,
      parts: { p1: { difficulty: 1, exam_level: 2, interest: 3 } },
      professors: {},
      best: null,
    });
    expect(values).toEqual({ "part:p1:difficulty": 1, "part:p1:exam_level": 2, "part:p1:interest": 3 });
  });
});

describe("ratingLock for a course rated per part", () => {
  // Calculus-like: year 1, quarters 1 and 2, one part in each quarter, a year-1 student.
  const base = {
    userProgramme: "AE",
    courseProgramme: "AE",
    courseYear: 1,
    courseQuarters: [1, 2],
    studentYear: 1,
    professorCount: 2,
    parts: [
      { name: "Part A", quarter: 1 },
      { name: "Part B", quarter: 2 },
    ],
  };

  it("names the part that opens first while no part has finished", () => {
    expect(ratingLock({ ...base, today: "2026-11-06" })).toEqual({ kind: "not-finished", part: "Part A", from: "2026-11-07" });
  });

  it("opens the course once its first part has finished", () => {
    expect(ratingLock({ ...base, today: "2026-11-30" })).toBeNull();
    expect(ratingLock({ ...base, today: "2027-01-30" })).toBeNull();
  });

  it("still asks for a lecturer when a part is open, marking the course as partly open", () => {
    expect(ratingLock({ ...base, today: "2026-11-30", professorCount: 0 })).toEqual({ kind: "no-professor", partly: true });
    // Once the whole course is open the lock is the plain one.
    expect(ratingLock({ ...base, today: "2027-01-30", professorCount: 0 })).toEqual({ kind: "no-professor" });
  });

  it("says that a lecturer of a finished part is missing while the course is partly open", () => {
    expect(ratingLockMessage({ kind: "no-professor", partly: true }, "AE")).toBe(
      "You can rate this course once a lecturer of a finished part is listed.",
    );
    // A part page counts the part's own lecturers, so it keeps the plain sentence.
    expect(ratingLockMessage({ kind: "no-professor", partly: true }, "AE", "part")).toBe(
      "This part can be rated once a professor is listed for it.",
    );
  });

  it("opens everything for a year-2 student", () => {
    expect(ratingLock({ ...base, studentYear: 2, today: "2026-09-15" })).toBeNull();
  });

  it("keeps the later-year lock for a year-1 student on a year-2 course", () => {
    expect(ratingLock({ ...base, courseYear: 2, today: "2026-11-30" })).toEqual({ kind: "later-year", year: 2 });
  });

  it("makes an older cohort wait for the old course, and refuses one without it", () => {
    const older = { ...base, courseYear: 2, courseQuarters: [1], studentYear: 2, courseFirstCohort: 2026 };
    const previous = { year: 2, quarters: [2] };
    // Every part opens with the old course, so the message names the course, not a part.
    expect(ratingLock({ ...older, coursePrevious: previous, today: "2026-11-30" })).toEqual({
      kind: "not-finished",
      from: "2027-01-30",
    });
    expect(ratingLock({ ...older, today: "2026-11-30" })).toEqual({ kind: "other-curriculum", cohort: 2026 });
  });

  it("opens the Q3 part of a Q3 and Q4 course in April", () => {
    const ae = { ...base, courseQuarters: [3, 4], parts: [{ name: "Q3 part", quarter: 3 }, { name: "Q4 part", quarter: 4 }] };
    expect(ratingLock({ ...ae, today: "2027-04-17" })).toBeNull();
    expect(ratingLock({ ...ae, today: "2027-04-16" })).toEqual({ kind: "not-finished", part: "Q3 part", from: "2027-04-17" });
  });

  it("behaves as before without parts, or with an empty list", () => {
    const without = { ...base, parts: undefined, today: "2026-11-30" };
    expect(ratingLock(without)).toEqual({ kind: "not-finished", from: "2027-01-30" });
    expect(ratingLock({ ...without, parts: [] })).toEqual({ kind: "not-finished", from: "2027-01-30" });
  });
});

describe("ratingLockMessage with a part", () => {
  it("names the part and the day it opens", () => {
    expect(ratingLockMessage({ kind: "not-finished", part: "Calculus 1A", from: "2026-11-07" }, "AE")).toBe(
      "You can rate Calculus 1A from 7 November, after its exam week.",
    );
  });

  it("names the part without a day when none is ahead", () => {
    expect(ratingLockMessage({ kind: "not-finished", part: "Calculus 1A", from: null }, "AE")).toBe(
      "You can rate Calculus 1A once it has finished.",
    );
  });

  it("is the same as before without a part", () => {
    expect(ratingLockMessage({ kind: "not-finished", from: "2026-11-07" }, "AE")).toBe(
      "You can rate this course from 7 November, after its exam week.",
    );
  });
});

describe("partOpenings", () => {
  const args = {
    courseYear: 1,
    courseQuarters: [1, 2],
    studentYear: 1,
    parts: [
      { id: "a", quarter: 1 },
      { id: "b", quarter: 2 },
    ],
  };

  it("has nothing open before any exam week is over, and gives the opening days", () => {
    expect(partOpenings({ ...args, today: "2026-11-06" })).toEqual({
      a: { open: false, from: "2026-11-07" },
      b: { open: false, from: "2027-01-30" },
    });
  });

  it("opens part A on 30 November and tells when part B opens", () => {
    expect(partOpenings({ ...args, today: "2026-11-30" })).toEqual({
      a: { open: true, from: null },
      b: { open: false, from: "2027-01-30" },
    });
  });

  it("opens both parts from 30 January", () => {
    expect(partOpenings({ ...args, today: "2027-01-30" })).toEqual({
      a: { open: true, from: null },
      b: { open: true, from: null },
    });
  });
});

describe("ratingErrorMessage for parts", () => {
  it("explains a part that has not finished", () => {
    expect(ratingErrorMessage({ code: "42501", message: "You can rate this part once it has finished." })).toBe(
      "This part has not finished yet. Reload the page to see the parts you can rate.",
    );
  });

  it("explains a lecturer who teaches no finished part", () => {
    expect(
      ratingErrorMessage({ code: "42501", message: "You can rate this lecturer once a part they teach has finished." }),
    ).toBe("This lecturer can be rated once a part they teach has finished. Reload the page.");
  });

  it("keeps the sentence for a course that has not finished", () => {
    expect(ratingErrorMessage({ code: "42501", message: "You can rate this course once it has finished." })).toBe(
      "You can rate this course once it has finished.",
    );
  });
});
