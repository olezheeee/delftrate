"use server";

import { revalidatePath, updateTag } from "next/cache";
import { requireAdmin } from "@/lib/admin/access";
import { parseHiddenInput, parseManualVoteInput } from "@/lib/admin/manual-votes";
import { SCORES_TAG } from "@/lib/calendar-scores";
import { TOTALS_TAG } from "@/lib/site-totals";
import { createClient } from "@/lib/supabase/server";

export type ActionResult = { ok: true } | { ok: false; error: string };

// A refused save of manual votes also says whether another admin changed the count first,
// and what is stored now (null when it could not be read).
export type VoteResult =
  | ActionResult
  | { ok: false; error: string; conflict: true; current: number | null };

// Raised by set_manual_votes when the stored count is no longer the one the editor showed.
const CHANGED_ELSEWHERE = "PT409";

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
export async function setManualVotes(input: unknown): Promise<VoteResult> {
  await requireAdmin();
  const parsed = parseManualVoteInput(input);
  if (!parsed.ok) return { ok: false, error: parsed.error };
  const { courseId, professorId, partId, criterion, value, expectedCount, count } = parsed.data;

  const supabase = await createClient();
  // The votes of a part have their own table and function; the part names its course itself.
  const { error } = partId
    ? await supabase.rpc("set_part_manual_votes", {
        p_part_id: partId,
        p_criterion: criterion,
        p_value: value,
        p_expected_count: expectedCount,
        p_count: count,
      })
    : await supabase.rpc("set_manual_votes", {
        p_course_id: courseId,
        p_criterion: criterion,
        p_value: value,
        p_expected_count: expectedCount,
        p_count: count,
        ...(professorId ? { p_professor_id: professorId } : {}),
      });
  if (error?.code === CHANGED_ELSEWHERE) {
    // Nothing was written. The editor gets the stored count to show next to the admin's own
    // value, and the page is refreshed so the other values show what is stored too.
    let read;
    if (partId) {
      read = supabase
        .from("part_manual_votes")
        .select("count")
        .eq("part_id", partId)
        .eq("criterion", criterion)
        .eq("value", value);
    } else {
      read = supabase
        .from("manual_votes")
        .select("count")
        .eq("course_id", courseId)
        .eq("criterion", criterion)
        .eq("value", value);
      read = professorId ? read.eq("professor_id", professorId) : read.is("professor_id", null);
    }
    const { data, error: readError } = await read.maybeSingle();
    if (readError) console.error("Admin panel: reading the votes failed:", readError.code, readError.message);
    revalidatePath("/admin/courses/[code]", "page");
    return {
      ok: false,
      conflict: true,
      current: readError ? null : (data?.count ?? 0),
      error: "Someone else changed these votes. The current count is shown; check it and save again.",
    };
  }
  if (error) {
    return failure(
      "votes",
      error,
      partId
        ? "This part no longer exists. Reload the page."
        : professorId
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
