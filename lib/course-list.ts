// What the course list shows: one entry per course with everything a card, the search, the
// filters and the sort need. Built from the rows of the database through
// buildCourseSheet, so the minimum of votes and the hidden professors are handled in one
// place. No React and no database here, so it is tested on its own.
import { PROGRAMMES, programmeName, YEARS, type ProgrammeId } from "./auth/programmes";
import { buildCourseSheet, type CourseSheet, type SheetProfessor } from "./course-sheet";
import { tidy, type ProfessorStatsRow, type SubjectStatsRow, type Verdict } from "./score";

export type CourseListEntry = {
  code: string;
  name: string;
  programme: string;
  programmeName: string;
  year: number;
  quarters: number[];
  sheet: CourseSheet;
  // The start professor of the sheet, or null for a course without professors.
  professor: SheetProfessor | null;
  // The overall difficulty of the course with that professor. Null when the professor or
  // the subject has too few votes.
  score: number | null;
  verdict: Verdict | null;
  // The votes on the subject, for sorting on the most rated.
  votes: number;
};

export type CourseRow = {
  id: string;
  code: string;
  name: string;
  programme_id: string;
  year: number;
  quarters: number[];
};

export type ProfessorLinkRow = {
  course_id: string;
  professors: { id: string; name: string; hidden: boolean } | null;
};

// The address of a course page. With a professor, the page opens on that professor.
export function courseHref(code: string, professorId?: string): string {
  const path = `/courses/${encodeURIComponent(code)}`;
  return professorId === undefined ? path : `${path}?professor=${encodeURIComponent(professorId)}`;
}

function groupBy<T>(rows: readonly T[], key: (row: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const row of rows) {
    const group = groups.get(key(row));
    if (group) group.push(row);
    else groups.set(key(row), [row]);
  }
  return groups;
}

// Ordered by code. The rows of all courses come in one go, so they are grouped by course
// first instead of searched again for every course.
export function buildCourseList(
  courses: readonly CourseRow[],
  links: readonly ProfessorLinkRow[],
  subjectRows: readonly SubjectStatsRow[],
  professorRows: readonly ProfessorStatsRow[],
): CourseListEntry[] {
  const linksByCourse = groupBy(links, (link) => link.course_id);
  const subjectByCourse = new Map(subjectRows.map((row) => [row.course_id, row]));
  const professorsByCourse = groupBy(professorRows, (row) => row.course_id);

  return [...courses]
    .sort((a, b) => a.code.localeCompare(b.code))
    .map((course): CourseListEntry => {
      const professors = (linksByCourse.get(course.id) ?? []).flatMap((link) =>
        link.professors ? [link.professors] : [],
      );
      const sheet = buildCourseSheet(
        professors,
        subjectByCourse.get(course.id) ?? null,
        professorsByCourse.get(course.id) ?? [],
      );
      const professor = sheet.professors.find((p) => p.id === sheet.startProfessorId) ?? null;
      return {
        code: course.code,
        name: course.name,
        programme: course.programme_id,
        programmeName: programmeName(course.programme_id),
        year: course.year,
        quarters: course.quarters,
        sheet,
        professor,
        score: professor?.combined?.score ?? null,
        verdict: professor?.combined?.verdict ?? null,
        votes: sheet.subject.votes,
      };
    });
}

export type CourseSort = "hardest" | "easiest" | "most" | "az";

