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
          "/signup",
          "/forgot-password",
          "/publish",
          "/chat",
          "/api/",
        ],
      },
    ],
    sitemap: "https://retailtraders.in/sitemap.xml",
    host: "https://retailtraders.in",
  };
}
