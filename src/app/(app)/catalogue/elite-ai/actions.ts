"use server";

import { randomUUID } from "node:crypto";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getCurrentUser } from "@/lib/auth/profile";
import { canCreateCourse, slugify } from "@/lib/courses/statuts";
import { creerActivitesDeLecon } from "@/lib/courses/creer-activites";
import {
  eliteAiConfigure,
  ErreurEliteAi,
  lancerGeneration,
  lancerImportPdf,
  lireExportBrut,
  lireStatutBrut,
  reprendreGeneration,
} from "@/lib/elite-ai/client";
import {
  activitesDeLecon,
  avertissementsFormation,
  bilanFormation,
  descriptionFormation,
  estDomaineEliteAi,
  identifiantFormation,
  libelleDomaine,
  lireExportEliteAi,
  lireNiveauEliteAi,
  lireStatutEliteAi,
  VERSION_ELITE_AI,
} from "@/lib/elite-ai/conversion";
import { lireDemandeEliteAi, TAILLE_MAX_PDF, TAILLE_MAX_PDF_LIBELLE } from "@/lib/elite-ai/demande";
import type { ActionState } from "@/app/(app)/catalogue/actions";

/**
 * Elite AI dans le catalogue : deux façons de créer une formation.
 *
 *  - formulaire : le concepteur décrit son besoin, le moteur écrit la
 *    formation complète (cours, exercices corrigés, QCM, étude de cas) ;
 *  - document : il dépose un PDF, le moteur bâtit la formation dessus et
 *    cite les pages.
 *
 * Le moteur travaille de longues minutes en tâche de fond. Le parcours
 * est donc en trois temps, chacun une action courte :
 *   1. lancer  → trace `ai_generations` (« running ») + appel du moteur ;
 *   2. suivre  → la page de suivi interroge le moteur ;
 *   3. enregistrer → la formation terminée devient un BROUILLON du
 *      catalogue, à relire puis soumettre à validation.
 * Rien n'est publié sans validation humaine ; les corrigés restent hors
 * de portée de l'apprenant (même circuit que l'assistant de création).
 */

const MOTEUR_ABSENT =
  "Elite AI n'est pas branché sur cette installation. Contactez l'administrateur de la plateforme.";
const MOTEUR_INDISPONIBLE =
  "Elite AI n'a pas pu répondre. Réessayez dans quelques instants ; si le problème persiste, contactez l'administrateur de la plateforme.";

function champ(formData: FormData, nom: string, max: number): string {
  return String(formData.get(nom) ?? "")
    .trim()
    .slice(0, max);
}

/** Le détail (adresse, code de réponse) va au journal du serveur, jamais à l'écran. */
function journaliser(contexte: string, erreur: unknown): string {
  const detail = erreur instanceof Error ? erreur.message : String(erreur);
  console.error(`[elite-ai] ${contexte} :`, detail);
  return detail.slice(0, 500);
}

type Lancement = { organizationId: string; organisation: string; domaine: string; niveau: string };

/** Contrôles communs aux deux lancements : connexion, moteur, organisation, droits, domaine. */
async function preparerLancement(
  formData: FormData
): Promise<{ erreur: string } | { user: NonNullable<Awaited<ReturnType<typeof getCurrentUser>>>; l: Lancement }> {
  const user = await getCurrentUser();
  if (!user) return { erreur: "Vous devez être connecté." };
  if (!eliteAiConfigure()) return { erreur: MOTEUR_ABSENT };

  const organizationId = champ(formData, "organization_id", 80);
  if (!organizationId) return { erreur: "Veuillez choisir une organisation." };
  if (!canCreateCourse(user.memberships, organizationId)) {
    return { erreur: "Vous n'avez pas le droit de créer une formation dans cette organisation." };
  }
  const domaine = champ(formData, "domaine", 60);
  if (!estDomaineEliteAi(domaine)) return { erreur: "Veuillez choisir un domaine." };

  const organisation =
    user.memberships.find((m) => m.organization_id === organizationId)?.organization?.name ?? "";
  return {
    user,
    l: { organizationId, organisation, domaine, niveau: lireNiveauEliteAi(formData.get("niveau")) },
  };
}

