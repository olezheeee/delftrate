import { describe, expect, it } from "vitest";
import {
  courseHref,
  difficultyColour,
  layoutCalendar,
  loadColour,
  teachColour,
  moduleCode,
  parseChoice,
  partNumbers,
  partScoreKey,
  ratingText,
  softHyphens,
  SOFT_HYPHEN,
  tenth,
  tileHref,
  type CalendarCourse,
} from "./calendar";
import { safeNextPath } from "./auth/routes";

function course(code: string, quarters: number[]): CalendarCourse {
  return { code, name: code, programme: "AE", year: 1, quarters };
}

// Each block as "code row/column span x height", which is easy to read in a failure.
function shape(courses: CalendarCourse[]) {
  const layout = layoutCalendar(courses);
  return {
    rows: layout.rows,
    blocks: layout.blocks.map((b) => `${b.item.code} ${b.row}/${b.column} ${b.span}x${b.height}`),
  };
}

describe("the choice of programme and year", () => {
  it("accepts the programmes and years the calendar offers", () => {
    expect(parseChoice({ programme: "CSE", year: "2" })).toEqual({ programme: "CSE", year: 2 });
    expect(parseChoice({ programme: "AE", year: 3 })).toEqual({ programme: "AE", year: 3 });
  });

  it("drops anything else", () => {
    expect(parseChoice({ programme: "LAW", year: "1" })).toEqual({ programme: null, year: null });
    expect(parseChoice({ programme: "AE", year: "4" })).toEqual({ programme: "AE", year: null });
    expect(parseChoice({ programme: ["AE"], year: "1.0" })).toEqual({ programme: null, year: null });
    expect(parseChoice({})).toEqual({ programme: null, year: null });
  });

  it("does not keep a year without a programme", () => {
    expect(parseChoice({ year: "2" })).toEqual({ programme: null, year: null });
  });
});

