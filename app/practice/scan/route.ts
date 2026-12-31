// Whether the signed-in student has done the "Scan the professor" of a practice page (?course=..., Calculus 1B
// when there is none), which runs once per account and page. It is a small mark in the
// student's own account data at Supabase Auth, so it needs no table and goes when the account goes.
// The student could change it, which is fine: it only decides whether an animation is shown.
import { scanMark } from "@/lib/practice";
import { createClient } from "@/lib/supabase/server";

const markOf = (request: Request) => scanMark(new URL(request.url).searchParams.get("course") ?? "calculus-1b");

function answer(body: { done: boolean } | null, status = 200): Response {
  const headers = { "Cache-Control": "no-store" };
  return body ? Response.json(body, { status, headers }) : new Response(null, { status, headers });
}

export async function GET(request: Request) {
  const mark = markOf(request);
  if (!mark) return answer(null, 404);
  const supabase = await createClient();
  // getUser asks Supabase Auth, so a scan done a moment ago in another browser counts too.
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) return answer(null, 401);
  return answer({ done: data.user.user_metadata?.[mark] === true });
}

export async function POST(request: Request) {
  const mark = markOf(request);
  if (!mark) return answer(null, 404);
  const supabase = await createClient();
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) return answer(null, 401);
  if (data.user.user_metadata?.[mark] === true) return answer({ done: true });
  const saved = await supabase.auth.updateUser({ data: { [mark]: true } });
  if (saved.error) {
    console.error("Practice scan: could not save it.", saved.error.code, saved.error.message);
    return answer(null, 502);
  }
  return answer({ done: true });
}
