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
  // Old booklet addresses keep working. The redirects run before the sign-in check in proxy.ts, which
  // then guards the new address as any other: a redirect reveals only the new address, which holds
  // nothing a signed-out visitor can read. Not permanent, so a browser does not keep it forever.
  //  - The Calculus I parts were called Part A and Part B, and their booklets lived under those slugs.
  //  - The booklets of Calculus 1B, Materials, Introduction II and Dynamics are gone: their practice
  //    pages replace them (lib/practice.ts has the same addresses, and next.config.test.ts compares them).
  async redirects() {
    return [
      {
        source: "/courses/WI1421LR/booklet/:kind(knowledge|exams)/part-a",
        destination: "/courses/WI1421LR/booklet/:kind/calculus-1a",
        permanent: false,
      },
      {
        source: "/courses/WI1421LR/booklet/:kind(knowledge|exams)/:part(part-b|calculus-1b)",
        destination: "/practice/WI1421LR/calculus-1b/index.html",
        permanent: false,
      },
      {
        source: "/courses/AE1108-I/booklet/:kind(knowledge|exams)",
        destination: "/practice/AE1108-I/materials/index.html",
        permanent: false,
      },
      {
        source: "/courses/AE1110-II/booklet/:kind(knowledge|exams)",
        destination: "/practice/AE1110-II/introduction-2/index.html",
        permanent: false,
      },
      {
        source: "/courses/AE1130-II/booklet/:kind(knowledge|exams)",
        destination: "/practice/AE1130-II/dynamics/index.html",
        permanent: false,
      },
    ];
  },
};

export default nextConfig;
