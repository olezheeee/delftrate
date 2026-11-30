import { describe, expect, it } from "vitest";
import cse from "@/data/courses/CSE.json";
import { oldYearView } from "./old-curriculum";
import { getOldCurricula } from "./old-curriculum-data";
import type { CalendarCourse } from "./calendar";

// Every course of the file, as the database would list it.
const courses: CalendarCourse[] = cse.courses.map((c) => ({
  code: c.code,
  name: c.name,
  programme: "CSE",
  year: c.year,
  quarters: [...c.quarters],
  elective: "elective" in c && c.elective === true,
}));

function quartersOf(year: number) {
  const old = getOldCurricula().CSE!;
  const view = oldYearView(old, courses, "CSE", year);
  const byQuarter = new Map<number, string[]>();
  for (const block of view.layout.blocks) {
    for (const t of block.item.tiles) {
      const q = Math.min(...t.item.course.quarters);
      byQuarter.set(q, [...(byQuarter.get(q) ?? []), t.item.course.code]);
    }
  }
  return { view, byQuarter, electives: view.layout.electives.map((c) => c.code) };
}

describe("getOldCurricula", () => {
  it("has the old CSE curriculum and none for AE", () => {
    const all = getOldCurricula();
    expect(all.AE).toBeUndefined();
    expect(all.CSE?.firstCohort).toBe(2026);
  });

  it("year 1: four quarters of three courses, CSE1500 removed", () => {
    const { view, byQuarter } = quartersOf(1);
    for (const q of [1, 2, 3, 4]) expect(byQuarter.get(q)).toHaveLength(3);
    expect(view.courseCount).toBe(12);
    expect(view.removedCount).toBe(1);
    expect(view.tiles.get("CSE1500")?.target).toBeNull();
  });

  it("year 2 matches the sheet", () => {
    const { byQuarter, view } = quartersOf(2);
    const sorted = (q: number) => [...(byQuarter.get(q) ?? [])].sort();
    expect(sorted(1)).toEqual(["CSE2115", "CSE2220", "CSE2420", "CSE2510", "CSE2520"]);
    expect(sorted(2)).toEqual(["CSE2215", "CSE2225", "CSE2310", "CSE2425", "CSE2525"]);
    expect(sorted(3)).toEqual(["CSE2120", "CSE2230", "CSE2315", "CSE2430", "CSE2530"]);
    expect(sorted(4)).toEqual(["CSE2000"]);
    expect(view.tiles.get("CSE2115")?.target?.code).toBe("CSE13B");
  });

  it("year 3: CSE3000 and five electives, two of them removed", () => {
    const { byQuarter, electives, view } = quartersOf(3);
    expect(byQuarter.get(4)).toEqual(["CSE3000"]);
    expect([...electives].sort()).toEqual(["CSE3100", "CSE3130", "CSE3210", "CSE3220", "CSE3500"]);
    expect(view.removedCount).toBe(2);
    expect(view.tiles.get("CSE3500")?.target).toBeNull();
    expect(view.tiles.get("CSE3210")?.target).toBeNull();
  });
});
