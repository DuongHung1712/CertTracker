"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import type { SkillsWorkspaceMember } from "../types";
import { EntityCombobox, type ComboboxOption } from "@/components/entity-combobox";
import { cn } from "@/lib/utils";

interface SkillMemberSwitcherProps {
  members: SkillsWorkspaceMember[];
  currentMemberId?: string | null;
  ownMemberId?: string | null;
  className?: string;
}

/** Searchable member picker for Admins and Managers to jump between member skill profiles without returning to `/members`. */
export function SkillMemberSwitcher({
  members,
  currentMemberId = null,
  ownMemberId = null,
  className,
}: SkillMemberSwitcherProps) {
  const router = useRouter();

  const options = React.useMemo<ComboboxOption[]>(
    () =>
      members.map((member) => ({
        id: member.id,
        label: member.id === ownMemberId ? `${member.fullName} (You)` : member.fullName,
        hint: member.code,
        group: member.teamName ?? "No team",
      })),
    [members, ownMemberId],
  );

  if (options.length === 0) return null;

  return (
    <div className={cn("w-full sm:w-64", className)}>
      <EntityCombobox
        id="skill-member-switcher"
        value={currentMemberId ?? ""}
        onChange={(memberId) => {
          if (!memberId || memberId === currentMemberId) return;
          const href = memberId === ownMemberId ? "/skills" : `/skills?memberId=${memberId}`;
          router.push(href);
        }}
        options={options}
        placeholder="Switch member…"
        emptyText="No matching members."
      />
    </div>
  );
}
