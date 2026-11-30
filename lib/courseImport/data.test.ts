import { describe, expect, it } from "vitest";
import { loadCourseFiles } from "./schema";
import { importSql } from "./sql";

const { courses, errors } = loadCourseFiles();
const find = (code: string) => {
  const course = courses.find((c) => c.code === code);
  if (!course) throw new Error(`${code} is missing`);
  return course;
};

describe("the real course files", () => {
  it("have no errors", () => {
    expect(errors).toEqual([]);
  });
  it("give Calculus I two parts that list all 10 lecturers", () => {
    const course = find("WI1421LR");
    expect(course.professors).toHaveLength(10);
    expect(course.parts.map((p) => [p.name, p.quarter])).toEqual([
      ["Part A", 1],
      ["Part B", 2],
    ]);
    for (const part of course.parts) expect(part.professors).toEqual(course.professors);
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
  it("reach the import SQL", () => {
    const sql = importSql(courses);
    expect(sql).toContain("WI1421LR");
    expect(sql).toContain("Part A");
  });
});
