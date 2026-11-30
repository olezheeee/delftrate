import { describe, expect, it } from "vitest";
import { loadCourseFiles } from "@/lib/courseImport/schema";
import { courseNote, NOTE_CODES } from "./course-notes";

describe("course notes", () => {
  it("gives Engineering Drawing its note about teaching assistants", () => {
    expect(courseNote("AE1111-II")).toBe(
      "This course is mainly self-taught and done with the help of teaching assistants (TAs).",
    );
  });

  it("gives a course without a note null", () => {
    expect(courseNote("WI1421LR")).toBeNull();
    expect(courseNote("constructor")).toBeNull();
  });

  it("names only courses that are in the course files", () => {
    const codes = loadCourseFiles().courses.map((c) => c.code);
    for (const code of NOTE_CODES) expect(codes, code).toContain(code);
  });
});
