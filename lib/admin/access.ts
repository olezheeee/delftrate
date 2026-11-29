// The second gate for admin pages. The first is the proxy (lib/supabase/proxy.ts): before the
// page starts it answers 404 for /admin/... to a signed-in user who is not an admin and sends
// a signed-out visitor to the login page, as for any unknown address, so the panel's
// existence is not revealed. This one runs inside the page, after the shell has streamed, so
// on its own it could not change the status code; it is the backstop if the proxy is ever
// bypassed or changed. It reads cookies, so a component that calls it must sit inside
// <Suspense>. The database rules enforce admin-only reads and writes as well.
import { notFound } from "next/navigation";
import { getProfile, requireUser, type CurrentUser } from "@/lib/auth/session";

export async function requireAdmin(): Promise<CurrentUser> {
  const user = await requireUser();
  const profile = await getProfile();
  if (!profile?.is_admin) notFound();
  return user;
}
