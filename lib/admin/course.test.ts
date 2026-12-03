import { describe, expect, it } from "vitest";
import type { ProfessorStatsRow, SubjectStatsRow } from "@/lib/score";
import {
  earlyMinVotesOf,
  formatAverage,
  isMissingFunction,
  professorCriteria,
  subjectCriteria,
  toAdminParts,
  visibilityLabel,
  type PartStatsRow,
} from "./course";

const subject: SubjectStatsRow = {
  course_id: "c",
  difficulty: 7.25,
  exam_level: 6,
  interest: null,
  difficulty_votes: 4,
  exam_level_votes: 3,
  interest_votes: 5,
  votes: 3,
  enough_votes: false,
  averages_shown: true,
};

const professor: ProfessorStatsRow = {
  course_id: "c",
  professor_id: "p",
  hidden: true,
  engagement: 8,
  understanding: 9.04,
  approachability: 7,
  engagement_votes: 12,
  understanding_votes: 11,
  approachability_votes: 10,
  votes: 10,
  enough_votes: true,
  averages_shown: true,
};

describe("formatAverage", () => {
  it("shows one decimal", () => {
    expect(formatAverage(7.25)).toBe("7.3");
    expect(formatAverage(8)).toBe("8.0");
  });
  it("shows a dash for null", () => {
    expect(formatAverage(null)).toBe("—");
  });
});

describe("criteria", () => {
  it("lists the subject criteria with their votes", () => {
    expect(subjectCriteria(subject)).toEqual([
      { key: "difficulty", label: "Difficulty", average: 7.25, votes: 4 },
      { key: "exam_level", label: "Exam level", average: 6, votes: 3 },
      { key: "interest", label: "Interest", average: null, votes: 5 },
    ]);
  });
  it("lists the professor criteria", () => {
    expect(professorCriteria(professor).map((r) => [r.label, r.votes])).toEqual([
      ["Engagement", 12],
      ["Understanding", 11],
      ["Approachability", 10],
    ]);
  });
  it("counts a missing row as zero votes", () => {
    expect(professorCriteria(null).every((r) => r.votes === 0 && r.average === null)).toBe(true);
    expect(subjectCriteria(null).every((r) => r.votes === 0 && r.average === null)).toBe(true);
  });
});

describe("visibilityLabel", () => {
  it("says visible when there are enough votes", () => {
    expect(visibilityLabel(professor, 5, 3)).toEqual({ visible: true, text: "Visible to students" });
  });
  it("says early average when only the early minimum is reached", () => {
    expect(visibilityLabel({ enough_votes: false, averages_shown: true, votes: 4 }, 5, 3)).toEqual({
      visible: true,
      text: "Early average visible to students — 4 of 5 votes for the full rating",
    });
  });
  it("says how many votes there are when there are too few", () => {
    expect(visibilityLabel({ ...subject, votes: 2, averages_shown: false }, 5, 3)).toEqual({
      visible: false,
      text: "Not visible to students yet — 2 of 3 votes",
    });
  });
  it("uses the minimums it is given", () => {
    expect(visibilityLabel({ enough_votes: false, averages_shown: false, votes: 4 }, 8, 6).text).toBe(
      "Not visible to students yet — 4 of 6 votes",
    );
    expect(visibilityLabel({ enough_votes: true, averages_shown: true, votes: 8 }, 8, 6)).toEqual({
      visible: true,
      text: "Visible to students",
    });
  });
  it("says hidden for a hidden professor, even with enough votes", () => {
    expect(visibilityLabel(professor, 5, 3, true)).toEqual({ visible: false, text: "Hidden from students" });
  });
  it("handles no row", () => {
    expect(visibilityLabel(null, 5, 3).text).toBe("Not visible to students yet — 0 of 3 votes");
  });
});

describe("toAdminParts", () => {
  const stats: PartStatsRow = {
    part_id: "b",
    difficulty: 4,
    exam_level: 4.5,
    interest: 8,
    difficulty_votes: 5,
    exam_level_votes: 6,
    interest_votes: 7,
    votes: 5,
    enough_votes: true,
    averages_shown: true,
  };
  it("keeps the order of the parts and gives each its own averages", () => {
    const parts = toAdminParts([{ id: "a", name: "General" }, { id: "b", name: "Aerodynamics" }], [stats]);
    expect(parts).toEqual([
      { id: "a", name: "General", stats: null },
      { id: "b", name: "Aerodynamics", stats },
    ]);
    expect(subjectCriteria(parts[1].stats).map((r) => [r.label, r.average, r.votes])).toEqual([
      ["Difficulty", 4, 5],
      ["Exam level", 4.5, 6],
      ["Interest", 8, 7],
    ]);
  });
  it("is empty for a course without parts", () => {
    expect(toAdminParts([], [])).toEqual([]);
  });
});

describe("earlyMinVotesOf", () => {
  it("reads the database's value", () => {
    expect(earlyMinVotesOf({ data: 4, error: null }, 5)).toBe(4);
  });
  it("falls back to the full minimum while early_min_votes() is not in the database yet", () => {
    expect(earlyMinVotesOf({ data: null, error: { code: "PGRST202", message: "Could not find the function" } }, 5)).toBe(5);
    expect(earlyMinVotesOf({ data: null, error: { code: "42883", message: "function does not exist" } }, 7)).toBe(7);
  });
  it("throws on any other failure", () => {
    expect(() => earlyMinVotesOf({ data: null, error: { code: "57014", message: "timeout" } }, 5)).toThrow("timeout");
    expect(() => earlyMinVotesOf({ data: null, error: null }, 5)).toThrow();
  });
});

describe("isMissingFunction", () => {
  it("is true only for a function the database does not know", () => {
    expect(isMissingFunction({ code: "PGRST202" })).toBe(true);
    expect(isMissingFunction({ code: "PGRST205" })).toBe(false);
    expect(isMissingFunction(null)).toBe(false);
  });
});

describe("visibilityLabel before the early averages migration", () => {
  it("treats a row without averages_shown as not visible yet", () => {
    const row = { enough_votes: false, votes: 4 } as { enough_votes: boolean; averages_shown: boolean; votes: number };
    expect(visibilityLabel(row, 5, 3).visible).toBe(false);
  });
  it("counts towards the full minimum when early_min_votes() is missing, as before the feature", () => {
    const row = { enough_votes: false, votes: 4 } as { enough_votes: boolean; averages_shown: boolean; votes: number };
    const missing = { data: null, error: { code: "PGRST202", message: "Could not find the function" } };
    expect(visibilityLabel(row, 5, earlyMinVotesOf(missing, 5)).text).toBe("Not visible to students yet — 4 of 5 votes");
  });
});
