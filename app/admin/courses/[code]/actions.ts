"use server";

import { revalidatePath, updateTag } from "next/cache";
import { requireAdmin } from "@/lib/admin/access";
import { parseHiddenInput, parseManualVoteInput } from "@/lib/admin/manual-votes";
import { SCORES_TAG } from "@/lib/calendar-scores";
import { TOTALS_TAG } from "@/lib/site-totals";
import { createClient } from "@/lib/supabase/server";

export type ActionResult = { ok: true } | { ok: false; error: string };

// Manual votes and hiding change the calendar scores and the site totals. updateTag expires
// them at once (read-your-own-writes in a Server Action); revalidatePath makes the admin
// course page show the new averages.
function expireAfterChange() {
  updateTag(SCORES_TAG);
  updateTag(TOTALS_TAG);
  revalidatePath("/admin/courses/[code]", "page");
}

// A message the admin can act on. The database error itself goes to the server log only.
// `missing` is the message for a foreign-key error (23503), which means something else in each
// action: the course, the professor, or the link between them.
function failure(
  what: string,
  error: { code?: string; message: string } | null,
  missing: string,
): ActionResult {
  if (error) console.error(`Admin panel: ${what} failed:`, error.code, error.message);
  switch (error?.code) {
    case "23503":
      return { ok: false, error: missing };
    case "23514":
      return { ok: false, error: "That number is outside what the database accepts." };
    case "42501":
      return { ok: false, error: "Your account is no longer allowed to change this. Reload the page." };
    default:
      return { ok: false, error: `The ${what} could not be saved. Please try again.` };
  }
}

// The admin check comes first. Server Actions are public endpoints, so it must not rely on
// the page; the database rules (admin-only) are the second line.
export async function setManualVotes(input: unknown): Promise<ActionResult> {
  await requireAdmin();
  const parsed = parseManualVoteInput(input);
  if (!parsed.ok) return { ok: false, error: parsed.error };
  const { courseId, professorId, criterion, value, count } = parsed.data;

  const supabase = await createClient();
  const { error } = await supabase.rpc("set_manual_votes", {
    p_course_id: courseId,
    p_criterion: criterion,
    p_value: value,
    p_count: count,
    ...(professorId ? { p_professor_id: professorId } : {}),
  });
  if (error) {
    return failure(
      "votes",
      error,
      professorId
        ? "This course or this professor no longer exists, or the professor no longer teaches it. Reload the page."
        : "This course no longer exists. Reload the page.",
    );
  }

  expireAfterChange();
  return { ok: true };
}

export async function setProfessorHidden(input: unknown): Promise<ActionResult> {
  await requireAdmin();
  const parsed = parseHiddenInput(input);
  if (!parsed.ok) return { ok: false, error: parsed.error };

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("professors")
    .update({ hidden: parsed.data.hidden })
    .eq("id", parsed.data.professorId)
    .select("id");
  if (error) {
    return failure("change", error, "This professor no longer exists. Reload the page.");
  }
  // No row: the professor was removed in the meantime (an admin sees hidden ones too).
  if (!data || data.length !== 1) {
    return { ok: false, error: "This professor no longer exists. Reload the page." };
  }

  expireAfterChange();
  return { ok: true };
}