describe("the layout of the calendar", () => {
  it("puts each course under its quarter and stacks courses of the same quarter", () => {
    expect(shape([course("A", [1]), course("B", [1]), course("C", [2]), course("D", [4])])).toEqual({
      rows: 2,
      // C and D have their quarter to themselves, so they fill both rows.
      blocks: ["A 0/0 1x1", "B 1/0 1x1", "C 0/1 1x2", "D 0/3 1x2"],
    });
  });

  it("lets a course that runs over several quarters span them", () => {
    expect(shape([course("LONG", [3, 4]), course("SHORT", [3])])).toEqual({
      rows: 2,
      blocks: ["LONG 0/2 2x1", "SHORT 1/2 1x1"],
    });
  });

  it("draws a course with a gap in its quarters as one stretch", () => {
    expect(shape([course("GAP", [1, 3])]).blocks).toEqual(["GAP 0/0 3x1"]);
  });

  it("leaves out a course without quarters", () => {
    expect(shape([course("NONE", []), course("A", [2])])).toEqual({ rows: 1, blocks: ["A 0/1 1x1"] });
    expect(layoutCalendar([])).toEqual({ rows: 0, blocks: [], columnsPerQuarter: 1, electives: [] });
  });

  it("keeps electives out of the blocks and lists them by name", () => {
    const elective = (code: string, name: string, quarters: number[]) => ({
      ...course(code, quarters),
      name,
      elective: true,
    });
    const layout = layoutCalendar([
      elective("E2", "Zebra", [1]),
      course("A", [2]),
      elective("E1", "Apple", []),
    ]);
    expect(layout.blocks.map((b) => b.item.code)).toEqual(["A"]);
    expect(layout.electives.map((c) => c.code)).toEqual(["E1", "E2"]);
    expect(layoutCalendar([elective("E1", "Apple", [])])).toEqual({
      rows: 0,
      blocks: [],
      columnsPerQuarter: 1,
      electives: [expect.objectContaining({ code: "E1" })],
    });
  });

  it("draws the courses of one module together", () => {
    const layout = layoutCalendar([
      course("AE2130-I", [1]),
      course("AE2130-II", [2]),
      course("AE2130-III", [2]),
      course("AE1241", [3, 4]),
    ]);
    expect(layout.blocks.map((b) => `${b.item.code} ${b.row}/${b.column} ${b.span}x${b.height}`)).toEqual([
      "AE2130 0/0 2x1",
      "AE1241 0/2 2x1",
    ]);
    const [module, single] = layout.blocks.map((b) => b.item);
    expect(module.isModule).toBe(true);
    // Inside the module the columns start at its own first quarter. Aerodynamics I has
    // quarter 1 to itself and fills both rows.
    expect(module.tiles.map((c) => `${c.item.course.code} ${c.row}/${c.column} ${c.span}x${c.height}`)).toEqual([
      "AE2130-I 0/0 1x2",
      "AE2130-II 0/1 1x1",
      "AE2130-III 1/1 1x1",
    ]);
    expect(single.isModule).toBe(false);
    expect(single.tiles).toHaveLength(1);
    expect(single.tiles[0].item.part).toBeNull();
  });

  it("draws the parts of a course in their own quarters, kept in the module block", () => {
    const ae1110i: CalendarCourse = {
      ...course("AE1110-I", [1]),
      parts: [
        { name: "General", quarter: 1 },
        { name: "Aerodynamics", quarter: 1 },
        { name: "Flight mechanics", quarter: 1 },
      ],
    };
    const layout = layoutCalendar([course("AE1110-II", [2]), ae1110i]);
    expect(layout.blocks.map((b) => `${b.item.code} ${b.row}/${b.column} ${b.span}x${b.height}`)).toEqual([
      "AE1110 0/0 2x1",
    ]);
    const block = layout.blocks[0].item;
    expect(block.isModule).toBe(true);
    // The three parts sit side by side in quarter 1, one sub-column each; AE1110-II fills
    // the three sub-columns of quarter 2.
    expect(block.columnsPerQuarter).toBe(3);
    expect(
      block.tiles.map((t) => `${t.item.course.code} ${t.item.part?.name ?? "-"} ${t.row}/${t.column} ${t.span}x${t.height}`),
    ).toEqual([
      "AE1110-I General 0/0 1x1",
      "AE1110-I Aerodynamics 0/1 1x1",
      "AE1110-I Flight mechanics 0/2 1x1",
      "AE1110-II - 0/3 3x1",
    ]);
  });

  it("makes a block of a single course whose parts are in different quarters", () => {
    const physics: CalendarCourse = {
      ...course("AE1241", [3, 4]),
      parts: [
        { name: "Physics 1", quarter: 3 },
        { name: "Physics 2", quarter: 4 },
      ],
    };
    const layout = layoutCalendar([physics]);
    expect(layout.blocks).toHaveLength(1);
    const block = layout.blocks[0].item;
    expect(block.code).toBe("AE1241");
    expect(block.isModule).toBe(true);
    expect(block.tiles.map((t) => `${t.item.part?.name} ${t.row}/${t.column} ${t.span}x${t.height}`)).toEqual([
      "Physics 1 0/0 1x1",
      "Physics 2 0/1 1x1",
    ]);
  });

  it("titles a block of one course's parts with the course's own code", () => {
    const ae1110i: CalendarCourse = {
      ...course("AE1110-I", [1]),
      parts: [
        { name: "General", quarter: 1 },
        { name: "Aerodynamics", quarter: 1 },
        { name: "Flight mechanics", quarter: 1 },
      ],
    };
    const block = layoutCalendar([ae1110i]).blocks[0].item;
    expect(block.code).toBe("AE1110-I");
    // Still drawn as a block of several tiles.
    expect(block.isModule).toBe(true);
    expect(block.tiles).toHaveLength(3);
    expect(block.columnsPerQuarter).toBe(3);
    expect(block.tiles.map((t) => `${t.row}/${t.column} ${t.span}x${t.height}`)).toEqual([
      "0/0 1x1",
      "0/1 1x1",
      "0/2 1x1",
    ]);
  });

  it("gives parts in different quarters one sub-column a quarter", () => {
    const physics: CalendarCourse = {
      ...course("AE1241", [3, 4]),
      parts: [
        { name: "Physics 1", quarter: 3 },
        { name: "Physics 2", quarter: 4 },
      ],
    };
    expect(layoutCalendar([physics]).blocks[0].item.columnsPerQuarter).toBe(1);
    expect(layoutCalendar([course("A", [1])]).blocks[0].item.columnsPerQuarter).toBe(1);
  });

  it("draws Calculus I's two parts one in each of its quarters", () => {
    const calculus: CalendarCourse = {
      ...course("WI1421LR", [1, 2]),
      parts: [
        { name: "Part A", quarter: 1 },
        { name: "Part B", quarter: 2 },
      ],
    };
    const layout = layoutCalendar([calculus]);
    expect(layout.blocks).toHaveLength(1);
    const block = layout.blocks[0].item;
    expect(block.code).toBe("WI1421LR");
    expect(block.columnsPerQuarter).toBe(1);
    expect(block.tiles.map((t) => `${t.item.part?.name} ${t.row}/${t.column} ${t.span}x${t.height}`)).toEqual([
      "Part A 0/0 1x1",
      "Part B 0/1 1x1",
    ]);
  });

  it("shares a quarter out evenly when two quarters have different numbers of parts", () => {
    const mixed: CalendarCourse = {
      ...course("X1", [1, 2]),
      parts: [
        { name: "a", quarter: 1 },
        { name: "b", quarter: 1 },
        { name: "c", quarter: 2 },
        { name: "d", quarter: 2 },
        { name: "e", quarter: 2 },
      ],
    };
    const block = layoutCalendar([mixed]).blocks[0].item;
    expect(block.columnsPerQuarter).toBe(6);
    expect(block.tiles.map((t) => `${t.item.part?.name} ${t.column}-${t.column + t.span - 1}`)).toEqual([
      "a 0-2",
      "b 3-5",
      "c 6-7",
      "d 8-9",
      "e 10-11",
    ]);
  });

  it("lets a whole course in a split course's quarter span all of it, in another row", () => {
    const split: CalendarCourse = {
      ...course("M-I", [1]),
      parts: [
        { name: "a", quarter: 1 },
        { name: "b", quarter: 1 },
      ],
    };
    const block = layoutCalendar([split, course("M-II", [1])]).blocks[0].item;
    expect(block.columnsPerQuarter).toBe(2);
    expect(block.tiles.map((t) => `${t.item.part?.name ?? "-"} ${t.row}/${t.column} ${t.span}x${t.height}`)).toEqual([
      "a 0/0 1x1",
      "b 0/1 1x1",
      "- 1/0 2x1",
    ]);
  });

  it("takes the largest columnsPerQuarter of the blocks for the layout", () => {
    const split: CalendarCourse = {
      ...course("AE1110-I", [1]),
      parts: [
        { name: "a", quarter: 1 },
        { name: "b", quarter: 1 },
        { name: "c", quarter: 1 },
      ],
    };
    const layout = layoutCalendar([split, course("Z", [3])]);
    expect(layout.blocks.map((b) => b.item.columnsPerQuarter).sort()).toEqual([1, 3]);
    expect(layout.columnsPerQuarter).toBe(3);
  });

  it("never lets two tiles of a block share a cell or leave the block", () => {
    const split = (code: string, quarter: number, n: number): CalendarCourse => ({
      ...course(code, [quarter]),
      parts: Array.from({ length: n }, (_, i) => ({ name: `p${i}`, quarter })),
    });
    const layout = layoutCalendar([
      split("M-I", 1, 3),
      course("M-II", [1, 2]),
      split("M-III", 2, 2),
      course("M-IV", [2]),
    ]);
    for (const b of layout.blocks) {
      const width = b.span * b.item.columnsPerQuarter;
      const cells = new Set<string>();
      for (const t of b.item.tiles) {
        expect(t.column + t.span).toBeLessThanOrEqual(width);
        for (let row = t.row; row < t.row + t.height; row++) {
          for (let column = t.column; column < t.column + t.span; column++) {
            const key = `${row}/${column}`;
            expect(cells.has(key), `${t.item.course.code} at ${key}`).toBe(false);
            cells.add(key);
          }
        }
      }
    }
  });

  it("draws a course with a single part as the whole course", () => {
    const one = { ...course("AE1110-I", [1, 2]), parts: [{ name: "General", quarter: 2 }] };
    expect(shape([one])).toEqual(shape([course("AE1110-I", [1, 2])]));
    const block = layoutCalendar([one]).blocks[0].item;
    expect(block.isModule).toBe(false);
    expect(block.tiles[0].item.part).toBeNull();
    expect(block.tiles[0].span).toBe(2);
  });

  it("treats a course with an empty list of parts like one without", () => {
    const empty = { ...course("AE9", [2, 3]), parts: [] };
    expect(shape([empty])).toEqual(shape([course("AE9", [2, 3])]));
    expect(layoutCalendar([empty]).blocks[0].item.tiles[0].item.part).toBeNull();
  });

  it("only groups on a Roman numeral, and never a course on its own", () => {
    expect(moduleCode("AE1110-II")).toBe("AE1110");
    expect(moduleCode("WI2180-I")).toBe("WI2180");
    expect(moduleCode("TW-E99")).toBe("TW-E99");
    expect(shape([course("AE3200-I", [4])]).blocks).toEqual(["AE3200-I 0/3 1x1"]);
  });

  it("never lets two blocks share a cell", () => {
    const courses = [
      course("A-I", [1]), course("A-II", [2]), course("B", [2, 3]), course("C", [1, 2]),
      course("D", [3]), course("E", [4]), course("F", [1, 4]), course("G", [3, 4]),
    ];
    const layout = layoutCalendar(courses);
    const cells = new Set<string>();
    for (const b of layout.blocks) {
      for (let row = b.row; row < b.row + b.height; row++) {
        for (let column = b.column; column < b.column + b.span; column++) {
          const cell = `${row}/${column}`;
          expect(cells.has(cell), `${b.item.code} at ${cell}`).toBe(false);
          cells.add(cell);
          expect(row).toBeLessThan(layout.rows);
          expect(column).toBeLessThan(4);
        }
      }
    }
  });
});

