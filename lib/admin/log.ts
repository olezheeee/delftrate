// The admin change log: who changed which votes or hid which professor, and when.
// Per request, with the signed-in admin's session (no "use cache").
import { createClient } from "@/lib/supabase/server";
import type { Database } from "@/lib/supabase/database.types";

// One row of admin_change_log(). Columns that do not apply to a kind are null, and the e-mail,
// course code, professor name and part name are null when that account, course, professor or
// part is gone.
export type ChangeLogRow = Database["public"]["Functions"]["admin_change_log"]["Returns"][number];

export type ChangeDescription = { when: string; who: string; what: string; where: string | null };

const CRITERIA: Record<string, { label: string; professor: boolean }> = {
  difficulty: { label: "Difficulty", professor: false },
  exam_level: { label: "Exam level", professor: false },
  interest: { label: "Interest", professor: false },
  engagement: { label: "Engagement", professor: true },
  understanding: { label: "Understanding", professor: true },
  approachability: { label: "Approachability", professor: true },
};

const whenFormat = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Europe/Amsterdam",
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

function formatWhen(iso: string): string {
  const parts = Object.fromEntries(whenFormat.formatToParts(new Date(iso)).map((p) => [p.type, p.value]));
  return `${parts.day} ${parts.month} ${parts.year}, ${parts.hour}:${parts.minute}`;
}

export function describeChange(row: ChangeLogRow): ChangeDescription {
  const when = formatWhen(row.changed_at);
  const who = row.changed_by_email ?? "No account (removed, or changed in the database)";
  if (row.kind === "visibility") {
    const name = row.professor_name ?? "a removed professor";
    return { when, who, what: row.hidden ? `Hid ${name}` : `Showed ${name} again`, where: null };
  }
  if (row.kind === "in_person") {
    const what = `Students who voted in person: ${row.old_count ?? "?"} → ${row.new_count ?? "?"}`;
    return { when, who, what, where: null };
  }
  const criterion = row.criterion ? (CRITERIA[row.criterion] ?? null) : null;
  const label = criterion?.label ?? row.criterion ?? "A rating";
  const counts = `${row.old_count ?? "?"} → ${row.new_count ?? "?"}`;
  const what = `${label}, value ${row.value ?? "?"}: ${counts} votes`;
  let where = row.course_code ?? "A removed course";
  if (criterion?.professor) where += ` · ${row.professor_name ?? "a removed professor"}`;
  else if (row.part_id) where += ` · ${row.part_name ?? "a removed part"}`;
  return { when, who, what, where };
}

export async function getChangeLog({
  courseId,
  limit,
}: { courseId?: string; limit?: number } = {}): Promise<ChangeLogRow[]> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("admin_change_log", {
    ...(courseId ? { p_course_id: courseId } : {}),
    ...(limit ? { p_limit: limit } : {}),
  });
  if (error) throw new Error(`The change log could not be read: ${error.message}`);
  return data ?? [];
}
