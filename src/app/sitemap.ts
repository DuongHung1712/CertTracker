import type { MetadataRoute } from "next";
import { getAppOrigin } from "@/lib/env";

export default function sitemap(): MetadataRoute.Sitemap {
  const origin = getAppOrigin().origin;
  return [{ url: `${origin}/login`, changeFrequency: "monthly", priority: 0.5 }];
}
