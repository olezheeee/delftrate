"use server";

import { revalidatePath, updateTag } from "next/cache";
import { requireAdmin } from "@/lib/admin/access";
import { parseInPersonInput } from "@/lib/admin/in-person";
import { TOTALS_TAG } from "@/lib/site-totals";
import { createClient } from "@/lib/supabase/server";

export type InPersonResult =
  | { ok: true }
  // `current` is the stored number after a refused save, when another admin changed it first
  // (null when it could not be read).
  | { ok: false; error: string; current?: number | null };

// Raised by set_in_person_voters when the stored number is no longer the one the page showed.
const CHANGED_ELSEWHERE = "PT409";

// The admin check comes first: a Server Action is a public endpoint. The database function
// checks it again.
export async function setInPersonVoters(input: unknown): Promise<InPersonResult> {
  await requireAdmin();
  const parsed = parseInPersonInput(input);
  if (!parsed.ok) return { ok: false, error: parsed.error };

  const supabase = await createClient();
  const { error } = await supabase.rpc("set_in_person_voters", {
    p_expected_count: parsed.data.expectedCount,
    p_count: parsed.data.count,
  });
  if (error?.code === CHANGED_ELSEWHERE) {
    const { data, error: readError } = await supabase.from("in_person_voters").select("count").maybeSingle();
    if (readError) console.error("Admin panel: reading the in-person voters failed:", readError.code, readError.message);
    revalidatePath("/admin");
    return {
      ok: false,
      current: readError ? null : (data?.count ?? 0),
      error: "Someone else changed this number. The current number is shown; check it and save again.",
    };
  }
  if (error) {
    console.error("Admin panel: saving the in-person voters failed:", error.code, error.message);
    return {
      ok: false,
      error:
        error.code === "42501"
          ? "Your account is no longer allowed to change this. Reload the page."
          : "The number could not be saved. Please try again.",
    };
  }

  // The home page's "students" total shows the new number at once.
  updateTag(TOTALS_TAG);
  revalidatePath("/admin");
  return { ok: true };
}
