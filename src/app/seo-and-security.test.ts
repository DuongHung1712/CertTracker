import { afterEach, describe, expect, it, vi } from "vitest";
import nextConfig from "../../next.config";
import { config as proxyConfig } from "@/proxy";
import robots from "@/app/robots";
import sitemap from "@/app/sitemap";

vi.mock("server-only", () => ({}));
vi.mock("next/font/google", () => ({
  Be_Vietnam_Pro: () => ({ variable: "--font-geist-sans" }),
  Geist_Mono: () => ({ variable: "--font-geist-mono" }),
}));

vi.mock("@/app/globals.css", () => ({}));

const ORIGINAL_APP_URL = process.env.APP_URL;

afterEach(() => {
  if (ORIGINAL_APP_URL === undefined) delete process.env.APP_URL;
  else process.env.APP_URL = ORIGINAL_APP_URL;
});

describe("SEO routes, proxy matcher, and security headers", () => {
  it("robots() disallows all crawlers", () => {
    expect(robots()).toEqual({
      rules: { userAgent: "*", disallow: "/" },
    });
  });

  it("sitemap() returns /login under the configured origin", () => {
    process.env.APP_URL = "https://cert-tracker.example.com";
    expect(sitemap()).toEqual([
      { url: "https://cert-tracker.example.com/login", changeFrequency: "monthly", priority: 0.5 },
    ]);

    delete process.env.APP_URL;
    expect(sitemap()).toEqual([
      { url: "http://localhost:3000/login", changeFrequency: "monthly", priority: 0.5 },
    ]);
  });

  it("proxy matcher excludes robots.txt and sitemap.xml while matching app and API paths", () => {
    const [pattern] = proxyConfig.matcher;
    // Strip leading "/" to test the regex group directly against request pathnames.
    const regex = new RegExp(`^${pattern}$`);

    expect(regex.test("/robots.txt")).toBe(false);
    expect(regex.test("/sitemap.xml")).toBe(false);
    expect(regex.test("/favicon.ico")).toBe(false);

    expect(regex.test("/login")).toBe(true);
    expect(regex.test("/dashboard")).toBe(true);
    expect(regex.test("/api/import/parse")).toBe(true);
    expect(regex.test("/does-not-exist")).toBe(true);
  });

  it("next.config.ts defines baseline HTTP security headers on /:path*", async () => {
    expect(nextConfig.headers).toBeTypeOf("function");
    const rules = await nextConfig.headers!();
    const catchAll = rules.find((rule) => rule.source === "/:path*");

    expect(catchAll).toBeDefined();
    expect(catchAll!.headers).toEqual(
      expect.arrayContaining([
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "X-Frame-Options", value: "DENY" },
        { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
      ]),
    );
  });

  it("root layout exports metadataBase, title template, openGraph, and noindex robots", async () => {
    const { metadata } = await import("@/app/layout");

    expect(metadata.metadataBase).toBeInstanceOf(URL);
    expect(metadata.title).toEqual({
      default: "CertTracker",
      template: "%s | CertTracker",
    });
    expect(metadata.robots).toEqual({ index: false, follow: false });
    expect(metadata.openGraph).toEqual(
      expect.objectContaining({
        title: "CertTracker",
        type: "website",
        siteName: "CertTracker",
      }),
    );
  });

  it("exports expected per-route metadata across (auth) and (app) pages", async () => {
    const expected: Array<[string, () => Promise<{ metadata?: { title?: unknown } }>, string]> = [
      ["(auth)/login", () => import("@/app/(auth)/login/page"), "Sign in"],
      ["(auth)/set-password", () => import("@/app/(auth)/set-password/page"), "Set password"],
      ["(app)/dashboard", () => import("@/app/(app)/dashboard/page"), "Dashboard"],
      ["(app)/me", () => import("@/app/(app)/me/page"), "My learning"],
      ["(app)/skills", () => import("@/app/(app)/skills/page"), "My skills"],
      ["(app)/goals", () => import("@/app/(app)/goals/page"), "Quarterly goals"],
      ["(app)/members", () => import("@/app/(app)/members/page"), "Members"],
      ["(app)/records", () => import("@/app/(app)/records/page"), "Team learning"],
      ["(app)/courses", () => import("@/app/(app)/courses/page"), "Catalogue"],
      ["(app)/data-quality", () => import("@/app/(app)/data-quality/page"), "Data quality"],
      ["(app)/org", () => import("@/app/(app)/org/page"), "Organisation"],
      ["(app)/import", () => import("@/app/(app)/import/page"), "Import / Export"],
      ["(app)/settings", () => import("@/app/(app)/settings/page"), "Settings"],
      ["(app)/profile", () => import("@/app/(app)/profile/page"), "Profile"],
    ];

    const loaded = await Promise.all(
      expected.map(async ([label, loader, title]) => ({
        label,
        title,
        mod: await loader(),
      })),
    );
    for (const { label, title, mod } of loaded) {
      expect(mod.metadata, `${label} metadata`).toEqual({ title });
    }
  }, 15_000);

  it("/import/[batchId] generateMetadata returns Import preview for valid and invalid batchIds", async () => {
    const { generateMetadata } = await import("@/app/(app)/import/[batchId]/page");

    expect(
      await generateMetadata({ params: Promise.resolve({ batchId: "00000000-0000-0000-0000-000000000001" }) }),
    ).toEqual({ title: "Import preview" });
    expect(await generateMetadata({ params: Promise.resolve({ batchId: "not-a-uuid" }) })).toEqual({
      title: "Import preview",
    });
  });
});
