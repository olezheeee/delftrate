// The gate for admin pages. It reads cookies, so a component that calls it must sit inside
// <Suspense>. The database rules enforce admin-only reads and writes as well; this is only
// the page gate. A signed-in student gets the ordinary not-found page, so the panel's
// existence is not revealed.
import { notFound } from "next/navigation";
import { getProfile, requireUser, type CurrentUser } from "@/lib/auth/session";

export async function requireAdmin(): Promise<CurrentUser> {
  const user = await requireUser();
  const profile = await getProfile();
  if (!profile?.is_admin) notFound();
  return user;
}
