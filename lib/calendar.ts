// The course calendar of the home page: which programme and year is shown, and where each
// course sits in the grid of four quarters. No React and no database here, so it is tested
// on its own (calendar.test.ts).
import { PROGRAMMES, YEARS, type ProgrammeId } from "./auth/programmes";
import { partPagePath, partsHaveOwnPages } from "./part-pages";

// A separate exam of a course, drawn in the quarter it is taken in (AE1241 Physics has one
// in quarter 3 and one in quarter 4).
export type CalendarPart = { name: string; quarter: number };

export type CalendarCourse = {
  code: string;
  name: string;
  programme: string;
  year: number;
  quarters: number[];
  // An elective is chosen from a list instead of having a fixed place: the calendar shows
  // one "Electives" tile for all of them (layoutCalendar leaves them out of the blocks).
  elective?: boolean;
  // The parts of a course graded from separate exams, in order. Missing or empty: the
  // course is drawn as one tile.
  parts?: readonly CalendarPart[];
};

// What the calendar draws: a whole course, or one part of a course.
export type CalendarTile = { course: CalendarCourse; part: CalendarPart | null };

// The key of a part in the scores, next to the plain course codes. A course code holds only
// letters, digits and hyphens, so a key with "::" can never be the same as a code.
export function partScoreKey(code: string, part: string): string {
  return `${code}::${part}`;
}

// The ratings of a course as the calendar shows them next to its name, each out of 10:
// the overall difficulty (higher is harder), the subject's load, and the teaching score of
// the course's default professor. Each is null below early_min_votes() votes in its block; the
// score needs both blocks. Below min_votes() a number is early (worked out from averages
// rounded to 0.5) and carries its *Early flag; without the flag it is full.
// They come from the database function calendar_scores().
// noProfessor: the course (or part) has no visible professor, so its teaching value and its
// difficulty will never come, however many votes it gets (calendar_without_professor()).
// The calendar shows a dash for those two instead of the "?" of too few votes so far.
export type CourseNumbers = {
  score: number | null;
  load: number | null;
  teach: number | null;
  noProfessor?: boolean;
  // The number comes from an early block (3 or 4 votes, fewer than the 5 of a final one). Only
  // ever true for a number that is there; missing means false.
  scoreEarly?: boolean;
  loadEarly?: boolean;
  teachEarly?: boolean;
};

// The numbers of a part's tile, and whether its load and score are those of the whole course.
export type PartNumbers = CourseNumbers & { borrowed: boolean };

// One decimal, as on the course's own page. A full 10 is written without it: "10.0" does
// not fit in a small circle.
export function tenth(value: number): string {
  const text = value.toFixed(1);
  return text === "10.0" ? "10" : text;
}

// The names of the numbers in the text a screen reader gets, in the order of the circles.
const RATING_NAMES = [
  { kind: "score", name: "difficulty", early: "scoreEarly" },
  { kind: "load", name: "subject load", early: "loadEarly" },
  { kind: "teach", name: "professor", early: "teachEarly" },
] as const satisfies readonly { kind: keyof CourseNumbers; name: string; early: keyof CourseNumbers }[];

