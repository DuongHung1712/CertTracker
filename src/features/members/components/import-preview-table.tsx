import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { MemberImportRow } from "@/features/members/import-plan";

const RESULT_LABEL = { create: "Create", skip: "Skipped", error: "Error" } as const;

export function ImportPreviewTable({ rows }: { rows: MemberImportRow[] }) {
  return (
    <div className="relative max-h-72 overflow-auto overscroll-contain scroll-pt-10 rounded-lg border border-border">
      <Table containerClassName="overflow-visible" className="border-separate border-spacing-0">
        <TableHeader className="[&_tr]:border-b-0">
          <TableRow className="border-b-0 hover:bg-transparent">
            <TableHead className="sticky top-0 z-10 border-b border-border bg-muted shadow-[0_-4px_0_var(--muted)]">Line</TableHead>
            <TableHead className="sticky top-0 z-10 border-b border-border bg-muted shadow-[0_-4px_0_var(--muted)]">Name</TableHead>
            <TableHead className="sticky top-0 z-10 border-b border-border bg-muted shadow-[0_-4px_0_var(--muted)]">Email</TableHead>
            <TableHead className="sticky top-0 z-10 border-b border-border bg-muted shadow-[0_-4px_0_var(--muted)]">Team</TableHead>
            <TableHead className="sticky top-0 z-10 border-b border-border bg-muted shadow-[0_-4px_0_var(--muted)]">Career role</TableHead>
            <TableHead className="sticky top-0 z-10 border-b border-border bg-muted shadow-[0_-4px_0_var(--muted)]">Result</TableHead>
            <TableHead className="sticky top-0 z-10 border-b border-border bg-muted shadow-[0_-4px_0_var(--muted)]">Messages</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody className="[&_td]:border-b [&_td]:border-border [&_tr:last-child_td]:border-b-0">
          {rows.map((row) => (
            <TableRow key={row.line}>
              <TableCell className="tabular-nums">{row.line}</TableCell>
              <TableCell>{row.fullName ?? "—"}</TableCell>
              <TableCell>{row.email ?? "—"}</TableCell>
              <TableCell>{row.teamName ?? "—"}</TableCell>
              <TableCell>{row.careerRoleName ?? "—"}</TableCell>
              <TableCell className={row.action === "error" ? "text-destructive" : undefined}>{RESULT_LABEL[row.action]}</TableCell>
              <TableCell className="whitespace-normal">{row.action === "skip" ? "Already a member" : row.messages.join("; ")}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}
