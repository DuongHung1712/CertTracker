"use client";

import { toast } from "sonner";
import Link from "next/link";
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
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { approveCourse, deleteCourse, rejectCourse } from "@/features/courses/actions";
import { CourseSheet } from "@/features/courses/components/course-sheet";
import { courseDeleteDescription } from "@/features/courses/schema";
import { formatMoney, type Currency } from "@/lib/money";
import { foldText } from "@/lib/text";

const ALL = "all";
const STATUS_FILTER: SelectOption[] = [
  { id: ALL, name: "All statuses" },
  { id: "pending", name: CATALOGUE_STATUS_LABEL.pending },
  { id: "approved", name: CATALOGUE_STATUS_LABEL.approved },
  { id: "rejected", name: CATALOGUE_STATUS_LABEL.rejected },
];

type Course = {
  id: string;
  name: string;
  // `courses.provider_id` is a nullable FK at the DB level (no `not null`); the form always requires one.
  providerId: string | null;
  providerName: string;
  preparesForId: string | null;
  preparesForName: string | null;
  grantsCertificateName: string | null;
  refundable: boolean;
  cost: number | null;
  costCurrency: Currency | null;
  estHours: number | null;
  url: string | null;
  refundConditions: string | null;
  /** A member's proposal waits for an admin (decision #72). */
  catalogueStatus: "approved" | "pending" | "rejected";
};

