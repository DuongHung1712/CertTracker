import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { PageHeader } from "@/components/app-shell/page-header";
import { getCurrentUser } from "@/features/auth/queries";
import { SectionError } from "@/features/dashboard/components/section";
import { settle } from "@/features/dashboard/settle";
import { DcSection } from "@/features/organizations/components/dc-section";
import { ProgramSection } from "@/features/organizations/components/program-section";
import { TeamSection } from "@/features/organizations/components/team-section";
import { listAllScopeManagerIds, listDcs, listManagerCandidates, listPrograms, listTeams } from "@/features/organizations/queries";

export const metadata: Metadata = { title: "Organisation" };

export default async function OrgPage() {
  const user = await getCurrentUser();
  // UX only: RLS already limits writes to admins; the menu shows this page to admins only.
  if (user?.role !== "admin") redirect("/dashboard");
  const [dcs, programRows, teamRows, candidates, scopeManagers] = await Promise.all([
    settle(listDcs()),
    settle(listPrograms()),
    settle(listTeams()),
    settle(listManagerCandidates()),
    settle(listAllScopeManagerIds()),
  ]);
  const programs =
    programRows.ok && scopeManagers.ok
      ? {
          ok: true as const,
          data: programRows.data.map((program) => ({
            ...program,
            managerIds: scopeManagers.data.programManagers.get(program.id) ?? [],
          })),
        }
      : { ok: false as const };
  const teams =
    teamRows.ok && scopeManagers.ok
      ? {
          ok: true as const,
          data: teamRows.data.map((team) => ({
            ...team,
            managerIds: scopeManagers.data.teamManagers.get(team.id) ?? [],
          })),
        }
      : { ok: false as const };
  // A section that needs a failed dependency shows an error, never an empty list that reads as "no data".
  return (
    <div className="flex min-w-0 flex-col gap-8">
      <PageHeader title="Organisation" description="Centres, programs and teams." />
      {dcs.ok ? <DcSection dcs={dcs.data} canManage /> : <SectionError title="Centres" />}
      {programs.ok && dcs.ok && candidates.ok ? (
        <ProgramSection programs={programs.data} dcs={dcs.data} candidates={candidates.data} canManage />
      ) : (
        <SectionError title="Programs" />
      )}
      {teams.ok && programs.ok && candidates.ok ? (
        <TeamSection teams={teams.data} programs={programs.data} candidates={candidates.data} canManage />
      ) : (
        <SectionError title="Teams" />
      )}
    </div>
  );
}
