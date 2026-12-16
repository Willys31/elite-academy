import "server-only";

import type { createClient } from "@/lib/supabase/server";
import { SEUIL_ALERTE, type Bande } from "@/lib/tutorat/blocage";
import { lireTout, TRANCHE, tranches, type Perimetre } from "@/lib/apprenants/perimetre";
import {
  avancement,
  priorite,
  signauxApprenant,
  type DonneesSuivi,
  type InscriptionSuivie,
  type Signal,
} from "@/lib/apprenants/suivi";

/**
 * Données de suivi des apprenants d'un périmètre : quelques lectures
 * groupées pour toute la liste (jamais une série de requêtes par
 * apprenant), puis assemblage en mémoire.
 */

type Client = Awaited<ReturnType<typeof createClient>>;

export interface ResumeApprenant {
  userId: string;
  nom: string;
  email: string;
  donnees: DonneesSuivi;
  signaux: Signal[];
  priorite: number;
  /** Avancement moyen des formations suivies, ou null sans inscription. */
  avancementMoyen: number | null;
}

interface LigneProgres {
  user_id: string;
  course_id: string;
  lesson_id: string | null;
  competency_id: string | null;
  score: number | null;
  updated_at: string;
}

interface LigneBlocage {
  user_id: string;
  course_id: string;
  score: number | null;
  band: string | null;
  blocking_types: string[] | null;
  competency: { name: string } | Array<{ name: string }> | null;
}

export async function resumerApprenants(
  supabase: Client,
  p: Perimetre,
  maintenant: Date = new Date()
): Promise<ResumeApprenant[]> {
  if (p.apprenants.length === 0) return [];
  const idsFormations = [...p.formations.keys()];
  const idsVersions = [...p.formations.values()].map((f) => f.versionId).filter((v): v is string => Boolean(v));
  const suivis = new Set(p.apprenants);
  // Peu d'apprenants (une fiche) : on ne lit que leurs lignes.
  const ciblage = p.apprenants.length <= TRANCHE ? p.apprenants : null;

  const lireProfils = async () => {
    const profils = new Map<string, { nom: string; email: string }>();
    for (const t of tranches(p.apprenants)) {
      const { data } = await supabase.from("profiles").select("id, full_name, email").in("id", t);
      for (const l of data ?? []) {
        profils.set(l.id as string, {
          nom: (l.full_name as string) || "Apprenant",
          email: (l.email as string) ?? "",
        });
      }
    }
    return profils;
  };

  const lireLecons = async () => {
    const parVersion = new Map<string, number>();
    for (const t of tranches(idsVersions)) {
      const { data } = await supabase
        .from("modules")
        .select("course_version_id, lessons(id)")
        .in("course_version_id", t);
      for (const m of data ?? []) {
        const v = m.course_version_id as string;
        parVersion.set(v, (parVersion.get(v) ?? 0) + ((m.lessons as unknown[] | null) ?? []).length);
      }
    }
    return parVersion;
  };

  const lireProgres = async () => {
    const res: LigneProgres[] = [];
    for (const t of tranches(idsFormations)) {
      res.push(
        ...(await lireTout<LigneProgres>((de, a) => {
          let q = supabase
            .from("progress_records")
            .select("user_id, course_id, lesson_id, competency_id, score, updated_at")
            .in("course_id", t);
          if (ciblage) q = q.in("user_id", ciblage);
          return q.order("id").range(de, a);
        }))
      );
    }
    return res.filter((l) => suivis.has(l.user_id));
  };

  const lireBlocages = async () => {
    const res: LigneBlocage[] = [];
    for (const t of tranches(idsFormations)) {
      let q = supabase
        .from("competency_blocking_scores")
        .select("user_id, course_id, score, band, blocking_types, competency:competencies(name)")
        .in("course_id", t)
        .gte("score", SEUIL_ALERTE);
      if (ciblage) q = q.in("user_id", ciblage);
      const { data } = await q;
      res.push(...((data ?? []) as LigneBlocage[]));
    }
    return res.filter((l) => suivis.has(l.user_id));
  };

  const [profils, leconsParVersion, progres, blocages] = await Promise.all([
    lireProfils(),
    lireLecons(),
    lireProgres(),
    lireBlocages(),
  ]);

  // Regroupements par apprenant.
  const leconsFaites = new Map<string, number>(); // `${user}|${course}`
  const scores = new Map<string, number[]>();
  const derniere = new Map<string, string>();
  for (const l of progres) {
    if (l.lesson_id) {
      const cle = `${l.user_id}|${l.course_id}`;
      leconsFaites.set(cle, (leconsFaites.get(cle) ?? 0) + 1);
    }
    if (l.competency_id && l.score !== null) {
      const s = scores.get(l.user_id) ?? [];
      s.push(Number(l.score));
      scores.set(l.user_id, s);
    }
    const d = derniere.get(l.user_id);
    if (!d || l.updated_at > d) derniere.set(l.user_id, l.updated_at);
  }

  const resumes: ResumeApprenant[] = [];
  for (const userId of p.apprenants) {
    const profil = profils.get(userId);
    const inscriptions: InscriptionSuivie[] = p.inscriptions
      .filter((i) => i.user_id === userId)
      .map((i) => {
        const f = p.formations.get(i.course_id);
        return {
          courseId: i.course_id,
          titre: f?.titre ?? "Formation",
          statut: i.status,
          inscritLe: i.created_at,
          totalLecons: f?.versionId ? (leconsParVersion.get(f.versionId) ?? 0) : 0,
          leconsTerminees: leconsFaites.get(`${userId}|${i.course_id}`) ?? 0,
        };
      });
    const s = scores.get(userId) ?? [];
    const donnees: DonneesSuivi = {
      inscriptions,
      derniereActivite: derniere.get(userId) ?? null,
      scoreMoyen: s.length > 0 ? s.reduce((a, b) => a + b, 0) / s.length : null,
      blocages: blocages
        .filter((b) => b.user_id === userId)
        .map((b) => {
          const c = Array.isArray(b.competency) ? b.competency[0] : b.competency;
          return {
            competence: c?.name ?? "Compétence",
            score: Number(b.score ?? 0),
            bande: ((b.band as Bande) ?? "important"),
            types: b.blocking_types ?? [],
          };
        })
        .sort((a, b) => b.score - a.score),
      absences: p.participations.filter((x) => x.user_id === userId && x.presence_status === "absent").length,
    };
    const signaux = signauxApprenant(donnees, maintenant);
    resumes.push({
      userId,
      nom: profil?.nom ?? "Apprenant",
      email: profil?.email ?? "",
      donnees,
      signaux,
      priorite: priorite(signaux),
      avancementMoyen:
        inscriptions.length > 0
          ? Math.round(inscriptions.reduce((a, i) => a + avancement(i), 0) / inscriptions.length)
          : null,
    });
  }

  return resumes.sort(
    (a, b) => b.priorite - a.priorite || a.nom.localeCompare(b.nom, "fr", { sensitivity: "base" })
  );
}