describe("the colour of a subject's load", () => {
  // Red, green and blue of a colour written as "rgb(r g b)".
  const parts = (colour: string) => colour.slice(4, -1).split(" ").map(Number);

  it("goes from the site's blue for a light subject, through white, to a warm tone for a heavy one", () => {
    expect(loadColour(4)).toBe("rgb(127 208 247)");
    expect(loadColour(6.5)).toBe("rgb(255 255 255)");
    expect(loadColour(9)).toBe("rgb(247 164 126)");
  });

  it("gets warmer with every step up in load", () => {
    // Warmer: more red than blue.
    const warmth = [4, 5, 6, 7, 7.5, 8, 9].map((load) => {
      const [red, , blue] = parts(loadColour(load));
      return red - blue;
    });
    expect(warmth).toEqual([...warmth].sort((a, b) => a - b));
    expect(new Set(warmth).size).toBe(warmth.length);
  });

  it("stays blue below the lightest load and warm above the heaviest", () => {
    expect(loadColour(0)).toBe(loadColour(4));
    expect(loadColour(10)).toBe(loadColour(9));
  });

  it("colours the overall difficulty from an easy course in blue to a hard one in the warm tone", () => {
    expect(difficultyColour(3)).toBe(loadColour(4));
    expect(difficultyColour(5.5)).toBe("rgb(255 255 255)");
    expect(difficultyColour(8)).toBe(loadColour(9));
    expect(difficultyColour(0)).toBe(difficultyColour(3));
    expect(difficultyColour(10)).toBe(difficultyColour(8));
  });

  it("gives a professor's score the same colours the other way round: blue for a high score", () => {
    expect(teachColour(9)).toBe(loadColour(4));
    expect(teachColour(6.5)).toBe("rgb(255 255 255)");
    expect(teachColour(4)).toBe(loadColour(9));
    expect(teachColour(8)).toBe(loadColour(5));
    expect(teachColour(10)).toBe(teachColour(9));
    expect(teachColour(0)).toBe(teachColour(4));
  });
});

