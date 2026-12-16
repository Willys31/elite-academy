import "server-only";

import { createAdminClient } from "@/lib/supabase/admin";
import { appelerLlmJson, iaConfiguree, modeleConfigure, modeSimulation, traceIa } from "@/lib/ai/client";
import { extraireJson } from "@/lib/ai/schema";
import {
  construirePromptAnalyseSession,
  PROMPT_VERSION_SESSION,
  SYSTEM_ANALYSE_SESSION,
} from "@/lib/ai/prompts";
import { simulerAnalyseSession } from "@/lib/ai/simulation";
import { validerAnalyseSession } from "@/lib/sessions/analyse";
import {
  parserTranscriptTexte,
  rapprocherLocuteurs,
  type SegmentTranscription,
} from "@/lib/sessions/tldv";
import { calculerPresence, presenceAvecJustification } from "@/lib/sessions/presence";
import { meetConfigure, participantsDeLaSalle } from "@/lib/sessions/meet";
import { rapprocherPresencesMeet, type CanalParticipant } from "@/lib/sessions/visio";
import { XP_FIXES } from "@/lib/gamification/xp";
import { decernerBadge, totalXp, verifierBadges } from "@/lib/gamification/moteur";
import { aChangeDeNiveau, libelleNiveau } from "@/lib/gamification/niveaux";
import { emettreNotification, emettreNotifications } from "@/lib/notifications/emettre";

/**
 * Moteur des sessions hybrides – côté serveur uniquement.
 *
 * - `cloturerEtCalculerPresences` : à la clôture, calcule le statut de
 *   présence de chaque participant (lib pure `calculerPresence`), crédite
 *   les points (présence, ponctualité, complétion, top 3), décerne les
 *   badges de session et notifie.
 * - `analyserTranscription` : lance l'analyse IA d'une transcription
 *   (webhook ou import), avec traçabilité `ai_generations`.
 *
 * Aucune fonction ne lève : les erreurs sont journalisées.
 */

type Admin = ReturnType<typeof createAdminClient>;

function loguer(operation: string, erreur: unknown) {
  if (erreur) console.error(`[sessions] ${operation}`, erreur);
}

function admin(): Admin | null {
  try {
    return createAdminClient();
  } catch (erreur) {
    loguer("client admin", erreur);
    return null;
  }
}

/** Limite de texte envoyé au LLM (≈ 30 000 jetons). */
const MAX_TEXTE_IA = 120_000;

// ------------------------------------------------------------
// Clôture
// ------------------------------------------------------------

/**
 * Exécute `tache` sur chaque élément, `taille` à la fois : assez de
 * parallélisme pour qu'une grande séance se clôture vite, sans ouvrir
 * des centaines de requêtes simultanées vers la base.
 */
async function parLots<T>(elements: T[], taille: number, tache: (e: T) => Promise<void>): Promise<void> {
  for (let i = 0; i < elements.length; i += taille) {
    await Promise.all(elements.slice(i, i + taille).map(tache));
  }
}

const TAILLE_LOT = 10;

/** Points de séance crédités à la clôture, une fois par (apprenant, type, séance). */
const TYPES_XP_SEANCE = ["session_presence", "session_ponctualite", "session_completion", "session_top3"] as const;
type TypeXpSeance = (typeof TYPES_XP_SEANCE)[number];

function libelleStatut(statut: string): string {
  switch (statut) {
    case "present":
      return "Présent";
    case "partial":
      return "Partiel";
    case "late":
      return "En retard";
    case "left_early":
      return "Parti en avance";
    default:
      return "Absent";
  }
}

/**
 * Clôture : présence, points, compteurs, badges et notifications de tous
 * les participants.
 *
 * Tenue en charge : le travail est groupé par étape plutôt que fait
 * participant après participant (une quinzaine d'allers-retours chacun
 * auparavant). Les points de séance sont écrits en une insertion, les
 * compteurs en une écriture, les notifications en une émission ; seuls
 * les badges et les statuts restent par participant, traités par lots
 * parallèles.
 */
