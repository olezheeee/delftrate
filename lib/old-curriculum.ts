// The old curriculum of a programme, drawn on the home calendar next to the new one: which
// courses it had, where each sat, and which of them can still be rated (through the course
// that replaced it). No React and no database here, so it is tested on its own
// (old-curriculum.test.ts). Safe to import in the browser.
import { studentCohort } from "./academic-year";
import { layoutCalendar, partScoreKey, type CalendarCourse, type CalendarLayout } from "./calendar";
import type { RateState, RateStates } from "./rating-states";

export type Curriculum = "old" | "new";

// A course of a data/courses file, as far as the old curriculum needs it. The types read
// from the JSON fit this.
export type FileCourse = {
  code: string;
  name: string;
  year: number;
  quarters: readonly number[];
  firstCohort?: number;
  elective?: boolean;
  previously?: { code: string; year: number; quarters: readonly number[]; name?: string; elective?: boolean };
};

// An old course that has no place in the course list, or that moved into another course (`now`).
export type FileOldCourse = {
  code: string;
  name: string;
  year: number;
  quarters: readonly number[];
  elective?: boolean;
  now?: string;
};

// What the server hands the calendar. `now` is the code of the course that replaced it,
// null for a course that is no longer taught.
export type OldCourseEntry = {
  code: string;
  name: string;
  year: number;
  quarters: number[];
  elective: boolean;
  now: string | null;
};

// `firstCohort`: students who started in this year or later follow the new curriculum.
export type OldCurriculum = { firstCohort: number; courses: OldCourseEntry[] };

// By programme id. A programme without an old curriculum is missing.
export type OldCurricula = Partial<Record<string, OldCurriculum>>;

// Reads the old curriculum from one course file. Null when the file has none (then the
// calendar shows no switch).
export function oldCurriculumOf(file: {
  courses: readonly FileCourse[];
  oldCourses?: readonly FileOldCourse[];
}): OldCurriculum | null {
  const oldCourses = file.oldCourses ?? [];
  const changed = file.courses.filter((course) => course.previously);
  if (changed.length === 0 && oldCourses.length === 0) return null;

  const cohorts = (changed.length > 0 ? changed : file.courses)
    .map((course) => course.firstCohort)
    .filter((cohort): cohort is number => cohort !== undefined);
  if (cohorts.length === 0) return null;

  const entries: OldCourseEntry[] = [];
  for (const course of file.courses) {
    const old = course.previously;
    if (old) {
      entries.push({
        code: old.code,
        name: old.name ?? course.name,
        year: old.year,
        quarters: [...old.quarters],
        elective: old.elective === true,
        now: course.code,
      });
    } else if (course.firstCohort === undefined) {
      // Unchanged: the same course in both curricula.
      entries.push({
        code: course.code,
        name: course.name,
        year: course.year,
        quarters: [...course.quarters],
        elective: course.elective === true,
        now: course.code,
      });
    }
  }
  for (const course of oldCourses) {
    entries.push({
      code: course.code,
      name: course.name,
      year: course.year,
      quarters: [...course.quarters],
      elective: course.elective === true,
      now: course.now ?? null,
    });
  }

  const seen = new Set<string>();
  const courses = entries.filter((entry) => {
    if (seen.has(entry.code)) return false;
    seen.add(entry.code);
    return true;
  });
  return { firstCohort: Math.min(...cohorts), courses };
}

// Reads ?curriculum= from the address. Anything else is dropped.
export function parseCurriculum(value: unknown): Curriculum | null {
  return value === "old" || value === "new" ? value : null;
}

// A student of this year started in an earlier cohort than the first of the new curriculum
// follows the old one.
export function defaultCurriculum(year: number, firstCohort: number): Curriculum {
  return studentCohort(year) < firstCohort ? "old" : "new";
}

