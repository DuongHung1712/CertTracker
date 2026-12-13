import type { ManagerScope } from "@/features/organizations/schema";
import { createClient } from "@/lib/supabase/server";

export async function listDcs() {
  const supabase = await createClient();
  const { data, error } = await supabase.from("dcs").select("id, name").order("name");
  if (error) throw new Error(error.message);
  return data;
}

export async function listPrograms() {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("programs")
    .select("id, name, dc_id, dcs(name)")
    .order("name");
  if (error) throw new Error(error.message);
  return data.map((row) => ({ id: row.id, name: row.name, dcId: row.dc_id, dcName: row.dcs?.name ?? "" }));
}

export async function listTeams() {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("teams")
    .select("id, name, program_id, programs(name)")
    .order("name");
  if (error) throw new Error(error.message);
  return data.map((row) => ({
    id: row.id,
    name: row.name,
    programId: row.program_id,
    programName: row.programs?.name ?? "",
  }));
}

/** Candidates to become a team or program manager: signed-up users with role "manager" who also have a member profile (so we have a name/email to show). */
export async function listManagerCandidates() {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("profiles")
    .select("user_id, members(id, full_name, email)")
    .eq("role", "manager")
    .not("member_id", "is", null);
  if (error) throw new Error(error.message);
  return data
    .filter((row) => row.members)
    .map((row) => ({ userId: row.user_id, fullName: row.members!.full_name, email: row.members!.email }));
}

/** Manager user_ids currently assigned to a team or program. A user only ever sees their own manager_scopes rows (RLS), so this is Admin-only in practice — called from the Admin-only /org page. */
export async function listScopeManagerIds(scope: ManagerScope): Promise<string[]> {
  const supabase = await createClient();
  const column = scope.kind === "team" ? "team_id" : "program_id";
  const { data, error } = await supabase.from("manager_scopes").select("user_id").eq(column, scope.id);
  if (error) throw new Error(error.message);
  return data.map((row) => row.user_id);
}

/** All manager user_ids grouped by program_id and team_id in a single query. */
export async function listAllScopeManagerIds(): Promise<{
  programManagers: Map<string, string[]>;
  teamManagers: Map<string, string[]>;
}> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("manager_scopes")
    .select("user_id, program_id, team_id");
  if (error) throw new Error(error.message);
  const programManagers = new Map<string, string[]>();
  const teamManagers = new Map<string, string[]>();
  for (const row of data) {
    if (row.program_id) {
      const list = programManagers.get(row.program_id) ?? [];
      list.push(row.user_id);
      programManagers.set(row.program_id, list);
    }
    if (row.team_id) {
      const list = teamManagers.get(row.team_id) ?? [];
      list.push(row.user_id);
      teamManagers.set(row.team_id, list);
    }
  }
  return { programManagers, teamManagers };
}
