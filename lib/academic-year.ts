// TU Delft academic calendar, bachelor programmes.
// Source: https://filelist.tudelft.nl/Studentenportal/Centraal/Mijn%20studie%20_%20ik/Onderwijs/Academische%20jaarindeling/Academische%20Jaarindeling%202026-2027.pdf
//
// All dates are plain "YYYY-MM-DD" calendar days in Europe/Amsterdam. Compare
// them as strings (they sort correctly) and never as UTC instants.
//
// A new academic year means adding the next calendar here AND in the database
// function that mirrors it (a later migration, `private.quarter_finished_on`).
// The cohort year below is also a constant in private.course_rateable_for and private.part_rateable_for;
// a new year updates it in all three places.

export type Quarter = 1 | 2 | 3 | 4

export type QuarterDates = {
  quarter: Quarter
  /** First teaching day (a Monday). */
  start: string
  /** Monday of the exam week. */
  examStart: string
  /** Friday of the exam week. */
  examEnd: string
}

export type AcademicYear = {
  /** First day of the academic year. */
  start: string
  /** First day of the next academic year. */
  nextStart: string
  quarters: readonly QuarterDates[]
}

export const ACADEMIC_YEAR_2026: AcademicYear = {
  start: '2026-08-31',
  nextStart: '2027-08-30',
  quarters: [
    { quarter: 1, start: '2026-08-31', examStart: '2026-11-02', examEnd: '2026-11-06' },
    // Christmas break 2026-12-21 to 2027-01-01 lies inside Q2.
    { quarter: 2, start: '2026-11-09', examStart: '2027-01-25', examEnd: '2027-01-29' },
    // Spring break 2027-02-01 to 2027-02-05 lies between Q2 and Q3.
    { quarter: 3, start: '2027-02-08', examStart: '2027-04-12', examEnd: '2027-04-16' },
    { quarter: 4, start: '2027-04-19', examStart: '2027-06-21', examEnd: '2027-06-25' },
  ],
}
// Resits: 2027-07-12 to 2027-07-16 (not used by any rule yet).

const YEAR = ACADEMIC_YEAR_2026

/** The calendar year the academic year above starts in; the cohort of its first-year students. */
export const COHORT_YEAR_2026 = 2026

/** The first academic year a student of `studentYear` (1-3) began in, during the 2026-2027 year. */
export function studentCohort(studentYear: number): number {
  return COHORT_YEAR_2026 - (studentYear - 1)
}

const MS_PER_DAY = 86_400_000

const amsterdamDay = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Europe/Amsterdam',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
})

/** The Europe/Amsterdam calendar day of an instant, as "YYYY-MM-DD". */
export function amsterdamDayOf(date: Date): string {
  return amsterdamDay.format(date)
}

function dayNumber(day: string): number {
  const [y, m, d] = day.split('-').map(Number)
  return Date.UTC(y, m - 1, d) / MS_PER_DAY
}

function addDays(day: string, n: number): string {
  return new Date((dayNumber(day) + n) * MS_PER_DAY).toISOString().slice(0, 10)
}

function quarterDates(quarter: number): QuarterDates {
  const q = YEAR.quarters.find((x) => x.quarter === quarter)
  if (!q) throw new RangeError(`Unknown quarter: ${quarter}`)
  return q
}

/** First day a course whose last quarter is `quarter` counts as finished: the day after its exam week. */
export function finishedOn(quarter: number): string {
  return addDays(quarterDates(quarter).examEnd, 1)
}

type CourseArgs = {
  courseYear: number
  quarters: readonly number[]
  studentYear: number
  /** First cohort that takes this course; null or absent means every cohort. */
  firstCohort?: number | null
  /** The old course this one replaced: when an older cohort took it. Used only for older cohorts. */
  previously?: { year: number; quarters: readonly number[] } | null
}

/**
 * The year and quarters that decide when this student has taken the course, or null when the
 * student's cohort never takes it (older than firstCohort, and no predecessor).
 */
