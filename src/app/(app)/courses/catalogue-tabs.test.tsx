// @vitest-environment jsdom
import { act, cleanup, render as renderDom, screen } from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CatalogueTabs } from "./catalogue-tabs";

let mockSearchParams = new URLSearchParams();
vi.mock("next/navigation", () => ({ useSearchParams: () => mockSearchParams }));

afterEach(() => {
  cleanup();
  mockSearchParams = new URLSearchParams();
});

const renderMarkup = (props: {
  pendingCertificates?: number;
  pendingCourses?: number;
  certTypes?: React.ReactNode;
  providers?: React.ReactNode;
}) => renderToStaticMarkup(<CatalogueTabs certificates={<p>c</p>} courses={<p>k</p>} {...props} />);

describe("CatalogueTabs pending counts", () => {
  it("shows how many proposals wait on each tab, with a spoken label", () => {
    const html = renderMarkup({ pendingCertificates: 1, pendingCourses: 2 });
    expect(html).toContain("awaiting admin approval");
    expect(html.match(/awaiting admin approval/g)).toHaveLength(2);
    expect(html).toMatch(/Certificates[^]*?>1</);
    expect(html).toMatch(/Courses[^]*?>2</);
  });

  it("shows nothing at zero or when the viewer is not an admin", () => {
    expect(renderMarkup({})).not.toContain("awaiting admin approval");
    expect(renderMarkup({ pendingCertificates: 0, pendingCourses: 0 })).not.toContain("awaiting admin approval");
  });

  it("shows Certificate types and Providers tabs only when provided (Admin)", () => {
    const nonAdmin = renderMarkup({});
    expect(nonAdmin).not.toContain("Certificate types");
    expect(nonAdmin).not.toContain("Providers");

    const admin = renderMarkup({ certTypes: <p>t</p>, providers: <p>p</p> });
    expect(admin).toContain("Certificate types");
    expect(admin).toContain("Providers");
  });
});

describe("CatalogueTabs scrollable tab strip (P1-12)", () => {
  it("renders only 2 tabs for non-admin and hides scroll arrows when tabs do not overflow (EC-4)", () => {
    renderDom(<CatalogueTabs certificates={<p>c</p>} courses={<p>k</p>} />);
    expect(screen.getAllByRole("tab")).toHaveLength(2);
    expect(screen.queryByRole("button", { name: "Scroll catalogue tabs left" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Scroll catalogue tabs right" })).toBeNull();
  });

  it("activates Providers on ?tab=providers and calls scrollIntoView when the active tab changes (EC-5)", () => {
    const originalScrollIntoView = Element.prototype.scrollIntoView;
    const scrollIntoViewMock = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoViewMock;
    try {
      mockSearchParams = new URLSearchParams("tab=providers");
      const { rerender } = renderDom(
        <CatalogueTabs certificates={<p>c</p>} courses={<p>k</p>} certTypes={<p>t</p>} providers={<p>p</p>} />,
      );
      expect(screen.getByRole("tab", { name: "Providers" }).getAttribute("aria-selected")).toBe("true");

      mockSearchParams = new URLSearchParams("tab=courses");
      rerender(
        <CatalogueTabs certificates={<p>c</p>} courses={<p>k</p>} certTypes={<p>t</p>} providers={<p>p</p>} />,
      );
      expect(screen.getByRole("tab", { name: "Courses" }).getAttribute("aria-selected")).toBe("true");
      expect(scrollIntoViewMock).toHaveBeenCalledWith({
        behavior: "smooth",
        block: "nearest",
        inline: "nearest",
      });
    } finally {
      Element.prototype.scrollIntoView = originalScrollIntoView;
    }
  });

  it("shows keyboard-accessible scroll buttons with focus rings when tabs overflow (ERR-3)", async () => {
    const { rerender } = renderDom(<CatalogueTabs certificates={<p>c</p>} courses={<p>k</p>} />);
    const tablist = screen.getByRole("tablist");
    Object.defineProperty(tablist, "clientWidth", { configurable: true, value: 200 });
    Object.defineProperty(tablist, "scrollWidth", { configurable: true, value: 480 });
    Object.defineProperty(tablist, "scrollLeft", { configurable: true, value: 40 });

    await act(async () => {
      rerender(
        <CatalogueTabs certificates={<p>c</p>} courses={<p>k</p>} certTypes={<p>t</p>} providers={<p>p</p>} />,
      );
    });

    const leftBtn = screen.getByRole("button", { name: "Scroll catalogue tabs left" });
    const rightBtn = screen.getByRole("button", { name: "Scroll catalogue tabs right" });
    expect(leftBtn.tagName).toBe("BUTTON");
    expect(rightBtn.tagName).toBe("BUTTON");
    expect(leftBtn.className).toContain("focus-visible:ring");
    expect(rightBtn.className).toContain("focus-visible:ring");
  });
});
