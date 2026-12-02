// Numbers and course list for the admin home. Admin data is per request: no "use cache",
// and the server client (the signed-in admin's session) rather than the public client.
import { createClient } from "@/lib/supabase/server";

export type ActivityRow = {
  programme_id: string;
  programme_name: string;
  registrations: number;
  today: number;
  last_7_days: number;
  last_30_days: number;
  ratings: number;
};

export type ActivityTotals = Omit<ActivityRow, "programme_id" | "programme_name">;

export type AdminCourse = {
  id: string;
  code: string;
  name: string;
  programme_id: string;
  year: number;
};

export function sumActivity(rows: readonly ActivityRow[]): ActivityTotals {
  const total: ActivityTotals = { registrations: 0, today: 0, last_7_days: 0, last_30_days: 0, ratings: 0 };
  for (const row of rows) {
    total.registrations += row.registrations;
    total.today += row.today;
    total.last_7_days += row.last_7_days;
    total.last_30_days += row.last_30_days;
    total.ratings += row.ratings;
  }
  return total;
}

export type HiddenProfessor = { id: string; name: string; courses: string[] };

type HiddenProfessorRow = {
  id: string;
  name: string;
  course_professors: { courses: { code: string } | null }[];
};

export function toHiddenProfessors(rows: readonly HiddenProfessorRow[]): HiddenProfessor[] {
  return rows
    .map((r) => ({
      id: r.id,
      name: r.name,
      courses: r.course_professors.flatMap((cp) => (cp.courses ? [cp.courses.code] : [])).sort(),
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export async function getHiddenProfessors(): Promise<HiddenProfessor[]> {
  const supabase = await createClient();
  const { data, error, count } = await supabase
    .from("professors")
    .select("id, name, course_professors(courses(code))", { count: "exact" })
    .eq("hidden", true)
    .order("name");
  if (error) throw new Error(`The hidden professors could not be read: ${error.message}`);
  // As for the courses: a list cut off by the API row limit is an error, not a short list.
  if (count !== null && data.length < count) {
    throw new Error(`Only ${data.length} of ${count} hidden professors were read: the API row limit was reached.`);
  }
  return toHiddenProfessors(data as unknown as HiddenProfessorRow[]);
}

export async function getAdminActivity(): Promise<{ rows: ActivityRow[]; total: ActivityTotals }> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("admin_activity");
  if (error) throw new Error(`The admin activity could not be read: ${error.message}`);
  const rows = data ?? [];
  return { rows, total: sumActivity(rows) };
}

export const COURSE_PAGE_SIZE = 1000;

// Reads every row, page by page, so a list longer than the API row limit is read in full
// instead of cut off. The project's row limit may be lower than the page size asked for, so a
// short page does not mean the end: the next page starts after the rows actually received,
// and only an empty page ends the list. `what` names the rows in the error message.
export async function readAllPages<T>(
  what: string,
  fetchPage: (from: number, to: number) => Promise<{ data: T[] | null; error: { message: string } | null }>,
  pageSize: number = COURSE_PAGE_SIZE,
): Promise<T[]> {
  const all: T[] = [];
  for (;;) {
    const from = all.length;
    const { data, error } = await fetchPage(from, from + pageSize - 1);
    if (error) throw new Error(`The ${what} could not be read: ${error.message}`);
    const page = data ?? [];
    if (page.length === 0) return all;
    all.push(...page);
  }
}

export async function getAdminCourses(): Promise<AdminCourse[]> {
  const supabase = await createClient();
  return readAllPages<AdminCourse>("courses", async (from, to) =>
    supabase
      .from("courses")
      .select("id, code, name, programme_id, year")
      .order("code")
      .order("id")
      .range(from, to),
  );
}

/** The number of students who voted in person (lib/admin/in-person.ts). Call it after requireAdmin(). */
export async function getInPersonVoters(): Promise<number> {
  const supabase = await createClient();
  const { data, error } = await supabase.from("in_person_voters").select("count").maybeSingle();
  if (error) throw new Error(`The in-person voters could not be read: ${error.message}`);
  return data?.count ?? 0;
}