describe("the numbers of a part's tile", () => {
  const course = { score: 5, load: 6, teach: 7 };

  it("are the course's while the part has no load of its own", () => {
    expect(partNumbers(course, undefined)).toEqual({ ...course, borrowed: true });
    // The part's own lecturer counts, the load and score stay the course's.
    expect(partNumbers(course, { score: null, load: null, teach: 9 })).toEqual({
      score: 5,
      load: 6,
      teach: 9,
      borrowed: true,
    });
  });

  it("are all the part's own once it has a load", () => {
    expect(partNumbers(course, { score: null, load: 4, teach: null })).toEqual({
      score: null,
      load: 4,
      teach: null,
      borrowed: false,
    });
    expect(partNumbers(undefined, { score: 3, load: 4, teach: 5 })).toEqual({ score: 3, load: 4, teach: 5, borrowed: false });
  });

  it("borrow nothing from a course without a load or score", () => {
    expect(partNumbers(undefined, undefined)).toEqual({ score: null, load: null, teach: null, borrowed: false });
    expect(partNumbers({ score: null, load: null, teach: 7 }, undefined)).toEqual({
      score: null,
      load: null,
      teach: 7,
      borrowed: false,
    });
  });
});

describe("a part's tile without a professor to wait for", () => {
  const none = { score: null, load: null, teach: null, noProfessor: true };

  it("has none while it borrows, when neither the part nor the course has one", () => {
    expect(partNumbers({ ...none, load: 6 }, none)).toEqual({ ...none, load: 6, borrowed: true });
    expect(partNumbers(none, none)).toEqual({ ...none, borrowed: false });
  });

  it("still waits for votes while it borrows from a course that has a professor", () => {
    expect(partNumbers({ score: null, load: 6, teach: null }, none)).toEqual({
      score: null,
      load: 6,
      teach: null,
      borrowed: true,
    });
    // A part is not listed while its lecturer, and so its course, has one.
    expect(partNumbers(none, undefined)).toEqual({ score: null, load: null, teach: null, borrowed: false });
  });

  it("has none once it has its own load and no lecturer, as it then borrows no teaching value", () => {
    expect(partNumbers({ score: 5, load: 6, teach: 7 }, { ...none, load: 4 })).toEqual({
      ...none,
      load: 4,
      borrowed: false,
    });
  });
});

