import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { getAppOrigin, getPublicEnv, getSupabaseAdminEnv } from "@/lib/env";

const ORIGINAL_ENV = {
  NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
  NEXT_PUBLIC_SUPABASE_ANON_KEY: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  SUPABASE_SERVICE_ROLE_KEY: process.env.SUPABASE_SERVICE_ROLE_KEY,
  APP_URL: process.env.APP_URL,
};

function restoreEnv() {
  for (const [key, value] of Object.entries(ORIGINAL_ENV)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
}

beforeEach(() => {
  process.env.NEXT_PUBLIC_SUPABASE_URL = "http://127.0.0.1:54321";
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "public-anon-key-value";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "super-secret-service-role-key";
  delete process.env.APP_URL;
});

afterEach(restoreEnv);

describe("getPublicEnv", () => {
  it("returns validated public Supabase configuration when set", () => {
    expect(getPublicEnv()).toEqual({
      supabaseUrl: "http://127.0.0.1:54321",
      supabaseAnonKey: "public-anon-key-value",
    });
  });

  it("throws naming missing or invalid variables without leaking values", () => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = "not-a-url";
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "";

    let thrown: unknown;
    try {
      getPublicEnv();
    } catch (error) {
      thrown = error;
    }

    expect(thrown).toBeInstanceOf(Error);
    const message = (thrown as Error).message;
    expect(message).toContain("NEXT_PUBLIC_SUPABASE_URL");
    expect(message).toContain("NEXT_PUBLIC_SUPABASE_ANON_KEY");
    expect(message).not.toContain("not-a-url");
  });

  it("throws naming missing variables when unset", () => {
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

    expect(() => getPublicEnv()).toThrow(/NEXT_PUBLIC_SUPABASE_URL.*NEXT_PUBLIC_SUPABASE_ANON_KEY/);
  });
});

describe("getSupabaseAdminEnv", () => {
  it("returns validated admin Supabase configuration when set", () => {
    expect(getSupabaseAdminEnv()).toEqual({
      supabaseUrl: "http://127.0.0.1:54321",
      serviceRoleKey: "super-secret-service-role-key",
    });
  });

  it("throws naming SUPABASE_SERVICE_ROLE_KEY when missing and never echoes secrets", () => {
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;

    expect(() => getSupabaseAdminEnv()).toThrow(/SUPABASE_SERVICE_ROLE_KEY/);

    process.env.NEXT_PUBLIC_SUPABASE_URL = "invalid-url";
    process.env.SUPABASE_SERVICE_ROLE_KEY = "top-secret-key-123";
    let thrown: unknown;
    try {
      getSupabaseAdminEnv();
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeInstanceOf(Error);
    expect((thrown as Error).message).toContain("NEXT_PUBLIC_SUPABASE_URL");
    expect((thrown as Error).message).not.toContain("top-secret-key-123");
  });
});

describe("getAppOrigin", () => {
  it("accepts https origins and localhost/127.0.0.1 http origins", () => {
    expect(getAppOrigin("https://cert-tracker.example.com").origin).toBe("https://cert-tracker.example.com");
    expect(getAppOrigin("https://cert-tracker.example.com/dashboard?x=1").origin).toBe("https://cert-tracker.example.com");
    expect(getAppOrigin("  https://cert-tracker.example.com/path  ").origin).toBe("https://cert-tracker.example.com");
    expect(getAppOrigin("http://localhost:5171").origin).toBe("http://localhost:5171");
    expect(getAppOrigin("http://127.0.0.1:3000").origin).toBe("http://127.0.0.1:3000");
  });

  it("reads process.env.APP_URL by default", () => {
    process.env.APP_URL = "https://app.certtracker.example";
    expect(getAppOrigin().origin).toBe("https://app.certtracker.example");
  });

  it.each([
    undefined,
    "",
    "not-a-url",
    "javascript:alert(1)",
    "http://example.com",
    "http://localhost.evil.com",
    "http://127.0.0.1.evil.com",
    "ftp://example.com",
    "https://user:pass@example.com",
  ])("falls back to http://localhost:3000 for unsafe or missing APP_URL (%s)", (raw) => {
    expect(getAppOrigin(raw).origin).toBe("http://localhost:3000");
  });
});
