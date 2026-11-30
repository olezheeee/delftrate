import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
  // Rating pages name professors, so no page may appear in search results. This header is
  // what does that, and a crawler only sees it when it may fetch the page: robots.txt
  // (app/robots.ts) therefore allows crawling.
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow" }],
      },
    ];
  },
  // The Calculus I parts were called Part A and Part B, and their overview booklets lived under those
  // slugs. Old links keep working this way. The redirect runs before the sign-in check in proxy.ts,
  // which then guards the new address as any other: it reveals only the new address, which holds
  // nothing a signed-out visitor can read. Not permanent, so a browser does not keep it forever.
  async redirects() {
    return [
      {
        source: "/courses/WI1421LR/booklet/:kind(knowledge|exams)/part-a",
        destination: "/courses/WI1421LR/booklet/:kind/calculus-1a",
        permanent: false,
      },
      {
        source: "/courses/WI1421LR/booklet/:kind(knowledge|exams)/part-b",
        destination: "/courses/WI1421LR/booklet/:kind/calculus-1b",
        permanent: false,
      },
    ];
  },
};

export default nextConfig;
