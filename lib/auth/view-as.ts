// "View as": one account (the owner's) can look at the calendar and the course pages as a
// student of another programme and year. It is display only: the database is never told
// anything different, and nothing can be rated while it is on (see submitRating).
// The choice sits in a cookie, and a cookie can be written by anyone, so it counts only when
// mayViewAs() says this account is allowed. Server only: it reads cookies, so a component that
// calls it must sit inside <Suspense>.
import { cache } from "react";
import { cookies } from "next/headers";
import { getCurrentUser, getProfile } from "./session";
import { PROGRAMMES, YEARS, type ProgrammeId } from "./programmes";

export const VIEW_AS_COOKIE = "view_as";
// Eight hours, so a forgotten view ends on its own.
export const VIEW_AS_MAX_AGE = 8 * 60 * 60;

export type ViewAs = { programme: ProgrammeId; year: number };

// "<programmeId>:<year>", for example "CSE:2". Anything else is no view.
export function parseViewAs(value: string | undefined): ViewAs | null {
  if (!value) return null;
  const [programme, year, ...rest] = value.split(":");
  if (rest.length > 0 || year === undefined) return null;
  const found = PROGRAMMES.find((p) => p.id === programme);
  if (!found) return null;
  const number = /^\d+$/.test(year) ? Number(year) : NaN;
  if (!(YEARS as readonly number[]).includes(number)) return null;
  return { programme: found.id, year: number };
}

export function formatViewAs(view: ViewAs): string {
  return `${view.programme}:${view.year}`;
}

// The one account named in VIEW_AS_USER_ID, and only while it is an admin. An unset or empty
// variable switches the feature off for everyone.
export async function mayViewAs(): Promise<boolean> {
  // Trimmed: a value pasted into the hosting settings can carry a space or a line end.
  const allowed = process.env.VIEW_AS_USER_ID?.trim();
  if (!allowed) return false;
  const user = await getCurrentUser();
  if (!user || user.id !== allowed) return false;
  const profile = await getProfile();
  return profile?.is_admin === true;
}

// The view in force for this request, or null. A cookie counts only for the account that
// mayViewAs() allows, so one made by another account has no effect. The cookie is read first
// only to save work: without it nobody's session or profile needs to be read.
export const getViewAs = cache(async (): Promise<ViewAs | null> => {
  const view = parseViewAs((await cookies()).get(VIEW_AS_COOKIE)?.value);
  if (!view) return null;
  return (await mayViewAs()) ? view : null;
});
