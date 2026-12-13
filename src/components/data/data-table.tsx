"use client";

import {
  getCoreRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  useReactTable,
  flexRender,
  type ColumnDef,
  type OnChangeFn,
  type RowSelectionState,
  type SortingState,
} from "@tanstack/react-table";
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronLeft, ChevronRight } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { EmptyState } from "@/components/data/empty-state";
import { pageRangeLabel } from "@/components/data/pagination";
import { cn } from "@/lib/utils";

export type DataTableProps<TData, TValue> = {
  columns: ColumnDef<TData, TValue>[];
  data: TData[];
  isLoading?: boolean;
  error?: string | null;
  empty?: React.ReactNode;
  pageSize?: number;
  getRowId?: (row: TData, index: number) => string;
  /** Controlled row selection (keyed by `getRowId`); columns read it through `table`/`row` in their header/cell. */
  rowSelection?: RowSelectionState;
  onRowSelectionChange?: OnChangeFn<RowSelectionState>;
  /** Mouse shortcut for a row's main action; clicks on buttons, links and inputs inside the row are ignored. */
  onRowClick?: (row: TData) => void;
};

declare module "@tanstack/react-table" {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  interface ColumnMeta<TData, TValue> {
    align?: "left" | "right" | "center";
    /** Extra classes for the header and body cells, e.g. `hidden xl:table-cell` for a column that narrow screens drop. */
    className?: string;
    /** Extra classes for body cells only, e.g. a background that must not repaint the header. */
    cellClassName?: string;
  }
}

// Sorts Vietnamese names correctly by default (d-stroke between d and e,
// diacritics ignored) and compares numbers numerically. A column with its own meaning
// of "order" — e.g. an expiry column that should sort by days left, not by
// the English `expiry_status` string — passes its own `sortingFn` to
// override this.
const viCollator = new Intl.Collator("vi", { numeric: true, sensitivity: "base" });

function defaultSortingFn(rowA: { getValue: (id: string) => unknown }, rowB: { getValue: (id: string) => unknown }, columnId: string) {
  const a = rowA.getValue(columnId);
  const b = rowB.getValue(columnId);
  if (typeof a === "number" && typeof b === "number") return a - b;
  return viCollator.compare(String(a ?? ""), String(b ?? ""));
}

