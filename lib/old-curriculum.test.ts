import { describe, expect, it } from "vitest";
import type { CalendarCourse } from "./calendar";
import { partScoreKey } from "./calendar";
import {
  anyOldRateState,
  defaultCurriculum,
  oldCurriculumOf,
  oldRateState,
  oldTileText,
  oldYearView,
  parseCurriculum,
  shownCurriculum,
  type OldCurriculum,
  type OldTile,
} from "./old-curriculum";

const dbCourse = (over: Partial<CalendarCourse> & { code: string }): CalendarCourse => ({
  name: over.code,
  programme: "CSE",
  year: 1,
  quarters: [1],
  ...over,
});

describe("defaultCurriculum", () => {
  it("is old for years 2 and 3 and new for year 1 when the new curriculum starts in 2026", () => {
    expect(defaultCurriculum(1, 2026)).toBe("new");
    expect(defaultCurriculum(2, 2026)).toBe("old");
    expect(defaultCurriculum(3, 2026)).toBe("old");
  });
});

describe("parseCurriculum", () => {
  it("accepts old and new and drops the rest", () => {
    expect(parseCurriculum("old")).toBe("old");
    expect(parseCurriculum("new")).toBe("new");
    expect(parseCurriculum("OLD")).toBeNull();
    expect(parseCurriculum(undefined)).toBeNull();
    expect(parseCurriculum(["old"])).toBeNull();
  });
});

describe("shownCurriculum", () => {
  const old: OldCurriculum = { firstCohort: 2026, courses: [] };
  it("is null without an old curriculum or without a year", () => {
    expect(shownCurriculum(null, 2, "old")).toBeNull();
    expect(shownCurriculum(undefined, 2, null)).toBeNull();
    expect(shownCurriculum(old, null, "old")).toBeNull();
  });
  it("takes the request, else the default of the year", () => {
    expect(shownCurriculum(old, 1, "old")).toBe("old");
    expect(shownCurriculum(old, 3, "new")).toBe("new");
    expect(shownCurriculum(old, 1, null)).toBe("new");
    expect(shownCurriculum(old, 2, null)).toBe("old");
  });
});

describe("oldCurriculumOf", () => {
  it("is null without previous courses and old courses", () => {
    expect(oldCurriculumOf({ courses: [{ code: "AE1", name: "A", year: 1, quarters: [1], firstCohort: 2026 }] })).toBeNull();
  });

  it("turns a course with previously into an entry that points at the new course", () => {
    const result = oldCurriculumOf({
      courses: [
        {
          code: "CSE12C",
          name: "Data Management",
          year: 1,
          quarters: [3],
          firstCohort: 2026,
          previously: { code: "CSE1505", year: 1, quarters: [3], name: "Information and Data Management" },
        },
        {
          code: "CSE3100",
          name: "Big Data",
          year: 3,
          quarters: [1],
          firstCohort: 2027,
          previously: { code: "CSE3100", year: 3, quarters: [1], elective: true },
        },
      ],
    });
    expect(result).toEqual({
      firstCohort: 2026,
      courses: [
        { code: "CSE1505", name: "Information and Data Management", year: 1, quarters: [3], elective: false, now: "CSE12C" },
        { code: "CSE3100", name: "Big Data", year: 3, quarters: [1], elective: true, now: "CSE3100" },
      ],
    });
  });

  it("keeps a course without firstCohort as it is and skips a new course without previously", () => {
    const result = oldCurriculumOf({
      courses: [
        { code: "CSE2000", name: "Project", year: 2, quarters: [4, 4], elective: true },
        { code: "CSE11A", name: "Brand new", year: 1, quarters: [1], firstCohort: 2026 },
        { code: "CSE1", name: "X", year: 1, quarters: [1], firstCohort: 2027, previously: { code: "CSE0", year: 1, quarters: [1] } },
      ],
    });
    expect(result?.firstCohort).toBe(2027);
    expect(result?.courses.map((c) => c.code)).toEqual(["CSE2000", "CSE0"]);
    expect(result?.courses[0]).toMatchObject({ elective: true, now: "CSE2000", quarters: [4, 4] });
  });

  it("adds oldCourses with or without now, and drops later duplicates of an old code", () => {
    const result = oldCurriculumOf({
      courses: [
        { code: "CSE13B", name: "SEM", year: 1, quarters: [4], firstCohort: 2026, previously: { code: "CSE1110", year: 1, quarters: [4] } },
      ],
      oldCourses: [
        { code: "CSE2115", name: "Methods", year: 2, quarters: [1], now: "CSE13B" },
        { code: "CSE1500", name: "Web", year: 1, quarters: [2] },
        { code: "CSE1110", name: "Duplicate", year: 2, quarters: [1] },
      ],
    });
    expect(result?.courses).toEqual([
      { code: "CSE1110", name: "SEM", year: 1, quarters: [4], elective: false, now: "CSE13B" },
      { code: "CSE2115", name: "Methods", year: 2, quarters: [1], elective: false, now: "CSE13B" },
      { code: "CSE1500", name: "Web", year: 1, quarters: [2], elective: false, now: null },
    ]);
  });
});

