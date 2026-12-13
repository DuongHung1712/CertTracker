"use client";

import { Button } from "@/components/ui/button";

export function ReloadButton() {
  return (
    <Button type="button" variant="outline" size="sm" onClick={() => window.location.reload()}>
      Reload page
    </Button>
  );
}
