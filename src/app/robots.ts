import type { MetadataRoute } from "next";

export default function robots(): MetadataRoute.Robots {
  const baseUrl = (process.env.NEXT_PUBLIC_APP_URL || "https://travel-one.onrender.com").replace(/\/$/, "");
  return {
    rules: [
      {
        userAgent: "*",
        allow: ["/", "/plan", "/privacy", "/terms"],
        disallow: ["/api/", "/admin", "/dashboard", "/profile", "/live", "/trips", "/expenses", "/documents"],
      },
    ],
    sitemap: `${baseUrl}/sitemap.xml`,
  };
}
