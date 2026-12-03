"use client";

import { CircleHelp } from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/button";

export function TourReplayButton({ href, label }: { href: string; label: string }) {
  return (
    <Button
      variant="ghost"
      size="sm"
      nativeButton={false}
      render={<Link href={href} />}
      data-tour="my-learning-tour"
      aria-label={label}
    >
      <CircleHelp aria-hidden className="size-4" />
      <span className="hidden xl:inline">{label}</span>
    </Button>
  );
}
