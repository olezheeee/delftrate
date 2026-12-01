import { describe, expect, it } from "vitest";
import { blockRows, layoutCalendar, partLines, type CalendarBlock, type CalendarCourse } from "./calendar";
import { loadCourseFiles } from "./courseImport/schema";

function course(code: string, quarters: number[], parts?: [string, number][]): CalendarCourse {
  return {
    code,
    name: `${code} name`,
    programme: "AE",
    year: 1,
    quarters,
    parts: parts?.map(([name, quarter]) => ({ name, quarter })),
  };
}

const blockOf = (courses: CalendarCourse[], code: string): CalendarBlock => {
  const found = layoutCalendar(courses).blocks.find((b) => b.item.code === code);
  if (!found) throw new Error(`${code} is missing`);
  return found.item;
};

describe("the line under the parts of a course", () => {
  it("runs under both Calculus parts, with one row of tiles and one row for the line", () => {
    const block = blockOf([course("WI1421LR", [1, 2], [["Calculus 1A", 1], ["Calculus 1B", 2]])], "WI1421LR");
    const lines = partLines(block);
    expect(lines).toEqual([{ code: "WI1421LR", name: "WI1421LR name", parts: 2, row: 0, column: 0, span: 2 }]);
    expect(blockRows(block, lines)).toEqual({
      template: "minmax(min-content, 1fr) auto",
      tiles: ["1 / 2", "1 / 2"],
      lines: ["2"],
    });
  });

  it("runs under the three Intro parts and lets the tile beside them stretch through its row", () => {
    const block = blockOf(
      [course("AE1110-I", [1], [["General", 1], ["Aerodynamics", 1], ["Flight mechanics", 1]]), course("AE1110-II", [2])],
      "AE1110",
    );
    const lines = partLines(block);
    expect(lines.map((l) => [l.code, l.column, l.span, l.parts])).toEqual([["AE1110-I", 0, 3, 3]]);
    const rows = blockRows(block, lines);
    expect(rows.tiles).toEqual(["1 / 2", "1 / 2", "1 / 2", "1 / 3"]);
    expect(rows.lines).toEqual(["2"]);
  });

  it("puts the line of a course in the second row under that row, with the longer course above", () => {
    const block = blockOf(
      [course("AE1111-I", [1, 2]), course("AE1111-II", [1, 2], [["Common", 1], ["3D", 2]])],
      "AE1111",
    );
    const rows = blockRows(block, partLines(block));
    expect(rows.tiles).toEqual(["1 / 2", "2 / 3", "2 / 3"]);
    expect(rows.lines).toEqual(["3"]);
    expect(rows.template).toBe("minmax(min-content, 1fr) minmax(min-content, 1fr) auto");
  });

  it("gives blocks without parts no line", () => {
    const block = blockOf([course("A-I", [1]), course("A-II", [2])], "A");
    expect(partLines(block)).toEqual([]);
    expect(blockRows(block, [])).toEqual({ template: "minmax(min-content, 1fr)", tiles: ["1 / 2", "1 / 2"], lines: [] });
  });

  it("gives no line when the parts land in different rows", () => {
    // M-I (quarter 2 only) takes row 0 of quarter 2, so M-II's quarter 2 part drops to row 1.
    const block = blockOf(
      [course("M-I", [2]), course("M-II", [1, 2], [["a", 1], ["b", 2]])],
      "M",
    );
    const rows = new Set(block.tiles.filter((t) => t.item.part).map((t) => t.row));
    expect(rows.size).toBe(2);
    expect(partLines(block)).toEqual([]);
  });

  it("gives no line when a tile of another course lies between the parts", () => {
    const base = blockOf([course("N-I", [1, 2], [["a", 1], ["b", 2]])], "N-I");
    // Put a foreign tile into the same row, between the two parts' columns.
    const foreign = { ...base.tiles[0], item: { course: course("N-II", [1]), part: null }, column: 0, span: 2 };
    const block: CalendarBlock = { ...base, columnsPerQuarter: 1, tiles: [...base.tiles, foreign] };
    expect(partLines(block)).toEqual([]);
  });

  it("never lets a tile overlap a line row in the line's columns", () => {
    const layout = layoutCalendar([
      course("M-I", [1], [["a", 1], ["b", 1], ["c", 1]]),
      course("M-II", [1, 2]),
      course("M-III", [2], [["d", 2], ["e", 2]]),
      course("M-IV", [2]),
    ]);
    for (const { item: block } of layout.blocks) {
      const lines = partLines(block);
      const rows = blockRows(block, lines);
      lines.forEach((line, i) => {
        const lineRow = Number(rows.lines[i]);
        block.tiles.forEach((t, j) => {
          const [start, end] = rows.tiles[j].split(" / ").map(Number);
          const sharesColumns = t.column < line.column + line.span && line.column < t.column + t.span;
          // A tile in the line's columns ends at or before the line's row, or begins after it.
          if (sharesColumns) expect(end <= lineRow || start > lineRow, `${t.item.course.code}`).toBe(true);
        });
      });
    }
  });
});

describe("the lines of the real first year", () => {
  it("are drawn for Introduction to Aerospace Engineering-I, Engineering Drawing, Calculus I and Physics", () => {
    const { courses, errors } = loadCourseFiles();
    expect(errors).toEqual([]);
    const year1: CalendarCourse[] = courses
      .filter((c) => c.programme === "AE" && c.year === 1)
      .map((c) => ({
        code: c.code,
        name: c.name,
        programme: c.programme,
        year: c.year,
        quarters: c.quarters,
        elective: c.elective,
        parts: c.parts.map((p) => ({ name: p.name, quarter: p.quarter })),
      }));
    const found = layoutCalendar(year1).blocks.flatMap(({ item }) =>
      partLines(item).map((l) => [l.code, l.name]),
    );
    expect(found.sort()).toEqual(
      [
        ["AE1110-I", "Introduction to Aerospace Engineering-I"],
        ["AE1111-II", "Engineering Drawing"],
        ["AE1241", "Physics"],
        ["WI1421LR", "Calculus I"],
      ].sort(),
    );
  });
});
