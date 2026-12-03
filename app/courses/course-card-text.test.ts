import { describe, expect, it } from "vitest";
import type { CourseListEntry } from "@/lib/course-list";
import type { SheetProfessor } from "@/lib/course-sheet";
import type { Verdict } from "@/lib/score";
import { cardLabel, countText, oneDecimal, quartersText, RING_LENGTH, ringDash, scoreNote, votesText } from "./course-card-text";

const entry = (
  score: number | null,
  professor: string | null,
  verdict: Verdict | null = null,
  numbers: { load?: number | null; teach?: number | null } = {},
) =>
  ({
    code: "CSE1200",
    name: "Calculus",
    programme: "CSE",
    year: 1,
    votes: 42,
    score,
    verdict,
    sheet: { subject: { load: numbers.load ?? null } },
    professor: professor ? { name: professor, teach: numbers.teach ?? null } : null,
  }) as unknown as CourseListEntry;

describe("course card text", () => {
  it("formats numbers", () => {
    expect(oneDecimal(6.04)).toBe("6.0");
    expect(oneDecimal(null)).toBe("?");
    expect(oneDecimal(undefined)).toBe("?");
    expect(votesText(1)).toBe("1 vote");
    expect(votesText(0)).toBe("0 votes");
    expect(countText(1)).toBe("1 course");
    expect(countText(3)).toBe("3 courses");
  });
  it("draws the ring", () => {
    expect(ringDash(0)).toBe(`0.0 ${RING_LENGTH.toFixed(1)}`);
    expect(ringDash(10)).toBe(`${RING_LENGTH.toFixed(1)} ${RING_LENGTH.toFixed(1)}`);
    expect(ringDash(5)).toBe(`${(RING_LENGTH / 2).toFixed(1)} ${RING_LENGTH.toFixed(1)}`);
    expect(ringDash(14)).toBe(ringDash(10));
  });
  it("reads the label naturally, with what the card shows", () => {
    expect(cardLabel(entry(7.25, "Dr. Jansen", "brace-yourself", { load: 6.84, teach: 8 }))).toBe(
      "Calculus, CSE1200, CSE year 1, Dr. Jansen, difficulty 7.3 out of 10, brace yourself, 42 votes, " +
        "subject load 6.8, professor 8.0",
    );
    expect(cardLabel(entry(null, "Dr. Jansen", null, { load: 5 }))).toBe(
      "Calculus, CSE1200, CSE year 1, Dr. Jansen, not enough votes yet, 42 votes, subject load 5.0, " +
        "not enough votes yet for professor",
    );
    expect(cardLabel(entry(null, null, null, { load: 5 }))).toBe(
      "Calculus, CSE1200, CSE year 1, no professor listed, no score without a professor, 42 votes, subject load 5.0",
    );
    expect(cardLabel(entry(null, null))).toBe(
      "Calculus, CSE1200, CSE year 1, no professor listed, no score without a professor, 42 votes, " +
        "not enough votes yet for subject load",
    );
  });
  it("says in words what the card shows as a question mark", () => {
    const label = cardLabel(entry(null, "Dr. Jansen", null, { teach: 7 }));
    expect(label).toMatch(/professor 7\.0, not enough votes yet for subject load$/);
    expect(label).not.toContain("?");
  });
  it("says \"not enough votes yet\" once when no number has enough votes", () => {
    const label = cardLabel(entry(null, "Dr. Jansen"));
    expect(label).toBe("Calculus, CSE1200, CSE year 1, Dr. Jansen, not enough votes yet, 42 votes");
    expect(label).not.toContain("?");
  });
  it("names the professor a search found", () => {
    const found = { name: "Dr. Bakker" } as SheetProfessor;
    expect(cardLabel(entry(null, "Dr. Jansen"), found)).toBe(
      "Calculus, CSE1200, CSE year 1, Dr. Jansen, also taught by Dr. Bakker, not enough votes yet, 42 votes",
    );
  });
  it("tells a course without a professor apart from one with too few votes", () => {
    expect(scoreNote(entry(null, "Dr. Jansen"))).toBe("Not enough votes yet");
    expect(scoreNote(entry(null, null))).toBe("No score without a professor");
  });
});

describe("quartersText", () => {
  it("writes one quarter, a run and a gap as the card and the parts index show them", () => {
    expect(quartersText([])).toBe("");
    expect(quartersText([2])).toBe("Q2");
    expect(quartersText([3, 1, 2])).toBe("Q1–Q3");
    expect(quartersText([1, 3])).toBe("Q1, Q3");
  });
});

import { earlyCaption, earlyScoreSpeech, earlyScoreVotes } from "./course-card-text";

describe("early rating text", () => {
  it("captions with the vote count", () => {
    expect(earlyCaption(3)).toBe("Early rating · 3 votes");
    expect(earlyCaption(1)).toBe("Early rating · 1 vote");
  });
  it("uses the least votes", () => {
    expect(earlyScoreVotes(4, 7)).toBe(4);
    expect(earlyScoreVotes(9, 3)).toBe(3);
  });
  it("speaks the headline", () => {
    expect(earlyScoreSpeech("Dr X", "6.5", 3)).toBe(
      "Early difficulty with Dr X: 6.5 out of 10, higher is harder, from 3 votes. The verdict appears at 5 votes.",
    );
  });
});
