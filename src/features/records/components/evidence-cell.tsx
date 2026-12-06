import { FileCheck, Link2, TriangleAlert } from "lucide-react";
import type { RecordRow } from "@/features/records/queries";

const LINK_CLASS =
  "inline-flex min-h-6 items-center gap-1 rounded-md px-1.5 py-0.5 text-caption font-medium text-foreground transition-colors hover:bg-accent hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

/** Whether proof was submitted: a file (opens it), only a link (opens it), nothing on a completed row (a gap), or n/a. */
export function EvidenceCell({ record }: { record: Pick<RecordRow, "id" | "hasEvidence" | "certificateUrl" | "status"> }) {
  if (record.hasEvidence) {
    return (
      <a
        href={`/api/records/${record.id}/evidence`}
        target="_blank"
        rel="noopener noreferrer"
        title="Evidence file attached"
        aria-label="View evidence file attached"
        className={LINK_CLASS}
      >
        <FileCheck aria-hidden className="size-3.5 shrink-0" />
        <span>View</span>
      </a>
    );
  }
  if (record.certificateUrl) {
    return (
      <a
        href={record.certificateUrl}
        target="_blank"
        rel="noopener noreferrer"
        title="Link only"
        aria-label="View link only"
        className={LINK_CLASS}
      >
        <Link2 aria-hidden className="size-3.5 shrink-0" />
        <span>View</span>
      </a>
    );
  }
  if (record.status === "done") {
    return (
      <span className="inline-flex items-center gap-1 whitespace-nowrap text-caption text-muted-foreground" title="No evidence yet">
        <TriangleAlert aria-hidden className="size-3.5 shrink-0" />
        <span>No evidence yet</span>
      </span>
    );
  }
  return (
    <span className="text-muted-foreground">
      <span aria-hidden>—</span>
      <span className="sr-only">None</span>
    </span>
  );
}