export async function cloturerEtCalculerPresences(sessionId: string): Promise<void> {
  const client = admin();
  if (!client) return;

  const { data: session } = await client
    .from("live_sessions")
    .select("id, organization_id, course_id, title, starts_at, ends_at, closed_at")
    .eq("id", sessionId)
    .maybeSingle();
  if (!session) return;
  const cloturee = (session.closed_at as string) ?? new Date().toISOString();
  const organisationId = session.organization_id as string;
  const formationId = (session.course_id as string) ?? null;

  const [{ data: participants }, { data: tentatives }, { data: lancements }, { data: dejaCredites }] =
    await Promise.all([
      client
        .from("session_participants")
        .select("id, user_id, joined_at, left_at, justification_status")
        .eq("session_id", sessionId)
        .order("joined_at"),
      client.from("attempts").select("user_id, activity_id, score").eq("session_id", sessionId),
      client.from("live_events").select("payload").eq("session_id", sessionId).eq("type", "activity_launched"),
      // Points déjà crédités pour cette séance (clôture rejouée) : jamais deux fois.
      client
        .from("xp_events")
        .select("user_id, xp_type")
        .eq("reference_id", sessionId)
        .in("xp_type", [...TYPES_XP_SEANCE]),
    ]);

  const premiereArrivee = (participants ?? [])[0]?.joined_at as string | undefined;
  const activitesLancees = new Set(
    (lancements ?? [])
      .map((e) => (e.payload as { activity_id?: string | null })?.activity_id)
      .filter((a): a is string => typeof a === "string" && a.length > 0)
  );

  // Meilleur score par (participant, activité) → total par participant.
  const meilleurs = new Map<string, Map<string, number>>();
  for (const t of tentatives ?? []) {
    if (t.score === null) continue;
    const parActivite = meilleurs.get(t.user_id) ?? new Map<string, number>();
    const actuel = parActivite.get(t.activity_id) ?? -1;
    if (Number(t.score) > actuel) parActivite.set(t.activity_id, Number(t.score));
    meilleurs.set(t.user_id, parActivite);
  }
  const top3 = [...meilleurs.entries()]
    .map(([userId, m]) => ({ userId, total: [...m.values()].reduce((a, b) => a + b, 0) }))
    .sort((a, b) => b.total - a.total)
    .slice(0, 3)
    .map((t) => t.userId);

  // 1. Présence de chacun (calcul pur) et points à créditer.
  const deja = new Set((dejaCredites ?? []).map((l) => `${l.user_id}|${l.xp_type}`));
  const lignes = (participants ?? []).map((p) => {
    const userId = p.user_id as string;
    const entree = {
      debutPrevu: (session.starts_at as string) ?? null,
      finPrevue: (session.ends_at as string) ?? null,
      cloturee,
      arrivee: (p.joined_at as string) ?? null,
      depart: (p.left_at as string) ?? null,
      premiereArrivee: premiereArrivee ?? null,
    };
    const presence =
      p.justification_status === "accepted" ? presenceAvecJustification(entree) : calculerPresence(entree);

    const points: Array<{ type: TypeXpSeance; montant: number; details?: Record<string, unknown> }> = [];
    if (presence.xp.presence > 0) {
      points.push({
        type: "session_presence",
        montant: presence.xp.presence + presence.xp.penalite,
        details: { statut: presence.statut, taux: presence.taux },
      });
    }
    if (presence.xp.ponctualite > 0) points.push({ type: "session_ponctualite", montant: presence.xp.ponctualite });
    if (presence.statut !== "absent") points.push({ type: "session_completion", montant: XP_FIXES.session_completion });
    if (top3.includes(userId)) {
      points.push({ type: "session_top3", montant: XP_FIXES.session_top3, details: { rang: top3.indexOf(userId) + 1 } });
    }

    const repondu = meilleurs.get(userId);
    const actif =
      activitesLancees.size > 0 && Boolean(repondu) && [...activitesLancees].every((a) => repondu!.has(a));

    return {
      participantId: p.id as string,
      userId,
      parti: Boolean(p.left_at),
      presence,
      actif,
      points: points
        .map((x) => ({ ...x, montant: Math.round(x.montant) }))
        .filter((x) => x.montant > 0 && !deja.has(`${userId}|${x.type}`)),
    };
  });
  const userIds = [...new Set(lignes.map((l) => l.userId))];

  // 2. Total d'XP de chacun avant crédit (passage de niveau).
  const avant = new Map<string, number>();
  await parLots(
    lignes.filter((l) => l.points.length > 0),
    TAILLE_LOT,
    async (l) => {
      avant.set(l.userId, await totalXp(l.userId, client));
    }
  );

  // 3. Points de séance : une seule insertion pour toute la séance.
  const evenement = (l: (typeof lignes)[number], x: (typeof lignes)[number]["points"][number]) => ({
    user_id: l.userId,
    organization_id: organisationId,
    course_id: formationId,
    session_id: sessionId,
    xp_type: x.type,
    xp_amount: x.montant,
    reference_id: sessionId,
    details: x.details ?? {},
  });
  const credite = new Map<string, number>();
  const aCrediter = lignes.flatMap((l) => l.points.map((x) => ({ l, x })));
  if (aCrediter.length > 0) {
    const { error } = await client.from("xp_events").insert(aCrediter.map(({ l, x }) => evenement(l, x)));
    if (!error) {
      for (const { l, x } of aCrediter) credite.set(l.userId, (credite.get(l.userId) ?? 0) + x.montant);
    } else {
      // Un doublon (clôture concurrente) fait échouer tout le lot :
      // reprise ligne par ligne, chacune refusée seule si déjà créditée.
      if (error.code !== "23505") loguer("points de séance (lot)", error);
      await parLots(aCrediter, TAILLE_LOT, async ({ l, x }) => {
        const { error: erreurLigne } = await client.from("xp_events").insert(evenement(l, x));
        if (erreurLigne) {
          if (erreurLigne.code !== "23505") loguer(`points de séance (${x.type})`, erreurLigne);
          return;
        }
        credite.set(l.userId, (credite.get(l.userId) ?? 0) + x.montant);
      });
    }
  }

  const notifications: Parameters<typeof emettreNotifications>[0] = [];
  for (const [userId, montant] of credite) {
    const nouveau = aChangeDeNiveau(avant.get(userId) ?? 0, (avant.get(userId) ?? 0) + montant);
    if (nouveau) {
      notifications.push({
        userId,
        organizationId: organisationId,
        type: "niveau_atteint",
        title: `Niveau ${nouveau.niveau} atteint · ${nouveau.titre}`,
        body: libelleNiveau(nouveau),
        href: "/badges",
      });
    }
  }

  // 4. Compteurs : une lecture et une écriture pour tous les participants.
  const compteurs = new Map<string, Record<string, number>>(userIds.map((u) => [u, {}]));
  if (userIds.length > 0) {
    const { data: progression } = await client
      .from("badge_progress")
      .select("user_id, counter_key, current_value")
      .in("user_id", userIds);
    for (const l of progression ?? []) {
      const c = compteurs.get(l.user_id as string);
      if (c) c[l.counter_key as string] = Number(l.current_value);
    }
  }
  const presents = new Set(lignes.filter((l) => l.presence.statut !== "absent").map((l) => l.userId));
  if (presents.size > 0) {
    const maintenant = new Date().toISOString();
    const lignesCompteur = [...presents].map((userId) => {
      const c = compteurs.get(userId)!;
      c.sessions_presentes = (c.sessions_presentes ?? 0) + 1;
      return { user_id: userId, counter_key: "sessions_presentes", current_value: c.sessions_presentes, updated_at: maintenant };
    });
    const { error } = await client.from("badge_progress").upsert(lignesCompteur, { onConflict: "user_id,counter_key" });
    loguer("compteur de séances", error);
  }

  // 5. Badges (par apprenant, en séquence pour lui, en parallèle entre
  //    apprenants) et statut de présence de chaque participant.
  await Promise.all([
    parLots(userIds, TAILLE_LOT, async (userId) => {
      if (lignes.some((l) => l.userId === userId && l.actif)) {
        await decernerBadge(userId, organisationId, "actif_session", sessionId, { course_id: session.course_id });
      }
      await verifierBadges(userId, organisationId, compteurs.get(userId));
    }),
    parLots(lignes, TAILLE_LOT, async (l) => {
      const { error } = await client
        .from("session_participants")
        .update({
          presence_status: l.presence.statut,
          punctuality_status: l.presence.ponctualite,
          presence_seconds: l.presence.dureeSecondes,
          xp_awarded: credite.get(l.userId) ?? 0,
          attendance_status: l.parti ? "left" : "present",
        })
        .eq("id", l.participantId);
      loguer("statut de présence", error);
    }),
  ]);

  if (top3[0] && activitesLancees.size > 0) {
    await decernerBadge(top3[0], organisationId, "roi_du_direct", sessionId, { course_id: session.course_id });
  }

  for (const l of lignes) {
    const xp = credite.get(l.userId) ?? 0;
    notifications.push({
      userId: l.userId,
      organizationId: organisationId,
      type: "presence_confirmee",
      title: `Session « ${session.title} » terminée`,
      body: `Statut : ${libelleStatut(l.presence.statut)}${xp > 0 ? ` · +${xp} XP` : ""}. Donnez votre avis sur la session.`,
      href: `/sessions/${sessionId}/participer`,
    });
  }
  await emettreNotifications(notifications);
}

