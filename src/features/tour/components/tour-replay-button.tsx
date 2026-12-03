"use client";

import { CircleHelp } from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/button";

/** Header link that replays a page tour (`?tour=1`); `target` is the data-tour id its last step points at. */
export function TourReplayButton({ href, label, target }: { href: string; label: string; target: string }) {
  return (
    <Button
      variant="ghost"
      size="sm"
      nativeButton={false}
      render={<Link href={href} />}
      data-tour={target}
      aria-label={label}
      // Below xl only the icon shows; the tooltip says what it does.
      title={label}
    >
      <CircleHelp aria-hidden className="size-4" />
      <span className="hidden xl:inline">{label}</span>
    </Button>
  );
}