// Which curriculum the calendar shows. Null: no switch, because the programme has no old
// curriculum or no year is picked yet.
export function shownCurriculum(
  old: OldCurriculum | null | undefined,
  year: number | null,
  requested: Curriculum | null,
): Curriculum | null {
  if (!old || year === null) return null;
  return requested ?? defaultCurriculum(year, old.firstCohort);
}

export type OldTile = {
  code: string;
  name: string;
  year: number;
  quarters: number[];
  elective: boolean;
  // The course the ratings come from, from the database list. Null: no longer taught.
  target: CalendarCourse | null;
  // The name of the target when it differs from the old name, else null.
  nowName: string | null;
};

export type OldYearView = {
  layout: CalendarLayout;
  // By old code.
  tiles: ReadonlyMap<string, OldTile>;
  // The tiles of the grid plus the electives.
  courseCount: number;
  removedCount: number;
};

// The old calendar of one programme and year. A course that moved into another course is
// left out when that course is not in `courses` (the database may lag behind the files).
export function oldYearView(
  old: OldCurriculum,
  courses: readonly CalendarCourse[],
  programme: string,
  year: number,
): OldYearView {
  const tiles = new Map<string, OldTile>();
  for (const entry of old.courses) {
    if (entry.year !== year) continue;
    let target: CalendarCourse | null = null;
    if (entry.now !== null) {
      target = courses.find((c) => c.programme === programme && c.code === entry.now) ?? null;
      if (!target) continue;
    }
    tiles.set(entry.code, {
      code: entry.code,
      name: entry.name,
      year: entry.year,
      quarters: entry.quarters,
      elective: entry.elective,
      target,
      nowName: target && target.name !== entry.name ? target.name : null,
    });
  }
  const layout = layoutCalendar(
    [...tiles.values()].map((tile) => ({
      code: tile.code,
      name: tile.name,
      programme,
      year,
      quarters: tile.quarters,
      elective: tile.elective,
    })),
  );
  const inGrid = layout.blocks.reduce((sum, block) => sum + block.item.tiles.length, 0);
  return {
    layout,
    tiles,
    courseCount: inGrid + layout.electives.length,
    removedCount: [...tiles.values()].filter((tile) => tile.target === null).length,
  };
}

// The rate state of an old tile: that of the course it is rated through. A course with
// parts has no state of its own, so it takes its parts' (open before done).
export function oldRateState(states: RateStates | null, target: CalendarCourse): RateState | undefined {
  if (!states) return undefined;
  const own = states[target.code];
  if (own) return own;
  const found = (target.parts ?? []).map((part) => states[partScoreKey(target.code, part.name)]);
  if (found.includes("open")) return "open";
  if (found.includes("done")) return "done";
  return undefined;
}

// True when a tile of the grid has a state (the legend of the glow shows then). Electives
// are rated from their pop-up and do not count.
export function anyOldRateState(view: OldYearView, states: RateStates | null): boolean {
  return [...view.tiles.values()].some(
    (tile) => !tile.elective && tile.target !== null && oldRateState(states, tile.target) !== undefined,
  );
}

function quarterText(quarters: readonly number[]): string {
  if (quarters.length === 0) return "";
  const first = Math.min(...quarters);
  const last = Math.max(...quarters);
  return first === last ? `quarter ${first}` : `quarters ${first} to ${last}`;
}

// The spoken text of an old tile: "CSE1505 Information and Data Management, quarter 3, now
// CSE12C Data Management".
export function oldTileText(tile: OldTile): string {
  const parts = [`${tile.code} ${tile.name}`];
  const quarter = quarterText(tile.quarters);
  if (quarter) parts.push(quarter);
  if (!tile.target) {
    parts.push("no longer taught", "cannot be rated");
  } else if (tile.target.code !== tile.code) {
    parts.push(`now ${tile.target.code}${tile.nowName ? ` ${tile.nowName}` : ""}`);
  } else if (tile.nowName) {
    // Only the name changed: repeating the same code would read as a different course.
    parts.push(`now called ${tile.nowName}`);
  }
  return parts.join(", ");
}
