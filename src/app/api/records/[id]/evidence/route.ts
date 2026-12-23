import { NextResponse } from "next/server";
import { idSchema } from "@/features/records/schema";
import { isOwnEvidencePath } from "@/lib/storage/evidence";
import { createSupabaseStorage } from "@/lib/storage/supabase-storage";
import { createClient } from "@/lib/supabase/server";
import { forwardToBackend } from "@/lib/backend/forward";

const notFound = () => new NextResponse("Evidence not found.", { status: 404 });

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const forwarded = await forwardToBackend(request);
  if (forwarded) return forwarded;

  const parsed = idSchema.safeParse(await params);
  if (!parsed.success) return notFound();
  const supabase = await createClient();
  // RLS: a record the user cannot see reads as "not found" — no distinction is leaked.
  const { data } = await supabase
    .from("training_records")
    .select("member_id, evidence_path")
    .eq("id", parsed.data.id)
    .maybeSingle();
  if (!data?.evidence_path || !isOwnEvidencePath(data.member_id, parsed.data.id, data.evidence_path)) return notFound();
  try {
    const url = await createSupabaseStorage(supabase).getSignedUrl(data.evidence_path, 60);
    return NextResponse.redirect(url, { status: 307, headers: { "Cache-Control": "no-store" } });
  } catch {
    return notFound();
  }
}
