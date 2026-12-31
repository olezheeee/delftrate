// Which courses and parts of a course have a practice page, and what is on it. The page is a static file in
// public/practice/, and only signed-in visitors reach it: proxy.ts sends others to log in.
export type Practice = { href: string; topics: number; questions: number; exams: number };

// The key of a practice page that covers the whole course, not one part.
const WHOLE = "";

// By course code, then part slug. `questions` is rounded down: it is shown as "over ...".
const PRACTICE: Record<string, Record<string, Practice>> = {
  WI1421LR: {
    "calculus-1b": { href: "/practice/WI1421LR/calculus-1b/index.html", topics: 14, questions: 2200, exams: 5 },
  },
  "AE1108-I": {
    [WHOLE]: { href: "/practice/AE1108-I/materials/index.html", topics: 12, questions: 700, exams: 3 },
  },
  "AE1110-II": {
    [WHOLE]: { href: "/practice/AE1110-II/introduction-2/index.html", topics: 22, questions: 1200, exams: 3 },
  },
  "AE1130-II": {
    [WHOLE]: { href: "/practice/AE1130-II/dynamics/index.html", topics: 18, questions: 1000, exams: 4 },
  },
};

// `part` is the slug of a part, or null for the course as a whole.
export function practiceFor(code: string, part: string | null): Practice | null {
  const key = part ?? WHOLE;
  // Own keys only, so "constructor" and the like find nothing.
  if (!Object.hasOwn(PRACTICE, code) || !Object.hasOwn(PRACTICE[code], key)) return null;
  return PRACTICE[code][key];
}

// "Scan the professor" runs once per account and per page. The mark each page leaves in the account data,
// by the name the page gives itself in /practice/scan?course=...
const SCAN_MARKS: Record<string, string> = {
  "calculus-1b": "scanned_calculus_1b",
  "ae1108-i": "scanned_ae1108_i",
  "ae1110-ii": "scanned_ae1110_ii",
  "ae1130-ii": "scanned_ae1130_ii",
};

export function scanMark(course: string): string | null {
  return Object.hasOwn(SCAN_MARKS, course) ? SCAN_MARKS[course] : null;
}
