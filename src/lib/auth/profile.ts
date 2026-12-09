import { cache } from "react";
import { createClient } from "@/lib/supabase/server";
import type { Membership } from "@/lib/auth/roles";

export interface CurrentUser {
  id: string;
  email: string;
  fullName: string;
  memberships: Membership[];
}

/**
 * Récupère l'utilisateur connecté, son profil et ses adhésions.
 * Retourne null si personne n'est connecté.
 * Les données lues sont filtrées par RLS.
 *
 * Rapidité :
 *  - `cache` : le gabarit et la page d'une même requête partagent le
 *    résultat, au lieu de refaire chacun les mêmes lectures ;
 *  - `getClaims` : le jeton est vérifié localement (clé publique du
 *    projet), sans l'aller-retour réseau de `getUser`.
 */
/**
 * Identité vérifiée tirée du jeton de session, sans aucune lecture en
 * base : de quoi lancer des requêtes filtrées par utilisateur en même
 * temps que la lecture du profil, au lieu d'attendre celle-ci.
 */
export const getSessionIdentity = cache(async function getSessionIdentity(): Promise<{
  id: string;
  email: string;
} | null> {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const claims = data?.claims;
  if (!claims?.sub) return null;
  return { id: claims.sub, email: typeof claims.email === "string" ? claims.email : "" };
});

export const getCurrentUser = cache(async function getCurrentUser(): Promise<CurrentUser | null> {
  const user = await getSessionIdentity();
  if (!user) return null;
  const supabase = await createClient();

  const [{ data: profile }, { data: memberships }] = await Promise.all([
    supabase
      .from("profiles")
      .select("id, full_name, email")
      .eq("id", user.id)
      .maybeSingle(),
    supabase
      .from("organization_members")
      .select(
        "organization_id, role, status, organization:organizations(id, name, type)"
      )
      .eq("user_id", user.id),
  ]);

  return {
    id: user.id,
    email: profile?.email ?? user.email ?? "",
    fullName: profile?.full_name ?? "",
    memberships: (memberships ?? []).map((m) => ({
      organization_id: m.organization_id,
      role: m.role,
      status: m.status,
      organization: Array.isArray(m.organization)
        ? (m.organization[0] ?? null)
        : m.organization,
    })) as Membership[],
  };
});