/** Mode formulaire : lance la génération d'une formation complète à partir d'un besoin. */
export async function lancerFormationEliteAi(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const prepare = await preparerLancement(formData);
  if ("erreur" in prepare) return { error: prepare.erreur };
  const { user, l } = prepare;

  const besoin = champ(formData, "besoin", 2000);
  if (besoin.length < 10) {
    return { error: "Décrivez le besoin en quelques mots au minimum (sujet, public, résultat attendu)." };
  }
  const brief = {
    sujet: besoin, // clé lue par l'écran « Validation » pour nommer la demande
    besoin,
    domaine: l.domaine,
    niveau: l.niveau,
    public_cible: champ(formData, "public_cible", 500),
    secteur: champ(formData, "secteur", 300),
    duree: champ(formData, "duree", 100),
    notions_obligatoires: champ(formData, "notions_obligatoires", 1000),
    contexte: champ(formData, "contexte", 1000),
  };

  const generationId = randomUUID();
  const formationId = identifiantFormation(besoin, generationId);
  const supabase = await createClient();
  const { error: erreurTrace } = await supabase.from("ai_generations").insert({
    id: generationId,
    organization_id: l.organizationId,
    requested_by: user.id,
    generation_type: "course_plan",
    brief,
    context: { source: "elite_ai", elite_ai: { mode: "formulaire", domaine: l.domaine, formation_id: formationId } },
    prompt_version: VERSION_ELITE_AI,
    model_name: "elite-ai",
    status: "running",
  });
  if (erreurTrace) {
    console.error("[elite-ai] traçabilité impossible :", erreurTrace.message);
    return { error: "La demande n'a pas pu être enregistrée." };
  }

  try {
    await lancerGeneration({
      formationId,
      domaine: l.domaine,
      besoin,
      niveau: l.niveau,
      organisation: l.organisation,
      publicCible: brief.public_cible,
      secteur: brief.secteur,
      duree: brief.duree,
      notionsObligatoires: brief.notions_obligatoires,
      contexte: brief.contexte,
    });
  } catch (e) {
    const detail = journaliser("lancement (formulaire)", e);
    await supabase
      .from("ai_generations")
      .update({ status: "failed", error_message: detail, completed_at: new Date().toISOString() })
      .eq("id", generationId);
    return { error: MOTEUR_INDISPONIBLE };
  }
  redirect(`/catalogue/elite-ai/suivi/${generationId}`);
}

/** Mode document : dépose un PDF et lance la construction de la formation sur ce document. */
export async function importerPdfEliteAi(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const prepare = await preparerLancement(formData);
  if ("erreur" in prepare) return { error: prepare.erreur };
  const { user, l } = prepare;

  const fichier = formData.get("fichier");
  if (!(fichier instanceof File) || fichier.size === 0) return { error: "Veuillez choisir un fichier PDF." };
  if (fichier.size > TAILLE_MAX_PDF) {
    return { error: `Le PDF dépasse ${TAILLE_MAX_PDF_LIBELLE}. Allégez-le ou découpez-le, puis recommencez.` };
  }
  const debut = new Uint8Array(await fichier.slice(0, 5).arrayBuffer());
  if (new TextDecoder().decode(debut) !== "%PDF-") {
    return { error: "Ce fichier n'est pas un PDF. Enregistrez votre document au format PDF, puis recommencez." };
  }

  const nom = (fichier.name || "document.pdf").replace(/\.pdf$/i, "").slice(0, 200);
  const brief = {
    sujet: `Import PDF : ${fichier.name || "document.pdf"}`.slice(0, 300),
    document: fichier.name || "document.pdf",
    domaine: l.domaine,
    niveau: l.niveau,
    public_cible: champ(formData, "public_cible", 500),
    secteur: champ(formData, "secteur", 300),
    duree: champ(formData, "duree", 100),
    contexte: champ(formData, "contexte", 1000),
  };

  const generationId = randomUUID();
  const formationId = identifiantFormation(nom, generationId);
  const supabase = await createClient();
  const { error: erreurTrace } = await supabase.from("ai_generations").insert({
    id: generationId,
    organization_id: l.organizationId,
    requested_by: user.id,
    generation_type: "document_structuring",
    brief,
    context: { source: "elite_ai", elite_ai: { mode: "document", domaine: l.domaine, formation_id: formationId } },
    prompt_version: VERSION_ELITE_AI,
    model_name: "elite-ai",
    status: "running",
  });
  if (erreurTrace) {
    console.error("[elite-ai] traçabilité impossible :", erreurTrace.message);
    return { error: "La demande n'a pas pu être enregistrée." };
  }

  try {
    await lancerImportPdf(fichier, {
      formationId,
      domaine: l.domaine,
      niveau: l.niveau,
      organisation: l.organisation,
      publicCible: brief.public_cible,
      secteur: brief.secteur,
      duree: brief.duree,
      contexte: brief.contexte,
    });
  } catch (e) {
    const detail = journaliser("lancement (document)", e);
    await supabase
      .from("ai_generations")
      .update({ status: "failed", error_message: detail, completed_at: new Date().toISOString() })
      .eq("id", generationId);
    if (e instanceof ErreurEliteAi && (e.statut === 400 || e.statut === 413)) {
      return { error: "Le moteur a refusé ce fichier : vérifiez qu'il s'agit bien d'un PDF lisible." };
    }
    return { error: MOTEUR_INDISPONIBLE };
  }
  redirect(`/catalogue/elite-ai/suivi/${generationId}`);
}

