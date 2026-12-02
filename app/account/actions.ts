"use server";

import { updateTag } from "next/cache";
import { redirect } from "next/navigation";
import type { FormState } from "@/app/ui/form";
import { SCORES_TAG } from "@/lib/calendar-scores";
import { TOTALS_TAG } from "@/lib/site-totals";
import { requireUser } from "@/lib/auth/session";
import { validateProfile } from "@/lib/auth/validation";
import { createClient } from "@/lib/supabase/server";
import { removeStudentFiles } from "@/lib/supabase/student-files";
import { RELOAD_FIELD } from "./reload-field";

// Set when the account is gone and the browser must load "/" itself (see reload.tsx).
export type AccountFormState = FormState & { gone?: boolean };

// Ends the session of this browser after the account was removed. The ending is a full page
// load, so no client state of the signed-in pages is kept (see preserving-ui-state.md,
// "State and authentication"): the form asks for it with a hidden field once JavaScript
// runs, and without JavaScript the redirect does the same.
async function leave(formData: FormData, state: AccountFormState): Promise<AccountFormState> {
  const supabase = await createClient();
  await supabase.auth.signOut({ scope: "local" });
  if (formData.get(RELOAD_FIELD) === "1") return { ...state, gone: true };
  redirect("/");
}

// For an account that has no profile yet (see getProfile). The database lets a user create
// only their own profile, only once, and never as an admin.
export async function completeProfile(_previous: FormState, formData: FormData): Promise<AccountFormState> {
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
  if (error?.code === "23503") {
    // The account was deleted on another device: the login token still passes locally, but
    // the profile has no user to belong to any more.
    return leave(formData, { error: "This account no longer exists.", values });
  }
  if (error && error.code !== "23505") {
    return { error: "Your profile could not be saved. Please try again in a moment.", values };
  }
  redirect("/account");
}

// Deletes the signed-in user's account and every rating they gave (the database does this in
// delete_own_account()). The typed confirmation is checked here again, not only in the form.
//
// The student's files in Nudge's Storage bucket go first: the database cannot remove stored
// files, and once the account is gone nothing points at them any more. When they cannot be
// removed, the account is kept, so the student can try again and nothing is left behind.
// (public.cancel_unfinished_registration needs no such step: it only runs in the same
// request that first confirms the address, and an account cannot sign in, so cannot upload,
// before its address is confirmed.)
export async function deleteAccount(
  _previous: FormState,
  formData: FormData,
): Promise<AccountFormState> {
  const user = await requireUser();
  if (formData.get("confirmation") !== "delete") {
    return { error: "Type delete to confirm." };
  }

  try {
    await removeStudentFiles(user.id);
  } catch (error) {
    console.error("deleteAccount: the student's files could not be removed", error);
    return { error: "Your account could not be deleted. Please try again in a moment." };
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

  // A file uploaded from another tab in the moment between the two steps above: removed too.
  // The account is gone already, so a failure here is only logged.
  await removeStudentFiles(user.id).catch((error) => {
    console.error("deleteAccount: files added during the deletion could not be removed", error);
  });

  // The calendar and the top bar read cached public numbers: expire them so they drop the votes.
  updateTag(SCORES_TAG);
  updateTag(TOTALS_TAG);
  // The account is gone; this only clears the session cookies of this browser.
  return leave(formData, {});
}
