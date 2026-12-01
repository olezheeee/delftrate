import { describe, expect, it } from "vitest";
import { partSlug } from "@/lib/part-pages";
import { isPartSlug } from "@/lib/resources";
import { loadCourseFiles } from "./schema";
import { importSql } from "./sql";

const { courses, oldCourses, errors } = loadCourseFiles();
const find = (code: string) => {
  const course = courses.find((c) => c.code === code);
  if (!course) throw new Error(`${code} is missing`);
  return course;
};

describe("the real course files", () => {
  it("have no errors", () => {
    expect(errors).toEqual([]);
  });
  it("give CSE300 the old project quarter 4, and CSE12C and CSE13B their predecessors", () => {
    expect(find("CSE300").previously).toEqual({ code: "CSE3000", year: 3, quarters: [4] });
    expect(find("CSE12C").previously).toEqual({
      code: "CSE1505",
      year: 1,
      quarters: [3],
      name: "Information and Data Management",
    });
    expect(find("CSE13B").previously).toEqual({
      code: "CSE1110",
      year: 1,
      quarters: [4],
      name: "Software Quality and Testing",
    });
  });
  it("list 10 old courses, only CSE2115 merged into a new course", () => {
    expect(oldCourses).toHaveLength(10);
    expect(oldCourses.filter((c) => c.now).map((c) => [c.code, c.now])).toEqual([["CSE2115", "CSE13B"]]);
    expect(oldCourses.filter((c) => c.elective).map((c) => c.code)).toEqual(["CSE3500", "CSE3210"]);
  });
  it("give Calculus I two parts that list all 10 lecturers", () => {
    const course = find("WI1421LR");
    expect(course.professors).toHaveLength(10);
    expect(course.parts.map((p) => [p.name, p.quarter])).toEqual([
      ["Calculus 1A", 1],
      ["Calculus 1B", 2],
    ]);
    for (const part of course.parts) expect(part.professors).toEqual(course.professors);
  });
  it("split Engineering Drawing into Engineering drawing common conventions in quarter 1 and Engineering drawing 3D in quarter 2, each with both lecturers", () => {
    const course = find("AE1111-II");
    expect(course.parts.map((p) => [p.name, p.quarter])).toEqual([
      ["Engineering drawing common conventions", 1],
      ["Engineering drawing 3D", 2],
    ]);
    for (const part of course.parts) expect(part.professors).toEqual(course.professors);
    expect(course.taughtInParallel).toBeFalsy();
  });
  it("flag exactly Calculus I, Calculus II and the CSE Calculus as taught in parallel", () => {
    expect(courses.filter((c) => c.taughtInParallel).map((c) => c.code).sort()).toEqual([
      "CSE12A",
      "WI1402LR",
      "WI1421LR",
    ]);
  });
  it("give the CSE Calculus its nine lecturers", () => {
    expect(find("CSE12A").professors).toEqual([
      "Dr. M.P.T. Caspers",
      "Y.M.A. Moreno Alonso",
      "F. Yu",
      "D. Toshniwal",
      "Y. Murakami",
      "D. Kurowicka",
      "N. de Kleijn PhD",
      "B. van den Dries",
      "Dr. N.D. Verhulst",
    ]);
  });
  it("give each AE1110-I part one lecturer", () => {
    expect(find("AE1110-I").parts.map((p) => [p.name, p.professors])).toEqual([
      ["General", ["J M Hoekstra"]],
      ["Aerodynamics", ["F Scarano"]],
      ["Flight mechanics", ["J A Melkert"]],
    ]);
  });
  it("give each AE1241 part only A Bombelli", () => {
    const parts = find("AE1241").parts;
    expect(parts.length).toBeGreaterThanOrEqual(2);
    for (const part of parts) expect(part.professors).toEqual(["A Bombelli"]);
  });
  it("gives every part of a course a valid slug of its own", () => {
    for (const course of courses) {
      const slugs = course.parts.map((part) => partSlug(part.name));
      for (const slug of slugs) expect(isPartSlug(slug), `${course.code}: "${slug}"`).toBe(true);
      expect(new Set(slugs).size, `${course.code}: two parts share a slug`).toBe(slugs.length);
    }
  });
  it("reach the import SQL", () => {
    const sql = importSql(courses);
    expect(sql).toContain("WI1421LR");
    expect(sql).toContain("Calculus 1A");
  });
});