// Lower case without accents, so "muller" finds "Müller".
function fold(text: string): string {
  return text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

// Every word of the query must be found in the code, the name, the programme or the name of
// a professor the students can see.
export function matchesQuery(entry: CourseListEntry, query: string): boolean {
  const words = fold(query).split(/\s+/).filter(Boolean);
  if (words.length === 0) return true;
  const haystack = [
    entry.code,
    entry.name,
    entry.programme,
    entry.programmeName,
    ...entry.sheet.professors.map((professor) => professor.name),
  ].map(fold);
  return words.every((word) => haystack.some((text) => text.includes(word)));
}

// The professor a search found when it is not the one the card shows: "jansen" finds a course
// through any of its visible professors, but the card names only the start professor, so it
// names this one as well. Null when the search names no professor or names the start
// professor. With several, the one whose name holds the most words of the query, then the
// first in the sheet.
export function matchedProfessor(entry: CourseListEntry, query: string): SheetProfessor | null {
  const words = fold(query).split(/\s+/).filter(Boolean);
  if (words.length === 0) return null;
  const hits = (professor: SheetProfessor) => {
    const name = fold(professor.name);
    return words.filter((word) => name.includes(word)).length;
  };
  if (entry.professor && hits(entry.professor) > 0) return null;
  let best: SheetProfessor | null = null;
  let bestHits = 0;
  for (const professor of entry.sheet.professors) {
    const count = hits(professor);
    if (count > bestHits) {
      best = professor;
      bestHits = count;
    }
  }
  return best;
}

// The bands of the two score filters, by the whole part of the number the card shows.
export const SCORE_BANDS = [
  { id: "0-2", label: "0–2", from: 0, to: 2 },
  { id: "3-4", label: "3–4", from: 3, to: 4 },
  { id: "5-6", label: "5–6", from: 5, to: 6 },
  { id: "7-8", label: "7–8", from: 7, to: 8 },
  { id: "9-10", label: "9–10", from: 9, to: 10 },
] as const;
export type ScoreBand = (typeof SCORE_BANDS)[number]["id"];

export type CourseFilters = {
  programme: ProgrammeId | null;
  year: number | null;
  difficulty: ScoreBand | null;
  teaching: ScoreBand | null;
};

export const NO_FILTERS: CourseFilters = { programme: null, year: null, difficulty: null, teaching: null };

// The band of a score as the card shows it: the one decimal on the card, cut to its whole part,
// so a card that says 8.6 is in "7–8" and 2.5 in "0–2", the bands their own numbers fall in.
// Rounding to a whole number would move them up a band the card does not name.
export function bandOf(value: number): ScoreBand {
  const whole = Math.floor(Number(value.toFixed(1)));
  const band = SCORE_BANDS.find((candidate) => whole >= candidate.from && whole <= candidate.to);
  // Scores run from 0 to 10; anything outside lands in the nearest end.
  return band?.id ?? (whole < 0 ? SCORE_BANDS[0].id : SCORE_BANDS[SCORE_BANDS.length - 1].id);
}

// Reads the filters from an address. Anything the page does not offer is dropped, so a
// hand-edited address cannot filter on a value nobody can pick.
export function parseFilters(params: { get(name: string): string | null }): CourseFilters {
  const programme = PROGRAMMES.find((candidate) => candidate.id === params.get("programme"))?.id ?? null;
  const yearText = params.get("year");
  const year = YEARS.find((candidate) => String(candidate) === yearText) ?? null;
  const band = (name: string): ScoreBand | null =>
    SCORE_BANDS.find((candidate) => candidate.id === params.get(name))?.id ?? null;
  return { programme, year, difficulty: band("difficulty"), teaching: band("teaching") };
}

// The address without the leading "?", in a fixed order so the same filters give the same link.
export function filtersSearch(filters: CourseFilters): string {
  const parts: string[] = [];
  if (filters.programme) parts.push(`programme=${filters.programme}`);
  if (filters.year !== null) parts.push(`year=${filters.year}`);
  if (filters.difficulty) parts.push(`difficulty=${filters.difficulty}`);
  if (filters.teaching) parts.push(`teaching=${filters.teaching}`);
  return parts.join("&");
}

export function hasFilters(filters: CourseFilters): boolean {
  return filtersSearch(filters) !== "";
}

// A chosen score band leaves out the courses that have no such score yet.
export function applyFilters(entries: readonly CourseListEntry[], filters: CourseFilters): CourseListEntry[] {
  const inBand = (value: number | null | undefined, band: ScoreBand | null) =>
    band === null || (value !== null && value !== undefined && bandOf(value) === band);
  return entries.filter(
    (entry) =>
      (filters.programme === null || entry.programme === filters.programme) &&
      (filters.year === null || entry.year === filters.year) &&
      inBand(entry.score, filters.difficulty) &&
      inBand(entry.professor?.teach, filters.teaching),
  );
}

// Returns a new array. Every order ends on the code, so it never depends on the input order.
export function sortCourses(entries: readonly CourseListEntry[], sort: CourseSort): CourseListEntry[] {
  const byCode = (a: CourseListEntry, b: CourseListEntry) => a.code.localeCompare(b.code);
  // Courses without a score go after the scored ones, whichever way the scores run.
  const byScore = (direction: 1 | -1) => (a: CourseListEntry, b: CourseListEntry) => {
    if (a.score === null || b.score === null) {
      if (a.score === b.score) return byCode(a, b);
      return a.score === null ? 1 : -1;
    }
    // Compared tidied, so two scores that both show as 7.8 tie and fall back to the code.
    return direction * (tidy(a.score) - tidy(b.score)) || byCode(a, b);
  };
  const compare = {
    hardest: byScore(-1),
    easiest: byScore(1),
    most: (a: CourseListEntry, b: CourseListEntry) => b.votes - a.votes || byCode(a, b),
    az: (a: CourseListEntry, b: CourseListEntry) => a.name.localeCompare(b.name) || byCode(a, b),
  }[sort];
  return [...entries].sort(compare);
}
