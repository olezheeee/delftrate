// Supabase connection settings. Values live in .env.local (see .env.example).
export function supabaseEnv() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) {
    throw new Error(
      "Supabase is not configured. Copy .env.example to .env.local and fill in the project URL and publishable key.",
    );
  }
  return { url, key };
}

// Settings for the auth client that holds the project's secret key (see lib/supabase/auth.ts).
// The secret key must never reach the browser, so it has no NEXT_PUBLIC_ prefix.
export function supabaseSecretEnv() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const secretKey = process.env.SUPABASE_SECRET_KEY;
  const missing = [
    ...(url ? [] : ["NEXT_PUBLIC_SUPABASE_URL"]),
    ...(secretKey ? [] : ["SUPABASE_SECRET_KEY"]),
  ];
  if (!url || !secretKey) {
    throw new Error(
      `Supabase is not configured: ${missing.join(" and ")} ${missing.length > 1 ? "are" : "is"} missing. See .env.example.`,
    );
  }
  return { url, secretKey };
}