function timingFor(args: CourseArgs): { year: number; quarters: readonly number[] } | null {
  const { courseYear, quarters, studentYear, firstCohort, previously } = args
  if (firstCohort != null && studentCohort(studentYear) < firstCohort) {
    return previously ? { year: previously.year, quarters: previously.quarters } : null
  }
  return { year: courseYear, quarters }
}

/** Why the course cannot be rated today, or null when it can: "curriculum" never will be, "finished" is not yet. */
export function rateableReason(args: CourseArgs & { today: string }): 'curriculum' | 'finished' | null {
  const timing = timingFor(args)
  if (timing === null) return 'curriculum'
  const { year, quarters } = timing
  const { studentYear, today } = args
  if (year < studentYear) return null
  if (year > studentYear) return 'finished'
  if (quarters.length === 0) return 'finished'
  // Outside this calendar we cannot tell. A new year's dates must be added to
  // ACADEMIC_YEAR_2026 (and the database function) before it starts.
  if (today < YEAR.start || today >= YEAR.nextStart) return 'finished'
  return today >= finishedOn(Math.max(...quarters)) ? null : 'finished'
}

/** True when the course may be rated: it is finished, or from an earlier year of the programme. */
export function courseFinished(args: CourseArgs & { today: string }): boolean {
  return rateableReason(args) === null
}

/** The day from which the course becomes rateable, or null when it never will this year or already is. */
export function finishedFrom(args: CourseArgs): string | null {
  const timing = timingFor(args)
  if (timing === null) return null
  if (timing.year !== args.studentYear) return null
  if (timing.quarters.length === 0) return null
  return finishedOn(Math.max(...timing.quarters))
}

/**
 * Why this part cannot be rated today, or null. A part is open when its whole course is, or, for a student
 * judged by the course's own timing, from the day after the exam week of its own quarter. Mirrors
 * private.part_rateable_for in the database.
 */
export function partRateableReason(
  args: CourseArgs & { partQuarter: number; today: string },
): 'curriculum' | 'finished' | null {
  const whole = rateableReason(args)
  if (whole !== 'finished') return whole
  // A student of an older cohort took the old course, so a part's quarter of the new course means nothing:
  // such a student waits for the whole course.
  if (args.firstCohort != null && studentCohort(args.studentYear) < args.firstCohort) return 'finished'
  return rateableReason({ ...args, quarters: [args.partQuarter], firstCohort: null, previously: null })
}

/**
 * The day the part becomes rateable: for an older cohort the day of the whole course (through the old course),
 * else the day after the exam week of the part's quarter, and null when the student is not of the course's year.
 */
export function partFinishedFrom(args: CourseArgs & { partQuarter: number }): string | null {
  if (args.firstCohort != null && studentCohort(args.studentYear) < args.firstCohort) return finishedFrom(args)
  if (args.courseYear !== args.studentYear) return null
  return finishedOn(args.partQuarter)
}

/**
 * Where `today` sits on a four-column calendar, one column per quarter.
 * A column runs from its quarter's start to the next quarter's start (so
 * spring break is the end of Q2); Q4 ends after its exam week. Null before the
 * year, in summer and from the next year's start.
 */
export function yearPosition(today: string): { quarter: Quarter; fraction: number } | null {
  if (today < YEAR.start || today >= YEAR.nextStart) return null
  const qs = YEAR.quarters
  for (let i = 0; i < qs.length; i++) {
    const start = qs[i].start
    const end = i + 1 < qs.length ? qs[i + 1].start : finishedOn(qs[i].quarter)
    if (today >= start && today < end) {
      const fraction = (dayNumber(today) - dayNumber(start)) / (dayNumber(end) - dayNumber(start))
      return { quarter: qs[i].quarter, fraction }
    }
  }
  return null
}

const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
]

/** "2026-11-07" becomes "7 November". */
export function formatDay(day: string): string {
  const [, m, d] = day.split('-').map(Number)
  return `${d} ${MONTHS[m - 1]}`
}
