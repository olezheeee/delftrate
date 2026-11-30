import { describe, expect, it } from 'vitest'
import {
  amsterdamDayOf,
  courseFinished,
  finishedFrom,
  finishedOn,
  formatDay,
  partFinishedFrom,
  partRateableReason,
  rateableReason,
  studentCohort,
  yearPosition,
} from './academic-year'

describe('finishedOn', () => {
  it('is the day after each exam week', () => {
    expect(finishedOn(1)).toBe('2026-11-07')
    expect(finishedOn(2)).toBe('2027-01-30')
    expect(finishedOn(3)).toBe('2027-04-17')
    expect(finishedOn(4)).toBe('2027-06-26')
  })
  it('throws on an unknown quarter', () => {
    expect(() => finishedOn(5)).toThrow()
  })
})

describe('amsterdamDayOf', () => {
  it('rolls over at Amsterdam midnight, not UTC', () => {
    expect(amsterdamDayOf(new Date('2026-11-06T23:30:00Z'))).toBe('2026-11-07')
    expect(amsterdamDayOf(new Date('2026-11-06T22:30:00Z'))).toBe('2026-11-06')
    expect(amsterdamDayOf(new Date('2026-08-31T22:30:00Z'))).toBe('2026-09-01')
  })
})

describe('courseFinished', () => {
  const base = { studentYear: 1, courseYear: 1, quarters: [1] }
  it('is false the day before and true on the day', () => {
    expect(courseFinished({ ...base, today: '2026-11-06' })).toBe(false)
    expect(courseFinished({ ...base, today: '2026-11-07' })).toBe(true)
  })
  it('treats earlier years as finished and later years as not', () => {
    expect(courseFinished({ ...base, courseYear: 1, studentYear: 2, today: '2026-09-01' })).toBe(true)
    expect(courseFinished({ ...base, courseYear: 2, studentYear: 1, today: '2027-07-01' })).toBe(false)
  })
  it('is false for a same-year course without quarters', () => {
    expect(courseFinished({ ...base, quarters: [], today: '2027-07-01' })).toBe(false)
  })
  it('uses the last quarter of a multi-quarter course', () => {
    const args = { ...base, quarters: [1, 2] }
    expect(courseFinished({ ...args, today: '2027-01-29' })).toBe(false)
    expect(courseFinished({ ...args, today: '2027-01-30' })).toBe(true)
  })
  it('is false for same-year courses outside the calendar', () => {
    expect(courseFinished({ ...base, today: '2026-08-30' })).toBe(false)
    expect(courseFinished({ ...base, today: '2027-08-30' })).toBe(false)
    expect(courseFinished({ ...base, today: '2027-08-29' })).toBe(true)
  })
})

describe('studentCohort', () => {
  it('is the start year of the first academic year of the student', () => {
    expect(studentCohort(1)).toBe(2026)
    expect(studentCohort(2)).toBe(2025)
    expect(studentCohort(3)).toBe(2024)
  })
})

describe('courseFinished with firstCohort', () => {
  const base = { courseYear: 1, quarters: [2], today: '2027-03-01' }
  it('refuses a student whose cohort did not take the course, even from an earlier year', () => {
    expect(courseFinished({ ...base, studentYear: 2, firstCohort: 2026 })).toBe(false)
    expect(courseFinished({ ...base, studentYear: 3, firstCohort: 2026 })).toBe(false)
  })
  it('follows the usual rule for a student in the cohort', () => {
    expect(courseFinished({ ...base, studentYear: 1, firstCohort: 2026, today: '2027-01-29' })).toBe(false)
    expect(courseFinished({ ...base, studentYear: 1, firstCohort: 2026 })).toBe(true)
  })
  it('puts no limit on a course without firstCohort', () => {
    expect(courseFinished({ ...base, studentYear: 2 })).toBe(true)
    expect(courseFinished({ ...base, studentYear: 2, firstCohort: null })).toBe(true)
  })
  it('gives no finish day to a student outside the cohort', () => {
    expect(finishedFrom({ courseYear: 1, studentYear: 1, quarters: [2], firstCohort: 2026 })).toBe('2027-01-30')
    expect(finishedFrom({ courseYear: 2, studentYear: 2, quarters: [2], firstCohort: 2026 })).toBeNull()
  })
})

