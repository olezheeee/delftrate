import type { MetadataRoute } from "next";

// Crawling is allowed on purpose. What keeps our pages out of search results is the
// X-Robots-Tag: noindex header (see next.config.ts), and a crawler can only see that header
// if it is allowed to fetch the page. If robots.txt blocked everything, a crawler that
// obeys it would never see the header and could still list a page that is linked elsewhere.
export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: "*", allow: "/" },
  };
}
