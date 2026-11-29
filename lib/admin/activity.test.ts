import { describe, expect, it } from "vitest";
import { readAllPages, sumActivity, toHiddenProfessors, type ActivityRow } from "./activity";
import { filterCourses } from "./filter-courses";

const courses = [
  { code: "CS4000", name: "Machine Learning", programme_id: "cs" },
  { code: "AE1110", name: "Intro to Aerospace", programme_id: "ae" },
  { code: "CS1010", name: "Algorithms and Data", programme_id: "cs" },
];

describe("filterCourses", () => {
  it("returns everything for an empty query and all programmes", () => {
    expect(filterCourses(courses, "", "all")).toHaveLength(3);
    expect(filterCourses(courses, "   ", "")).toHaveLength(3);
  });
  it("matches code or name, ignoring case and extra spaces", () => {
    expect(filterCourses(courses, "  cs4000 ", "all").map((c) => c.code)).toEqual(["CS4000"]);
    expect(filterCourses(courses, "machine   LEARNING", "all").map((c) => c.code)).toEqual(["CS4000"]);
  });
  it("filters by programme", () => {
    expect(filterCourses(courses, "", "ae").map((c) => c.code)).toEqual(["AE1110"]);
    expect(filterCourses(courses, "intro", "cs")).toEqual([]);
  });
});

describe("toHiddenProfessors", () => {
  it("lists course codes per professor, sorted by name", () => {
    const rows = [
      { id: "2", name: "Dr Z", course_professors: [{ courses: { code: "CS4000" } }, { courses: { code: "AE1110" } }] },
      { id: "1", name: "Dr A", course_professors: [{ courses: null }] },
    ];
    expect(toHiddenProfessors(rows)).toEqual([
      { id: "1", name: "Dr A", courses: [] },
      { id: "2", name: "Dr Z", courses: ["AE1110", "CS4000"] },
    ]);
  });
});

describe("sumActivity", () => {
  const row = (n: number): ActivityRow => ({
    programme_id: `p${n}`,
    programme_name: `P${n}`,
    registrations: n,
    today: n + 1,
    last_7_days: n + 2,
    last_30_days: n + 3,
    ratings: n + 4,
  });
  it("adds every column across programmes", () => {
    expect(sumActivity([row(1), row(2)])).toEqual({
      registrations: 3,
      today: 5,
      last_7_days: 7,
      last_30_days: 9,
      ratings: 11,
    });
  });
  it("is all zeros for no rows", () => {
    expect(sumActivity([]).registrations).toBe(0);
  });
});

describe("readAllPages", () => {
  const source = (n: number) => Array.from({ length: n }, (_, i) => i);
  const pager = (n: number) => {
    const calls: [number, number][] = [];
    const fn = async (from: number, to: number) => {
      calls.push([from, to]);
      return { data: source(n).slice(from, to + 1), error: null };
    };
    return { fn, calls };
  };

  it("reads nothing from an empty table", async () => {
    const { fn, calls } = pager(0);
    expect(await readAllPages("courses", fn, 1000)).toEqual([]);
    expect(calls).toEqual([[0, 999]]);
  });
  it("asks once more after a page that is exactly full", async () => {
    const { fn, calls } = pager(1000);
    expect(await readAllPages("courses", fn, 1000)).toHaveLength(1000);
    expect(calls).toEqual([[0, 999], [1000, 1999]]);
  });
  it("reads 2500 rows across three pages", async () => {
    const { fn, calls } = pager(2500);
    const rows = await readAllPages("courses", fn, 1000);
    expect(rows).toEqual(source(2500));
    expect(calls).toEqual([[0, 999], [1000, 1999], [2000, 2999], [2500, 3499]]);
  });
  it("reads everything when the API gives fewer rows per page than asked for", async () => {
    // A project whose row limit (500) is below the page size: every page is short.
    const all = source(1200);
    const fn = async (from: number, to: number) => ({
      data: all.slice(from, Math.min(to + 1, from + 500)),
      error: null,
    });
    expect(await readAllPages("courses", fn, 1000)).toEqual(all);
  });
  it("throws when a later page fails, naming what was read", async () => {
    let n = 0;
    const fn = async () =>
      ++n === 2
        ? { data: null, error: { message: "boom" } }
        : { data: source(1000), error: null };
    await expect(readAllPages("courses", fn, 1000)).rejects.toThrow("The courses could not be read: boom");
  });
});
