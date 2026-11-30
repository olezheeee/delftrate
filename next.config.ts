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
};

export default nextConfig;
