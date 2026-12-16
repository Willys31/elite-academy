import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getCurrentUser } from "@/lib/auth/profile";
import { activeMemberships, isEliteAdmin, ROLES_ENCADREMENT } from "@/lib/auth/roles";
import {
  moyenneGroupe,
  syntheseParActivite,
  syntheseParApprenant,
  type LigneTentative,
} from "@/lib/resultats/resultats";
import { SEUIL_ALERTE, type TypeBlocage } from "@/lib/tutorat/blocage";
import { LienSobre, Retour, Vide } from "@/components/app";
import { EnTeteResultats, VueResultats } from "./VueResultats";

export const metadata: Metadata = { title: "Résultats" };

/**
 * Résultats.
 *
 * L'écran répond à deux questions dans cet ordre : « sur quoi le groupe
 * bute-t-il ? » puis « qui décroche ? ». Les activités sont donc classées
 * de la plus faible moyenne à la plus forte, et les apprenants de même —
 * un tri alphabétique obligerait le formateur à lire toute la liste pour
 * trouver ce qui mérite son attention.
 *
 * Les scores affichés sont les MEILLEURS essais de chaque apprenant, pas
 * la moyenne de ses tentatives : un apprenant qui retente et progresse ne
 * doit pas tirer le groupe vers le bas.
 */