describe("oldYearView", () => {
  const old: OldCurriculum = {
    firstCohort: 2026,
    courses: [
      { code: "CSE1505", name: "Information and Data Management", year: 1, quarters: [3], elective: false, now: "CSE12C" },
      { code: "CSE1300", name: "Reasoning and Logic", year: 1, quarters: [1], elective: false, now: "CSE11A" },
      { code: "CSE1500", name: "Web", year: 1, quarters: [2], elective: false, now: null },
      { code: "CSE9", name: "Lost", year: 1, quarters: [2], elective: false, now: "CSE99" },
      { code: "CSE2000", name: "Other year", year: 2, quarters: [1], elective: false, now: "CSE2000" },
      { code: "CSE3100", name: "Big Data", year: 1, quarters: [], elective: true, now: "CSE3100" },
    ],
  };
  const db = [
    dbCourse({ code: "CSE12C", name: "Data Management" }),
    dbCourse({ code: "CSE11A", name: "Reasoning and Logic" }),
    dbCourse({ code: "CSE3100", name: "Big Data", elective: true }),
    dbCourse({ code: "CSE12C", name: "Other programme", programme: "AE" }),
  ];
  const view = oldYearView(old, db, "CSE", 1);

  it("places the courses of the year in their quarters and leaves out a missing target", () => {
    expect([...view.tiles.keys()].sort()).toEqual(["CSE1300", "CSE1500", "CSE1505", "CSE3100"]);
    const placed = view.layout.blocks.map((b) => [b.item.code, b.column]);
    expect(placed).toContainEqual(["CSE1505", 2]);
    expect(placed).toContainEqual(["CSE1300", 0]);
    expect(placed).toContainEqual(["CSE1500", 1]);
  });

  it("puts electives apart and counts grid tiles plus electives", () => {
    expect(view.layout.electives.map((c) => c.code)).toEqual(["CSE3100"]);
    expect(view.courseCount).toBe(4);
    expect(view.removedCount).toBe(1);
  });

  it("links to the new course of the right programme and names it only when the name differs", () => {
    expect(view.tiles.get("CSE1505")?.target?.programme).toBe("CSE");
    expect(view.tiles.get("CSE1505")?.nowName).toBe("Data Management");
    expect(view.tiles.get("CSE1300")?.nowName).toBeNull();
    expect(view.tiles.get("CSE1500")).toMatchObject({ target: null, nowName: null });
  });
});

describe("oldRateState", () => {
  const plain = dbCourse({ code: "CSE12C" });
  const parted = dbCourse({
    code: "AE1241",
    parts: [
      { name: "A", quarter: 3 },
      { name: "B", quarter: 4 },
    ],
  });
  it("takes the whole-course key first", () => {
    expect(oldRateState({ CSE12C: "done" }, plain)).toBe("done");
  });
  it("combines the part keys, open before done", () => {
    const a = partScoreKey("AE1241", "A");
    const b = partScoreKey("AE1241", "B");
    expect(oldRateState({ [a]: "done", [b]: "open" }, parted)).toBe("open");
    expect(oldRateState({ [a]: "done" }, parted)).toBe("done");
  });
  it("is undefined without keys or without states", () => {
    expect(oldRateState({}, parted)).toBeUndefined();
    expect(oldRateState(null, plain)).toBeUndefined();
  });
});

describe("anyOldRateState", () => {
  const old: OldCurriculum = {
    firstCohort: 2026,
    courses: [
      { code: "OLD1", name: "One", year: 1, quarters: [1], elective: false, now: "NEW1" },
      { code: "OLD2", name: "Two", year: 1, quarters: [], elective: true, now: "NEW2" },
      { code: "OLD3", name: "Three", year: 1, quarters: [1], elective: false, now: null },
    ],
  };
  const view = oldYearView(old, [dbCourse({ code: "NEW1" }), dbCourse({ code: "NEW2", elective: true })], "CSE", 1);
  it("counts only tiles of the grid that have a target", () => {
    expect(anyOldRateState(view, { NEW1: "open" })).toBe(true);
    expect(anyOldRateState(view, { NEW2: "open" })).toBe(false);
    expect(anyOldRateState(view, {})).toBe(false);
    expect(anyOldRateState(view, null)).toBe(false);
  });
});

describe("oldTileText", () => {
  const tile = (over: Partial<OldTile>): OldTile => ({
    code: "CSE1",
    name: "Name",
    year: 1,
    quarters: [1],
    elective: false,
    target: null,
    nowName: null,
    ...over,
  });
  it("names the new code and name", () => {
    expect(
      oldTileText(
        tile({
          code: "CSE1505",
          name: "Information and Data Management",
          quarters: [3],
          target: dbCourse({ code: "CSE12C", name: "Data Management" }),
          nowName: "Data Management",
        }),
      ),
    ).toBe("CSE1505 Information and Data Management, quarter 3, now CSE12C Data Management");
  });
  it("names only the code when only the code changed", () => {
    expect(
      oldTileText(tile({ code: "CSE1300", name: "Reasoning and Logic", target: dbCourse({ code: "CSE11A" }) })),
    ).toBe("CSE1300 Reasoning and Logic, quarter 1, now CSE11A");
  });
  it("names only the new name when only the name changed", () => {
    expect(
      oldTileText(tile({ name: "Old Name", target: dbCourse({ code: "CSE1", name: "Name" }), nowName: "Name" })),
    ).toBe("CSE1 Old Name, quarter 1, now called Name");
  });
  it("has no now part when nothing changed", () => {
    expect(oldTileText(tile({ target: dbCourse({ code: "CSE1" }) }))).toBe("CSE1 Name, quarter 1");
  });
  it("says a removed course cannot be rated", () => {
    expect(oldTileText(tile({ code: "CSE1500", name: "Web- & Database Technology", quarters: [2] }))).toBe(
      "CSE1500 Web- & Database Technology, quarter 2, no longer taught, cannot be rated",
    );
  });
  it("writes a stretch of quarters and leaves out missing ones", () => {
    expect(oldTileText(tile({ quarters: [1, 2], target: dbCourse({ code: "CSE1" }) }))).toBe("CSE1 Name, quarters 1 to 2");
    expect(oldTileText(tile({ quarters: [], target: dbCourse({ code: "CSE1" }) }))).toBe("CSE1 Name");
  });
});
