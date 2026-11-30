"use server";

import { cookies, headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { requireAdmin } from "@/lib/admin/access";
import { isSecureRequest } from "@/lib/auth/pending-email";
import { PROGRAMMES, YEARS } from "@/lib/auth/programmes";
import { formatViewAs, mayViewAs, parseViewAs, VIEW_AS_COOKIE, VIEW_AS_MAX_AGE } from "@/lib/auth/view-as";

// Anyone can post to a Server Action, so both actions check the account first: a signed-out
// caller is sent to the login page, and every signed-in account but the one that may use
// "View as" gets 404. Nothing is changed for either.
async function requireViewAs() {
  await requireAdmin();
  if (!(await mayViewAs())) notFound();
}

export async function startViewAs(formData: FormData): Promise<void> {
  await requireViewAs();
  const programme = formData.get("programme");
  const year = formData.get("year");
  // The same check as for the cookie when it is read.
  const view = parseViewAs(typeof programme === "string" && typeof year === "string" ? `${programme}:${year}` : undefined);
  if (!view || !PROGRAMMES.some((p) => p.id === view.programme) || !YEARS.some((y) => y === view.year)) {
    redirect("/admin");
  }
  (await cookies()).set(VIEW_AS_COOKIE, formatViewAs(view), {
    httpOnly: true,
    sameSite: "lax",
    // `secure` follows the request, not NODE_ENV, as for the pending-email cookie.
    secure: isSecureRequest(await headers()),
    path: "/",
    maxAge: VIEW_AS_MAX_AGE,
  });
  redirect("/");
}

export async function stopViewAs(): Promise<void> {
  await requireViewAs();
  (await cookies()).delete(VIEW_AS_COOKIE);
  redirect("/admin");
}
