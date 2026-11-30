"use server";

import { updateTag } from "next/cache";
import { redirect } from "next/navigation";
import type { FormState } from "@/app/ui/form";
import { SCORES_TAG } from "@/lib/calendar-scores";
import { TOTALS_TAG } from "@/lib/site-totals";
import { requireUser } from "@/lib/auth/session";
import { validateProfile } from "@/lib/auth/validation";
import { createClient } from "@/lib/supabase/server";

// For an account that has no profile yet (see getProfile). The database lets a user create
// only their own profile, only once, and never as an admin.
export async function completeProfile(_previous: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const input = { programme: formData.get("programme"), year: formData.get("year") };
  const values = {
    programme: typeof input.programme === "string" ? input.programme : "",
    year: typeof input.year === "string" ? input.year : "",
  };
  const result = validateProfile(input);
  if (!result.ok) return { fieldErrors: result.errors, values };

  const supabase = await createClient();
  const { error } = await supabase
    .from("profiles")
    .insert({ id: user.id, programme_id: result.data.programme, year: result.data.year });
  // 23505: the profile already exists (saved from another tab). Nothing left to do.
  if (error && error.code !== "23505") {
    return { error: "Your profile could not be saved. Please try again in a moment.", values };
  }
  redirect("/account");
}

// Deletes the signed-in user's account and every rating they gave (the database does this in
// delete_own_account()). The typed confirmation is checked here again, not only in the form.
export async function deleteAccount(_previous: FormState, formData: FormData): Promise<FormState> {
  await requireUser();
  if (formData.get("confirmation") !== "delete") {
    return { error: "Type delete to confirm." };
  }

  const supabase = await createClient();
  const { error } = await supabase.rpc("delete_own_account");
  if (error) {
    // Only the two refusals that delete_own_account() raises itself are shown. Any other
    // error (including other 42501 errors, such as a permission denied) is ours to hide.
    console.error("delete_own_account failed", error);
    const known =
      error.message.startsWith("Sign in to delete") || error.message.startsWith("You are the last admin");
    return {
      error: known ? error.message : "Your account could not be deleted. Please try again in a moment.",
    };
  }

  // The calendar and the top bar read cached public numbers: expire them so they drop the votes.
  updateTag(SCORES_TAG);
  updateTag(TOTALS_TAG);
  // The account is gone; this only clears the session cookies of this browser.
  await supabase.auth.signOut({ scope: "local" });
  redirect("/");
}
