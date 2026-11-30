import { isIP } from "node:net";

// The visitor's real internet address, for Supabase's per-address rate limits.
// CLIENT_IP_HEADER names the request header that our hosting sets to that address (for
// example "x-real-ip" on Vercel). It is only trusted because the hosting overwrites it: a
// visitor cannot choose its value. Leave it unset anywhere that is not true, and no address
// is passed on.
export function clientIp(
  headers: Headers,
  headerName = process.env.CLIENT_IP_HEADER,
): string | undefined {
  if (!headerName) return undefined;
  // A list ("client, proxy1, proxy2") starts with the client.
  const first = headers.get(headerName)?.split(",")[0]?.trim();
  // Only a real address is passed on; it ends up in a header sent to Supabase.
  return first && isIP(first) !== 0 ? first : undefined;
}
