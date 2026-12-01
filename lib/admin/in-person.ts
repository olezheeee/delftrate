// The students who voted in person: they have no account, an admin entered their ratings as
// manual votes, and the "students" total on the home page counts them next to the registered
// accounts (site_totals() in the database). This file holds the limits and the input check
// of the Server Action; the slider (a client component) uses it too, so it reads nothing.
// The read for the admin home is getInPersonVoters() in lib/admin/activity.ts.

/** The most the database accepts (the check on in_person_voters.count). */
export const MAX_IN_PERSON = 1000;

export type InPersonInput = {
  /** The stored number the page showed. The database refuses the write when it changed since. */
  expectedCount: number;
  count: number;
};

export type ParsedInPerson = { ok: true; data: InPersonInput } | { ok: false; error: string };

function isCount(x: unknown): x is number {
  return typeof x === "number" && Number.isInteger(x) && x >= 0 && x <= MAX_IN_PERSON;
}

export function parseInPersonInput(input: unknown): ParsedInPerson {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    return { ok: false, error: "The request is not valid." };
  }
  const { expectedCount, count } = input as Record<string, unknown>;
  if (!isCount(count)) {
    return { ok: false, error: `The number of students must be a whole number from 0 to ${MAX_IN_PERSON}.` };
  }
  if (!isCount(expectedCount)) {
    return { ok: false, error: "The current number is missing. Reload the page." };
  }
  return { ok: true, data: { expectedCount, count } };
}

/** What a typed number becomes: a whole number kept between 0 and the maximum; 0 when it is not a number. */
export function clampInPerson(n: number): number {
  if (!Number.isFinite(n)) return 0;
  return Math.min(MAX_IN_PERSON, Math.max(0, Math.round(n)));
}