export function DataTable<TData, TValue>({
  columns,
  data,
  isLoading = false,
  error = null,
  empty,
  pageSize = 25,
  getRowId,
  rowSelection,
  onRowSelectionChange,
  onRowClick,
}: DataTableProps<TData, TValue>) {
  const [sorting, setSorting] = useState<SortingState>([]);
  const table = useReactTable({
    data,
    columns,
    getRowId,
    state: { sorting, ...(rowSelection ? { rowSelection } : {}) },
    onRowSelectionChange,
    onSortingChange: setSorting,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
    initialState: { pagination: { pageIndex: 0, pageSize } },
    defaultColumn: { sortingFn: defaultSortingFn },
  });

  const columnCount = table.getVisibleLeafColumns().length;
  const rows = table.getRowModel().rows;
  const { pageIndex, pageSize: currentPageSize } = table.getState().pagination;
  const totalRows = table.getPrePaginationRowModel().rows.length;
  const showFooter = !isLoading && !error;
  const showPaginationButtons = table.getPageCount() > 1;

  return (
    <div className="flex flex-col gap-2">
      {/*
       * A single scroll container (Table's own `overflow-x-auto`, from
       * ui/table.tsx) — the design was to also stick the header while
       * scrolling, but that needs a bounded-height frame (awkward on
       * mobile) and was dropped; `overflow-hidden` here only clips the
       * table's square corners to this box's rounded ones.
       */}
      <div className="overflow-hidden rounded-lg border bg-card">
        <Table className="text-table tabular-nums">
          <TableHeader>
            {table.getHeaderGroups().map((group) => (
              <TableRow key={group.id} className="hover:bg-transparent">
                {group.headers.map((header) => {
                  const sorted = header.column.getIsSorted();
                  const SortIcon = sorted === "asc" ? ArrowUp : sorted === "desc" ? ArrowDown : ArrowUpDown;
                  const meta = header.column.columnDef.meta;
                  const alignClass =
                    meta?.align === "right"
                      ? "text-right"
                      : meta?.align === "center"
                        ? "text-center"
                        : "text-left";
                  return (
                    <TableHead
                      key={header.id}
                      aria-sort={sorted === "asc" ? "ascending" : sorted === "desc" ? "descending" : undefined}
                      className={cn(
                        "h-8 bg-muted px-2.5 text-label uppercase text-muted-foreground first:sticky first:left-0 first:z-[1]",
                        alignClass,
                        meta?.className,
                      )}
                    >
                      {header.isPlaceholder ? null : header.column.getCanSort() ? (
                        <button
                          type="button"
                          onClick={header.column.getToggleSortingHandler()}
                          className={cn(
                            "inline-flex min-h-8 items-center gap-1 uppercase transition-colors hover:text-foreground",
                            meta?.align === "right" && "justify-end w-full",
                          )}
                        >
                          {flexRender(header.column.columnDef.header, header.getContext())}
                          <SortIcon aria-hidden className="size-3.5" />
                        </button>
                      ) : (
                        flexRender(header.column.columnDef.header, header.getContext())
                      )}
                    </TableHead>
                  );
                })}
              </TableRow>
            ))}
          </TableHeader>
          <TableBody>
            {error ? (
              <TableRow className="hover:bg-transparent">
                <TableCell
                  colSpan={columnCount}
                  role="alert"
                  className="px-2.5 py-6 text-center whitespace-normal text-destructive"
                >
                  {error}
                </TableCell>
              </TableRow>
            ) : isLoading ? (
              <>
                <TableRow className="sr-only">
                  <TableCell colSpan={columnCount}>Loading…</TableCell>
                </TableRow>
                {Array.from({ length: 5 }, (_, i) => (
                  <TableRow key={`skeleton-${i}`} aria-hidden className="hover:bg-transparent">
                    <TableCell colSpan={columnCount} className="h-8 px-2.5 py-1">
                      <Skeleton className="h-4 w-full motion-reduce:animate-none" />
                    </TableCell>
                  </TableRow>
                ))}
              </>
            ) : rows.length === 0 ? (
              <TableRow className="hover:bg-transparent">
                <TableCell colSpan={columnCount} className="whitespace-normal">
                  {empty ?? <EmptyState title="Nothing to show" />}
                </TableCell>
              </TableRow>
            ) : (
              rows.map((row) => (
                <TableRow
                  key={row.id}
                  className={cn("group h-8 hover:bg-accent", onRowClick && "cursor-pointer")}
                  onClick={
                    onRowClick
                      ? (event) => {
                          // Menus and their backdrop render in a portal but still bubble here through the React tree;
                          // a target outside this row's DOM is never a click on the row.
                          if (!event.currentTarget.contains(event.target as Node)) return;
                          const target = event.target as HTMLElement;
                          if (target.closest("button,a,input,label,[role=menuitem],[role=checkbox],[data-select-cell]")) return;
                          // A drag that ends a text selection is not a click on the row.
                          if (window.getSelection()?.toString()) return;
                          onRowClick(row.original);
                        }
                      : undefined
                  }
                >
                  {row.getVisibleCells().map((cell) => {
                    const meta = cell.column.columnDef.meta;
                    const alignClass =
                      meta?.align === "right"
                        ? "text-right"
                        : meta?.align === "center"
                          ? "text-center"
                          : "text-left";
                    return (
                      <TableCell
                        key={cell.id}
                        data-select-cell={cell.column.id === "select" ? "" : undefined}
                        className={cn(
                          "px-2.5 py-1 transition-colors first:sticky first:left-0 first:z-[1] first:bg-card group-hover:first:bg-accent",
                          alignClass,
                          meta?.className,
                          meta?.cellClassName,
                        )}
                      >
                        {flexRender(cell.column.columnDef.cell, cell.getContext())}
                      </TableCell>
                    );
                  })}
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>
      {showFooter && (
        <div className="flex items-center justify-end gap-2 text-caption text-muted-foreground">
          <span className="tabular-nums">{pageRangeLabel(pageIndex, currentPageSize, totalRows)}</span>
          {showPaginationButtons && (
            <>
              <Tooltip>
                <TooltipTrigger
                  render={
                    <Button
                      variant="outline"
                      size="icon-sm"
                      aria-label="Previous page"
                      onClick={() => table.previousPage()}
                      disabled={!table.getCanPreviousPage()}
                    >
                      <ChevronLeft aria-hidden />
                    </Button>
                  }
                />
                <TooltipContent side="top">Previous page</TooltipContent>
              </Tooltip>
              <Tooltip>
                <TooltipTrigger
                  render={
                    <Button
                      variant="outline"
                      size="icon-sm"
                      aria-label="Next page"
                      onClick={() => table.nextPage()}
                      disabled={!table.getCanNextPage()}
                    >
                      <ChevronRight aria-hidden />
                    </Button>
                  }
                />
                <TooltipContent side="top">Next page</TooltipContent>
              </Tooltip>
            </>
          )}
        </div>
      )}
    </div>
  );
}
