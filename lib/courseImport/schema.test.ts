import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import * as partPages from "../part-pages";
import { loadCourseFiles, PAGES_ACROSS_QUARTERS, partsHaveOwnPages, validateCourseFiles } from "./schema";

function course(overrides: Record<string, unknown> = {}) {
  return {
    code: "AE1101",
    name: "Introduction to Aerospace Engineering I",
    year: 1,
    quarters: [1, 2],
    professors: ["Dr. Jane Doe"],
    ...overrides,
  };
}

function file(courses: unknown[], overrides: Record<string, unknown> = {}) {
  return { programme: "AE", academicYear: "2026-2027", courses, ...overrides };
}

function check(data: unknown, label = "AE.json") {
  return validateCourseFiles([{ label, data }]);
}

describe("validateCourseFiles", () => {
  it("accepts a valid file and normalises it", () => {
    const result = check(
      file([
        course({
          name: "  Intro   to \t Aerospace ",
          quarters: [3, 1, 2],
          professors: ["  Dr.  Jane   Doe ", "Prof. John Smith"],
        }),
      ]),
    );
    expect(result.errors).toEqual([]);
    expect(result.courses).toEqual([
      {
        code: "AE1101",
        name: "Intro to Aerospace",
        programme: "AE",
        year: 1,
        quarters: [1, 2, 3],
        professors: ["Dr. Jane Doe", "Prof. John Smith"],
        parts: [],
      },
    ]);
  });

  it("keeps an optional firstCohort and rejects a bad one", () => {
    const ok = check(file([course({ firstCohort: 2026 })]));
    expect(ok.errors).toEqual([]);
    expect(ok.courses[0].firstCohort).toBe(2026);
    for (const bad of [1999, 2101, 2026.5, "2026", null]) {
      expect(check(file([course({ firstCohort: bad })])).errors.join()).toMatch(/firstCohort must be a whole year/);
    }
  });

  it("keeps an optional previously with firstCohort and rejects bad ones", () => {
    const prev = { code: "CSE2310", year: 2, quarters: [3, 2] };
    const ok = check(file([course({ firstCohort: 2026, previously: prev })]));
    expect(ok.errors).toEqual([]);
    expect(ok.courses[0].previously).toEqual({ code: "CSE2310", year: 2, quarters: [2, 3] });
    expect(check(file([course({ previously: prev })])).errors.join()).toMatch(/only be used together with firstCohort/);
    const bad = (previously: unknown) => check(file([course({ firstCohort: 2026, previously })])).errors.join();
    expect(bad("CSE2310")).toMatch(/previously must be an object/);
    expect(bad({ ...prev, code: "cse2310" })).toMatch(/previously.code/);
    expect(bad({ ...prev, year: 4 })).toMatch(/previously.year/);
    expect(bad({ ...prev, quarters: [] })).toMatch(/previously.quarters must be a non-empty/);
    expect(bad({ ...prev, quarters: [2, 2] })).toMatch(/previously.quarters must not contain duplicates/);
    expect(bad({ ...prev, extra: 1 })).toMatch(/previously: unknown key "extra"/);
  });

  it("keeps previously.name and previously.elective and rejects bad ones", () => {
    const prev = { code: "CSE2310", year: 2, quarters: [2] };
    const run = (previously: unknown) => check(file([course({ firstCohort: 2026, previously })]));
    const ok = run({ ...prev, name: "  Old   Name ", elective: true });
    expect(ok.errors).toEqual([]);
    expect(ok.courses[0].previously).toEqual({ ...prev, name: "Old Name", elective: true });
    // elective false is the same as absent.
    expect(run({ ...prev, elective: false }).courses[0].previously).toEqual(prev);
    expect(run({ ...prev, name: "" }).errors.join()).toMatch(/previously.name must be a non-empty string/);
    expect(run({ ...prev, name: 5 }).errors.join()).toMatch(/previously.name must be a non-empty string/);
    expect(run({ ...prev, name: " Introduction  to Aerospace Engineering I " }).errors.join()).toMatch(
      /previously.name must differ from the course's name/,
    );
    expect(run({ ...prev, elective: "yes" }).errors.join()).toMatch(/previously.elective must be true or false/);
  });

  it("requires every previously.code to be used once across the files", () => {
    const prev = { code: "CSE2310", year: 2, quarters: [2] };
    const twice = check(
      file([
        course({ code: "A1", firstCohort: 2026, previously: prev }),
        course({ code: "A2", firstCohort: 2026, previously: prev }),
      ]),
    );
    expect(twice.errors.join()).toMatch(/A2\): previously.code CSE2310 is already used by AE.json, course #1 \(A1\)/);
  });

  it("rejects a previously.code that is another course's code, but not the course's own", () => {
    const other = check(
      file([
        course({ code: "A1" }),
        course({ code: "A2", firstCohort: 2026, previously: { code: "A1", year: 1, quarters: [1] } }),
      ]),
    );
    expect(other.errors.join()).toMatch(/A2\): previously.code A1 is also the code of a course \(AE.json, course #1\)/);
    const own = check(file([course({ code: "A1", firstCohort: 2026, previously: { code: "A1", year: 2, quarters: [1] } })]));
    expect(own.errors).toEqual([]);
  });

  describe("oldCourses", () => {
    const old = (overrides: Record<string, unknown> = {}) => ({
      code: "OLD1",
      name: "Old Course",
      year: 2,
      quarters: [3, 1],
      ...overrides,
    });
    const withOld = (items: unknown, courses: unknown[] = [course({ code: "NEW1", firstCohort: 2026 })]) =>
      check(file(courses, { oldCourses: items }));

    it("accepts and normalises old courses, with and without now", () => {
      const result = withOld([old({ name: "  Old   Course ", now: "NEW1" }), old({ code: "OLD2", elective: true, quarters: [] })]);
      expect(result.errors).toEqual([]);
      expect(result.oldCourses).toEqual([
        { code: "OLD1", name: "Old Course", programme: "AE", year: 2, quarters: [1, 3], now: "NEW1" },
        { code: "OLD2", name: "Old Course", programme: "AE", year: 2, quarters: [], elective: true },
      ]);
    });

    it("gives an empty list when the file has none", () => {
      expect(check(file([course()])).oldCourses).toEqual([]);
    });

    it("rejects oldCourses that is not an array and unknown keys", () => {
      expect(withOld({}).errors.join()).toMatch(/oldCourses must be an array/);
      expect(withOld([old({ extra: 1 })]).errors.join()).toMatch(/AE\.json, old course #1 \(OLD1\): unknown key "extra"/);
      expect(withOld(["OLD1"]).errors.join()).toMatch(/old course #1: must be an object/);
    });

    it("applies the course rules to code, name, year and quarters", () => {
      expect(withOld([old({ code: "old1" })]).errors.join()).toMatch(/code must use only uppercase/);
      expect(withOld([old({ code: 5 })]).errors.join()).toMatch(/code must be a string/);
      expect(withOld([old({ name: " " })]).errors.join()).toMatch(/name must be a non-empty string/);
      expect(withOld([old({ year: 4 })]).errors.join()).toMatch(/year must be 1, 2 or 3/);
      expect(withOld([old({ quarters: [] })]).errors.join()).toMatch(/quarters must be a non-empty/);
      expect(withOld([old({ quarters: [1, 1] })]).errors.join()).toMatch(/quarters must not contain duplicates/);
      expect(withOld([old({ quarters: [5] })]).errors.join()).toMatch(/quarters must only contain/);
      expect(withOld([old({ elective: "yes" })]).errors.join()).toMatch(/elective must be true or false/);
      expect(withOld([old({ elective: false })]).oldCourses[0]).not.toHaveProperty("elective");
    });

    it("checks now follows the code pattern and names a course with firstCohort in the same file", () => {
      expect(withOld([old({ now: "new1" })]).errors.join()).toMatch(/now must be a course code/);
      expect(withOld([old({ now: 5 })]).errors.join()).toMatch(/now must be a course code/);
      expect(withOld([old({ now: "NOPE" })]).errors.join()).toMatch(/now must be the code of a course in AE.json that has firstCohort/);
      // The course exists but has no firstCohort.
      expect(withOld([old({ now: "NEW1" })], [course({ code: "NEW1" })]).errors.join()).toMatch(/that has firstCohort/);
    });

    it("needs a course with firstCohort in a file that has old courses", () => {
      expect(withOld([old()], [course({ code: "NEW1" })]).errors.join()).toMatch(
        /AE\.json: oldCourses needs a course with firstCohort/,
      );
      expect(withOld([], [course({ code: "NEW1" })]).errors).toEqual([]);
    });

    it("rejects an old code that is a course code", () => {
      const result = withOld([old({ code: "NEW1" })]);
      expect(result.errors.join()).toMatch(/old course #1 \(NEW1\): code is also the code of a course/);
      expect(result.oldCourses).toEqual([]);
    });

    it("rejects an old code used twice, also against previously.code", () => {
      expect(withOld([old(), old()]).errors.join()).toMatch(/old course #2 \(OLD1\): code already used by AE.json, old course #1/);
      const clash = withOld([old({ code: "CSE2310" })], [
        course({ code: "NEW1", firstCohort: 2026, previously: { code: "CSE2310", year: 2, quarters: [2] } }),
      ]);
      expect(clash.errors.join()).toMatch(/old course #1 \(CSE2310\): code already used by AE.json, course #1 \(NEW1\)/);
    });

    it("compares codes across files", () => {
      const result = validateCourseFiles([
        { label: "AE.json", data: file([course()], { oldCourses: [old()] }) },
        {
          label: "CSE.json",
          data: file([course({ code: "CSE1" })], { programme: "CSE", oldCourses: [old()] }),
        },
      ]);
      expect(result.errors.join()).toMatch(/CSE\.json, old course #1 \(OLD1\): code already used by AE\.json, old course #1/);
      // The old course of the other file is still reported on a course code of that file.
      const other = validateCourseFiles([
        { label: "AE.json", data: file([course({ code: "SHARED" })]) },
        { label: "CSE.json", data: file([], { programme: "CSE", oldCourses: [old({ code: "SHARED" })] }) },
      ]);
      expect(other.errors.join()).toMatch(/code is also the code of a course/);
    });
  });

  it("lets only an elective have no quarters", () => {
    const ok = check(file([course({ elective: true, quarters: [] })]));
    expect(ok.errors).toEqual([]);
    expect(ok.courses[0]).toMatchObject({ elective: true, quarters: [] });
    expect(check(file([course({ quarters: [] })])).errors.join()).toMatch(/quarters must be a non-empty/);
    expect(check(file([course({ elective: false, quarters: [] })])).errors.join()).toMatch(/quarters must be a non-empty/);
    expect(check(file([course({ elective: "yes" })])).errors.join()).toMatch(/elective must be true or false/);
    // false is the same as absent.
    expect(check(file([course({ elective: false })])).courses[0]).not.toHaveProperty("elective");
  });

  it("accepts an empty courses array", () => {
    expect(check(file([]))).toEqual({ courses: [], oldCourses: [], errors: [] });
  });

  it("rejects a non-object file", () => {
    expect(check([]).errors[0]).toMatch(/AE\.json: file must contain a JSON object/);
  });

  it("rejects an unknown programme", () => {
    const { errors } = check(file([], { programme: "XX" }), "XX.json");
    expect(errors.join("\n")).toMatch(/programme must be one of AE, CSE/);
  });

  it("rejects a programme that does not match the file name", () => {
    const { errors } = check(file([], { programme: "CSE" }), "AE.json");
    expect(errors.join("\n")).toMatch(/does not match the file name/);
  });

  it("rejects a bad academicYear", () => {
    for (const bad of ["2026-2028", "2026", "26-27", 2026, undefined]) {
      const { errors } = check(file([], { academicYear: bad }));
      expect(errors.join("\n")).toMatch(/academicYear must look like 2026-2027/);
    }
  });

  it("rejects courses that is not an array", () => {
    expect(check(file([], { courses: {} })).errors.join()).toMatch(
      /courses must be an array/,
    );
  });

  it("reports unknown keys on the file and on a course", () => {
    const { errors } = check(
      file([course({ profesors: ["x"] })], { extra: 1 }),
    );
    expect(errors.join("\n")).toMatch(/AE\.json: unknown key "extra"/);
    expect(errors.join("\n")).toMatch(
      /AE\.json, course #1 \(AE1101\): unknown key "profesors"/,
    );
  });

  it("rejects bad codes without uppercasing them", () => {
    for (const bad of ["ae1101", "", "   ", "AE 1101", "-AE1", 5, undefined]) {
      const result = check(file([course({ code: bad })]));
      expect(result.errors.length).toBeGreaterThan(0);
      expect(result.courses).toEqual([]);
    }
    expect(check(file([course({ code: "ae1101" })])).errors[0]).toBe(
      "AE.json, course #1 (ae1101): code must use only uppercase letters, digits and hyphens",
    );
  });

  it("accepts codes with hyphens and digits first", () => {
    expect(check(file([course({ code: "2-AE-1" })])).errors).toEqual([]);
  });

  it("rejects an empty name", () => {
    for (const bad of ["", "   ", 3, undefined]) {
      expect(check(file([course({ name: bad })])).errors.join()).toMatch(
        /name must be a non-empty string/,
      );
    }
  });

  it("rejects years outside 1-3 with the course in the message", () => {
    for (const bad of [0, 4, 1.5, "1", undefined]) {
      const { errors } = check(file([course(), course({ code: "AE2", year: bad })]));
      expect(errors).toEqual([
        "AE.json, course #2 (AE2): year must be 1, 2 or 3",
      ]);
    }
  });

  it("rejects bad quarters", () => {
    const cases: [unknown, RegExp][] = [
      [[], /quarters must be a non-empty array/],
      ["1", /quarters must be a non-empty array/],
      [[0], /integers 1, 2, 3 or 4/],
      [[5], /integers 1, 2, 3 or 4/],
      [[1.5], /integers 1, 2, 3 or 4/],
      [["1"], /integers 1, 2, 3 or 4/],
      [[1, 1], /duplicates/],
    ];
    for (const [bad, pattern] of cases) {
      expect(check(file([course({ quarters: bad })])).errors.join()).toMatch(
        pattern,
      );
    }
  });

  it("rejects bad professors", () => {
    expect(check(file([course({ professors: [] })])).errors.join()).toMatch(
      /professors must be a non-empty array/,
    );
    expect(check(file([course({ professors: ["A", " "] })])).errors.join()).toMatch(
      /professors\[1\] must be a non-empty string/,
    );
    expect(check(file([course({ professors: [3] })])).errors.join()).toMatch(
      /professors\[0\]/,
    );
  });

  describe("taughtInParallel", () => {
    const twoProfessors = ["Dr. Jane Doe", "Prof. John Smith"];
    const part = (name: string, quarter: number) => ({ name, quarter, professors: twoProfessors });

    it("accepts true and keeps it", () => {
      const result = check(file([course({ taughtInParallel: true, professors: twoProfessors })]));
      expect(result.errors).toEqual([]);
      expect(result.courses[0].taughtInParallel).toBe(true);
    });
    it("leaves the key out of the result when it is false", () => {
      const result = check(file([course({ taughtInParallel: false, professors: twoProfessors })]));
      expect(result.errors).toEqual([]);
      expect(result.courses[0]).not.toHaveProperty("taughtInParallel");
    });
    it("refuses a value that is not true or false", () => {
      expect(check(file([course({ taughtInParallel: "yes", professors: twoProfessors })])).errors.join()).toMatch(
        /taughtInParallel must be true or false/,
      );
    });
    it("refuses a course with one professor", () => {
      expect(check(file([course({ taughtInParallel: true })])).errors.join()).toMatch(
        /taughtInParallel needs at least 2 professors/,
      );
    });
    it("refuses a course with parts that do not each list every professor", () => {
      // Intro-like: each part has its own lecturer, so a vote for the whole course has no clear meaning.
      const parts = [
        { name: "Part A", quarter: 1, professors: [twoProfessors[0]] },
        { name: "Part B", quarter: 1, professors: [twoProfessors[1]] },
      ];
      expect(
        check(file([course({ taughtInParallel: true, professors: twoProfessors, parts })])).errors.join(),
      ).toMatch(/taughtInParallel on a course whose parts have pages of their own .* needs every part to list every professor of the course/);
    });
    it("accepts parts in one quarter when each lists every professor", () => {
      const parts = [part("Part A", 1), part("Part B", 1)];
      const result = check(file([course({ taughtInParallel: true, professors: twoProfessors, parts })]));
      expect(result.errors).toEqual([]);
      expect(result.courses[0].taughtInParallel).toBe(true);
    });
    it("adds no professor count error when the professors themselves are invalid", () => {
      const errors = check(file([course({ taughtInParallel: true, professors: "A" })])).errors.join("\n");
      expect(errors).toMatch(/professors must be/);
      expect(errors).not.toMatch(/taughtInParallel/);
    });
    it("does not judge the parts when a part was dropped by validation", () => {
      // The mistyped Q2 part is refused on its own, so the course must not also be judged on the parts that are left
      // (which, each with one lecturer, would otherwise be refused for taughtInParallel).
      const parts = [
        { name: "Part A", quarter: 1, professors: [twoProfessors[0]] },
        { name: "Part B", quarter: 1, professors: [twoProfessors[1]] },
        { name: "Part C", quarter: "2", professors: twoProfessors },
      ];
      const errors = check(file([course({ taughtInParallel: true, professors: twoProfessors, parts })])).errors.join("\n");
      expect(errors).toMatch(/quarter must be an integer/);
      expect(errors).not.toMatch(/taughtInParallel/);
    });
    it("accepts a course whose parts are in different quarters", () => {
      const parts = [part("Part A", 1), part("Part B", 2)];
      const result = check(file([course({ taughtInParallel: true, professors: twoProfessors, parts })]));
      expect(result.errors).toEqual([]);
      expect(result.courses[0].taughtInParallel).toBe(true);
    });
    it("accepts parts in different quarters that share the course page, without every professor in each", () => {
      const parts = [
        { name: "Part A", quarter: 1, professors: [twoProfessors[0]] },
        { name: "Part B", quarter: 2, professors: [twoProfessors[1]] },
      ];
      const result = check(file([course({ taughtInParallel: true, professors: twoProfessors, parts })]));
      expect(result.errors).toEqual([]);
      expect(result.courses[0].taughtInParallel).toBe(true);
    });
    it("refuses parts in different quarters without every professor in each when the code has part pages", () => {
      const parts = [
        { name: "Calculus 1A", quarter: 1, professors: [twoProfessors[0]] },
        { name: "Calculus 1B", quarter: 2, professors: [twoProfessors[1]] },
      ];
      expect(
        check(file([course({ code: "WI1421LR", taughtInParallel: true, professors: twoProfessors, parts })])).errors.join(),
      ).toMatch(/needs every part to list every professor of the course/);
    });
  });

  it("allows no professors only for an elective", () => {
    expect(check(file([course({ elective: true, professors: [] })])).errors).toEqual([]);
    expect(check(file([course({ professors: [] })])).errors.join()).toMatch(
      /professors must be a non-empty array/,
    );
  });

  it("rejects duplicate professors after normalising", () => {
    const { errors } = check(
      file([course({ professors: ["Dr. Jane Doe", "Dr.  Jane  Doe"] })]),
    );
    expect(errors.join()).toMatch(/professor "Dr\. Jane Doe" is listed more than once/);
  });

  it("collects all errors, and keeps only valid courses", () => {
    const result = check(
      file([course({ year: 9 }), course({ code: "AE2", quarters: [] }), course({ code: "AE3" })]),
    );
    expect(result.errors).toHaveLength(2);
    expect(result.courses.map((c) => c.code)).toEqual(["AE3"]);
  });

  it("falls back to the index when a course has no code", () => {
    const { errors } = check(file([course({ code: undefined })]));
    expect(errors[0]).toMatch(/^AE\.json, course #1: code must be a string/);
  });

  it("reports a non-object course", () => {
    expect(check(file(["x"])).errors).toEqual([
      "AE.json, course #1: must be an object",
    ]);
  });

  it("reports a duplicate code across files, naming both places", () => {
    const result = validateCourseFiles([
      { label: "AE.json", data: file([course({ code: "X100" })]) },
      {
        label: "CSE.json",
        data: file([course({ code: "X100" })], { programme: "CSE" }),
      },
    ]);
    expect(result.errors).toEqual([
      "CSE.json, course #1 (X100): code already used by AE.json, course #1; a course code may appear only once",
    ]);
    expect(result.courses).toEqual([]);
  });

  it("reports a duplicate code within one file", () => {
    const { errors } = check(file([course(), course()]));
    expect(errors.join()).toMatch(/course #2 \(AE1101\): code already used by AE\.json, course #1/);
  });
});

describe("course parts", () => {
  const two = [
    { name: "General", quarter: 1, professors: ["Dr. Jane Doe"] },
    { name: "Aerodynamics", quarter: 2, professors: ["Prof. John Smith"] },
  ];
  const withParts = (parts: unknown) =>
    check(
      file([
        course({
          quarters: [1, 2],
          professors: ["Dr. Jane Doe", "Prof. John Smith"],
          parts,
        }),
      ]),
    );
  const errorsFor = (parts: unknown) => withParts(parts).errors.join("\n");

  it("does not repeat a mistake in the course's quarters or professors on every part", () => {
    const result = check(
      file([course({ quarters: [1, 1], professors: ["Dr. Jane Doe", " "], parts: two })]),
    );
    expect(result.errors).toHaveLength(2);
    expect(result.errors.join("\n")).toMatch(/quarters must not contain duplicates/);
    expect(result.errors.join("\n")).toMatch(/professors\[1\] must be a non-empty string/);
  });

  it("returns the parts normalised and in file order", () => {
    const result = withParts([
      { name: "  Aero   dynamics ", quarter: 2, professors: [" Prof.  John Smith "] },
      { name: "General", quarter: 1, professors: ["Dr. Jane Doe", "Prof. John Smith"] },
    ]);
    expect(result.errors).toEqual([]);
    expect(result.courses[0].parts).toEqual([
      { name: "Aero dynamics", quarter: 2, professors: ["Prof. John Smith"] },
      { name: "General", quarter: 1, professors: ["Dr. Jane Doe", "Prof. John Smith"] },
    ]);
  });

  it("returns parts: [] for a course without parts", () => {
    expect(check(file([course()])).courses[0].parts).toEqual([]);
  });

  it("allows the same lecturer in several parts", () => {
    const result = withParts([
      { name: "Exam Q1", quarter: 1, professors: ["Dr. Jane Doe"] },
      { name: "Exam Q2", quarter: 2, professors: ["Dr. Jane Doe"] },
    ]);
    expect(result.errors).toEqual([]);
    expect(result.courses[0].parts).toHaveLength(2);
  });

  it("requires an array of at least 2 parts", () => {
    expect(errorsFor("x")).toMatch(/parts must be an array of at least 2 parts/);
    expect(errorsFor([])).toMatch(/at least 2 parts/);
    expect(errorsFor([two[0]])).toMatch(/at least 2 parts/);
    expect(withParts([two[0]]).courses).toEqual([]);
  });

  it("rejects a part that is not an object", () => {
    expect(errorsFor([two[0], 5])).toMatch(/\(AE1101\), part #2: must be an object/);
  });

  it("rejects unknown keys in a part", () => {
    expect(errorsFor([two[0], { ...two[1], teacher: "x" }])).toMatch(
      /part #2 \("Aerodynamics"\): unknown key "teacher" \(allowed: name, quarter, professors\)/,
    );
  });

  it("rejects a bad name", () => {
    expect(errorsFor([two[0], { ...two[1], name: " " }])).toMatch(
      /part #2: name must be a non-empty string/,
    );
    expect(errorsFor([two[0], { ...two[1], name: 4 }])).toMatch(
      /part #2: name must be a non-empty string/,
    );
  });

  it("rejects duplicate names, ignoring capitals and spacing", () => {
    expect(errorsFor([two[0], { ...two[1], name: " general " }])).toMatch(
      /part #2 \("general"\): name "general" is used more than once/,
    );
  });

  it("rejects a quarter that is not one of the course's quarters", () => {
    expect(errorsFor([two[0], { ...two[1], quarter: 3 }])).toMatch(
      /AE1101\), part #2 \("Aerodynamics"\): quarter must be one of the course's quarters \(1, 2\)/,
    );
    expect(errorsFor([two[0], { ...two[1], quarter: 1.5 }])).toMatch(
      /part #2 \("Aerodynamics"\): quarter must be an integer/,
    );
    expect(errorsFor([two[0], { ...two[1], quarter: "2" }])).toMatch(
      /quarter must be an integer/,
    );
  });

  it("rejects bad part professors", () => {
    expect(errorsFor([two[0], { ...two[1], professors: [] }])).toMatch(
      /part #2 \("Aerodynamics"\): professors must be a non-empty array/,
    );
    expect(errorsFor([two[0], { ...two[1], professors: ["Prof. John Smith", " "] }])).toMatch(
      /professors\[1\] must be a non-empty string/,
    );
    expect(
      errorsFor([two[0], { ...two[1], professors: ["Prof. John Smith", "Prof.  John Smith"] }]),
    ).toMatch(/professor "Prof\. John Smith" is listed more than once/);
  });

  it("rejects a part lecturer who is not in the course's professors", () => {
    expect(errorsFor([two[0], { ...two[1], professors: ["Someone Else"] }])).toMatch(
      /part #2 \("Aerodynamics"\): professor "Someone Else" is not in the course's professors; add them/,
    );
  });

  it("drops a course with a part error", () => {
    const result = withParts([two[0], { ...two[1], quarter: 4 }]);
    expect(result.errors).toHaveLength(1);
    expect(result.courses).toEqual([]);
  });
});

describe("checks across courses and files", () => {
  it("treats the composed and decomposed forms of an accented name as one professor", () => {
    const composed = "Dr. Seán O'Neill";
    const decomposed = "Dr. Seán O'Neill";
    const result = check(
      file([
        course({ code: "AE1101", professors: [composed] }),
        course({ code: "AE1102", professors: [decomposed] }),
      ]),
    );
    expect(result.errors).toEqual([]);
    expect(result.courses.map((c) => c.professors[0])).toEqual([composed, composed]);
  });

  it("reports a professor name that differs only in capitals, across files", () => {
    const result = validateCourseFiles([
      { label: "AE.json", data: file([course({ professors: ["Dr. Jane Doe"] })]) },
      {
        label: "CSE.json",
        data: file([course({ code: "CSE1100", professors: ["Dr. Jane doe"] })], { programme: "CSE" }),
      },
    ]);
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0]).toMatch(/CSE\.json, course #1 \(CSE1100\).*"Dr\. Jane doe".*"Dr\. Jane Doe".*AE\.json/);
  });

  it("reports files for different academic years", () => {
    const result = validateCourseFiles([
      { label: "AE.json", data: file([]) },
      { label: "CSE.json", data: file([], { programme: "CSE", academicYear: "2027-2028" }) },
    ]);
    expect(result.errors).toEqual([
      "CSE.json: academicYear is 2027-2028 but AE.json says 2026-2027; every file must be for the same academic year",
    ]);
  });
});

describe("loadCourseFiles", () => {
  it("reads a file whose extension is in capitals instead of skipping it", () => {
    const dir = mkdtempSync(join(tmpdir(), "courses-"));
    try {
      writeFileSync(join(dir, "AE.JSON"), JSON.stringify(file([course()])));
      writeFileSync(join(dir, "CSE.json"), JSON.stringify(file([], { programme: "CSE" })));
      const result = loadCourseFiles(dir);
      expect(result.errors).toEqual([]);
      expect(result.courses).toHaveLength(1);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("reports a programme whose file is missing", () => {
    const dir = mkdtempSync(join(tmpdir(), "courses-"));
    try {
      writeFileSync(join(dir, "AE.json"), JSON.stringify(file([course()])));
      const result = loadCourseFiles(dir);
      expect(result.errors).toEqual(["CSE.json: file is missing"]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("accepts the real data files", () => {
    const result = loadCourseFiles();
    expect(result.errors).toEqual([]);
  });

  it("reports invalid JSON instead of throwing", () => {
    const dir = mkdtempSync(join(tmpdir(), "courses-"));
    try {
      writeFileSync(join(dir, "AE.json"), "{ not json");
      writeFileSync(
        join(dir, "CSE.json"),
        JSON.stringify(file([], { programme: "CSE" })),
      );
      const result = loadCourseFiles(dir);
      expect(result.errors).toHaveLength(1);
      expect(result.errors[0]).toMatch(/^AE\.json: could not be read as JSON/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("the copy of the part pages rule", () => {
  it("lists the same courses as lib/part-pages.ts", () => {
    expect([...PAGES_ACROSS_QUARTERS].sort()).toEqual([...partPages.PAGES_ACROSS_QUARTERS].sort());
  });
  it("judges the same as lib/part-pages.ts", () => {
    const cases: [string, { quarter: number }[]][] = [
      ["AE1110-I", [{ quarter: 1 }, { quarter: 1 }]],
      ["WI1421LR", [{ quarter: 1 }, { quarter: 2 }]],
      ["AE1240", [{ quarter: 1 }, { quarter: 2 }]],
      ["AE1110-I", [{ quarter: 1 }]],
      ["AE1110-I", []],
    ];
    for (const [code, parts] of cases) expect(partsHaveOwnPages(code, parts)).toBe(partPages.partsHaveOwnPages(code, parts));
  });
});
