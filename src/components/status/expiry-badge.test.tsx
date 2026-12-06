import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ExpiryBadge } from "@/components/status/expiry-badge";
import { TooltipProvider } from "@/components/ui/tooltip";

const html = (counted?: boolean) =>
  renderToStaticMarkup(
    <TooltipProvider>
      <ExpiryBadge status="No Expiry" daysToExpiry={null} expiryDate={null} kind="completion" counted={counted} />
    </TooltipProvider>,
  );

describe("ExpiryBadge live dot (Credential Vault)", () => {
  it("shows the live dot on a counted credential", () => {
    expect(html()).toContain("vault-live-dot");
  });

  it("has no live dot, uses muted de-emphasized styling and exposes not counted yet for screen readers when counted=false", () => {
    const uncounted = html(false);
    expect(uncounted).not.toContain("vault-live-dot");
    expect(uncounted).toContain("text-muted-foreground");
    expect(uncounted).toContain("border-dashed");
    expect(uncounted).toContain("not counted yet");
    expect(uncounted).toContain('data-counted="false"');
  });
});