/** Charge une demande Elite AI que l'utilisateur a le droit de voir (RLS) et de mener à terme. */
async function chargerDemande(generationId: string) {
  const user = await getCurrentUser();
  if (!user) return { erreur: "Vous devez être connecté." as const };
  if (!/^[0-9a-f-]{36}$/i.test(generationId)) return { erreur: "Demande introuvable." as const };

  const supabase = await createClient();
  const { data: generation } = await supabase
    .from("ai_generations")
    .select("id, organization_id, brief, context, status, result_course_id")
    .eq("id", generationId)
    .maybeSingle();
  const demande = lireDemandeEliteAi(generation?.context);
  if (!generation || !demande) return { erreur: "Demande introuvable." as const };
  if (!canCreateCourse(user.memberships, generation.organization_id as string)) {
    return { erreur: "Vous n'avez pas le droit de créer une formation dans cette organisation." as const };
  }
  return { user, supabase, generation, demande };
}

/** Relance une génération interrompue : le moteur reprend où il s'était arrêté. */
export async function reprendreEliteAi(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const charge = await chargerDemande(champ(formData, "generation_id", 40));
  if ("erreur" in charge) return { error: charge.erreur };
  if (!eliteAiConfigure()) return { error: MOTEUR_ABSENT };
  const { supabase, generation, demande } = charge;
  if (generation.result_course_id) return { error: "Cette formation est déjà enregistrée dans le catalogue." };

  try {
    await reprendreGeneration(demande.domaine, demande.formationId);
  } catch (e) {
    journaliser("reprise", e);
    if (e instanceof ErreurEliteAi && e.statut === 409) {
      return { error: "Le document d'origine n'est plus disponible : importez-le de nouveau." };
    }
    return { error: MOTEUR_INDISPONIBLE };
  }
  await supabase
    .from("ai_generations")
    .update({ status: "running", error_message: null, completed_at: null })
    .eq("id", generation.id);
  revalidatePath(`/catalogue/elite-ai/suivi/${generation.id}`);
  return { success: "Génération relancée : elle reprend là où elle s'était arrêtée." };
}

/**
 * Enregistre la formation terminée dans le catalogue, en brouillon :
 * formation → version → modules → leçons → activités. Les activités
 * passent par `creerActivitesDeLecon`, comme celles de l'assistant :
 * les corrigés vont dans `questions.expected_answer`.
 */
