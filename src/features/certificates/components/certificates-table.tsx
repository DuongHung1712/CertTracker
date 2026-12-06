"use client";

import { useMemo, useState } from "react";
import type { ColumnDef } from "@tanstack/react-table";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { AddButton } from "@/components/data/add-button";
import { DataTable } from "@/components/data/data-table";
import { TruncatedCell } from "@/components/data/truncated-cell";
import { EmptyState } from "@/components/data/empty-state";
import { ExternalLinkCell } from "@/components/data/external-link-cell";
import { FilterBar } from "@/components/data/filter-bar";
import { rowActionsColumn } from "@/components/data/row-actions-column";
import { useConfirmedDelete } from "@/components/data/use-confirmed-delete";
import { OptionSelect, type SelectOption } from "@/components/option-select";
import { CATALOGUE_STATUS_LABEL, CatalogueStatusBadge } from "@/components/status/record-status";
import { Badge } from "@/components/ui/badge";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { toast } from "sonner";
import { approveCertificate, deleteCertificate, rejectCertificate } from "@/features/certificates/actions";
import { CERTIFICATE_ADD_NEUTRAL_LABEL, CERTIFICATE_KIND_LABEL, CERTIFICATE_KIND_NOUN, CERTIFICATE_KINDS, certificateDeleteHint } from "@/features/certificates/schema";
import { CertificateSheet } from "@/features/certificates/components/certificate-sheet";
import type { CertificateRow } from "@/features/certificates/queries";
import { pluralize } from "@/lib/plural";
import { foldText } from "@/lib/text";

const ALL = "all";
const STATUS_FILTER: SelectOption[] = [
  { id: ALL, name: "All statuses" },
  { id: "pending", name: CATALOGUE_STATUS_LABEL.pending },
  { id: "approved", name: CATALOGUE_STATUS_LABEL.approved },
  { id: "rejected", name: CATALOGUE_STATUS_LABEL.rejected },
];
const KIND_FILTER: SelectOption[] = [
  { id: ALL, name: "All kinds" },
  ...CERTIFICATE_KINDS.map((kind) => ({ id: kind, name: CERTIFICATE_KIND_LABEL[kind] })),
];

const NO_CERT_TYPES_OR_PROVIDERS_HINT = "Add a certificate type and a provider first.";

/** Completions name the course that grants them; exams are independent of courses. */
function courseCellText(row: CertificateRow): string | null {
  return row.kind === "completion" && row.courseName ? `Granted by: ${row.courseName}` : null;
}

function toCertificateInput(row: CertificateRow) {
  return {
    id: row.id,
    kind: row.kind,
    name: row.name,
    certTypeId: row.certTypeId ?? "",
    providerId: row.providerId ?? "",
    level: row.level ?? "",
    validityMonths: row.validityMonths,
    url: row.url,
    courseId: row.courseId,
  };
}

