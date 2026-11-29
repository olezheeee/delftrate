// Reads one course for the admin view: every average with its vote count, also below the
// minimum, and every professor, hidden ones included. Uses the Supabase server client, so
// the component that calls it must sit inside <Suspense>. The database returns this data
// only to admins; the page gate (requireAdmin) is checked before calling it.
import type { ManualVoteRow } from "@/lib/admin/manual-votes";
import type { ProfessorStatsRow, SubjectStatsRow } from "@/lib/score";
import { createClient } from "@/lib/supabase/server";

export type AdminCourse = {
  course: { id: string; code: string; name: string; programme: string; year: number };
  subject: SubjectStatsRow | null;
  professors: Array<{
    id: string;
    name: string;
    hidden: boolean;
    stats: ProfessorStatsRow | null;
  }>;
  manualVotes: ManualVoteRow[];
  /** The votes needed before students see an average: the database's min_votes(). */
  minVotes: number;
};

export type CriterionRow = {
  key: string;
  label: string;
  average: number | null;
  votes: number;
};

/** One decimal, or a dash when there is no average. */
export function formatAverage(n: number | null): string {
  return n === null ? "—" : n.toFixed(1);
}

/** The three criteria of the subject block. A missing row counts as zero votes. */
export function subjectCriteria(row: SubjectStatsRow | null): CriterionRow[] {
  return [
    { key: "difficulty", label: "Difficulty", average: row?.difficulty ?? null, votes: row?.difficulty_votes ?? 0 },
    { key: "exam_level", label: "Exam level", average: row?.exam_level ?? null, votes: row?.exam_level_votes ?? 0 },
    { key: "interest", label: "Interest", average: row?.interest ?? null, votes: row?.interest_votes ?? 0 },
  ];
}

/** The three criteria of a professor block. A missing row counts as zero votes. */
export function professorCriteria(row: ProfessorStatsRow | null): CriterionRow[] {
  return [
    { key: "engagement", label: "Engagement", average: row?.engagement ?? null, votes: row?.engagement_votes ?? 0 },
    {
      key: "understanding",
      label: "Understanding",
      average: row?.understanding ?? null,
      votes: row?.understanding_votes ?? 0,
    },
    {
      key: "approachability",
      label: "Approachability",
      average: row?.approachability ?? null,
      votes: row?.approachability_votes ?? 0,
    },
  ];
}

/**
 * The badge text of a block: what students see, or how far it is from being visible. A hidden
 * professor is invisible to students whatever the votes, so that comes first.
 */
export function visibilityLabel(
  row: { enough_votes: boolean; votes: number } | null,
  minVotes: number,
  hidden = false,
): { visible: boolean; text: string } {
  if (hidden) return { visible: false, text: "Hidden from students" };
  if (row?.enough_votes) return { visible: true, text: "Visible to students" };
  return {
    visible: false,
    text: `Not visible to students yet — ${row?.votes ?? 0} of ${minVotes} votes`,
  };
}

// Null when no course has this code.
export async function getAdminCourse(code: string): Promise<AdminCourse | null> {
  const supabase = await createClient();
  const { data: course, error } = await supabase
    .from("courses")
    .select("id, code, name, programme_id, year")
    .eq("code", code)
    .maybeSingle();
  if (error) throw new Error(`The course could not be read: ${error.message}`);
  if (!course) return null;

  const [links, subject, professorStats, manual, minVotes] = await Promise.all([
    supabase.from("course_professors").select("professors (id, name, hidden)").eq("course_id", course.id),
    supabase.rpc("course_subject_stats", { p_course_id: course.id }),
    supabase.rpc("course_professor_stats", { p_course_id: course.id }),
    supabase.from("manual_votes").select("professor_id, criterion, value, count").eq("course_id", course.id),
    supabase.rpc("min_votes"),
  ]);
  if (links.error) throw new Error(`The professors could not be read: ${links.error.message}`);
  if (subject.error) throw new Error(`The subject averages could not be read: ${subject.error.message}`);
  if (professorStats.error) {
    throw new Error(`The professor averages could not be read: ${professorStats.error.message}`);
  }
  if (manual.error) throw new Error(`The manual votes could not be read: ${manual.error.message}`);
  if (minVotes.error) throw new Error(`The minimum votes could not be read: ${minVotes.error.message}`);

  const statsById = new Map((professorStats.data as ProfessorStatsRow[]).map((row) => [row.professor_id, row]));
  const professors = links.data
    .flatMap((link) => (link.professors ? [link.professors] : []))
    .map((p) => ({ id: p.id, name: p.name, hidden: p.hidden, stats: statsById.get(p.id) ?? null }))
    .sort((a, b) => a.name.localeCompare(b.name));

  return {
    course: {
      id: course.id,
      code: course.code,
      name: course.name,
      programme: course.programme_id,
      year: course.year,
    },
    subject: (subject.data[0] as SubjectStatsRow | undefined) ?? null,
    professors,
    manualVotes: manual.data,
    minVotes: minVotes.data,
  };
}
