import { createClient } from "@supabase/supabase-js";
import { headers } from "next/headers";
import { clientIp } from "../auth/client-ip";
import type { Database } from "./database.types";
import { supabaseSecretEnv } from "./env";
import { createClient as createCookieClient } from "./server";

// Options for the auth client. Pure, so it can be tested without a request.
// Hosted Supabase rate-limits by the address a request comes from, and that is our server
// for every student. With the secret key it takes the real address from Sb-Forwarded-For.
export function authClientOptions(ip: string | undefined) {
  return {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { headers: (ip ? { "Sb-Forwarded-For": ip } : {}) as Record<string, string> },
  };
}

// The client for Supabase Auth calls that must be rate-limited per student.
// It holds the project's SECRET key, so:
// - use it only on the server, and only for signUp, signInWithPassword, verifyOtp, resend
//   and resetPasswordForEmail; never for database queries (the secret key skips row-level
//   security). Never import this file from a "use client" file.
// - it stores no session. A session it returns is handed to the cookie client from
//   ./server with startSession below.
// - Supabase skips its own captcha check for the secret key, so callers must run
//   verifyTurnstile (lib/auth/turnstile.ts) first.
export async function createAuthClient() {
  const { url, secretKey } = supabaseSecretEnv();
  const ip = clientIp(await headers());
  return createClient<Database>(url, secretKey, authClientOptions(ip));
}

// Puts a session obtained from the auth client into the visitor's cookies. The returned
// cookie client can then be used for updateUser, database writes and signOut.
export async function startSession(session: { access_token: string; refresh_token: string }) {
  const supabase = await createCookieClient();
  const { error } = await supabase.auth.setSession(session);
  return { supabase, error };
}
