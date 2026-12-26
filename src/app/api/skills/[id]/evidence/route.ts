import { NextResponse } from "next/server";
import { z } from "zod";
import { createSupabaseStorage } from "@/lib/storage/supabase-storage";
import { createClient } from "@/lib/supabase/server";
import { forwardToBackend } from "@/lib/backend/forward";

const idSchema = z.object({ id: z.guid() });
const SIGNED_URL_TTL_SECONDS = 60;
const notFound = () => new NextResponse("Evidence not found.", { status: 404 });

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const forwarded = await forwardToBackend(request);
  if (forwarded) return forwarded;

  const parsed = idSchema.safeParse(await params);
  if (!parsed.success) return notFound();

  const supabase = await createClient();
  // RLS: a member_skills row the user cannot see reads as "not found" — no distinction is leaked.
  const { data } = await supabase
    .from("member_skills")
    .select("member_id, evidence_path")
    .eq("id", parsed.data.id)
    .maybeSingle();

  if (!data?.evidence_path) return notFound();
  // Defence in depth with member_skills_evidence_path_check: only sign keys under this row's own folder.
  if (!data.evidence_path.startsWith(`${data.member_id}/skills/${parsed.data.id}/`)) return notFound();

  try {
    const url = await createSupabaseStorage(supabase).getSignedUrl(data.evidence_path, SIGNED_URL_TTL_SECONDS);
    return NextResponse.redirect(url, { status: 307, headers: { "Cache-Control": "no-store" } });
  } catch {
    return notFound();
  }
}