describe("how a number is written", () => {
  it("has one decimal, and a full 10 has none", () => {
    expect(tenth(7)).toBe("7.0");
    expect(tenth(5.44)).toBe("5.4");
    expect(tenth(10)).toBe("10");
    expect(tenth(9.96)).toBe("10");
  });
});

describe("the text a screen reader gets for a tile's numbers", () => {
  it("says there are not enough votes when nothing is shown", () => {
    expect(ratingText({ score: null, load: null, teach: null })).toBe("not enough votes yet");
    expect(ratingText({ score: null, load: null, teach: null, borrowed: false })).toBe("not enough votes yet");
  });

  it("names all three numbers, with 10 written as in the circles", () => {
    expect(ratingText({ score: 5.44, load: 10, teach: 8, borrowed: false })).toBe(
      "difficulty 5.4, subject load 10, professor 8.0 out of 10",
    );
    // A course tile has no borrowed flag.
    expect(ratingText({ score: 5, load: 6, teach: 7 })).toBe("difficulty 5.0, subject load 6.0, professor 7.0 out of 10");
  });

  it("says which numbers are missing", () => {
    expect(ratingText({ score: null, load: 7, teach: null, borrowed: false })).toBe(
      "subject load 7.0 out of 10, not enough votes yet for difficulty and professor",
    );
  });

  it("says once that a part shows its whole course, and still names what is missing", () => {
    const text = ratingText({ score: 5, load: 6, teach: null, borrowed: true });
    expect(text).toBe(
      "difficulty 5.0, subject load 6.0 out of 10, difficulty and subject load of the whole course, not enough votes yet for professor",
    );
    expect(text.match(/of the whole course/g)).toHaveLength(1);
  });

  it("calls only the borrowed numbers it shows those of the whole course", () => {
    // The whole course has a load but no score yet: the difficulty is not claimed.
    expect(ratingText({ score: null, load: 6, teach: 7, borrowed: true })).toBe(
      "subject load 6.0, professor 7.0 out of 10, subject load of the whole course, not enough votes yet for difficulty",
    );
    expect(ratingText({ score: null, load: 6, teach: null, borrowed: true })).toBe(
      "subject load 6.0 out of 10, subject load of the whole course, not enough votes yet for difficulty and professor",
    );
  });

  it("reads the tile of a part that borrows its course's numbers as partNumbers() builds it", () => {
    expect(ratingText(partNumbers({ score: 5.4, load: 7.4, teach: 9.2 }, undefined))).toBe(
      "difficulty 5.4, subject load 7.4, professor 9.2 out of 10, difficulty and subject load of the whole course",
    );
    expect(ratingText(partNumbers(undefined, undefined))).toBe("not enough votes yet");
  });

  it("says a tile without a professor has none, instead of waiting for votes", () => {
    expect(ratingText({ score: null, load: null, teach: null, noProfessor: true })).toBe(
      "not enough votes yet for subject load, no professor listed, so no difficulty",
    );
    expect(ratingText({ score: null, load: 6, teach: null, noProfessor: true })).toBe(
      "subject load 6.0 out of 10, no professor listed, so no difficulty",
    );
    expect(ratingText({ score: null, load: 6, teach: null, noProfessor: true, borrowed: true })).toBe(
      "subject load 6.0 out of 10, subject load of the whole course, no professor listed, so no difficulty",
    );
  });

  it("never says the question mark", () => {
    expect(ratingText({ score: null, load: 7, teach: null })).not.toContain("?");
  });
});

