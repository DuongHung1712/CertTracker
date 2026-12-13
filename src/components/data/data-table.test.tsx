// @vitest-environment jsdom
import type { ColumnDef } from "@tanstack/react-table";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createPortal } from "react-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DataTable } from "@/components/data/data-table";

type Row = { id: string; name: string };

// The portalled <div> stands in for a menu popup or its backdrop: rendered inside the cell by React,
// but placed outside the table in the DOM.
const columns: ColumnDef<Row, unknown>[] = [
  {
    accessorKey: "name",
    header: "Name",
    cell: ({ row }) => (
      <span>
        {row.original.name}
        {createPortal(<div data-testid="portalled">menu popup</div>, document.body)}
      </span>
    ),
  },
];

afterEach(cleanup);

describe("DataTable row click", () => {
  const setup = () => {
    const onRowClick = vi.fn();
    render(<DataTable columns={columns} data={[{ id: "1", name: "Row one" }]} getRowId={(row) => row.id} onRowClick={onRowClick} />);
    return onRowClick;
  };

  it("opens the row when its own cell is clicked", async () => {
    const onRowClick = setup();
    await userEvent.click(screen.getByText("Row one"));
    expect(onRowClick).toHaveBeenCalledWith({ id: "1", name: "Row one" });
  });

  it("ignores clicks on portalled content that bubbles through the React tree", async () => {
    const onRowClick = setup();
    await userEvent.click(screen.getByTestId("portalled"));
    expect(onRowClick).not.toHaveBeenCalled();
  });
});

describe("DataTable pagination", () => {
  const simpleColumns: ColumnDef<Row, unknown>[] = [{ accessorKey: "name", header: "Name" }];
  const rows = (count: number): Row[] => Array.from({ length: count }, (_, i) => ({ id: String(i + 1), name: `Row ${i + 1}` }));

  it("hides Previous/Next buttons when total rows <= pageSize and keeps the range label", () => {
    render(<DataTable columns={simpleColumns} data={rows(2)} pageSize={2} getRowId={(row) => row.id} />);
    expect(screen.getByText("1–2 of 2")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Previous page" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Next page" })).toBeNull();
  });

  it("shows Previous/Next buttons when total rows > pageSize and toggles disabled states across pages", async () => {
    render(<DataTable columns={simpleColumns} data={rows(3)} pageSize={2} getRowId={(row) => row.id} />);
    expect(screen.getByText("1–2 of 3")).toBeTruthy();
    const prev = screen.getByRole("button", { name: "Previous page" }) as HTMLButtonElement;
    const next = screen.getByRole("button", { name: "Next page" }) as HTMLButtonElement;
    expect(prev.disabled).toBe(true);
    expect(next.disabled).toBe(false);

    await userEvent.click(next);
    expect(screen.getByText("3–3 of 3")).toBeTruthy();
    expect(prev.disabled).toBe(false);
    expect(next.disabled).toBe(true);
  });
});
