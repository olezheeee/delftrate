import { describe, expect, it } from "vitest";
import { describeChange, type ChangeLogRow } from "./log";

const base: ChangeLogRow = {
  kind: "votes",
  changed_at: "2026-11-28T20:40:00Z", // 21:40 in Amsterdam
  changed_by_email: "admin@tudelft.nl",
  course_id: "c1",
  course_code: "CS4000",
  professor_id: "p1",
  professor_name: "Dr X",
  criterion: "difficulty",
  value: 5,
  old_count: 30,
  new_count: 20,
  hidden: null,
  part_id: null,
  part_name: null,
};

describe("describeChange", () => {
  it("describes a course criterion change", () => {
    expect(describeChange(base)).toEqual({
      when: "28 Nov 2026, 21:40",
      who: "admin@tudelft.nl",
      what: "Difficulty, value 5: 30 → 20 votes",
      where: "CS4000",
    });
  });
  it("uses summer time and the other criterion labels", () => {
    const d = describeChange({ ...base, changed_at: "2026-07-01T22:30:00Z", criterion: "exam_level" });
    expect(d.when).toBe("2 Jul 2026, 00:30");
    expect(d.what.startsWith("Exam level,")).toBe(true);
    expect(describeChange({ ...base, criterion: "interest" }).what.startsWith("Interest,")).toBe(true);
  });
  it("adds the professor for professor criteria", () => {
    for (const [criterion, label] of [
      ["engagement", "Engagement"],
      ["understanding", "Understanding"],
      ["approachability", "Approachability"],
    ] as const) {
      const d = describeChange({ ...base, criterion });
      expect(d.what.startsWith(`${label}, value 5`)).toBe(true);
      expect(d.where).toBe("CS4000 · Dr X");
    }
  });
  it("handles removed account, course and professor", () => {
    const d = describeChange({
      ...base,
      criterion: "engagement",
      changed_by_email: null,
      course_code: null,
      professor_name: null,
    });
    expect(d.who).toBe("No account (removed, or changed in the database)");
    expect(d.where).toBe("A removed course · a removed professor");
  });
  it("describes hiding and showing a professor", () => {
    const vis: ChangeLogRow = {
      ...base,
      kind: "visibility",
      course_id: null,
      course_code: null,
      criterion: null,
      value: null,
      old_count: null,
      new_count: null,
      hidden: true,
    };
    expect(describeChange(vis)).toMatchObject({ what: "Hid Dr X", where: null });
    expect(describeChange({ ...vis, hidden: false }).what).toBe("Showed Dr X again");
    expect(describeChange({ ...vis, professor_name: null }).what).toBe("Hid a removed professor");
    expect(describeChange({ ...vis, hidden: false, professor_name: null }).what).toBe(
      "Showed a removed professor again",
    );
  });
  it("adds the part for a subject criterion of a part", () => {
    const d = describeChange({ ...base, part_id: "part-1", part_name: "Aerodynamics" });
    expect(d.where).toBe("CS4000 · Aerodynamics");
    expect(describeChange({ ...base, part_id: "part-1", part_name: null }).where).toBe("CS4000 · a removed part");
  });
  it("describes a change of the students who voted in person", () => {
    const d = describeChange({
      ...base,
      kind: "in_person",
      course_id: null,
      course_code: null,
      professor_id: null,
      professor_name: null,
      criterion: null,
      value: null,
      old_count: 0,
      new_count: 40,
    });
    expect(d).toMatchObject({ what: "Students who voted in person: 0 → 40", where: null, who: "admin@tudelft.nl" });
  });
});