/** Recalcule la présence d'un seul participant (justification traitée). */
export async function recalculerPresenceParticipant(participantId: string): Promise<void> {
  const client = admin();
  if (!client) return;
  const { data: p } = await client
    .from("session_participants")
    .select("id, user_id, joined_at, left_at, justification_status, session:live_sessions(organization_id, course_id, starts_at, ends_at, closed_at)")
    .eq("id", participantId)
    .maybeSingle();
  if (!p) return;
  const session = Array.isArray(p.session) ? p.session[0] : p.session;
  if (!session?.closed_at) return;

  const entree = {
    debutPrevu: (session.starts_at as string) ?? null,
    finPrevue: (session.ends_at as string) ?? null,
    cloturee: session.closed_at as string,
    arrivee: (p.joined_at as string) ?? null,
    depart: (p.left_at as string) ?? null,
  };
  const presence =
    p.justification_status === "accepted" ? presenceAvecJustification(entree) : calculerPresence(entree);
  await client
    .from("session_participants")
    .update({
      presence_status: presence.statut,
      punctuality_status: presence.ponctualite,
      presence_seconds: presence.dureeSecondes,
    })
    .eq("id", participantId);
}

// ------------------------------------------------------------
// Visio : présence reprise de Google Meet (lot 19)
// ------------------------------------------------------------

