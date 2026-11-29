import type { MetadataRoute } from "next";

// Pages name professors: keep every crawler out of the whole site.
export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: "*", disallow: "/" },
  };
}
