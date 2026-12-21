import type { SupabaseClient } from "@supabase/supabase-js";
import type { CurrentUser } from "@/lib/auth/profile";
import { isEliteAdmin } from "@/lib/auth/roles";
import { organizationsForCourseCreation } from "@/lib/courses/statuts";

export interface OrganisationChoix {
  id: string;
  name: string;
}

/**
 * Organisations proposées dans les formulaires Elite AI : les mêmes que
 * pour l'assistant de création (celles où l'on peut créer une
 * formation ; toutes pour l'administrateur Elite Experience).
 */
export async function organisationsPourCreation(
  supabase: SupabaseClient,
  user: CurrentUser
): Promise<OrganisationChoix[]> {
  const propres = organizationsForCourseCreation(user.memberships).map((m) => ({
    id: m.organization_id,
    name: m.organization?.name ?? "Organisation",
  }));
  if (!isEliteAdmin(user.memberships)) return propres;
  const { data } = await supabase.from("organizations").select("id, name").order("name");
  return (data as OrganisationChoix[] | null) ?? propres;
}