/**
 * Lit les participants de la salle Meet de la session et reporte
 * l'arrivée et le départ réels des inscrits à distance. Appelée juste
 * avant le calcul de présence à la clôture, puis à la demande du
 * formateur (les statuts sont alors recalculés, pas les points).
 * Renvoie un message d'erreur, ou null.
 */
export async function synchroniserPresenceMeet(
  sessionId: string,
  options: { recalculer?: boolean } = {}
): Promise<string | null> {
  const client = admin();
  if (!client) return "Configuration serveur incomplète.";
  if (!meetConfigure()) return "Google Meet n'est pas configuré (voir .env.example).";

  const { data: session } = await client
    .from("live_sessions")
    .select("id, trainer_id, meet_space_name, closed_at")
    .eq("id", sessionId)
    .maybeSingle();
  if (!session?.meet_space_name) return "Cette session n'a pas de salle Meet créée par la plateforme.";

  let participantsMeet;
  try {
    participantsMeet = await participantsDeLaSalle(session.meet_space_name as string);
  } catch (erreur) {
    loguer("lecture de la salle Meet", erreur);
    return "Google Meet n'a pas répondu. Réessayez dans quelques minutes.";
  }

  const [{ data: participants }, { data: formateur }] = await Promise.all([
    client
      .from("session_participants")
      .select("id, user_id, channel, profile:profiles(full_name)")
      .eq("session_id", sessionId),
    client.from("profiles").select("id, full_name").eq("id", session.trainer_id).maybeSingle(),
  ]);
  const inscrits = (participants ?? []).map((p) => {
    const profil = Array.isArray(p.profile) ? p.profile[0] : p.profile;
    return {
      participantId: p.id as string,
      userId: p.user_id as string,
      fullName: (profil?.full_name as string) || "",
      canal: p.channel as CanalParticipant,
    };
  });
  const resultat = rapprocherPresencesMeet(
    participantsMeet,
    inscrits.filter((i) => i.fullName),
    formateur ? { userId: formateur.id as string, fullName: (formateur.full_name as string) || "" } : null,
    (session.closed_at as string) ?? null
  );

  await parLots(resultat.presences, TAILLE_LOT, async (p) => {
    const { error } = await client
      .from("session_participants")
      .update({ joined_at: p.arrivee, left_at: p.depart, attendance_status: p.depart ? "left" : "present" })
      .eq("id", p.participantId);
    loguer("présence Meet", error);
    if (options.recalculer) await recalculerPresenceParticipant(p.participantId);
  });

  const { error } = await client
    .from("live_sessions")
    .update({
      visio_started_at: resultat.debutVisio,
      visio_ended_at: resultat.finVisio ?? (session.closed_at as string | null),
      visio_synced_at: new Date().toISOString(),
      visio_unmatched: resultat.nonReconnus,
    })
    .eq("id", sessionId);
  loguer("fenêtre de visio", error);
  return null;
}

