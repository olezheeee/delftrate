// Where the "← Calendar" link of a course page leads. The calendar's tiles carry the year and the
// curriculum the student was looking at as `?from=<year>` or `?from=<year>-<old|new>` (calendarFrom), and
// the course page reads it back with parseCalendarFrom, so a student who opened a year-1 course from the
// old year-2 calendar of CSE comes back to that calendar, not to Bachelor 1. The value is only ever read
// through the calendar's own parsers and turned into the calendar's own address, never followed as a URL.
// Without a valid `from` the link is the course's own programme and year, as it always was.
// No React and no database here (calendar-return.test.ts).
import { YEARS } from "./auth/programmes";
import { parseCurriculum, type Curriculum } from "./old-curriculum";

export type CalendarPlace = { year: number; curriculum: Curriculum | null };

// The `from` value for a tile of this calendar, or null when no year is chosen.
export function calendarFrom(year: number | null, curriculum: Curriculum | null): string | null {
  if (year === null || !YEARS.some((y) => y === year)) return null;
  return curriculum ? `${year}-${curriculum}` : String(year);
}

// Reads `from` from a course page's address. Anything the calendar does not offer is dropped.
export function parseCalendarFrom(value: unknown): CalendarPlace | null {
  if (typeof value !== "string") return null;
  const match = /^(\d)(?:-([a-z]+))?$/.exec(value);
  if (!match) return null;
  const year = YEARS.find((y) => String(y) === match[1]);
  if (year === undefined) return null;
  if (match[2] === undefined) return { year, curriculum: null };
  const curriculum = parseCurriculum(match[2]);
  return curriculum ? { year, curriculum } : null;
}

// The calendar address the "← Calendar" link of a course page leads to: the place it was opened from, or
// the course's own year when that is not known. The programme is always the course's own: a calendar tile
// only opens a course of the programme it shows.
export function calendarBackHref(programme: string, courseYear: number, place: CalendarPlace | null): string {
  const params = new URLSearchParams({ programme, year: String(place?.year ?? courseYear) });
  if (place?.curriculum) params.set("curriculum", place.curriculum);
  return `/?${params.toString()}`;
}
