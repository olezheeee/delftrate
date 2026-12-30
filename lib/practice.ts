// Which parts of a course have a practice page, and what is on it. The page is a static file in
// public/practice/, and only signed-in visitors reach it: proxy.ts sends others to log in.
export type Practice = { href: string; topics: number; questions: number; exams: number };

// By course code, then part slug. `questions` is rounded down: it is shown as "over ...".
const PRACTICE: Record<string, Record<string, Practice>> = {
  WI1421LR: {
    "calculus-1b": { href: "/practice/WI1421LR/calculus-1b/index.html", topics: 14, questions: 2200, exams: 5 },
  },
};

export function practiceFor(code: string, part: string): Practice | null {
  // Own keys only, so "constructor" and the like find nothing.
  if (!Object.hasOwn(PRACTICE, code) || !Object.hasOwn(PRACTICE[code], part)) return null;
  return PRACTICE[code][part];
}