describe("the key of a part's numbers", () => {
  it("joins the course code and the part name", () => {
    expect(partScoreKey("AE1110-I", "General")).toBe("AE1110-I::General");
  });

  it("never equals a course code", () => {
    expect(partScoreKey("AE1", "x")).not.toMatch(/^[A-Z0-9-]+$/);
  });
});

describe("the link of a course", () => {
  it("opens the course sheet for a signed-in user", () => {
    expect(courseHref("AE1110-I", true)).toBe("/courses/AE1110-I");
  });

  it("sends a signed-out visitor through login and back to the course", () => {
    const href = courseHref("AE1110-I", false);
    expect(href).toBe("/login?next=%2Fcourses%2FAE1110-I");
    // The login form accepts that page as the place to return to.
    expect(safeNextPath(new URL(href, "http://localhost").searchParams.get("next"))).toBe("/courses/AE1110-I");
  });
});

describe("the link of a calendar tile", () => {
  const general = { name: "General", quarter: 1 };
  const flight = { name: "Flight mechanics", quarter: 1 };
  const ae1110i: CalendarCourse = {
    ...course("AE1110-I", [1]),
    parts: [general, { name: "Aerodynamics", quarter: 1 }, flight],
  };
  const calculus: CalendarCourse = {
    ...course("WI1421LR", [1, 2]),
    parts: [
      { name: "Calculus 1A", quarter: 1 },
      { name: "Calculus 1B", quarter: 2 },
    ],
  };
  const physics: CalendarCourse = {
    ...course("AE1241", [3, 4]),
    parts: [
      { name: "Physics exam Q3", quarter: 3 },
      { name: "Physics exam Q4", quarter: 4 },
    ],
  };

  it("opens the page of a part when the parts are separate subjects", () => {
    expect(tileHref(ae1110i, general, true)).toBe("/courses/AE1110-I/part/general");
    expect(tileHref(ae1110i, flight, true)).toBe("/courses/AE1110-I/part/flight-mechanics");
  });

  it("sends a signed-out visitor through login and back to the part page", () => {
    const href = tileHref(ae1110i, general, false);
    expect(href).toBe("/login?next=%2Fcourses%2FAE1110-I%2Fpart%2Fgeneral");
    const next = new URL(href, "http://localhost").searchParams.get("next");
    expect(next).toBe("/courses/AE1110-I/part/general");
    expect(safeNextPath(next)).toBe("/courses/AE1110-I/part/general");
  });

  it("opens the page of a Calculus part, although its parts are in different quarters", () => {
    expect(tileHref(calculus, calculus.parts![0], true)).toBe("/courses/WI1421LR/part/calculus-1a");
    expect(tileHref(calculus, calculus.parts![1], true)).toBe("/courses/WI1421LR/part/calculus-1b");
  });

  it("opens the course for a part of another course with parts in different quarters", () => {
    expect(tileHref(physics, physics.parts![0], true)).toBe("/courses/AE1241");
  });

  it("links a whole-course tile like courseHref", () => {
    expect(tileHref(ae1110i, null, true)).toBe(courseHref("AE1110-I", true));
    expect(tileHref(ae1110i, null, false)).toBe(courseHref("AE1110-I", false));
  });

  it("carries where on the calendar the student is, also through the login page", () => {
    expect(tileHref(ae1110i, general, true, "1-new")).toBe("/courses/AE1110-I/part/general?from=1-new");
    expect(courseHref("CSE13B", true, "2-old")).toBe("/courses/CSE13B?from=2-old");
    const next = new URL(courseHref("CSE13B", false, "2-old"), "http://localhost").searchParams.get("next");
    expect(safeNextPath(next)).toBe("/courses/CSE13B?from=2-old");
    expect(tileHref(ae1110i, null, true, null)).toBe("/courses/AE1110-I");
  });
});

