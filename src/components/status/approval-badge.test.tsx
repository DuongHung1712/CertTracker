// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import {
  APPROVAL_LABEL,
  ApprovalBadge,
  CATALOGUE_STATUS_LABEL,
  CatalogueStatusBadge,
} from "@/components/status/record-status";

afterEach(cleanup);

describe("ApprovalBadge & shared status labels", () => {
  it("names Waiting, Approved and Returned in text from APPROVAL_LABEL", () => {
    render(
      <>
        <ApprovalBadge approval="waiting" />
        <ApprovalBadge approval="approved" />
        <ApprovalBadge approval="returned" />
      </>,
    );
    expect(screen.getByText(APPROVAL_LABEL.waiting)).toBeTruthy();
    expect(screen.getByText("Waiting for approval")).toBeTruthy();
    expect(screen.getByText(APPROVAL_LABEL.approved)).toBeTruthy();
    expect(screen.getByText(APPROVAL_LABEL.returned)).toBeTruthy();
  });

  it("shows nothing when approval is null", () => {
    const { container } = render(<ApprovalBadge approval={null} />);
    expect(container.textContent).toBe("");
  });

  it("uses CATALOGUE_STATUS_LABEL for catalogue approval states", () => {
    expect(CATALOGUE_STATUS_LABEL.pending).toBe("Awaiting admin approval");
    expect(CATALOGUE_STATUS_LABEL.approved).toBe("Approved");
    expect(CATALOGUE_STATUS_LABEL.rejected).toBe("Rejected");

    render(
      <>
        <CatalogueStatusBadge status="pending" />
        <CatalogueStatusBadge status="rejected" />
        <CatalogueStatusBadge status="approved" />
      </>,
    );
    expect(screen.getByText("Awaiting admin approval")).toBeTruthy();
    expect(screen.getByText("Rejected")).toBeTruthy();
  });
});
