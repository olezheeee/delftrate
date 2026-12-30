// Whether the signed-in student has done the "Scan the professor" of the Calculus 1B practice page
// (public/practice/WI1421LR/calculus-1b), which runs once per account. It is a small mark in the
// student's own account data at Supabase Auth, so it needs no table and goes when the account goes.
// The student could change it, which is fine: it only decides whether an animation is shown.
import { createClient } from "@/lib/supabase/server";

const MARK = "scanned_calculus_1b";

function answer(body: { done: boolean } | null, status = 200): Response {
  const headers = { "Cache-Control": "no-store" };
  return body ? Response.json(body, { status, headers }) : new Response(null, { status, headers });
}

export async function GET() {
  const supabase = await createClient();
  // getUser asks Supabase Auth, so a scan done a moment ago in another browser counts too.
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) return answer(null, 401);
  return answer({ done: data.user.user_metadata?.[MARK] === true });
}

export async function POST() {
  const supabase = await createClient();
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) return answer(null, 401);
  if (data.user.user_metadata?.[MARK] === true) return answer({ done: true });
  const saved = await supabase.auth.updateUser({ data: { [MARK]: true } });
  if (saved.error) {
    console.error("Practice scan: could not save it.", saved.error.code, saved.error.message);
    return answer(null, 502);
  }
  return answer({ done: true });
}