export function CertificatesTable({
  certificates,
  certTypes,
  providers,
  courses,
  hasCourses,
  canManage,
  initialSearch = "",
}: {
  certificates: CertificateRow[];
  certTypes: SelectOption[];
  providers: SelectOption[];
  /** Courses that grant nothing yet; the table adds back the one the edited completion already uses. */
  courses: SelectOption[];
  hasCourses: boolean;
  canManage: boolean;
  /** Starting value of the search box (Data Quality links here with ?search=<name>). */
  initialSearch?: string;
}) {
  const [search, setSearch] = useState(initialSearch);
  const [statusFilter, setStatusFilter] = useState(ALL);
  const [kindFilter, setKindFilter] = useState(ALL);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [editing, setEditing] = useState<CertificateRow | null>(null);
  const [rejecting, setRejecting] = useState<CertificateRow | null>(null);
  const [rejectPending, setRejectPending] = useState(false);
  const removal = useConfirmedDelete<CertificateRow>({
    remove: (certificate) => deleteCertificate({ id: certificate.id }),
    successMessage: (certificate) => `Deleted ${CERTIFICATE_KIND_NOUN[certificate.kind]} ${certificate.name}`,
  });

  const rows = useMemo(() => {
    const query = foldText(search);
    return certificates.filter((c) => {
      if (statusFilter !== ALL && c.catalogueStatus !== statusFilter) return false;
      if (kindFilter !== ALL && c.kind !== kindFilter) return false;
      if (!query) return true;
      return foldText(`${c.name} ${c.providerName} ${c.certTypeName} ${c.courseName ?? ""}`).includes(query);
    });
  }, [certificates, search, statusFilter, kindFilter]);

  const columns: ColumnDef<CertificateRow, unknown>[] = [
    {
      accessorKey: "name",
      header: "Name",
      cell: ({ row }) => (
        <div className="flex items-center gap-1.5 min-w-0">
          <TruncatedCell text={row.original.name} />
          <CatalogueStatusBadge status={row.original.catalogueStatus} />
        </div>
      ),
    },
    {
      accessorKey: "kind",
      header: "Kind",
      cell: ({ row }) => (
        <Badge variant="secondary" className="rounded-sm">
          {CERTIFICATE_KIND_LABEL[row.original.kind]}
        </Badge>
      ),
    },
    { accessorKey: "certTypeName", header: "Type", cell: ({ row }) => <TruncatedCell text={row.original.certTypeName} /> },
    { accessorKey: "providerName", header: "Provider", cell: ({ row }) => <TruncatedCell text={row.original.providerName} /> },
    { accessorKey: "level", header: "Level", cell: ({ row }) => <TruncatedCell text={row.original.level ?? "—"} /> },
    {
      accessorKey: "validityMonths",
      header: "Validity",
      sortDescFirst: false,
      sortingFn: (a, b, columnId) => {
        const x = a.getValue<number | null>(columnId);
        const y = b.getValue<number | null>(columnId);
        if (x === y) return 0;
        if (x === null) return 1;
        if (y === null) return -1;
        return x - y;
      },
      cell: ({ row }) => (row.original.validityMonths ? pluralize(row.original.validityMonths, "month") : "No expiry"),
    },
    {
      accessorKey: "url",
      header: "Link",
      enableSorting: false,
      cell: ({ row }) => <ExternalLinkCell url={row.original.url} label={`Open link for ${row.original.name}`} />,
    },
    {
      id: "course",
      header: "Course",
      enableSorting: false,
      cell: ({ row }) => {
        const text = courseCellText(row.original);
        return text ? <TruncatedCell text={text} /> : <span className="text-muted-foreground">—</span>;
      },
    },
    ...(canManage
      ? [
          rowActionsColumn<CertificateRow>({
            rowLabel: (row) => row.name,
            extraItems: (row) =>
              row.catalogueStatus === "pending" ? (
                <>
                  <DropdownMenuItem
                    onClick={async () => {
                      const res = await approveCertificate({ id: row.id });
                      if (!res.ok) {
                        toast.error(res.error, { duration: Infinity });
                      } else {
                        toast.success(`Approved ${row.name}`);
                      }
                    }}
                  >
                    Approve
                  </DropdownMenuItem>
                  <DropdownMenuItem variant="destructive" onClick={() => setRejecting(row)}>
                    Reject
                  </DropdownMenuItem>
                </>
              ) : null,
            onEdit: (row) => {
              setEditing(row);
              setSheetOpen(true);
            },
            onDelete: removal.request,
          }),
        ]
      : []),
  ];

  const removalNoun = removal.target ? CERTIFICATE_KIND_NOUN[removal.target.kind] : "";
  const canAdd = certTypes.length > 0 && providers.length > 0;
  const grantingCourses = editing?.courseId
    ? [...courses, { id: editing.courseId, name: editing.courseName ?? "" }]
    : courses;

  return (
    <div className="flex flex-col gap-3">
      <FilterBar
        search={search}
        onSearchChange={setSearch}
        searchPlaceholder="Search exam and course certificates…"
        hasActiveFilters={search.length > 0 || statusFilter !== ALL || kindFilter !== ALL}
        onClear={() => {
          setSearch("");
          setStatusFilter(ALL);
          setKindFilter(ALL);
        }}
      >
        <div className="w-40">
          <OptionSelect id="catalogue-cert-kind-filter" value={kindFilter} onChange={setKindFilter} options={KIND_FILTER} placeholder="Kind" />
        </div>
        {canManage && (
          <div className="w-44">
            <OptionSelect id="catalogue-cert-status-filter" value={statusFilter} onChange={setStatusFilter} options={STATUS_FILTER} placeholder="Status" />
          </div>
        )}
        {canManage && (
          <AddButton
            label={CERTIFICATE_ADD_NEUTRAL_LABEL}
            blockedReason={canAdd ? undefined : NO_CERT_TYPES_OR_PROVIDERS_HINT}
            onClick={() => {
              setEditing(null);
              setSheetOpen(true);
            }}
          />
        )}
      </FilterBar>
      <DataTable
        columns={columns}
        data={rows}
        getRowId={(row) => row.id}
        empty={
          certificates.length === 0 ? (
            <EmptyState
              title="Nothing here yet"
              description={canManage ? "Add the first exam certificate or course certificate members can hold." : "Nothing is available yet."}
            />
          ) : (
            <EmptyState title="Nothing found" description="Try a different search or clear the filters." />
          )
        }
      />
      {canManage && (
        <>
          <CertificateSheet
            open={sheetOpen}
            onOpenChange={setSheetOpen}
            editing={editing ? toCertificateInput(editing) : null}
            certTypes={certTypes}
            providers={providers}
            courses={grantingCourses}
            hasCourses={hasCourses}
          />
          <ConfirmDialog
            open={!!removal.target}
            onOpenChange={(open) => !open && removal.cancel()}
            title={`Delete ${removalNoun} ${removal.target?.name}?`}
            description={removal.target ? certificateDeleteHint(removal.target.kind) : ""}
            confirmLabel={`Delete ${removalNoun}`}
            pendingLabel="Deleting…"
            pending={removal.pending}
            onConfirm={removal.confirm}
          />
          <ConfirmDialog
            open={rejecting !== null}
            onOpenChange={(open) => !open && setRejecting(null)}
            title={`Reject ${rejecting?.name ?? "this proposal"}?`}
            description="Members who already picked it keep their items, but it no longer counts. It cannot be undone here."
            variant="destructive"
            confirmLabel="Reject"
            pendingLabel="Rejecting…"
            pending={rejectPending}
            onConfirm={async () => {
              if (!rejecting) return;
              setRejectPending(true);
              const res = await rejectCertificate({ id: rejecting.id });
              setRejectPending(false);
              if (!res.ok) toast.error(res.error, { duration: Infinity });
              else toast.success(`Rejected ${rejecting.name}`);
              setRejecting(null);
            }}
          />
        </>
      )}
    </div>
  );
}
