import type { Metadata } from "next";
import Link from "next/link";
import { Retour } from "@/components/nav/Retour";
import { notFound, redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getCurrentUser } from "@/lib/auth/profile";
import { donneAcces } from "@/lib/courses/inscriptions";
import {
  bilanPositionnement,
  estTestDePositionnement,
  VERDICT_CONSEILS,
  VERDICT_LABELS,
} from "@/lib/courses/positionnement";
import { soumettreQcm } from "@/app/(app)/formations/actions";
import { estCorrigeeAutomatiquement, libelleDecision, lireDecision } from "@/lib/courses/correction-auto";
import type { ResultatCorrection } from "@/lib/courses/progression";
import { estEnAttenteDeCorrection, lireTypeQuestion } from "@/lib/courses/questions";
import { ChampReponse, LigneFeedback } from "@/components/activites/ChampReponse";
import { ActiviteRedigee } from "@/components/activites/ActiviteRedigee";
import { RelanceCorrection } from "@/components/activites/RelanceCorrection";
import { estActiviteRedigee } from "@/lib/courses/activites-redigees";
import { corrigeApresCorrection } from "@/lib/courses/corrige-apres-correction";
import { iaConfiguree, modeSimulation } from "@/lib/ai/client";
import { MAX_AIDES_PAR_JOUR, TYPE_AIDE_LABELS, type TypeAide } from "@/lib/tutorat/blocage";
import { generationsDuJour } from "@/lib/tutorat/moteur";
import { BoutonsAide } from "@/components/tutorat/BoutonsAide";
import { AuthForm } from "@/components/ui/AuthForm";
import { Icone } from "@/components/icons";
import { Alert, Card, PageTitle, Panneau } from "@/components/ui";
import { Repli } from "@/components/mobile";

export const metadata: Metadata = { title: "Activité" };

/**
 * Passage d'un QCM (UX/UI §3.5) : consigne, questions, soumission,
 * feedback corrigé. Les bonnes réponses ne sont jamais envoyées au
 * navigateur avant soumission (correction côté serveur).
 *
 * Quatre types de questions (lot 23) : choix unique, vrai/faux et
 * réponse courte sont corrigés à la soumission ; une question ouverte
 * est corrigée automatiquement dans la foulée (lot 27 bis). Tant que
 * cette correction n'a pas abouti, la tentative reste « en cours » et la
 * page la relance d'elle-même — pas de nouvel essai entre-temps.
 */
