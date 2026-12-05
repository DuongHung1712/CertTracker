// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { EntityCombobox, type ComboboxOption } from "@/components/entity-combobox";

const OPTIONS: ComboboxOption[] = [
  { id: "a", label: "AWS Solutions Architect Associate · Exam" },
  { id: "n", label: "NVIDIA Generative AI LLMs · Exam" },
];

const field = (options: ComboboxOption[]) => (
  <EntityCombobox id="certificate" value="a" onChange={() => {}} options={options} placeholder="Choose" emptyText="None" />
);

afterEach(cleanup);

describe("EntityCombobox", () => {
  it("keeps the typed query when the page passes a fresh copy of the options", async () => {
    const { rerender } = render(field(OPTIONS));
    const input = screen.getByRole<HTMLInputElement>("combobox");
    await userEvent.clear(input);
    await userEvent.type(input, "nvidia");
    expect(input.value).toBe("nvidia");

    // A Realtime refresh re-renders the page with new option objects that hold the same data.
    rerender(field(OPTIONS.map((option) => ({ ...option }))));
    expect(input.value).toBe("nvidia");
  });

  it("shows the label of the selected option when closed", () => {
    render(field(OPTIONS));
    expect(screen.getByRole<HTMLInputElement>("combobox").value).toBe("AWS Solutions Architect Associate · Exam");
  });

  it("lists grouped options under their headings and still filters across groups", async () => {
    const grouped: ComboboxOption[] = [
      { id: "a", label: "AWS Associate", group: "Exam certificates" },
      { id: "c", label: "Intro to LLMs", group: "Course certificates" },
      { id: "n", label: "NVIDIA Associate", group: "Exam certificates" },
    ];
    render(
      <EntityCombobox id="certificate" value="" onChange={() => {}} options={grouped} placeholder="Choose" emptyText="None" />,
    );
    const input = screen.getByRole("combobox");
    await userEvent.click(input);
    expect(screen.getByText("Exam certificates")).toBeTruthy();
    expect(screen.getByText("Course certificates")).toBeTruthy();
    expect(screen.getAllByRole("option")).toHaveLength(3);

    await userEvent.type(input, "llms");
    expect(screen.getAllByRole("option").map((option) => option.textContent)).toEqual(["Intro to LLMs"]);
    expect(screen.queryByText("Exam certificates")).toBeNull();
  });

  it("closes only the popup on Escape when open, and bubbles Escape without clearing when closed", async () => {
    const onChange = vi.fn();
    const onParentEscape = vi.fn();
    render(
      <div onKeyDown={(e) => { if (e.key === "Escape") onParentEscape(); }}>
        <EntityCombobox id="certificate" value="a" onChange={onChange} options={OPTIONS} placeholder="Choose" emptyText="None" />
      </div>,
    );
    const input = screen.getByRole<HTMLInputElement>("combobox");

    // Open popup -> first Escape closes popup only (does not bubble to parent or clear value)
    await userEvent.click(input);
    expect(screen.getAllByRole("option")).toHaveLength(2);
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("option")).toBeNull();
    expect(onChange).not.toHaveBeenCalled();
    expect(onParentEscape).not.toHaveBeenCalled();
    expect(input.value).toBe("AWS Solutions Architect Associate · Exam");

    // Popup is now closed -> second Escape bubbles to parent without clearing value
    await userEvent.keyboard("{Escape}");
    expect(onChange).not.toHaveBeenCalled();
    expect(onParentEscape).toHaveBeenCalledTimes(1);
    expect(input.value).toBe("AWS Solutions Architect Associate · Exam");
  });
});
