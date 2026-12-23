import { handleCron } from "@/features/notifications/handler";
import { createAdminClient } from "@/lib/supabase/admin";
import { forwardToBackend } from "@/lib/backend/forward";

// Sending is sequential and paced (Resend: 2 req/s); the handler stops claiming new recipients after 50 s.
export const maxDuration = 60;
export const dynamic = "force-dynamic";

// Vercel Cron issues GET. Only GET is exported, so any other method gets 405 from Next.
export async function GET(request: Request) {
  const forwarded = await forwardToBackend(request, { auth: "passthrough" });
  if (forwarded) return forwarded;

  return handleCron(request, "monthly-report", { createClient: createAdminClient });
}
