import { describe, expect, it } from "vitest";
import type { ProfessorStatsRow, SubjectStatsRow } from "@/lib/score";
import { formatAverage, professorCriteria, subjectCriteria, visibilityLabel } from "./course";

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
    expect(visibilityLabel(professor, 10)).toEqual({ visible: true, text: "Visible to students" });
  });
  it("says how many votes there are when there are too few", () => {
    expect(visibilityLabel(subject, 10)).toEqual({
      visible: false,
      text: "Not visible to students yet — 3 of 10 votes",
    });
  });
  it("uses the minimum it is given", () => {
    expect(visibilityLabel({ enough_votes: false, votes: 4 }, 5).text).toBe(
      "Not visible to students yet — 4 of 5 votes",
    );
    expect(visibilityLabel({ enough_votes: true, votes: 5 }, 5)).toEqual({ visible: true, text: "Visible to students" });
  });
  it("says hidden for a hidden professor, even with enough votes", () => {
    expect(visibilityLabel(professor, 10, true)).toEqual({ visible: false, text: "Hidden from students" });
  });
  it("handles no row", () => {
    expect(visibilityLabel(null, 10).text).toBe("Not visible to students yet — 0 of 10 votes");
  });
});