export default async function ResultatsPage({
  searchParams,
}: {
  searchParams: Promise<{ formation?: string }>;
}) {
  const user = await getCurrentUser();
  if (!user) redirect("/connexion");
  const params = await searchParams;

  const actives = activeMemberships(user.memberships);
  const elite = isEliteAdmin(user.memberships);
  const orgsEncadrees = actives
    .filter((m) => ROLES_ENCADREMENT.includes(m.role))
    .map((m) => m.organization_id);

  if (!elite && orgsEncadrees.length === 0) {
    return (
      <div>
        <EnTeteResultats />
        <Vide
          titre="Vous n'encadrez aucune formation"
          texte="Les résultats sont réservés aux formateurs, concepteurs et responsables d'une organisation. Si c'est une erreur, demandez à votre administrateur de vérifier votre rôle."
          action={<Retour href="/accueil" historique={false} className="mb-0!">Retour au tableau de bord</Retour>}
        />
      </div>
    );
  }

  const supabase = await createClient();

  /* Formations encadrées. La RLS filtre déjà ce que l'utilisateur a le
     droit de voir ; le filtre par organisation évite seulement de
     rapatrier le catalogue entier pour un admin Elite Experience. */
  let requeteCours = supabase
    .from("courses")
    .select("id, title, current_version_id, organization:organizations(name)")
    .order("updated_at", { ascending: false });
  if (!elite) requeteCours = requeteCours.in("organization_id", orgsEncadrees);
  const { data: formations } = await requeteCours;

  if (!formations || formations.length === 0) {
    return (
      <div>
        <EnTeteResultats />
        <Vide
          titre="Aucune formation à analyser"
          texte="Dès qu'une formation de votre organisation existe et que des apprenants passent ses QCM, leurs résultats s'affichent ici."
          action={<LienSobre href="/catalogue">Ouvrir le catalogue</LienSobre>}
        />
      </div>
    );
  }

  const choisie =
    formations.find((f) => f.id === params.formation) ?? formations[0];

  /* Descente jusqu'aux activités : version → modules → leçons → activités. */
  let activites: Array<{ id: string; title: string }> = [];
  if (choisie.current_version_id) {
    const { data: modules } = await supabase
      .from("modules")
      .select("id")
      .eq("course_version_id", choisie.current_version_id);
    const idsModules = (modules ?? []).map((m) => m.id);
    if (idsModules.length > 0) {
      const { data: lecons } = await supabase
        .from("lessons")
        .select("id")
        .in("module_id", idsModules);
      const idsLecons = (lecons ?? []).map((l) => l.id);
      if (idsLecons.length > 0) {
        const { data: acts } = await supabase
          .from("activities")
          .select("id, title")
          .in("lesson_id", idsLecons)
          .order("position");
        activites = acts ?? [];
      }
    }
  }

  const idsActivites = activites.map((a) => a.id);
  const [{ data: tentatives }, { data: competences }, { data: blocages }, { count: nbCopies }] = await Promise.all([
    idsActivites.length > 0
      ? supabase
          .from("attempts")
          .select("user_id, activity_id, score")
          .in("activity_id", idsActivites)
      : Promise.resolve({ data: [] as Array<Record<string, unknown>> }),
    supabase
      .from("progress_records")
      .select("user_id, mastery_level, score, competency:competencies(id, name, domain)")
      .eq("course_id", choisie.id)
      .not("competency_id", "is", null),
    /* Alertes de blocage (lot 18) : score ≥ 0,6, du plus élevé au plus bas. */
    supabase
      .from("competency_blocking_scores")
      .select("user_id, score, band, blocking_types, computed_at, competency:competencies(name)")
      .eq("course_id", choisie.id)
      .gte("score", SEUIL_ALERTE)
      .order("score", { ascending: false }),
    /* Copies à corriger (lot 23) : toutes formations encadrées confondues,
       la RLS (`oversees_activity`) fait le tri ; on exclut ses propres
       tentatives, qu'elle laisse passer aussi. */
    supabase
      .from("attempts")
      .select("id", { count: "exact", head: true })
      .eq("status", "pending_review")
      .neq("user_id", user.id),
  ]);

  /* Noms des apprenants. `profiles_select` autorise la lecture des
     profils partageant une organisation : un formateur voit donc bien
     les noms de ses apprenants, et personne d'autre. */
  const idsApprenants = [
    ...new Set([
      ...(tentatives ?? []).map((t) => t.user_id as string),
      ...(blocages ?? []).map((b) => b.user_id as string),
    ]),
  ];
  const noms = new Map<string, string>();
  if (idsApprenants.length > 0) {
    const { data: profils } = await supabase
      .from("profiles")
      .select("id, full_name")
      .in("id", idsApprenants);
    for (const p of profils ?? []) {
      noms.set(p.id as string, (p.full_name as string) || "Apprenant");
    }
  }

  const titresActivites = new Map(activites.map((a) => [a.id, a.title]));
  const lignes: LigneTentative[] = (tentatives ?? []).map((t) => ({
    userId: t.user_id as string,
    nom: noms.get(t.user_id as string) ?? "Apprenant",
    activityId: t.activity_id as string,
    titreActivite: titresActivites.get(t.activity_id as string) ?? "Activité",
    score: t.score === null ? null : Number(t.score),
  }));

  const parActivite = syntheseParActivite(lignes);
  const parApprenant = syntheseParApprenant(lignes);
  const moyenne = moyenneGroupe(lignes);

  /* Compétences les plus fragiles du groupe : moyenne des scores de
     maîtrise, toutes personnes confondues. */
  const parCompetence = new Map<
    string,
    { nom: string; domaine: string; scores: number[]; sansNiveau: number }
  >();
  for (const c of competences ?? []) {
    const comp = Array.isArray(c.competency) ? c.competency[0] : c.competency;
    if (!comp) continue;
    const entree = parCompetence.get(comp.id as string) ?? {
      nom: comp.name as string,
      domaine: (comp.domain as string) ?? "",
      scores: [],
      sansNiveau: 0,
    };
    if (c.score !== null) entree.scores.push(Number(c.score));
    if (!c.mastery_level) entree.sansNiveau += 1;
    parCompetence.set(comp.id as string, entree);
  }
  const competencesFragiles = [...parCompetence.values()]
    .map((c) => ({
      ...c,
      moyenne:
        c.scores.length === 0
          ? null
          : Math.round(c.scores.reduce((a, b) => a + b, 0) / c.scores.length),
    }))
    .sort((a, b) => (a.moyenne ?? 101) - (b.moyenne ?? 101))
    .slice(0, 6);

  const orga = (Array.isArray(choisie.organization) ? choisie.organization[0] : choisie.organization) as
    | { name?: string | null }
    | null
    | undefined;

  return (
    <VueResultats
      formations={formations.map((f) => ({ id: f.id, title: f.title }))}
      choisie={{ id: choisie.id, title: choisie.title, organisation: orga?.name ?? null }}
      nbActivites={activites.length}
      nbLignes={lignes.length}
      parActivite={parActivite}
      parApprenant={parApprenant}
      moyenne={moyenne}
      blocages={(blocages ?? []).map((b) => {
        const comp = Array.isArray(b.competency) ? b.competency[0] : b.competency;
        return {
          nom: noms.get(b.user_id as string) ?? "Apprenant",
          competence: (comp?.name as string | undefined) ?? "Compétence",
          score: Number(b.score),
          types: ((b.blocking_types as string[] | null) ?? []) as TypeBlocage[],
        };
      })}
      copies={nbCopies ?? 0}
      competencesFragiles={competencesFragiles}
    />
  );
}
