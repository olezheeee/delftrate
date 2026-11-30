import { describe, expect, it } from "vitest";
import { tallyFromRows } from "./best-lecturer";

const lecturers = [
  { id: "a", name: "Dr A" },
  { id: "b", name: "Dr B" },
  { id: "c", name: "Dr C" },
];

describe("tallyFromRows", () => {
  it("has no bars and no votes without rows", () => {
    expect(tallyFromRows([], lecturers)).toEqual({ total: 0, bars: null });
  });
  it("hides the bars below the threshold but keeps the total", () => {
    const rows = [{ professor_id: "a", votes: null, total: 3 }];
    expect(tallyFromRows(rows, lecturers)).toEqual({ total: 3, bars: null });
  });
  it("gives a lecturer without a row a bar of zero votes", () => {
    const rows = [{ professor_id: "b", votes: 6, total: 6 }];
    expect(tallyFromRows(rows, lecturers).bars).toEqual([
      { id: "b", name: "Dr B", votes: 6 },
      { id: "a", name: "Dr A", votes: 0 },
      { id: "c", name: "Dr C", votes: 0 },
    ]);
  });
  it("ignores rows of ids that are not lecturers", () => {
    const rows = [
      { professor_id: "zzz", votes: 4, total: 9 },
      { professor_id: "a", votes: 5, total: 9 },
    ];
    expect(tallyFromRows(rows, lecturers)).toEqual({
      total: 9,
      bars: [
        { id: "a", name: "Dr A", votes: 5 },
        { id: "b", name: "Dr B", votes: 0 },
        { id: "c", name: "Dr C", votes: 0 },
      ],
    });
  });
  it("converts numbers that arrive as strings", () => {
    const rows = [{ professor_id: "c", votes: "7", total: "7" }] as unknown as Parameters<typeof tallyFromRows>[0];
    const tally = tallyFromRows(rows, lecturers);
    expect(tally.total).toBe(7);
    expect(tally.bars?.[0]).toEqual({ id: "c", name: "Dr C", votes: 7 });
  });
  it("sorts by votes and keeps the order of the lecturers on a tie", () => {
    const rows = [
      { professor_id: "a", votes: 2, total: 8 },
      { professor_id: "b", votes: 4, total: 8 },
      { professor_id: "c", votes: 2, total: 8 },
    ];
    expect(tallyFromRows(rows, lecturers).bars?.map((bar) => bar.id)).toEqual(["b", "a", "c"]);
  });
});
