import { isIP } from "node:net";

// The visitor's real internet address, for Supabase's per-address rate limits.
// CLIENT_IP_HEADER names a request header that our hosting sets itself to exactly one
// address (for example "x-real-ip" on Vercel). It is only trusted because the hosting
// overwrites it: a visitor cannot choose its value. Never name a list header such as
// "x-forwarded-for": a visitor can put any address at its start, and on many hosts the
// list is only appended to. Leave it unset anywhere that is not true, and no address is
// passed on.
export function clientIp(
  headers: Headers,
  headerName = process.env.CLIENT_IP_HEADER,
): string | undefined {
  if (!headerName) return undefined;
  const value = headers.get(headerName)?.trim();
  // One address only: a list (with a comma) gives nothing, whatever its first entry is.
  // Only a real IPv4 or IPv6 address is passed on; it ends up in a header sent to Supabase.
  return value && isIP(value) !== 0 ? value : undefined;
}
