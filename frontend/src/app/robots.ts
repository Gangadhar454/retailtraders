import type { MetadataRoute } from "next";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: "*",
        allow: "/",
        disallow: [
          "/admin",
          "/app",
          "/settings",
          "/login",
          "/register",
          "/forgot-password",
          "/publish",
          "/api/",
        ],
      },
    ],
    sitemap: "https://retailtraders.in/sitemap.xml",
    host: "https://retailtraders.in",
  };
}
