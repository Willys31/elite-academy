import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getCurrentUser } from "@/lib/auth/profile";
import { calculerCompletion } from "@/lib/courses/progression";
import { donneAcces, peutSeDesinscrire } from "@/lib/courses/inscriptions";
import { estTestDePositionnement, positionnementAFaire } from "@/lib/courses/positionnement";
import { seDesinscrireFormation } from "@/app/(app)/formations/actions";
import { DangerForm } from "@/components/ui/DangerForm";
import { Card, EmptyState, PageTitle, Panneau, Retour, StatutEtape } from "@/components/ui";
import { titreModule } from "@/lib/courses/presentation";

export const metadata: Metadata = { title: "Suivre la formation" };

/**
 * Lecteur de cours – vue d'ensemble (UX/UI §3.4).
 *
 * Une question domine : quelle est la prochaine leçon ? Elle a l'encart
 * sombre de l'écran et son bouton. Les modules suivent, repliés sauf
 * celui en cours, chacun avec son avancement ; la désinscription, geste
 * rare, est repliée tout en bas.
 */
export default async function LecteurFormationPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const user = await getCurrentUser();
  if (!user) redirect("/connexion");

  const supabase = await createClient();

  /* Tenue en charge : formation, inscription et leçons terminées ne
     dépendent que des identifiants et partent ensemble. Rien n'est
     affiché avant les contrôles, et la RLS filtre chaque lecture. */
  const [{ data: formation }, { data: inscription }, { data: faites }] = await Promise.all([
    supabase
      .from("courses")
      .select("id, title, current_version_id, status")
      .eq("id", id)
      .maybeSingle(),
    // Inscription requise pour suivre. Une inscription retirée ou
    // suspendue existe toujours en base : c'est son statut, pas sa
    // présence, qui ouvre le contenu.
    supabase
      .from("enrollments")
      .select("id, status, assigned_by")
      .eq("course_id", id)
      .eq("user_id", user.id)
      .maybeSingle(),
    supabase
      .from("progress_records")
      .select("lesson_id")
      .eq("user_id", user.id)
      .eq("course_id", id)
      .not("lesson_id", "is", null),
  ]);
  if (!formation) notFound();
  if (!inscription || !donneAcces(inscription.status)) {
    redirect(`/catalogue/${formation.id}`);
  }
  const desinscription = peutSeDesinscrire({
    statut: inscription.status,
    assigneePar: inscription.assigned_by,
  });

  const { data: modules } = formation.current_version_id
    ? await supabase
        .from("modules")
        .select("id, title, position, lessons(id, title, position, estimated_minutes, activities(id, type, content))")
        .eq("course_version_id", formation.current_version_id)
        .order("position")
    : { data: [] };

  const terminees = new Set((faites ?? []).map((f) => f.lesson_id));

  const toutesLecons = (modules ?? []).flatMap((m) =>
    [...(m.lessons ?? [])].sort((a, b) => a.position - b.position)
  );

  /* Test de positionnement (PRD §9) : s'il existe et n'a pas encore été
     passé, il passe avant les leçons. Une seule passation est demandée. */
  const testsPlacement = toutesLecons.flatMap((l) =>
    (l.activities ?? [])
      .filter((a) => a.type === "quiz" && estTestDePositionnement(a.content))
      .map((a) => ({ id: a.id, lessonId: l.id }))
  );
  let testAFaire: { id: string; lessonId: string } | null = null;
  if (testsPlacement.length > 0) {
    const { data: tentees } = await supabase
      .from("attempts")
      .select("activity_id")
      .eq("user_id", user.id)
      .in(
        "activity_id",
        testsPlacement.map((t) => t.id)
      );
    const aFaire = positionnementAFaire(
      testsPlacement,
      (tentees ?? []).map((t) => t.activity_id as string)
    );
    testAFaire = aFaire ? (testsPlacement.find((t) => t.id === aFaire.id) ?? null) : null;
  }
  const completion = calculerCompletion(
    toutesLecons.filter((l) => terminees.has(l.id)).length,
    toutesLecons.length
  );
  const prochaine = toutesLecons.find((l) => !terminees.has(l.id));

  const listeModules = (modules ?? []).map((m, i) => {
    const lecons = [...(m.lessons ?? [])].sort((a, b) => a.position - b.position);
    return {
      id: m.id,
      numero: i + 1,
      titre: titreModule(m.title),
      lecons,
      faites: lecons.filter((l) => terminees.has(l.id)).length,
    };
  });
  const moduleProchain = prochaine
    ? listeModules.find((m) => m.lecons.some((l) => l.id === prochaine.id))
    : undefined;
  const numeroProchaine =
    prochaine && moduleProchain
      ? `${moduleProchain.numero}.${moduleProchain.lecons.findIndex((l) => l.id === prochaine.id) + 1}`
      : null;
  const nbFaites = toutesLecons.filter((l) => terminees.has(l.id)).length;
  const finie = inscription.status === "completed" || (!prochaine && toutesLecons.length > 0);

  return (
    <div>
      <Retour href="/formations" ton="sobre" />
      <PageTitle>{formation.title}</PageTitle>

      {testAFaire ? (
        <Card className="mb-6 border-gold-400 bg-gold-50/40">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0 flex-1">
              <h2 className="font-semibold text-ink-900">Avant de commencer : le test de positionnement</h2>
              <p className="mt-1 text-sm text-slate-600">
                Quelques questions pour mesurer votre niveau de départ, compétence par compétence. Sans XP, sans
                note : il vous dit par où commencer et ce que vous pouvez parcourir plus vite.
              </p>
            </div>
            <Link
              href={`/formations/${formation.id}/activite/${testAFaire.id}`}
              className="inline-flex min-h-11 items-center rounded-lg bg-ink-950 px-4 py-2 text-sm font-medium text-white hover:bg-ink-900"
            >
              Passer le test
            </Link>
          </div>
        </Card>
      ) : null}

      {/* La prochaine leçon : l'encart sombre de l'écran, une seule action. */}
      {toutesLecons.length > 0 ? (
        <Panneau ton="encre" className="mb-8">
          <div className="flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
            <div className="min-w-0">
              <p className="text-sm text-white/65">
                {finie ? "Formation terminée" : completion === 0 ? "Pour commencer" : "Prochaine leçon"}
              </p>
              {prochaine && !finie ? (
                <>
                  <p className="mt-1 text-xl font-semibold leading-snug text-white sm:text-2xl">
                    {numeroProchaine ? (
                      <span className="mr-2 tabular-nums text-white/50">{numeroProchaine}</span>
                    ) : null}
                    {prochaine.title}
                  </p>
                  {prochaine.estimated_minutes ? (
                    <p className="mt-1 text-sm text-white/65">{prochaine.estimated_minutes} min</p>
                  ) : null}
                </>
              ) : (
                <p className="mt-1 text-xl font-semibold text-white">
                  Toutes les leçons sont terminées. Vous pouvez les revoir quand vous voulez.
                </p>
              )}
            </div>
            {prochaine && !finie ? (
              <Link
                href={`/formations/${formation.id}/lecon/${prochaine.id}`}
                className="inline-flex min-h-12 shrink-0 items-center justify-center rounded-full bg-brand-600 px-7 text-sm font-semibold text-white transition-colors hover:bg-brand-500"
              >
                {completion === 0 ? "Commencer" : "Continuer"}
              </Link>
            ) : finie ? (
              <Link
                href="/certificats"
                className="inline-flex min-h-12 shrink-0 items-center justify-center rounded-full bg-brand-600 px-7 text-sm font-semibold text-white transition-colors hover:bg-brand-500"
              >
                Mes certificats
              </Link>
            ) : null}
          </div>
          <div className="mt-5">
            <div className="flex items-baseline justify-between text-xs text-white/65">
              <span>Progression</span>
              <span className="tabular-nums">
                {nbFaites}/{toutesLecons.length} leçons · {completion} %
              </span>
            </div>
            <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-white/15">
              <div className="h-full rounded-full bg-brand-500" style={{ width: `${completion}%` }} />
            </div>
          </div>
        </Panneau>
      ) : null}

      {listeModules.length === 0 ? (
        <EmptyState
          title="Contenu en préparation"
          hint="Les modules de cette formation ne sont pas encore disponibles."
        />
      ) : (
        <section aria-labelledby="titre-programme">
          <h2 id="titre-programme" className="mb-3 font-semibold text-ink-900">
            Programme
          </h2>
          <div className="space-y-3">
            {listeModules.map((m) => {
              const complet = m.lecons.length > 0 && m.faites === m.lecons.length;
              return (
                <details
                  key={m.id}
                  open={m.id === moduleProchain?.id || (!moduleProchain && m.numero === 1)}
                  className="group rounded-xl border border-sand-200 bg-white shadow-surface"
                >
                  <summary className="flex min-h-14 cursor-pointer list-none items-center gap-3 px-4 py-3 [&::-webkit-details-marker]:hidden sm:px-5">
                    <StatutEtape etat={complet ? "termine" : m.id === moduleProchain?.id ? "en_cours" : "a_faire"} />
                    <span className="min-w-0 flex-1">
                      <span className="block text-xs text-slate-500">Module {m.numero}</span>
                      <span className="line-clamp-2 font-medium text-ink-900">{m.titre}</span>
                    </span>
                    <span className="shrink-0 text-xs tabular-nums text-slate-500">
                      {m.faites}/{m.lecons.length}
                    </span>
                    <svg
                      aria-hidden
                      viewBox="0 0 20 20"
                      className="size-4 shrink-0 text-slate-500 transition-transform duration-200 group-open:rotate-180"
                    >
                      <path d="M5 8l5 5 5-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  </summary>
                  <ol className="divide-y divide-sand-100 border-t border-sand-100">
                    {m.lecons.map((l, j) => {
                      const faite = terminees.has(l.id);
                      const estProchaine = l.id === prochaine?.id;
                      return (
                        <li key={l.id}>
                          <Link
                            href={`/formations/${formation.id}/lecon/${l.id}`}
                            className={`flex min-h-12 items-center gap-3 px-4 py-2.5 text-sm transition-colors hover:bg-sand-50 sm:px-5 ${
                              estProchaine ? "bg-brand-50" : ""
                            }`}
                          >
                            <StatutEtape etat={faite ? "termine" : estProchaine ? "en_cours" : "a_faire"} />
                            <span className="min-w-0 flex-1">
                              <span className={`${faite ? "text-slate-500" : "text-ink-900"}`}>
                                <span className="mr-1.5 text-xs tabular-nums text-slate-400">
                                  {m.numero}.{j + 1}
                                </span>
                                {l.title}
                              </span>
                              {faite || estProchaine ? (
                                <span className="sr-only">{faite ? " (terminée)" : " (prochaine leçon)"}</span>
                              ) : null}
                            </span>
                            {l.estimated_minutes ? (
                              <span className="shrink-0 text-xs tabular-nums text-slate-500">{l.estimated_minutes} min</span>
                            ) : null}
                          </Link>
                        </li>
                      );
                    })}
                  </ol>
                </details>
              );
            })}
          </div>
        </section>
      )}

      {/* Désinscription : repliée tout en bas. C'est un geste rare, qui ne
          doit pas concurrencer « Continuer ». */}
      {desinscription.ok ? (
        <details className="group mt-10 border-t border-sand-200 pt-4">
          <summary className="inline-flex min-h-10 cursor-pointer list-none items-center gap-1.5 text-sm text-slate-500 hover:text-ink-900 [&::-webkit-details-marker]:hidden">
            Se désinscrire de cette formation
            <svg aria-hidden viewBox="0 0 20 20" className="size-4 transition-transform duration-200 group-open:rotate-180">
              <path d="M5 8l5 5 5-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </summary>
          <div className="mt-2 max-w-xl">
            <p className="mb-3 text-sm leading-relaxed text-slate-600">
              La formation disparaîtra de « Mes formations ». Vos leçons terminées et vos résultats de QCM sont
              conservés : si vous vous réinscrivez, vous reprendrez là où vous vous êtes arrêté.
            </p>
            <DangerForm
              action={seDesinscrireFormation}
              label="Se désinscrire"
              confirmLabel="Oui, me désinscrire"
              pendingLabel="Désinscription…"
              question={`Vous désinscrire de « ${formation.title} » ?`}
            >
              <input type="hidden" name="course_id" value={formation.id} />
            </DangerForm>
          </div>
        </details>
      ) : null}
    </div>
  );
}