export default async function ActivitePage({
  params,
}: {
  params: Promise<{ id: string; activiteId: string }>;
}) {
  const { id, activiteId } = await params;
  const user = await getCurrentUser();
  if (!user) redirect("/connexion");

  const supabase = await createClient();

  /* Tenue en charge : en séance, toute la salle ouvre l'activité au même
     moment. Les lectures qui ne dépendent que des identifiants partent
     donc ensemble (un aller-retour au lieu de six). Rien n'est affiché
     avant les contrôles ci-dessous, et la RLS filtre chaque lecture. */
  // Tutorat IA (lot 18) : aides déjà demandées sur cette activité, quota du jour.
  const tuteurDisponible = iaConfiguree() || modeSimulation();
  const [
    { data: formation },
    { data: inscription },
    { data: activite },
    { data: questions },
    { data: derniereTentative },
    { data: aides },
    aidesDuJour,
  ] = await Promise.all([
    supabase.from("courses").select("id, title").eq("id", id).maybeSingle(),
    // Une inscription retirée ou suspendue existe toujours en base :
    // c'est son statut, pas sa présence, qui ouvre le contenu.
    supabase
      .from("enrollments")
      .select("id, status")
      .eq("course_id", id)
      .eq("user_id", user.id)
      .maybeSingle(),
    supabase
      .from("activities")
      .select(
        "id, title, type, instructions, difficulty, lesson_id, content, activity_competencies(competency:competencies(name))"
      )
      .eq("id", activiteId)
      .maybeSingle(),
    // IMPORTANT : expected_answer et explanation ne sont PAS sélectionnés ici
    // (et, depuis la migration 0019, ne sont plus lisibles par l'apprenant).
    supabase
      .from("questions")
      .select("id, type, prompt, options, position, competency_id")
      .eq("activity_id", activiteId)
      .order("position"),
    // Dernière tentative de l'apprenant (feedback corrigé).
    supabase
      .from("attempts")
      .select("id, score, status, feedback, submitted_at, graded_at")
      .eq("activity_id", activiteId)
      .eq("user_id", user.id)
      .order("submitted_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabase
      .from("tutor_help_events")
      .select("id, help_type, response_text, created_at, question_id")
      .eq("user_id", user.id)
      .eq("activity_id", activiteId)
      .order("created_at", { ascending: false })
      .limit(10),
    tuteurDisponible ? generationsDuJour(user.id, ["tutor_help"]) : Promise.resolve(0),
  ]);
  if (!formation) notFound();
  if (!inscription || !donneAcces(inscription.status)) {
    redirect(`/catalogue/${formation.id}`);
  }
  if (!activite) notFound();
  const placement = estTestDePositionnement(activite.content);
  // Activité rédigée (lot 26) : une question ouverte, consigne et
  // critères affichés en tête, réponse corrigée automatiquement.
  const redigee = estActiviteRedigee(activite.type) ? activite.type : null;
  const nbOuvertes = (questions ?? []).filter((q) => lireTypeQuestion(q.type) === "open").length;

  // Bilan du test de positionnement : compétence de chaque question, et
  // nom des compétences concernées. Corrigé d'une activité rédigée :
  // jamais avant la réponse, seulement une fois la copie corrigée
  // (décision du 29/11/2026). Les deux lectures partent ensemble.
  const competenceParQuestion: Record<string, string | null> = {};
  for (const q of questions ?? []) competenceParQuestion[q.id] = (q.competency_id as string | null) ?? null;
  const idsCompetences = [...new Set(Object.values(competenceParQuestion).filter((v): v is string => Boolean(v)))];
  const [{ data: competencesBilan }, corrige] = await Promise.all([
    placement && idsCompetences.length > 0
      ? supabase.from("competencies").select("id, name").in("id", idsCompetences)
      : Promise.resolve({ data: [] as Array<{ id: string; name: string }> }),
    redigee ? corrigeApresCorrection(activite.id, derniereTentative) : Promise.resolve(null),
  ]);
  const nomCompetence = new Map((competencesBilan ?? []).map((c) => [c.id as string, c.name as string]));

  const feedback = (derniereTentative?.feedback ?? null) as ResultatCorrection | null;
  const enAttente = estEnAttenteDeCorrection(derniereTentative?.status);
  // Lot 27 : qui a décidé (correction automatique, ou formateur en révision).
  const decision = lireDecision(derniereTentative?.feedback);
  const automatique = estCorrigeeAutomatiquement(derniereTentative?.feedback);

  const competences = (activite.activity_competencies ?? [])
    .map((ac) => {
      const c = Array.isArray(ac.competency) ? ac.competency[0] : ac.competency;
      return c?.name;
    })
    .filter(Boolean) as string[];

  return (
    <div className="max-w-5xl">
      <Retour href={`/formations/${formation.id}/lecon/${activite.lesson_id}`} historique={false}>
        Retour à la leçon
      </Retour>
      <PageTitle>{activite.title}</PageTitle>

      {redigee ? (
        <ActiviteRedigee
          type={redigee}
          instructions={activite.instructions}
          content={activite.content}
          difficulty={activite.difficulty}
          competences={competences}
          corrige={corrige}
        />
      ) : (
        <>
          <p className="-mt-4 mb-6 text-sm text-slate-500">
            {[
              placement ? "Test de positionnement · sans XP" : "QCM",
              questions && questions.length > 0 ? `${questions.length} question${questions.length > 1 ? "s" : ""}` : null,
              placement ? null : `difficulté ${activite.difficulty}/5`,
              competences.length > 0 ? competences.join(", ") : null,
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>

          {activite.instructions ? (
            <p className="mb-8 max-w-3xl border-l-2 border-brand-300 pl-4 text-[0.9375rem] leading-relaxed text-ink-900">
              {activite.instructions}
            </p>
          ) : null}
        </>
      )}

      {derniereTentative && feedback ? (
        <section aria-label="Dernière tentative" className="mb-8 space-y-3">
          {/* ---------- Le résultat : l'encart sombre de l'écran ---------- */}
          <Panneau ton="encre">
            <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-5">
              <div className="min-w-0">
                <p className="text-sm text-white/65">
                  Dernière tentative
                  {!enAttente && derniereTentative.graded_at
                    ? ` · ${libelleDecision(decision).toLowerCase()} le ${new Date(derniereTentative.graded_at as string).toLocaleDateString("fr-FR", { day: "numeric", month: "long" })}`
                    : ""}
                </p>
                {enAttente || derniereTentative.score === null ? (
                  <p className="mt-1 text-2xl font-semibold tracking-[-0.02em] text-white">Correction en cours</p>
                ) : (
                  <p className="mt-1 flex flex-wrap items-baseline gap-x-3 text-white">
                    <span className="text-4xl font-semibold tracking-[-0.03em] tabular-nums">{Number(derniereTentative.score)} %</span>
                    <span className="text-sm tabular-nums text-white/65">
                      {feedback.nbCorrectes}/{feedback.nbQuestions} bonne{feedback.nbCorrectes > 1 ? "s" : ""} réponse{feedback.nbCorrectes > 1 ? "s" : ""}
                    </span>
                  </p>
                )}
                {!enAttente && !placement ? (
                  <p className="mt-2 text-sm text-white/70">
                    {redigee
                      ? "Vous pouvez répondre à nouveau : seul votre meilleur résultat compte."
                      : "Vous pouvez refaire le QCM : seul votre meilleur score compte."}
                  </p>
                ) : null}
              </div>
              {!enAttente && questions && questions.length > 0 ? (
                <a
                  href="#repondre"
                  className="inline-flex min-h-12 shrink-0 items-center justify-center rounded-full bg-brand-600 px-7 text-sm font-semibold text-white transition-colors hover:bg-brand-500"
                >
                  {redigee ? "Répondre à nouveau" : "Refaire le QCM"}
                </a>
              ) : null}
            </div>
          </Panneau>

          {enAttente ? (
            <Card>
              <div className="space-y-2 text-sm text-slate-600">
                {/* Le message de l'action est perdu au rechargement (le
                    formulaire qui le porte est masqué tant que la copie
                    attend) : le bilan des questions à choix est redit
                    ici, et la correction des réponses rédigées est
                    relancée d'elle-même. */}
                {feedback.nbQuestions - feedback.nbEnAttente > 0 ? (
                  <p>
                    Réponses enregistrées : {feedback.nbCorrectes}/{feedback.nbQuestions - feedback.nbEnAttente} sur les questions à choix.
                  </p>
                ) : null}
                <RelanceCorrection attemptId={derniereTentative.id as string} />
              </div>
            </Card>
          ) : null}

          {/* Bilan du positionnement : c'est le résultat lui-même, donc visible. */}
          {placement && !enAttente ? (
            <Card>
              <h2 className="font-semibold text-ink-900">Votre point de départ, compétence par compétence</h2>
              <ul className="mt-3 space-y-2 text-sm">
                {bilanPositionnement(feedback.details, competenceParQuestion).map((b) => (
                  <li key={b.competencyId} className="rounded-lg border border-sand-200 bg-sand-50 px-3 py-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-medium">{nomCompetence.get(b.competencyId) ?? "Compétence"}</span>
                      <span className="text-xs text-slate-500">
                        {b.nbCorrectes}/{b.nbQuestions} · {b.pourcent} % · {VERDICT_LABELS[b.verdict]}
                      </span>
                    </div>
                    <p className="mt-1 text-slate-600">{VERDICT_CONSEILS[b.verdict]}</p>
                  </li>
                ))}
              </ul>
              <p className="mt-3 text-xs text-slate-500">
                Ce test fixe votre niveau initial ; il ne rapporte pas d&apos;XP. Les leçons et
                les QCM de la formation feront évoluer votre maîtrise.
              </p>
            </Card>
          ) : null}

          {/* Correction détaillée : repliée, elle repoussait les questions sous deux écrans. */}
          <Repli
            titre={(() => {
              const erreurs = feedback.details.filter((d) => d.correcte === false).length;
              return erreurs > 0
                ? `Voir la correction · ${erreurs} erreur${erreurs > 1 ? "s" : ""}`
                : "Voir la correction";
            })()}
          >
            <ul className="space-y-2 text-sm">
              {feedback.details.map((d, i) => (
                <LigneFeedback
                  key={d.questionId}
                  detail={d}
                  numero={i + 1}
                  libelle={redigee ? "Votre réponse" : undefined}
                  libelleCommentaire={automatique && !decision?.revisee_le ? "Commentaire" : "Commentaire du formateur"}
                />
              ))}
            </ul>
            {/* Entraide (lot 15) : après une tentative, l'apprenant peut
                partager son blocage, anonymement, avec ses pairs. */}
            {derniereTentative.score !== null && Number(derniereTentative.score) < 80 ? (
              <p className="mt-3 text-sm">
                <Link
                  href={`/entraide/nouveau?formation=${formation.id}&activite=${activite.id}`}
                  className="font-medium text-brand-700 underline decoration-brand-700/30 underline-offset-[3px] hover:text-brand-800"
                >
                  Partager mon blocage avec mes pairs
                </Link>
              </p>
            ) : null}
          </Repli>
        </section>
      ) : null}

      {!questions || questions.length === 0 ? (
        <Alert kind="info">{redigee ? "Cette activité n'a pas encore de consigne." : "Ce QCM ne contient pas encore de question."}</Alert>
      ) : enAttente ? (
        <Alert kind="info">Vous pourrez répondre à nouveau une fois cette correction terminée.</Alert>
      ) : (
        <div id="repondre" className="scroll-mt-24">
        <Card>
          {derniereTentative && !redigee ? (
            <h2 className="mb-4 font-sans text-lg font-semibold tracking-[-0.015em] text-ink-900">Nouvelle tentative</h2>
          ) : null}
          <AuthForm
            action={soumettreQcm}
            submitLabel={redigee ? "Envoyer ma réponse" : nbOuvertes > 0 ? "Envoyer mes réponses" : "Soumettre mes réponses"}
            pendingLabel={nbOuvertes > 0 ? "Envoi en cours…" : "Correction en cours…"}
            envoiAnime
            libelleFait={redigee ? "Réponse envoyée" : "Réponses envoyées"}
          >
            <input type="hidden" name="course_id" value={formation.id} />
            <input type="hidden" name="activity_id" value={activite.id} />
            {/* Horodatage de l'affichage, pour le bonus de rapidité (lot 14). */}
            <input type="hidden" name="started_at" value={Date.now()} />
            {nbOuvertes > 0 && !redigee ? (
              <p className="text-xs leading-relaxed text-slate-500">
                Toutes les réponses, y compris {nbOuvertes > 1 ? "les réponses rédigées" : "la réponse rédigée"}, sont corrigées
                automatiquement dès l&apos;envoi.
              </p>
            ) : null}
            <div className="space-y-8">
              {questions.map((q, i) => (
                <fieldset key={q.id}>
                  <legend className="mb-3 w-full">
                    {redigee ? (
                      <span className="text-sm font-medium text-slate-900">Votre réponse</span>
                    ) : (
                      <>
                        <span className="block text-xs font-medium tabular-nums text-slate-500">
                          Question {i + 1} sur {questions.length}
                          {lireTypeQuestion(q.type) === "open" ? " · réponse rédigée" : ""}
                        </span>
                        <span className="mt-1 block text-[0.9375rem] font-semibold leading-snug text-ink-900">{q.prompt}</span>
                      </>
                    )}
                  </legend>
                  <ChampReponse
                    question={q}
                    placeholder={redigee ? "Rédigez votre réponse ici." : undefined}
                  />
                </fieldset>
              ))}
            </div>
          </AuthForm>
        </Card>
        </div>
      )}

      {/* ---------- Tuteur IA (lot 18) ---------- */}
      {questions && questions.length > 0 ? (
        <Card className="mt-6">
          <h2 className="flex items-center gap-2 font-sans text-base font-semibold text-ink-900">
            <Icone nom="robot" className="size-5 shrink-0 text-brand-700" />
            Besoin d&apos;aide ?
          </h2>
          <p className="mt-1 text-sm text-slate-500">Le tuteur explique, sans donner la réponse.</p>
          {tuteurDisponible ? (
            <div className="mt-4">
              <BoutonsAide
                activityId={activite.id}
                questions={questions.map((q) => ({ id: q.id, prompt: q.prompt }))}
                aUneTentative={Boolean(derniereTentative)}
                restantes={Math.max(0, MAX_AIDES_PAR_JOUR - aidesDuJour)}
              />
            </div>
          ) : (
            <p className="mt-2 text-sm text-slate-500">
              Le tuteur IA n&apos;est pas configuré sur cette installation. Vous pouvez partager votre blocage dans l&apos;Entraide.
            </p>
          )}
          {(aides ?? []).length > 0 ? (
            <details className="mt-4 text-sm">
              <summary className="cursor-pointer text-slate-500 hover:text-ink-900">
                Aides précédentes sur cette activité ({(aides ?? []).length})
              </summary>
              <ul className="mt-2 space-y-2">
                {(aides ?? []).map((a) => {
                  const numero = questions.findIndex((q) => q.id === a.question_id) + 1;
                  return (
                    <li key={a.id} className="rounded-lg border border-sand-200 bg-sand-50 p-3">
                      <p className="text-xs font-medium text-slate-500">
                        {TYPE_AIDE_LABELS[a.help_type as TypeAide] ?? a.help_type}
                        {numero > 0 ? ` · question ${numero}` : ""} ·{" "}
                        {new Date(a.created_at).toLocaleString("fr-FR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}
                      </p>
                      <p className="mt-1 whitespace-pre-line leading-relaxed text-ink-900">{a.response_text}</p>
                    </li>
                  );
                })}
              </ul>
            </details>
          ) : null}
        </Card>
      ) : null}
    </div>
  );
}
