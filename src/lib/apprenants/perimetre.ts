import "server-only";

import type { createClient } from "@/lib/supabase/server";
import { activeMemberships, type MemberRole } from "@/lib/auth/roles";
import { formationsEncadrees } from "@/lib/profil/encadrement";

/**
 * Périmètre d'encadrement : les apprenants d'un formateur.
 *
 * Un apprenant « relève » d'un formateur quand il est inscrit à une
 * formation que ce formateur a conçue, anime (affectation) ou a animée
 * en séance, ou quand il a rejoint une séance de ce formateur. Un
 * administrateur ou un responsable d'organisation voit en plus tous
 * les apprenants des organisations qu'il pilote.
 *
 * La RLS reste la vraie barrière : ce module ne fait que réduire ce
 * que l'encadrant a le droit de lire à ce qui le concerne. La même
 * définition est portée en base par `encadre_apprenant` (migration
 * 0027), qui protège le numéro de téléphone.
 */

type Client = Awaited<ReturnType<typeof createClient>>;

interface Utilisateur {
  id: string;
  memberships: Parameters<typeof activeMemberships>[0];
}

export interface FormationSuivie {
  id: string;
  titre: string;
  versionId: string | null;
}

export interface InscriptionBrute {
  course_id: string;
  user_id: string;
  status: string;
  created_at: string;
}

export interface ParticipationBrute {
  session_id: string;
  user_id: string;
  presence_status: string | null;
}

export interface Perimetre {
  formations: Map<string, FormationSuivie>;
  inscriptions: InscriptionBrute[];
  sessions: string[];
  participations: ParticipationBrute[];
  /** Apprenants distincts, l'encadrant lui-même exclu. */
  apprenants: string[];
}

const ROLES_PILOTAGE: MemberRole[] = ["admin", "manager"];

/** Taille d'une page de lecture (plafond PostgREST par défaut : 1000). */
const PAGE = 1000;
/** Identifiants par filtre `in` : l'adresse de la requête reste courte. */
export const TRANCHE = 150;

/** Découpe une liste en tranches. */
export function tranches<T>(liste: T[], taille = TRANCHE): T[][] {
  const res: T[][] = [];
  for (let i = 0; i < liste.length; i += taille) res.push(liste.slice(i, i + taille));
  return res;
}

/**
 * Lit toutes les lignes d'une requête, page par page : au-delà de 1000
 * lignes, PostgREST tronque sans prévenir.
 */
export async function lireTout<T>(
  requete: (de: number, a: number) => PromiseLike<{ data: T[] | null; error: unknown }>
): Promise<T[]> {
  const lignes: T[] = [];
  for (let de = 0; ; de += PAGE) {
    const { data, error } = await requete(de, de + PAGE - 1);
    if (error) {
      console.error("[apprenants] lecture", error);
      break;
    }
    lignes.push(...(data ?? []));
    if (!data || data.length < PAGE) break;
  }
  return lignes;
}

/**
 * Calcule le périmètre. Avec `apprenantId`, seules les lignes de cet
 * apprenant sont lues (fiche individuelle) : sa présence dans
 * `apprenants` prouve qu'il relève de l'encadrant.
 */
export async function perimetreEncadrement(
  supabase: Client,
  user: Utilisateur,
  apprenantId?: string
): Promise<Perimetre> {
  const actives = activeMemberships(user.memberships);
  const orgsPilotees = actives
    .filter((m) => ROLES_PILOTAGE.includes(m.role))
    .map((m) => m.organization_id);
  // Un admin Elite Experience garde son périmètre personnel et celui de
  // ses organisations : la plateforme entière ne tiendrait pas à l'écran.

  const [{ data: concues }, { data: affectations }, { data: mesSessions }, { data: coursPilotes }, { data: sessionsPilotees }] =
    await Promise.all([
      supabase.from("courses").select("id").eq("owner_id", user.id),
      supabase.from("course_trainers").select("course_id").eq("user_id", user.id),
      supabase.from("live_sessions").select("id, course_id").eq("trainer_id", user.id),
      orgsPilotees.length > 0
        ? supabase.from("courses").select("id").in("organization_id", orgsPilotees)
        : Promise.resolve({ data: [] as Array<{ id: string }> }),
      orgsPilotees.length > 0
        ? supabase.from("live_sessions").select("id, course_id").in("organization_id", orgsPilotees)
        : Promise.resolve({ data: [] as Array<{ id: string; course_id: string | null }> }),
    ]);

  const idsFormations = formationsEncadrees({
    conception: [...(concues ?? []), ...(coursPilotes ?? [])].map((c) => c.id as string),
    affectation: (affectations ?? []).map((a) => a.course_id as string),
    session: (mesSessions ?? []).map((s) => (s.course_id as string) ?? ""),
  });
  const sessions = [
    ...new Set([...(mesSessions ?? []), ...(sessionsPilotees ?? [])].map((s) => s.id as string)),
  ];

  const lireFormations = async () => {
    const formations = new Map<string, FormationSuivie>();
    for (const t of tranches(idsFormations)) {
      const { data } = await supabase.from("courses").select("id, title, current_version_id").in("id", t);
      for (const c of data ?? []) {
        formations.set(c.id as string, {
          id: c.id as string,
          titre: (c.title as string) ?? "Formation",
          versionId: (c.current_version_id as string) ?? null,
        });
      }
    }
    return formations;
  };

  const lireInscriptions = async () => {
    const res: InscriptionBrute[] = [];
    for (const t of tranches(idsFormations)) {
      res.push(
        ...(await lireTout<InscriptionBrute>((de, a) => {
          let q = supabase
            .from("enrollments")
            .select("course_id, user_id, status, created_at")
            .in("course_id", t)
            .neq("status", "withdrawn");
          if (apprenantId) q = q.eq("user_id", apprenantId);
          return q.order("created_at").range(de, a);
        }))
      );
    }
    return res;
  };

  const lireParticipations = async () => {
    const res: ParticipationBrute[] = [];
    for (const t of tranches(sessions)) {
      res.push(
        ...(await lireTout<ParticipationBrute>((de, a) => {
          let q = supabase
            .from("session_participants")
            .select("session_id, user_id, presence_status")
            .in("session_id", t);
          if (apprenantId) q = q.eq("user_id", apprenantId);
          return q.order("id").range(de, a);
        }))
      );
    }
    return res;
  };

  const [formations, inscriptions, participations] = await Promise.all([
    lireFormations(),
    lireInscriptions(),
    lireParticipations(),
  ]);

  const apprenants = [
    ...new Set([...inscriptions.map((i) => i.user_id), ...participations.map((p) => p.user_id)]),
  ].filter((id) => id !== user.id);

  return { formations, inscriptions, sessions, participations, apprenants };
}