// "a", "a and b", "a, b and c".
function joinNames(names: readonly string[]): string {
  return names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

// For a screen reader, which gets the numbers in the link's name instead of the circles.
// A number that is not shown yet is said as "not enough votes yet", never as the "?" on screen.
// A part that shows the numbers of its whole course says so, once, naming only the borrowed
// numbers it shows (its difficulty and load: see partNumbers()). Without a professor the
// difficulty and the professor are not waiting for votes, so they are said to be missing
// for that reason instead (the dashes on screen).
export function ratingText(numbers: CourseNumbers & { borrowed?: boolean }): string {
  const noProfessor = numbers.noProfessor === true;
  const known: string[] = [];
  const missing: string[] = [];
  const borrowed: string[] = [];
  const early: string[] = [];
  for (const { kind, name, early: flag } of RATING_NAMES) {
    if (noProfessor && kind !== "load") continue;
    const value = numbers[kind];
    if (value === null) {
      missing.push(name);
    } else {
      known.push(`${name} ${tenth(value)}`);
      if (numbers[flag] === true) early.push(name);
      if (numbers.borrowed && kind !== "teach") borrowed.push(name);
    }
  }
  const text: string[] = [];
  if (known.length > 0) text.push(`${known.join(", ")} out of 10`);
  if (borrowed.length > 0) text.push(`${borrowed.join(" and ")} of the whole course`);
  if (early.length > 0) text.push(`early rating from fewer than 5 votes for ${joinNames(early)}`);
  if (missing.length > 0) {
    // With nothing else to say, "not enough votes yet" covers every number.
    text.push(
      known.length === 0 && !noProfessor ? "not enough votes yet" : `not enough votes yet for ${missing.join(" and ")}`,
    );
  }
  if (noProfessor) text.push("no professor listed, so no difficulty");
  return text.join(", ");
}

// The numbers a part's tile shows. calendar_part_scores() counts only ratings of the part
// itself, so a course that has just been split into parts would lose the numbers it had
// from earlier student ratings and manual votes. So while a part has no load of its own,
// its tile shows the load and score of the whole course, and its teaching value is the
// part's own lecturer's when there is one, otherwise the course's. Full beats early: the tile
// switches to the part's own numbers once its load is full (5 votes or more), or once it is
// early while the course has no full load to borrow (none, or an early one). An early load of
// the part does not replace a full load of the course. Then every number on the tile is its own.
// borrowsCourseNumbers() in lib/part-sheet.ts makes the same choice for the part's page.
// The tile has no professor to wait for when its teaching value can come from nowhere: from
// the part's lecturers only once it has its own load, otherwise from neither the part's
// lecturers nor the course's professors.
export function partNumbers(course: CourseNumbers | undefined, part: CourseNumbers | undefined): PartNumbers {
  const courseFull = course !== undefined && course.load !== null && !course.loadEarly;
  if (part && part.load !== null && (!part.loadEarly || !courseFull)) return { ...part, borrowed: false };
  // The flag of a number follows the number: the part's teach when it has one, else the course's.
  const ownTeach = part?.teach != null;
  return {
    score: course?.score ?? null,
    load: course?.load ?? null,
    teach: part?.teach ?? course?.teach ?? null,
    borrowed: !!course && (course.score !== null || course.load !== null),
    ...(course?.scoreEarly ? { scoreEarly: true } : {}),
    ...(course?.loadEarly ? { loadEarly: true } : {}),
    ...((ownTeach ? part?.teachEarly : course?.teachEarly) ? { teachEarly: true } : {}),
    ...(part?.noProfessor && course?.noProfessor ? { noProfessor: true } : {}),
  };
}

// The colours of the numbers of a course. They stay inside the site's own colours: the
// light blue of the accent for what is good for the student, white in the middle, and the
// warm counterpart of that blue for what is not (cool to warm).
//   - A subject's load: blue for a light subject, warm for a heavy one.
//   - A professor's score: blue for a high score, warm for a low one.
//   - The overall difficulty of a course: blue for an easy course, warm for a hard one.
// The first two change evenly between 4 and 9, the range real courses are in, and are the
// full blue or the full warm tone outside it. A load of 4 and a professor's 9 are the same
// blue. The overall difficulty mixes the load with the teaching and interest, which pulls
// courses closer together, so its colours run between 3 and 8.
const LIGHT_LOAD = 4;
const HEAVY_LOAD = 9;
const EASY_COURSE = 3;
const HARD_COURSE = 8;
type Rgb = readonly [number, number, number];
/** The accent of the site (--accent in globals.css). */
const COOL: Rgb = [127, 208, 247];
const NEUTRAL: Rgb = [255, 255, 255];
/** The same tone as the accent on the other side of the colour wheel. */
const WARM: Rgb = [247, 164, 126];
/** The three colours as CSS, for the scale in the legend. */
export const LOAD_SCALE = [COOL, NEUTRAL, WARM].map((c) => `rgb(${c.join(" ")})`);

export function loadColour(load: number): string {
  return tone((load - LIGHT_LOAD) / (HEAVY_LOAD - LIGHT_LOAD));
}

/** The colour of a course's overall difficulty (the score of calendar_scores()). */
export function difficultyColour(score: number): string {
  return tone((score - EASY_COURSE) / (HARD_COURSE - EASY_COURSE));
}

/** The colour of a professor's score: the scale of the load, the other way round. */
export function teachColour(teach: number): string {
  return tone((HEAVY_LOAD - teach) / (HEAVY_LOAD - LIGHT_LOAD));
}

// From the blue (0) through white (0.5) to the warm tone (1).
function tone(position: number): string {
  const share = Math.min(Math.max(position, 0), 1);
  const [from, to, part] = share < 0.5 ? [COOL, NEUTRAL, share * 2] : [NEUTRAL, WARM, share * 2 - 1];
  const mixed = from.map((value, i) => Math.round(value + (to[i] - value) * part));
  return `rgb(${mixed.join(" ")})`;
}

// What the visitor picked. The year only counts once a programme is picked.
export type Choice = { programme: ProgrammeId | null; year: number | null };

// Reads a choice from the address (/?programme=CSE&year=2) or from a profile. Anything the
// calendar does not offer is dropped.
export function parseChoice(input: { programme?: unknown; year?: unknown }): Choice {
  const programme = PROGRAMMES.find((p) => p.id === input.programme)?.id ?? null;
  const year = YEARS.find((y) => String(y) === String(input.year)) ?? null;
  return { programme, year: programme ? year : null };
}

// A place in a grid. Rows and columns count from 0; a block covers `span` columns and
// `height` rows. The outer grid counts columns in quarters; the tiles inside a block count
// them in sub-columns (see CalendarBlock.columnsPerQuarter).
export type Placed<T> = { item: T; row: number; column: number; span: number; height: number };

// Courses of one module are drawn together, as on the Aerospace curriculum sheet: AE1110-I
// and AE1110-II belong to AE1110. The parts of one course are kept together the same way.
// A course on its own, without parts, is a block of one tile.
export type CalendarBlock = {
  // The module code for a block of several courses, otherwise the course's own code.
  code: string;
  // True when the block has more than one tile.
  isModule: boolean;
  firstQuarter: number;
  lastQuarter: number;
  // How many sub-columns one quarter has inside this block: the least common multiple, over
  // every course and quarter in the block, of the number of parts the course has in that
  // quarter (a course without parts counts 1). Parts of one course in the same quarter are
  // drawn side by side in it, so AE1110-I with three parts in quarter 1 gives 3.
  columnsPerQuarter: number;
  // The tiles inside, placed in a grid that starts at this block's first quarter. Their
  // `column` and `span` count sub-columns, `columnsPerQuarter` of them to a quarter.
  tiles: Placed<CalendarTile>[];
};

export type CalendarLayout = {
  rows: number;
  blocks: Placed<CalendarBlock>[];
  // The largest columnsPerQuarter of the blocks, 1 when there are none.
  columnsPerQuarter: number;
  // The electives of the year, by name. They have no block of their own.
  electives: CalendarCourse[];
};

type Span = { first: number; last: number };

function gcd(a: number, b: number): number {
  return b === 0 ? a : gcd(b, a % b);
}
function lcm(a: number, b: number): number {
  return (a / gcd(a, b)) * b;
}

// The quarters of a course as one unbroken stretch. A course listed for quarters 1 and 3
// is drawn from 1 to 3: the grid has no way to show a gap inside one rectangle.
function stretch(quarters: number[]): Span {
  return { first: Math.min(...quarters), last: Math.max(...quarters) };
}

// "AE1110-II" belongs to module "AE1110". Only a Roman numeral after the last hyphen counts.
export function moduleCode(courseCode: string): string {
  return courseCode.replace(/-[IVX]+$/, "");
}

// Puts each item in the first row where its columns are still free, in the order given.
// Then lets every item grow downwards into rows nothing else uses, so a course without
// neighbours fills its quarter instead of leaving a hole.
function pack<T>(items: { item: T; span: Span }[], firstColumn: number): { rows: number; placed: Placed<T>[] } {
  const taken: boolean[][] = [];
  const isFree = (row: number, from: number, to: number) => {
    for (let column = from; column <= to; column++) if (taken[row]?.[column]) return false;
    return true;
  };
  const take = (row: number, from: number, to: number) => {
    taken[row] ??= [];
    for (let column = from; column <= to; column++) taken[row][column] = true;
  };

  const placed = items.map(({ item, span }) => {
    const from = span.first - firstColumn;
    const to = span.last - firstColumn;
    let row = 0;
    while (!isFree(row, from, to)) row++;
    take(row, from, to);
    return { item, row, column: from, span: to - from + 1, height: 1 };
  });
  for (const block of placed) {
    const to = block.column + block.span - 1;
    while (block.row + block.height < taken.length && isFree(block.row + block.height, block.column, to)) {
      take(block.row + block.height, block.column, to);
      block.height++;
    }
  }
  return { rows: taken.length, placed };
}

function byQuarterThenCode<T extends { code: string }>(a: T & Span, b: T & Span): number {
  // Earlier quarters first; among those the longer course first, so it gets the top row.
  return a.first - b.first || b.last - a.last || a.code.localeCompare(b.code);
}

// Lays out the courses of one programme and year. Electives are returned apart, by name.
// Other courses without quarters are left out: there is nowhere to draw them. A course with
// parts is drawn as one tile per part, each in the quarter of its exam.
export function layoutCalendar(courses: CalendarCourse[]): CalendarLayout {
  const electives = courses
    .filter((course) => course.elective)
    .sort((a, b) => a.name.localeCompare(b.name) || a.code.localeCompare(b.code));
  const groups = new Map<string, CalendarTile[]>();
  for (const course of courses) {
    if (course.elective || course.quarters.length === 0) continue;
    const code = moduleCode(course.code);
    // A single part is drawn as the whole course: the course data needs at least two parts,
    // but the database does not, and one part over the course's quarters says nothing more.
    const tiles: CalendarTile[] =
      course.parts && course.parts.length > 1
        ? course.parts.map((part) => ({ course, part }))
        : [{ course, part: null }];
    groups.set(code, [...(groups.get(code) ?? []), ...tiles]);
  }

  const blocks = [...groups.entries()]
    .map(([moduleName, tiles]) => {
      // The module code only for a block of several courses (AE1110-I and AE1110-II).
      // A block of one course keeps its own code, also when its parts make it several tiles.
      const courseCount = new Set(tiles.map((tile) => tile.course.code)).size;
      const code = courseCount > 1 ? moduleName : tiles[0].course.code;
      // `order` keeps the parts of a course in their own order when everything else is equal.
      const spans = tiles.map((tile, order) => ({
        tile,
        order,
        code: tile.course.code,
        ...(tile.part ? { first: tile.part.quarter, last: tile.part.quarter } : stretch(tile.course.quarters)),
      }));
      const first = Math.min(...spans.map((s) => s.first));
      const last = Math.max(...spans.map((s) => s.last));
      // The parts of a course that share a quarter, in the course's own order.
      const siblings = (tile: CalendarTile) =>
        tile.part ? tile.course.parts!.filter((p) => p.quarter === tile.part!.quarter) : [];
      const columnsPerQuarter = tiles.reduce((l, tile) => lcm(l, Math.max(1, siblings(tile).length)), 1);
      const inside = pack(
        spans
          .sort((a, b) => byQuarterThenCode(a, b) || a.order - b.order)
          .map((s) => {
            // Only now do the spans turn into sub-columns, so the order above stays in quarters.
            const near = siblings(s.tile);
            if (!s.tile.part || near.length === 0) {
              return {
                item: s.tile,
                span: { first: (s.first - first) * columnsPerQuarter, last: (s.last - first + 1) * columnsPerQuarter - 1 },
              };
            }
            const width = columnsPerQuarter / near.length;
            const start = (s.first - first) * columnsPerQuarter + near.indexOf(s.tile.part) * width;
            return { item: s.tile, span: { first: start, last: start + width - 1 } };
          }),
        0,
      );
      const block: CalendarBlock = {
        code,
        isModule: tiles.length > 1,
        firstQuarter: first,
        lastQuarter: last,
        columnsPerQuarter,
        tiles: inside.placed,
      };
      return { block, code, first, last };
    })
    .sort(byQuarterThenCode);

  // Quarter 1 is column 0.
  const { rows, placed } = pack(
    blocks.map((b) => ({ item: b.block, span: { first: b.first, last: b.last } })),
    1,
  );
  const columnsPerQuarter = Math.max(1, ...placed.map((b) => b.item.columnsPerQuarter));
  return { rows, blocks: placed, columnsPerQuarter, electives };
}

// The part tiles of one course in a block, as one stretch for the line under them. `row` is the row
// the tiles end in. Only when every part tile of the course has the same row and height and no other
// tile of the block lies in those rows between the first and the last; sorted by column.
export type PartLine = { code: string; name: string; parts: number; row: number; column: number; span: number };

export function partLines(block: CalendarBlock): PartLine[] {
  const byCourse = new Map<string, Placed<CalendarTile>[]>();
  for (const tile of block.tiles) {
    if (!tile.item.part) continue;
    byCourse.set(tile.item.course.code, [...(byCourse.get(tile.item.course.code) ?? []), tile]);
  }
  const lines: PartLine[] = [];
  for (const [code, parts] of byCourse) {
    const { row, height } = parts[0];
    // Parts in different rows would need a line that bends, so such a course gets none.
    if (parts.some((p) => p.row !== row || p.height !== height)) continue;
    const column = Math.min(...parts.map((p) => p.column));
    const end = Math.max(...parts.map((p) => p.column + p.span));
    // A tile of another course inside the stretch would sit on top of the line's reach.
    const crossed = block.tiles.some(
      (t) =>
        t.item.course.code !== code &&
        t.row < row + height &&
        row < t.row + t.height &&
        t.column < end &&
        column < t.column + t.span,
    );
    if (crossed) continue;
    lines.push({ code, name: parts[0].item.course.name, parts: parts.length, row: row + height - 1, column, span: end - column });
  }
  return lines.sort((a, b) => a.column - b.column || a.row - b.row);
}

// The rows of a block's inner grid with a line row after each row that has a line.
// template: per tile row "minmax(min-content, 1fr)", followed by " auto" when a line follows it.
// tiles[i]: "start / end" for block.tiles[i]; lines[i]: the grid row of lines[i].
export type BlockRows = { template: string; tiles: string[]; lines: string[] };

export function blockRows(block: CalendarBlock, lines: readonly PartLine[]): BlockRows {
  const total = Math.max(0, ...block.tiles.map((t) => t.row + t.height));
  const after = new Set(lines.map((l) => l.row));
  // The grid line a tile row starts at: one more for every line row above it.
  const lineOf = (row: number) => row + 1 + [...after].filter((a) => a < row).length;
  const template = Array.from({ length: total }, (_, r) => "minmax(min-content, 1fr)" + (after.has(r) ? " auto" : "")).join(" ");
  const tiles = block.tiles.map((t) => {
    const bottom = t.row + t.height - 1;
    let end = lineOf(bottom) + 1;
    // A tile beside the line stretches down through the line's row, so no gap opens next to it.
    const under = lines.some((l) => l.row === bottom && l.column < t.column + t.span && t.column < l.column + l.span);
    if (after.has(bottom) && !under) end += 1;
    return `${lineOf(t.row)} / ${end}`;
  });
  return { template, tiles, lines: lines.map((l) => String(lineOf(l.row) + 1)) };
}

// A narrow part tile (a quarter split in 3 on a phone) cannot always hold a long word, and the
// browser does not hyphenate a word with a capital, so it would break anywhere ("Aerodyna|mics").
// This puts one soft hyphen into every word of 10 letters or more, for the name the eye sees
// only (never an aria-label): after a known prefix ("Aero-dynamics"), or else before the
// consonant between two vowels nearest the middle ("Mathe-matics"), with at least 4 letters on
// each side. A word with no such place stays whole; shorter words ("mechanics") always do.
export const SOFT_HYPHEN = "\u00ad";
const PREFIXES = ["aero", "astro", "electro", "hydro", "micro", "thermo"];
const VOWEL = /^[aeiouy]$/i;
const CONSONANT = /^[b-df-hj-np-tv-xz]$/i;

function hyphenAt(word: string): number | null {
  const lower = word.toLowerCase();
  const prefix = PREFIXES.find((p) => lower.startsWith(p) && word.length - p.length >= 4);
  if (prefix) return prefix.length;
  let best: number | null = null;
  for (let at = 4; at <= word.length - 4; at++) {
    if (!VOWEL.test(word[at - 1]) || !CONSONANT.test(word[at]) || !VOWEL.test(word[at + 1])) continue;
    if (best === null || Math.abs(at - word.length / 2) < Math.abs(best - word.length / 2)) best = at;
  }
  return best;
}

export function softHyphens(text: string): string {
  return text.replace(/\p{L}{10,}/gu, (word) => {
    const at = hyphenAt(word);
    return at === null ? word : word.slice(0, at) + SOFT_HYPHEN + word.slice(at);
  });
}

// A course page's address with where on the calendar it was opened from (`from`, made by calendarFrom in
// lib/calendar-return.ts), so its "← Calendar" link leads back there. Without one the address is unchanged.
export function withCalendarFrom(path: string, from?: string | null): string {
  return from ? `${path}${path.includes("?") ? "&" : "?"}from=${encodeURIComponent(from)}` : path;
}

// Where a click on a course leads. The course sheet needs an account, so a signed-out
// visitor goes to the login page first and lands on the course afterwards.
export function courseHref(code: string, signedIn: boolean, from?: string | null): string {
  const path = withCalendarFrom(`/courses/${encodeURIComponent(code)}`, from);
  return signedIn ? path : `/login?next=${encodeURIComponent(path)}`;
}

// Where a tile leads: a part of a course whose parts are separate subjects opens its own page;
// any other tile opens the course. Signed out, through the login page, as courseHref.
export function tileHref(
  course: CalendarCourse,
  part: CalendarPart | null,
  signedIn: boolean,
  from?: string | null,
): string {
  const path = withCalendarFrom(
    part && partsHaveOwnPages(course.code, course.parts ?? [])
      ? partPagePath(course.code, part.name)
      : `/courses/${encodeURIComponent(course.code)}`,
    from,
  );
  return signedIn ? path : `/login?next=${encodeURIComponent(path)}`;
}