describe("softHyphens", () => {
  const show = (text: string) => softHyphens(text).replaceAll(SOFT_HYPHEN, "-");
  it("breaks Aerodynamics after its prefix", () => {
    expect(softHyphens("Aerodynamics")).toBe(`Aero${SOFT_HYPHEN}dynamics`);
    expect(show("Thermodynamics")).toBe("Thermo-dynamics");
  });
  it("leaves words under 10 letters whole", () => {
    expect(softHyphens("Flight mechanics")).toBe("Flight mechanics");
    expect(softHyphens("General")).toBe("General");
    expect(softHyphens("Part A")).toBe("Part A");
  });
  it("otherwise breaks before the consonant between two vowels nearest the middle", () => {
    expect(show("Mathematics")).toBe("Mathe-matics");
  });
  it("keeps at least 4 letters on each side, and leaves a word with no such place whole", () => {
    // A prefix that would leave fewer than 4 letters after it is not used.
    expect(show("Aerodromes")).toBe("Aero-dromes");
    // "electro" would leave 3, and no consonant between two vowels has 4 letters on each side.
    expect(softHyphens("Electrodes")).toBe("Electrodes");
    expect(softHyphens("Strengthsss")).toBe("Strengthsss");
  });
  it("hyphenates every long word of a name once", () => {
    expect(show("Aerodynamics and Mathematics")).toBe("Aero-dynamics and Mathe-matics");
  });
});

