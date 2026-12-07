// Pure helpers for the pages of a course's parts. No imports on purpose: lib/calendar.ts imports
// this file and lib/vote-details.ts imports lib/calendar.ts, so any import here could make a cycle.

// "Flight mechanics" -> "flight-mechanics". Lower case, accents removed, every run of other
// characters one "-", at most 30 characters (the longest slug a booklet folder may have).
export function partSlug(name: string): string {
  return name
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 30)
    .replace(/-+$/g, "");
}

// Courses whose parts are separate subjects although they sit in different quarters. Keyed by the
// course code as the database spells it. Like lib/course-notes.ts: one switch does not justify a column
// (and the calendar, which reads courses as anon, could not read a new column without a new grant).
export const PAGES_ACROSS_QUARTERS: ReadonlySet<string> = new Set(["WI1421LR"]);

// Whether a course's parts are separate subjects with a page each: at least 2 parts, and either all in
// the same quarter (AE1110-I) or the course is in PAGES_ACROSS_QUARTERS (Calculus I). Other parts in
// different quarters (Physics) are rated together on the course page.
export function partsHaveOwnPages(code: string, parts: readonly { quarter: number }[]): boolean {
  if (parts.length < 2) return false;
  return parts.every((part) => part.quarter === parts[0].quarter) || PAGES_ACROSS_QUARTERS.has(code);
}

// The part whose slug is `slug`. Null when none matches, and also when two parts share the slug,
// because the address then cannot tell them apart.
export function findPartBySlug<T extends { name: string }>(parts: readonly T[], slug: string): T | null {
  if (slug === "") return null;
  const found = parts.filter((part) => partSlug(part.name) === slug);
  return found.length === 1 ? found[0] : null;
}

// Whether the address partPagePath gives this part opens its page: not when its name has no letter or digit
// to make a slug of, nor when another part of the course has the same slug (findPartBySlug refuses both).
export function partPageResolves(parts: readonly { name: string }[], partName: string): boolean {
  return findPartBySlug(parts, partSlug(partName))?.name === partName;
}

export function partPagePath(code: string, partName: string): string {
  return `/courses/${encodeURIComponent(code)}/part/${partSlug(partName)}`;
}

// Where a booklet of a part leads back to: the part's own page, when the course's parts are
// separate subjects and the slug names one of them; otherwise undefined, and the booklet leads
// back to the course.
export function partBackLink(
  code: string,
  parts: readonly { name: string; quarter: number }[],
  slug: string,
): { href: string; label: string } | undefined {
  if (!partsHaveOwnPages(code, parts)) return undefined;
  const found = findPartBySlug(parts, slug);
  return found ? { href: partPagePath(code, found.name), label: `${code} · ${found.name}` } : undefined;
}

// The part a lecturer link (?professor=<id>) belongs to: the first part, in course order, that
// that lecturer teaches. Null for anything that is not a known id.
export function partForProfessor<T extends { lecturers: readonly { id: string }[] }>(
  parts: readonly T[],
  professorId: string | string[] | undefined,
): T | null {
  if (typeof professorId !== "string") return null;
  return parts.find((part) => part.lecturers.some((lecturer) => lecturer.id === professorId)) ?? null;
}