export async function enregistrerEliteAi(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const charge = await chargerDemande(champ(formData, "generation_id", 40));
  if ("erreur" in charge) return { error: charge.erreur };
  if (!eliteAiConfigure()) return { error: MOTEUR_ABSENT };
  const { user, supabase, generation, demande } = charge;
  const organizationId = generation.organization_id as string;

  // Déjà enregistrée (double clic, retour arrière) : on y retourne, sans doublon.
  if (generation.result_course_id) redirect(`/catalogue/${generation.result_course_id}/modifier`);

  let brut: unknown;
  try {
    const statut = lireStatutEliteAi(await lireStatutBrut(demande.domaine, demande.formationId));
    if (!statut.termine) return { error: "La génération n'est pas encore terminée." };
    brut = await lireExportBrut(demande.domaine, demande.formationId);
  } catch (e) {
    journaliser("lecture de la formation", e);
    return { error: MOTEUR_INDISPONIBLE };
  }
  const lecture = lireExportEliteAi(brut);
  if (!lecture.ok) {
    console.error("[elite-ai] formation illisible :", lecture.erreur);
    return { error: "La formation produite est incomplète et n'a pas été enregistrée. Relancez une génération." };
  }
  const formation = lecture.formation;
  const bilan = bilanFormation(formation);

  // Formation + version (brouillon).
  const base = slugify(formation.titre);
  let slug = base;
  for (let i = 2; i <= 20; i++) {
    const { data: existant } = await supabase
      .from("courses")
      .select("id")
      .eq("organization_id", organizationId)
      .eq("slug", slug)
      .maybeSingle();
    if (!existant) break;
    slug = `${base}-${i}`;
  }
  const briefSecteur = typeof (generation.brief as { secteur?: unknown })?.secteur === "string"
    ? ((generation.brief as { secteur: string }).secteur.trim())
    : "";

  const { data: course, error: erreurCourse } = await supabase
    .from("courses")
    .insert({
      organization_id: organizationId,
      owner_id: user.id,
      title: formation.titre,
      slug,
      description: descriptionFormation(formation),
      target_audience: formation.publicCible || null,
      prerequisites: formation.prerequis.join("\n") || null,
      context_type: "generic",
      sector: briefSecteur || libelleDomaine(demande.domaine),
      format: "online",
      status: "draft",
    })
    .select("id")
    .single();
  if (erreurCourse || !course) {
    console.error("[elite-ai] création de la formation :", erreurCourse?.message);
    return { error: "La formation est prête mais n'a pas pu être créée dans le catalogue. Réessayez." };
  }

  const { data: version, error: erreurVersion } = await supabase
    .from("course_versions")
    .insert({
      course_id: course.id,
      version_number: 1,
      change_summary:
        demande.mode === "document"
          ? `Construite par Elite AI à partir d'un document (${VERSION_ELITE_AI})`
          : `Générée par Elite AI (${VERSION_ELITE_AI})`,
      created_by: user.id,
      status: "draft",
    })
    .select("id")
    .single();
  if (erreurVersion || !version) {
    console.error("[elite-ai] création de la version :", erreurVersion?.message);
    return { error: "La formation a été créée sans son contenu. Supprimez ce brouillon puis réessayez." };
  }
  await supabase.from("courses").update({ current_version_id: version.id }).eq("id", course.id);

  // Modules dans l'ordre ; les leçons d'un module sont écrites en parallèle
  // (leur position est fixée d'avance, l'ordre d'arrivée ne compte pas).
  let leconsCreees = 0;
  for (const [i, mod] of formation.modules.entries()) {
    const { data: moduleCree } = await supabase
      .from("modules")
      .insert({ course_version_id: version.id, title: mod.titre, description: null, position: i + 1, status: "draft" })
      .select("id")
      .single();
    if (!moduleCree) continue;

    const resultats = await Promise.all(
      mod.lecons.map(async (l, j) => {
        const { data: leconCreee } = await supabase
          .from("lessons")
          .insert({
            module_id: moduleCree.id,
            title: l.titre,
            content: {
              type: "text",
              text: l.cours,
              generated_by_ai: true,
              prompt_version: VERSION_ELITE_AI,
              competency_refs: [],
              situation_type: null,
              media_brief: null,
            },
            position: j + 1,
            status: "draft",
          })
          .select("id")
          .single();
        if (!leconCreee) return false;
        await creerActivitesDeLecon(supabase, {
          lessonId: leconCreee.id,
          activities: activitesDeLecon(l),
          competencyRefsLecon: [],
          promptVersion: VERSION_ELITE_AI,
          idsDe: () => [],
        });
        return true;
      })
    );
    leconsCreees += resultats.filter(Boolean).length;
  }

  await supabase
    .from("ai_generations")
    .update({
      status: leconsCreees > 0 ? "succeeded" : "failed",
      error_message: leconsCreees > 0 ? null : "aucune leçon n'a pu être enregistrée",
      // `warnings` : alertes affichées au relecteur dans l'éditeur (provenance IA).
      result: {
        warnings: avertissementsFormation(formation, demande.mode),
        bilan,
        lecons_enregistrees: leconsCreees,
      },
      result_course_id: course.id,
      completed_at: new Date().toISOString(),
    })
    .eq("id", generation.id);

  revalidatePath("/catalogue");
  redirect(`/catalogue/${course.id}/modifier`);
}