describe('courseFinished with a predecessor', () => {
  // Algorithm Design: new in 2026 (year 2, Q1), was CSE2310 (year 2, Q2).
  const cse21b = { courseYear: 2, quarters: [1], firstCohort: 2026, previously: { year: 2, quarters: [2] } }
  it('lets a year-3 student rate it: they took the old course last year', () => {
    expect(courseFinished({ ...cse21b, studentYear: 3, today: '2026-09-01' })).toBe(true)
  })
  it('lets a year-2 student rate it when the old course ends (Q2), not the new one (Q1)', () => {
    expect(courseFinished({ ...cse21b, studentYear: 2, today: '2026-11-30' })).toBe(false)
    expect(courseFinished({ ...cse21b, studentYear: 2, today: '2027-01-29' })).toBe(false)
    expect(courseFinished({ ...cse21b, studentYear: 2, today: '2027-01-30' })).toBe(true)
    expect(finishedFrom({ ...cse21b, studentYear: 2 })).toBe('2027-01-30')
  })
  it('keeps a year-1 student on the new course: not in 2026-2027 at all', () => {
    expect(courseFinished({ ...cse21b, studentYear: 1, today: '2027-06-30' })).toBe(false)
    expect(rateableReason({ ...cse21b, studentYear: 1, today: '2027-06-30' })).toBe('finished')
  })
  it('refuses an older cohort without a predecessor, as a curriculum matter', () => {
    const args = { courseYear: 2, quarters: [1], firstCohort: 2026, studentYear: 2, today: '2027-03-01' }
    expect(rateableReason(args)).toBe('curriculum')
    expect(rateableReason({ ...args, previously: null })).toBe('curriculum')
    expect(rateableReason({ ...args, courseYear: 1, studentYear: 1 })).toBeNull()
  })
  it('ignores the predecessor for a student in the new cohort', () => {
    const args = { ...cse21b, studentYear: 1, courseYear: 1, today: '2026-11-07' }
    expect(courseFinished(args)).toBe(true)
  })
})

describe('finishedFrom', () => {
  it('gives the last quarter finish date for the same year', () => {
    expect(finishedFrom({ courseYear: 1, studentYear: 1, quarters: [1, 2] })).toBe('2027-01-30')
    expect(finishedFrom({ courseYear: 2, studentYear: 2, quarters: [4] })).toBe('2027-06-26')
  })
  it('is null for later years, earlier years and no quarters', () => {
    expect(finishedFrom({ courseYear: 2, studentYear: 1, quarters: [1] })).toBeNull()
    expect(finishedFrom({ courseYear: 1, studentYear: 2, quarters: [1] })).toBeNull()
    expect(finishedFrom({ courseYear: 1, studentYear: 1, quarters: [] })).toBeNull()
  })
})