export function CoursesTable({
  courses,
  providers,
  certTypes,
  canManage,
  initialSearch = "",
}: {
  courses: Course[];
  providers: SelectOption[];
  certTypes: SelectOption[];
  canManage: boolean;
  /** Starting value of the search box (Data Quality links here with ?tab=courses&search=<name>). */
  initialSearch?: string;
}) {
  const [search, setSearch] = useState(initialSearch);
  const [statusFilter, setStatusFilter] = useState(ALL);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [editing, setEditing] = useState<Course | null>(null);
  const [rejecting, setRejecting] = useState<Course | null>(null);
  const [rejectPending, setRejectPending] = useState(false);
  const removal = useConfirmedDelete<Course>({
    remove: (course) => deleteCourse({ id: course.id }),
    successMessage: (course) => `Deleted course ${course.name}`,
  });

  async function review(course: Course, decision: "approve" | "reject") {
    // Approving also creates the completion certificate the course grants (owner default: on).
    const result = decision === "approve" ? await approveCourse({ id: course.id, grantsCompletion: true }) : await rejectCourse({ id: course.id });
    if (result.ok) toast.success(decision === "approve" ? `Approved ${course.name}` : `Rejected ${course.name}`);
    else toast.error(result.error, { duration: Infinity });
  }

  const rows = useMemo(() => {
    const q = foldText(search);
    return courses.filter((c) => {
      if (statusFilter !== ALL && c.catalogueStatus !== statusFilter) return false;
      if (!q) return true;
      return foldText(`${c.name} ${c.providerName} ${c.grantsCertificateName ?? ""}`).includes(q);
    });
  }, [courses, search, statusFilter]);

  const columns: ColumnDef<Course, unknown>[] = [
    {
      accessorKey: "name",
      header: "Name",
      cell: ({ row }) => (
        <span className="flex min-w-0 items-center gap-1.5">
          <TruncatedCell text={row.original.name} />
          <CatalogueStatusBadge status={row.original.catalogueStatus} />
        </span>
      ),
    },
    { accessorKey: "providerName", header: "Provider", cell: ({ row }) => <TruncatedCell text={row.original.providerName} /> },
    {
      accessorKey: "estHours",
      header: "Duration (hours)",
      cell: ({ row }) => row.original.estHours ?? "—",
      meta: { align: "right" },
    },
    {
      accessorKey: "cost",
      header: "Cost",
      cell: ({ row }) =>
        row.original.cost != null && row.original.costCurrency ? formatMoney(row.original.cost, row.original.costCurrency) : "—",
      meta: { align: "right" },
    },
    {
      accessorKey: "refundable",
      header: "Refundable",
      cell: ({ row }) =>
        row.original.refundable ? (
          <div className="flex max-w-56 flex-col items-start gap-0.5">
            <Badge variant="secondary" className="rounded-sm">
              Yes
            </Badge>
            {row.original.refundConditions && (
              <Tooltip>
                <TooltipTrigger render={<span tabIndex={0} className="max-w-full truncate text-caption text-muted-foreground" />}>
                  {row.original.refundConditions}
                </TooltipTrigger>
                <TooltipContent>{row.original.refundConditions}</TooltipContent>
              </Tooltip>
            )}
          </div>
        ) : (
          <span className="text-caption text-muted-foreground">No</span>
        ),
    },
    {
      accessorKey: "url",
      header: "Link",
      enableSorting: false,
      cell: ({ row }) => <ExternalLinkCell url={row.original.url} label={`Open link for ${row.original.name}`} />,
    },
    {
      accessorKey: "grantsCertificateName",
      header: "Grants",
      cell: ({ row }) => <TruncatedCell text={row.original.grantsCertificateName ?? "—"} />,
    },
    ...(canManage
      ? [
          rowActionsColumn<Course>({
            rowLabel: (row) => row.name,
            onEdit: (row) => {
              setEditing(row);
              setSheetOpen(true);
            },
            onDelete: removal.request,
            extraItems: (row) =>
              row.catalogueStatus === "pending" ? (
                <>
                  <DropdownMenuItem onClick={() => void review(row, "approve")}>Approve</DropdownMenuItem>
                  <DropdownMenuItem variant="destructive" onClick={() => setRejecting(row)}>Reject</DropdownMenuItem>
                </>
              ) : null,
          }),
        ]
      : []),
  ];

  return (
    <div className="flex flex-col gap-3">
      <FilterBar
        search={search}
        onSearchChange={setSearch}
        searchPlaceholder="Search name, provider, certificate…"
        hasActiveFilters={search.length > 0 || statusFilter !== ALL}
        onClear={() => {
          setSearch("");
          setStatusFilter(ALL);
        }}
      >
        {canManage && (
          <div className="w-44">
            <OptionSelect id="catalogue-course-status-filter" value={statusFilter} onChange={setStatusFilter} options={STATUS_FILTER} placeholder="Status" />
          </div>
        )}
        {canManage && (
          <AddButton
            label="Add course"
            blockedReason={providers.length === 0 ? "Add a provider first." : undefined}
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
          courses.length === 0 ? (
            <EmptyState
              title="No courses yet"
              description={
                canManage
                  ? "Add the first course to make it available as a way to study."
                  : "No courses are available yet."
              }
            />
          ) : (
            <EmptyState title="No courses found" description="Try a different search or clear the filters." />
          )
        }
      />
      {canManage && (
        <>
          <CourseSheet
            open={sheetOpen}
            onOpenChange={setSheetOpen}
            editing={
              editing
                ? {
                    id: editing.id,
                    name: editing.name,
                    providerId: editing.providerId ?? "",
                    preparesForId: editing.preparesForId,
                    refundable: editing.refundable,
                    cost: editing.cost,
                    costCurrency: editing.costCurrency,
                    estHours: editing.estHours,
                    url: editing.url,
                    refundConditions: editing.refundConditions,
                    grantsCertificateName: editing.grantsCertificateName,
                  }
                : null
            }
            providers={providers}
            certTypes={certTypes}
          />
          <ConfirmDialog
            open={!!removal.target}
            onOpenChange={(open) => !open && removal.cancel()}
            title={`Delete course ${removal.target?.name}?`}
            description={courseDeleteDescription(removal.target?.grantsCertificateName ?? null)}
            confirmLabel="Delete course"
            confirmDisabled={!!removal.target?.grantsCertificateName}
            pendingLabel="Deleting…"
            pending={removal.pending}
            onConfirm={removal.confirm}
          >
            {removal.target?.grantsCertificateName && (
              <Link href="/courses" onClick={removal.cancel} className="text-body text-primary underline underline-offset-2">
                Open the Certificates tab
              </Link>
            )}
          </ConfirmDialog>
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
              await review(rejecting, "reject");
              setRejectPending(false);
              setRejecting(null);
            }}
          />
        </>
      )}
    </div>
  );
}
