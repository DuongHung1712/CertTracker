import { getCurrentUser } from "@/features/auth/queries";
import { listMemberCareers } from "@/features/career/queries";
import { learningExportRows, recordsToCsv, recordsToXlsx, withCareerColumns, type ExportRow } from "@/features/export/records-export";
import { listLearningItems } from "@/features/learning/queries";
import { listRecords } from "@/features/records/queries";
import { todayVn } from "@/lib/dates";
import { forwardToBackend } from "@/lib/backend/forward";

// Node.js runtime (default): the xlsx writer is not edge-safe.
export const maxDuration = 60;

const XLSX_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

export async function GET(request: Request) {
  const forwarded = await forwardToBackend(request);
  if (forwarded) return forwarded;

  // Validate the cheap input first: no auth or DB work for a malformed request.
  const format = new URL(request.url).searchParams.get("format");
  if (format !== "csv" && format !== "xlsx") return new Response("Invalid format.", { status: 400 });
  // Early exit only — RLS (through listRecords' user-scoped client) decides which rows come back.
  if (!(await getCurrentUser())) return new Response("Not signed in.", { status: 401 });

  let rows: ExportRow[];
  try {
    // admin: all, manager: their teams (+ own), member: own. The career profiles follow the same members RLS.
    const [records, careers, items] = await Promise.all([listRecords(), listMemberCareers(), listLearningItems()]);
    // Certificates, then the open learning items (decision #72); the Item type column tells them apart.
    rows = [...withCareerColumns(records, careers), ...learningExportRows(items, careers)];
  } catch (error) {
    // Includes fetchAllRows refusing to truncate at its row cap: an incomplete export must never look complete.
    console.error("export: could not load records", error);
    return new Response("Could not export the data. Try again.", { status: 500 });
  }
  const headers = {
    "Content-Disposition": `attachment; filename="certtracker-certificates-${todayVn()}.${format}"`,
    "Cache-Control": "no-store",
    "Content-Type": format === "csv" ? "text/csv; charset=utf-8" : XLSX_TYPE,
  };
  return new Response(format === "csv" ? recordsToCsv(rows) : recordsToXlsx(rows), { headers });
}