// ------------------------------------------------------------
// Analyse IA d'une transcription
// ------------------------------------------------------------

/**
 * Analyse une transcription. `demandeurId` = formateur qui déclenche
 * (ligne `ai_generations` à son nom) ; null depuis le webhook (ligne au
 * nom du formateur animateur). Renvoie un message d'erreur, ou null.
 */
export async function analyserTranscription(
  transcriptId: string,
  demandeurId: string | null,
  options: { anonymiser?: boolean } = {}
): Promise<string | null> {
  const client = admin();
  if (!client) return "Configuration serveur incomplète.";

  const { data: transcript } = await client
    .from("meeting_transcripts")
    .select("id, session_id, transcript_text, segments, session:live_sessions(id, organization_id, course_id, trainer_id, title, starts_at, ends_at, closed_at, course:courses(title))")
    .eq("id", transcriptId)
    .maybeSingle();
  if (!transcript) return "Transcription introuvable.";
  const session = Array.isArray(transcript.session) ? transcript.session[0] : transcript.session;
  if (!session) return "Session introuvable.";

  if (!iaConfiguree("analyse_session") && !modeSimulation()) {
    await client.from("live_sessions").update({ analysis_status: "pending" }).eq("id", session.id);
    return "Aucune configuration IA : l'analyse est mise en attente (voir .env.example).";
  }

  // Segments : ceux de tl;dv, sinon parsés depuis le texte.
  let segments = (transcript.segments as SegmentTranscription[] | null) ?? [];
  if (!Array.isArray(segments) || segments.length === 0) {
    segments = parserTranscriptTexte(transcript.transcript_text as string);
  }

  const [{ data: participants }, { data: formateur }] = await Promise.all([
    client
      .from("session_participants")
      .select("user_id, profile:profiles!session_participants_user_id_fkey(full_name)")
      .eq("session_id", session.id),
    client.from("profiles").select("id, full_name").eq("id", session.trainer_id).maybeSingle(),
  ]);
  const personnes = (participants ?? []).map((p) => {
    const profil = Array.isArray(p.profile) ? p.profile[0] : p.profile;
    return { userId: p.user_id as string, fullName: (profil?.full_name as string) || "Apprenant" };
  });
  const formateurPersonne = formateur ? { userId: formateur.id as string, fullName: (formateur.full_name as string) || "Formateur" } : null;
  const rapprochements = rapprocherLocuteurs([...new Set(segments.map((s) => s.locuteur))], personnes, formateurPersonne);

  const dureeMinutes =
    session.starts_at && (session.ends_at || session.closed_at)
      ? Math.round((new Date((session.ends_at ?? session.closed_at) as string).getTime() - new Date(session.starts_at as string).getTime()) / 60_000)
      : null;
  const course = Array.isArray(session.course) ? session.course[0] : session.course;

  await client.from("live_sessions").update({ analysis_status: "running" }).eq("id", session.id);

  const { data: generation } = await client
    .from("ai_generations")
    .insert({
      organization_id: session.organization_id,
      requested_by: demandeurId ?? session.trainer_id,
      generation_type: "session_analysis",
      brief: { titre: session.title, anonymiser: Boolean(options.anonymiser) },
      context: { session_id: session.id, transcript_id: transcriptId, source: demandeurId ? "formateur" : "webhook", ia: traceIa("analyse_session") },
      prompt_version: PROMPT_VERSION_SESSION,
      model_name: modeleConfigure("analyse_session"),
      status: "running",
    })
    .select("id")
    .single();

  const echec = async (message: string) => {
    if (generation) {
      await client
        .from("ai_generations")
        .update({ status: "failed", error_message: message, completed_at: new Date().toISOString() })
        .eq("id", generation.id);
    }
    await client.from("live_sessions").update({ analysis_status: "failed" }).eq("id", session.id);
    return message;
  };

  let jsonReponse: unknown | null;
  let modele = modeleConfigure("analyse_session");
  let inputTokens: number | null = null;
  let outputTokens: number | null = null;
  try {
    if (modeSimulation()) {
      jsonReponse = extraireJson(simulerAnalyseSession({
        titre: session.title as string,
        formateur: formateurPersonne?.fullName ?? "Formateur",
        locuteurs: [...new Set(segments.map((s) => s.locuteur))],
        extraits: segments.slice(0, 6).map((s) => ({ locuteur: s.locuteur, texte: s.texte })),
      }));
    } else {
      const texte = (transcript.transcript_text as string).slice(0, MAX_TEXTE_IA);
      const reponse = await appelerLlmJson(
        SYSTEM_ANALYSE_SESSION,
        construirePromptAnalyseSession({
          titre: session.title as string,
          formation: (course?.title as string) ?? null,
          dureeMinutes,
          formateur: formateurPersonne?.fullName ?? "Formateur",
          participants: personnes.map((p) => p.fullName),
          transcript: texte,
          anonymiser: Boolean(options.anonymiser),
        }),
        { tache: "analyse_session" }
      );
      jsonReponse = reponse.json;
      modele = reponse.modele;
      inputTokens = reponse.inputTokens;
      outputTokens = reponse.outputTokens;
    }
  } catch (erreur) {
    loguer("appel LLM", erreur);
    return echec(erreur instanceof Error ? erreur.message : "L'analyse a échoué.");
  }

  const analyse = validerAnalyseSession(jsonReponse);
  if (!analyse.ok) return echec(analyse.erreur);
  const r = analyse.resultat;

  // Observations : une par intervention, rapprochée d'une personne.
  const parLocuteur = new Map(rapprochements.map((x) => [x.locuteur.toLowerCase(), x]));
  await client.from("intervention_observations").delete().eq("transcript_id", transcriptId);
  if (r.interventions.length > 0) {
    const { error } = await client.from("intervention_observations").insert(
      r.interventions.map((i) => {
        const rap = parLocuteur.get(i.speaker.toLowerCase());
        return {
          session_id: session.id,
          transcript_id: transcriptId,
          user_id: rap?.userId ?? null,
          speaker_label: i.speaker,
          speaker_type: rap?.type ?? "unknown",
          start_seconds: i.start_seconds,
          end_seconds: i.end_seconds,
          snippet: i.snippet,
          intervention_type: i.type,
          quality_score: i.quality_score,
        };
      })
    );
    loguer("observations", error);
  }

  const { error: erreurTranscript } = await client
    .from("meeting_transcripts")
    .update({
      summary: r.summary,
      key_points: r.key_points,
      keywords: r.keywords,
      insights: r.insights,
      speakers: rapprochements,
      analysis_generation_id: generation?.id ?? null,
      analyzed_at: new Date().toISOString(),
    })
    .eq("id", transcriptId);
  loguer("enregistrement de l'analyse", erreurTranscript);

  if (generation) {
    await client
      .from("ai_generations")
      .update({
        status: "succeeded",
        result: r as unknown as Record<string, unknown>,
        model_name: modele,
        input_tokens: inputTokens,
        output_tokens: outputTokens,
        completed_at: new Date().toISOString(),
      })
      .eq("id", generation.id);
  }
  await client.from("live_sessions").update({ analysis_status: "done" }).eq("id", session.id);

  // Notifications : le formateur, puis les participants consentants.
  await emettreNotification({
    userId: session.trainer_id as string,
    organizationId: session.organization_id as string,
    type: "resume_disponible",
    title: `Le résumé de « ${session.title} » est disponible`,
    body: r.insights.recommendations_trainer[0] ?? null,
    href: `/sessions/${session.id}/bilan`,
  });
  const { data: consentants } = await client
    .from("session_participants")
    .select("user_id")
    .eq("session_id", session.id)
    .eq("recording_consent", true);
  await emettreNotifications(
    (consentants ?? []).map((p) => ({
      userId: p.user_id as string,
      organizationId: session.organization_id as string,
      type: "bilan_session" as const,
      title: `Résumé et points clés de « ${session.title} »`,
      body: r.key_points[0] ?? null,
      href: `/sessions/${session.id}/participer`,
    }))
  );

  return null;
}
