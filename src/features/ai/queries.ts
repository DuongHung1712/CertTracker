import { AI_READER_FEATURE } from "@/features/ai/schema";
import { createAiGateway } from "@/lib/ai/gateway";
import { createClient } from "@/lib/supabase/server";

export type AiReaderSettings = {
  enabled: boolean;
  dailyLimit: number;
  callsToday: number;
  provider: "deepseek" | "fake" | "not-configured";
};

/** Admin only: throws on RPC failure so callers using `settle()` render `<SectionError>`; empty means feature not seeded (`null`). */
export async function getAiReaderSettings(): Promise<AiReaderSettings | null> {
  const { data, error } = await (await createClient()).rpc("get_ai_feature", { p_feature: AI_READER_FEATURE });
  if (error) throw new Error(error.message);
  const row = data?.[0];
  if (!row) return null;

  let provider: AiReaderSettings["provider"];
  try {
    provider = createAiGateway().transport;
  } catch {
    provider = "not-configured";
  }
  return { enabled: row.enabled, dailyLimit: row.daily_limit, callsToday: row.calls_today, provider };
}