describe("ratingText with early numbers", () => {
  it("names the early numbers after the known ones", () => {
    expect(ratingText({ score: 5.4, load: 6.3, teach: 8, scoreEarly: true, loadEarly: true })).toBe(
      "difficulty 5.4, subject load 6.3, professor 8.0 out of 10, early rating from fewer than 5 votes for difficulty and subject load",
    );
    expect(ratingText({ score: 5, load: 6, teach: 8, scoreEarly: true, loadEarly: true, teachEarly: true })).toBe(
      "difficulty 5.0, subject load 6.0, professor 8.0 out of 10, early rating from fewer than 5 votes for difficulty, subject load and professor",
    );
    expect(ratingText({ score: 5, load: 6, teach: 8, scoreEarly: true })).toContain("votes for difficulty");
  });

  it("puts the early part after the whole-course part and before the missing part", () => {
    expect(ratingText({ score: 5, load: 6, teach: null, loadEarly: true, borrowed: true })).toBe(
      "difficulty 5.0, subject load 6.0 out of 10, difficulty and subject load of the whole course, early rating from fewer than 5 votes for subject load, not enough votes yet for professor",
    );
  });

  it("ignores a flag on a number that is not there, and is unchanged without flags", () => {
    expect(ratingText({ score: null, load: null, teach: null, scoreEarly: true })).toBe("not enough votes yet");
    expect(ratingText({ score: 5, load: 6, teach: 8 })).toBe("difficulty 5.0, subject load 6.0, professor 8.0 out of 10");
  });
});

describe("early flags of a part's tile", () => {
  it("keeps the part's own flags once it has a load", () => {
    const part = { score: 3, load: 4, teach: 5, loadEarly: true };
    expect(partNumbers({ score: 5, load: 6, teach: 7, scoreEarly: true, loadEarly: true }, part)).toEqual({
      ...part,
      borrowed: false,
    });
  });

  it("takes the course's score and load flags while it borrows", () => {
    const course = { score: 5, load: 6, teach: 7, scoreEarly: true, loadEarly: true, teachEarly: true };
    const result = partNumbers(course, undefined);
    expect(result).toMatchObject({ scoreEarly: true, loadEarly: true, teachEarly: true, borrowed: true });
  });

  it("takes the teach flag from where the teach came from", () => {
    const course = { score: 5, load: 6, teach: 7, teachEarly: true };
    expect(partNumbers(course, { score: null, load: null, teach: 9 }).teachEarly).toBeUndefined();
    expect(partNumbers(course, { score: null, load: null, teach: 9, teachEarly: true }).teachEarly).toBe(true);
    expect(partNumbers(course, { score: null, load: null, teach: null, teachEarly: true }).teachEarly).toBe(true);
    expect(partNumbers({ ...course, teachEarly: false }, { score: null, load: null, teach: null, teachEarly: true }).teachEarly).toBeUndefined();
  });
});

describe("full beats early on a part's tile", () => {
  const early = { score: 3, load: 4, teach: null, scoreEarly: true, loadEarly: true };
  it("keeps the course's full numbers while the part's own load is only early", () => {
    const course = { score: 5, load: 6, teach: 7 };
    expect(partNumbers(course, early)).toEqual({ score: 5, load: 6, teach: 7, borrowed: true });
    expect(partNumbers(course, { ...early, teach: 8, teachEarly: true })).toEqual({
      score: 5,
      load: 6,
      teach: 8,
      teachEarly: true,
      borrowed: true,
    });
  });
  it("uses the part's early numbers when the course has no full load", () => {
    expect(partNumbers({ score: 5, load: 6, teach: 7, loadEarly: true, scoreEarly: true }, early)).toEqual({
      ...early,
      borrowed: false,
    });
    expect(partNumbers({ score: null, load: null, teach: 7 }, early)).toEqual({ ...early, borrowed: false });
    expect(partNumbers(undefined, early)).toEqual({ ...early, borrowed: false });
  });
  it("uses the part's own full numbers whatever the course has", () => {
    const full = { score: 3, load: 4, teach: null };
    expect(partNumbers({ score: 5, load: 6, teach: 7 }, full)).toEqual({ ...full, borrowed: false });
  });
});
