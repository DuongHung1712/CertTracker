"use client";

import { ChevronDown, Download } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";

const LINK = cn(
  buttonVariants({ variant: "outline", size: "sm" }),
  "gap-1.5"
);

/** Plain anchors (not Base UI `render` on a non-button): the browser downloads the response itself. */
export function ExportLinks({
  label,
  format = "csv",
  endpoint = "/api/export/records",
  variant = "inline",
}: {
  label?: string;
  format?: "csv" | "xlsx";
  endpoint?: string;
  variant?: "inline" | "menu";
} = {}) {
  if (label) {
    return (
      <a href={`${endpoint}?format=${format}`} download className={LINK}>
        <Download aria-hidden className="size-4" />
        {label}
      </a>
    );
  }
  if (variant === "menu") {
    return (
      <DropdownMenu>
        <DropdownMenuTrigger
          className={cn(buttonVariants({ variant: "outline", size: "sm" }), "gap-1.5")}
        >
          <Download aria-hidden className="size-4" />
          <span>Export</span>
          <ChevronDown aria-hidden className="size-3.5 text-muted-foreground" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="min-w-40">
          <DropdownMenuItem
            render={<a href={`${endpoint}?format=csv`} download />}
          >
            <Download aria-hidden className="size-4" />
            Export CSV
          </DropdownMenuItem>
          <DropdownMenuItem
            render={<a href={`${endpoint}?format=xlsx`} download />}
          >
            <Download aria-hidden className="size-4" />
            Export Excel
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    );
  }
  return (
    <>
      <a href={`${endpoint}?format=csv`} download className={LINK}>
        <Download aria-hidden className="size-4" />
        Export CSV
      </a>
      <a href={`${endpoint}?format=xlsx`} download className={LINK}>
        <Download aria-hidden className="size-4" />
        Export Excel
      </a>
    </>
  );
}
