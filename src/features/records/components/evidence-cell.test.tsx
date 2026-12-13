// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { EvidenceCell } from "@/features/records/components/evidence-cell";

afterEach(cleanup);
const base = { id: "r1", hasEvidence: false, certificateUrl: null, status: "done" as const };

describe("EvidenceCell", () => {
  it("file attached: a link to the evidence with accessible name starting with View", () => {
    render(<EvidenceCell record={{ ...base, hasEvidence: true, certificateUrl: "https://x.test" }} />);
    const link = screen.getByRole("link", { name: "View evidence file attached" });
    expect(link.getAttribute("href")).toBe("/api/records/r1/evidence");
    expect(link.textContent).toContain("View");
  });
  it("link only: a link to the URL with accessible name starting with View", () => {
    render(<EvidenceCell record={{ ...base, certificateUrl: "https://x.test" }} />);
    const link = screen.getByRole("link", { name: "View link only" });
    expect(link.getAttribute("href")).toBe("https://x.test");
    expect(link.textContent).toContain("View");
  });
  it("completed without evidence: a visible No evidence yet warning without View link", () => {
    render(<EvidenceCell record={base} />);
    expect(screen.getByText("No evidence yet").className).not.toContain("sr-only");
    expect(screen.queryByRole("link")).toBeNull();
  });
  it("not completed, no evidence: none", () => {
    render(<EvidenceCell record={{ ...base, status: "in_progress" }} />);
    expect(screen.getByText("None")).toBeTruthy();
  });
});