describe('yearPosition', () => {
  it('is at fraction 0 on each quarter start', () => {
    expect(yearPosition('2026-08-31')).toEqual({ quarter: 1, fraction: 0 })
    expect(yearPosition('2026-11-09')).toEqual({ quarter: 2, fraction: 0 })
    expect(yearPosition('2027-02-08')).toEqual({ quarter: 3, fraction: 0 })
    expect(yearPosition('2027-04-19')).toEqual({ quarter: 4, fraction: 0 })
  })
  it('is partway in the middle of a quarter', () => {
    // Q1 runs 70 days (31 Aug to 9 Nov); 35 days in is exactly half.
    expect(yearPosition('2026-10-05')).toEqual({ quarter: 1, fraction: 0.5 })
  })
  it('keeps Christmas inside Q2', () => {
    const p = yearPosition('2026-12-25')
    expect(p?.quarter).toBe(2)
    expect(p!.fraction).toBeGreaterThan(0)
    expect(p!.fraction).toBeLessThan(1)
  })
  it('counts spring break as the end of Q2', () => {
    const p = yearPosition('2027-02-03')
    expect(p?.quarter).toBe(2)
    expect(p!.fraction).toBeGreaterThan(0.9)
    expect(p!.fraction).toBeLessThan(1)
  })
  it('ends Q4 after its exam week, then is null in summer', () => {
    const last = yearPosition('2027-06-25')
    expect(last?.quarter).toBe(4)
    expect(last!.fraction).toBeLessThan(1)
    expect(yearPosition('2027-06-26')).toBeNull()
    expect(yearPosition('2027-07-14')).toBeNull()
  })
  it('is null outside the year', () => {
    expect(yearPosition('2026-08-30')).toBeNull()
    expect(yearPosition('2027-08-30')).toBeNull()
  })
})

describe('formatDay', () => {
  it('writes day and month name', () => {
    expect(formatDay('2026-11-07')).toBe('7 November')
    expect(formatDay('2027-01-30')).toBe('30 January')
  })
})

describe('partRateableReason and partFinishedFrom', () => {
  // A Calculus-like course: year 1, quarters 1 and 2, one part in each.
  const calculus = { courseYear: 1, quarters: [1, 2], studentYear: 1 }

  it('keeps a part closed for a year-1 student until its own quarter has finished', () => {
    expect(partRateableReason({ ...calculus, partQuarter: 1, today: '2026-11-06' })).toBe('finished')
    expect(partRateableReason({ ...calculus, partQuarter: 1, today: '2026-11-07' })).toBeNull()
    expect(partRateableReason({ ...calculus, partQuarter: 2, today: '2026-11-30' })).toBe('finished')
    expect(partRateableReason({ ...calculus, partQuarter: 2, today: '2027-01-30' })).toBeNull()
  })

  it('opens every part of an earlier-year course', () => {
    expect(partRateableReason({ ...calculus, studentYear: 2, partQuarter: 2, today: '2026-09-15' })).toBeNull()
  })

  it('never opens a part of a later-year course early', () => {
    expect(partRateableReason({ courseYear: 2, quarters: [1], studentYear: 1, partQuarter: 1, today: '2027-06-30' })).toBe(
      'finished',
    )
  })

  it('opens a Q3 part of a Q3 and Q4 course in April', () => {
    const ae = { courseYear: 1, quarters: [3, 4], studentYear: 1, partQuarter: 3 }
    expect(partRateableReason({ ...ae, today: '2027-04-16' })).toBe('finished')
    expect(partRateableReason({ ...ae, today: '2027-04-17' })).toBeNull()
  })

  it('makes an older cohort wait for the whole course, through the old one', () => {
    const older = { ...calculus, studentYear: 2, courseYear: 2, quarters: [1], firstCohort: 2026 }
    const previously = { year: 2, quarters: [2] }
    // The new course's Q1 is over, but this student took the old course in Q2.
    expect(partRateableReason({ ...older, previously, partQuarter: 1, today: '2026-11-30' })).toBe('finished')
    expect(partRateableReason({ ...older, previously, partQuarter: 1, today: '2027-01-30' })).toBeNull()
    expect(partFinishedFrom({ ...older, previously, partQuarter: 1 })).toBe('2027-01-30')
  })

  it('says curriculum for an older cohort without an old course', () => {
    const older = { courseYear: 2, quarters: [1], studentYear: 2, firstCohort: 2026, partQuarter: 1 }
    expect(partRateableReason({ ...older, today: '2026-11-30' })).toBe('curriculum')
  })

  it('gives the day after the exam week of the part, and null for a student of another year', () => {
    expect(partFinishedFrom({ ...calculus, partQuarter: 2 })).toBe('2027-01-30')
    expect(partFinishedFrom({ ...calculus, studentYear: 2, partQuarter: 2 })).toBeNull()
  })
})
