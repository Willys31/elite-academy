import type { Metadata } from "next";
import type { ReactNode } from "react";
import { ListeFlottante } from "@/components/public/ChampFlottant";
import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getCurrentUser } from "@/lib/auth/profile";
import { iaConfiguree, modeSimulation } from "@/lib/ai/client";
import { STATUTS_AVEC_ACCES } from "@/lib/courses/inscriptions";
import { NIVEAU_CALCULE_LABELS } from "@/lib/courses/progression";
import {
  bandeDeBlocage,
  construireRecommandations,
  MAX_GENERATIONS_PAR_JOUR,
  tendance,
  TENDANCE_LABELS,
  TON_BANDE,
  TYPE_AIDE_LABELS,
  TYPE_BLOCAGE_LABELS,
  TYPE_EXERCICE_LABELS,
  typeExerciceRecommande,
  type Bande,
  type TypeAide,
  type TypeBlocage,
  type TypeExercice,
  type CompetenceSuivie,
} from "@/lib/tutorat/blocage";
import { LIBELLE_AIDE_PASSAGE, TYPE_AIDE_PASSAGE } from "@/lib/tutorat/passage";
import { generationsDuJour } from "@/lib/tutorat/moteur";
import { genererExercices } from "@/app/(app)/tutorat/actions";
import { AuthForm } from "@/components/ui/AuthForm";
import { Icone } from "@/components/icons";
import { Alert } from "@/components/ui";
import { CransMaitrise, EcranTitre, Etiquette, Jauge, LienOr, Panneau, Retour, SectionTitre, Vide } from "@/components/app";
import { Repli } from "@/components/mobile";

export const metadata: Metadata = { title: "Tutorat IA" };

/**
 * Tableau de bord du tutorat (addendum Tutorat §6.2 et §10.1).
 *
 * L'écran s'ouvre sur une seule chose à faire (l'encart sombre) : un
 * exercice en attente, sinon la compétence qui bloque le plus, sinon une
 * invitation à s'entraîner. Viennent ensuite les compétences, triées du
 * blocage le plus fort au plus faible, les exercices, les recommandations
 * et la génération. L'historique des aides et le fonctionnement du tuteur
 * restent repliés.
 */
export default async function TutoratPage({
  searchParams,
}: {
  searchParams: Promise<{ formation?: string; generes?: string }>;
}) {
  const user = await getCurrentUser();
  if (!user) redirect("/connexion");
  const params = await searchParams;

  const supabase = await createClient();
  const { data: inscriptions } = await supabase
    .from("enrollments")
    .select("course:courses(id, title, course_competencies(competency:competencies(id, name, domain)))")
    .eq("user_id", user.id)
    .in("status", [...STATUTS_AVEC_ACCES])
    .order("created_at", { ascending: false });

  const premier = <T,>(v: T | T[] | null | undefined): T | null =>
    Array.isArray(v) ? (v[0] ?? null) : (v ?? null);

  const formations = (inscriptions ?? [])
    .map((i) => premier(i.course))
    .filter((c): c is NonNullable<typeof c> => Boolean(c))
    .map((c) => ({
      id: c.id as string,
      title: c.title as string,
      competences: ((c.course_competencies ?? []) as Array<{ competency: unknown }>)
        .map((cc) => premier(cc.competency) as { id: string; name: string; domain: string | null } | null)
        .filter((k): k is { id: string; name: string; domain: string | null } => Boolean(k)),
    }));
  const formation = formations.find((f) => f.id === params.formation) ?? formations[0] ?? null;

  if (!formation) {
    return (
      <div>
        <Retour href="/accueil" />
        <EnTete />
        <Vide titre="Aucune formation suivie" texte="Le tuteur travaille compétence par compétence : inscrivez-vous à une formation pour commencer." action={<LienOr href="/catalogue">Parcourir le catalogue</LienOr>} />
      </div>
    );
  }

  const [{ data: scores }, { data: progres }, { data: exercices }, { data: aides }, generationsJour] = await Promise.all([
    supabase.from("competency_blocking_scores").select("competency_id, score, band, blocking_types, history, nb_tentatives, nb_aides, nb_reformulations").eq("user_id", user.id).eq("course_id", formation.id),
    supabase.from("progress_records").select("competency_id, mastery_level, score").eq("user_id", user.id).eq("course_id", formation.id).not("competency_id", "is", null),
    supabase.from("personalized_exercises").select("id, competency_id, exercise_type, difficulty, content, status, score, created_at, completed_at").eq("user_id", user.id).eq("course_id", formation.id).order("created_at", { ascending: false }),
    supabase.from("tutor_help_events").select("id, help_type, passage, response_text, created_at, activity:activities(id, title), lesson:lessons(id, title), competency:competencies(name)").eq("user_id", user.id).eq("course_id", formation.id).order("created_at", { ascending: false }).limit(20),
    generationsDuJour(user.id, ["tutor_exercises"]),
  ]);

  const scorePar = new Map((scores ?? []).map((s) => [s.competency_id as string, s]));
  const niveauPar = new Map((progres ?? []).map((p) => [p.competency_id as string, p]));
  const enAttentePar = new Map<string, number>();
  for (const e of exercices ?? []) {
    if (e.status === "pending") enAttentePar.set(e.competency_id as string, (enAttentePar.get(e.competency_id as string) ?? 0) + 1);
  }

  const suivies: CompetenceSuivie[] = formation.competences.map((c) => {
    const s = scorePar.get(c.id);
    const score = s?.score === null || s?.score === undefined ? null : Number(s.score);
    return {
      competencyId: c.id,
      nom: c.name,
      score,
      bande: bandeDeBlocage(score).bande,
      niveau: (niveauPar.get(c.id)?.mastery_level as string) ?? null,
      exercicesEnAttente: enAttentePar.get(c.id) ?? 0,
      tendance: tendance(((s?.history as number[] | null) ?? []).map(Number)),
    };
  });
  // Le blocage le plus fort d'abord ; les compétences jamais évaluées en dernier.
  const triees = [...suivies].sort((a, b) => (b.score ?? -1) - (a.score ?? -1));
  const recommandations = construireRecommandations(suivies);
  const enAlerte = suivies.filter((c) => c.bande === "important" || c.bande === "critique").length;
  const tuteurDisponible = iaConfiguree() || modeSimulation();
  const generationsRestantes = Math.max(0, MAX_GENERATIONS_PAR_JOUR - generationsJour);

  const enAttente = (exercices ?? []).filter((e) => e.status === "pending");
  const termines = (exercices ?? []).filter((e) => e.status === "completed");
  const moyenne = termines.length > 0 ? Math.round(termines.reduce((s, e) => s + Number(e.score ?? 0), 0) / termines.length) : null;
  const nomCompetence = (id: string) => formation.competences.find((c) => c.id === id)?.name ?? "Compétence";
  const titreExercice = (e: { content: unknown }) => (e.content as { title?: string })?.title ?? "Exercice";

  const prochainExercice = enAttente[enAttente.length - 1] ?? null; // le plus ancien d'abord
  const plusBloquee = triees[0] && (triees[0].bande === "important" || triees[0].bande === "critique" || triees[0].bande === "modere") ? triees[0] : null;
  const peutGenerer = tuteurDisponible && formation.competences.length > 0 && generationsRestantes > 0;

  return (
    <div>
      <Retour href="/accueil" />
      <EnTete />

      {params.generes ? (
        <div className="mb-6"><Alert kind="success">{params.generes} exercice{Number(params.generes) > 1 ? "s" : ""} généré{Number(params.generes) > 1 ? "s" : ""} : à vous de jouer.</Alert></div>
      ) : null}
      {!tuteurDisponible ? (
        <div className="mb-6"><Alert kind="info">Le tuteur IA n&apos;est pas configuré (voir .env.example) : le suivi des blocages reste actif, les aides et les exercices générés sont indisponibles.</Alert></div>
      ) : null}

      {/* ---------- Formation ---------- */}
      {formations.length > 1 ? (
        <form method="get" className="mb-6 flex flex-wrap items-end gap-3">
          <div className="min-w-0 flex-1">
            <ListeFlottante label="Formation" icone="formation" name="formation" defaultValue={formation.id}>
              {formations.map((f) => <option key={f.id} value={f.id}>{f.title}</option>)}
            </ListeFlottante>
          </div>
          <button type="submit" className="inline-flex min-h-11 items-center rounded-lg border border-sand-300 bg-white px-4 text-sm font-medium text-ink-900 hover:bg-sand-50">Afficher</button>
        </form>
      ) : null}

      {/* ---------- La chose à faire : l'encart sombre de l'écran ---------- */}
      <Panneau ton="encre">
        <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-5">
          <div className="min-w-0 max-w-xl">
            {prochainExercice ? (
              <>
                <p className="text-sm text-white/65">
                  {enAttente.length} exercice{enAttente.length > 1 ? "s" : ""} à faire
                </p>
                <p className="mt-1 text-2xl font-semibold leading-tight tracking-[-0.02em] text-white">{titreExercice(prochainExercice)}</p>
                <p className="mt-2 text-sm text-white/65">
                  {nomCompetence(prochainExercice.competency_id as string)} · {TYPE_EXERCICE_LABELS[prochainExercice.exercise_type as TypeExercice]}
                </p>
              </>
            ) : plusBloquee ? (
              <>
                <p className="text-sm text-white/65">{bandeDeBlocage(plusBloquee.score).libelle}</p>
                <p className="mt-1 text-2xl font-semibold leading-tight tracking-[-0.02em] text-white">{plusBloquee.nom}</p>
                <p className="mt-2 text-sm text-white/65">{bandeDeBlocage(plusBloquee.score).action}</p>
              </>
            ) : (
              <>
                <p className="text-sm text-white/65">Rien ne bloque pour l&apos;instant</p>
                <p className="mt-1 text-2xl font-semibold leading-tight tracking-[-0.02em] text-white">Entraînez-vous sur une compétence</p>
                <p className="mt-2 text-sm text-white/65">
                  Le tuteur suit vos réponses et vous signalera le moindre blocage.
                </p>
              </>
            )}
          </div>
          {prochainExercice ? (
            <BoutonEncre href={`/tutorat/exercice/${prochainExercice.id}`}>Commencer l&apos;exercice</BoutonEncre>
          ) : peutGenerer ? (
            <BoutonEncre href="#generer">Préparer un exercice</BoutonEncre>
          ) : null}
        </div>
        <dl className="mt-5 grid grid-cols-3 gap-2 border-t border-white/10 pt-4">
          {[
            { valeur: suivies.length, libelle: suivies.length > 1 ? "Compétences" : "Compétence" },
            { valeur: enAlerte, libelle: enAlerte > 1 ? "Blocages forts" : "Blocage fort" },
            { valeur: moyenne === null ? termines.length : `${termines.length} · ${moyenne} %`, libelle: termines.length > 1 ? "Exercices faits" : "Exercice fait" },
          ].map((c) => (
            <div key={c.libelle} className="flex min-w-0 flex-col-reverse">
              <dt className="truncate text-xs text-white/60">{c.libelle}</dt>
              <dd className="text-lg font-semibold tabular-nums text-white sm:text-xl">{c.valeur}</dd>
            </div>
          ))}
        </dl>
      </Panneau>

      <div className="mt-8 grid gap-8 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] [&>*]:min-w-0">
        <div className="space-y-8">
          {/* ---------- Compétences ---------- */}
          <section aria-labelledby="titre-competences">
            <SectionTitre compte={suivies.length}>
              <span id="titre-competences">Compétences</span>
            </SectionTitre>
            {suivies.length === 0 ? (
              <p className="text-sm text-slate-500">Cette formation n&apos;a pas encore de compétence rattachée.</p>
            ) : (
              <Panneau flush>
                <ul className="divide-y divide-sand-100">
                  {triees.map((c) => {
                    const s = scorePar.get(c.competencyId);
                    const bande = bandeDeBlocage(c.score);
                    const types = ((s?.blocking_types as string[] | null) ?? []) as TypeBlocage[];
                    const nbAides = s ? Number(s.nb_aides) + Number(s.nb_reformulations) : 0;
                    return (
                      <li key={c.competencyId} className="px-4 py-3.5 sm:px-5">
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <p className="line-clamp-2 font-medium text-ink-900">{c.nom}</p>
                            <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500">
                              <CransMaitrise niveau={c.niveau} />
                              <span>{c.niveau ? NIVEAU_CALCULE_LABELS[c.niveau] : "Aucun niveau"}</span>
                              {c.score === null ? <span>· pas encore évaluée</span> : null}
                              {s ? (
                                <span className="tabular-nums">
                                  · {s.nb_tentatives} tentative{Number(s.nb_tentatives) > 1 ? "s" : ""}, {nbAides} aide{nbAides > 1 ? "s" : ""}
                                </span>
                              ) : null}
                            </p>
                          </div>
                          {c.score !== null ? (
                            <span className="shrink-0">
                              <Etiquette ton={TON_BANDE[bande.bande as Bande]}>{bande.bande === "aucun" ? "Aucun blocage" : bande.libelle}</Etiquette>
                            </span>
                          ) : null}
                        </div>
                        {c.score !== null ? (
                          <div className="mt-2.5">
                            <Jauge pourcent={c.score * 100} libelle={`Score de blocage ${c.score} · ${TENDANCE_LABELS[c.tendance]}`} />
                          </div>
                        ) : null}
                        {types.length > 0 ? (
                          <div className="mt-2 flex flex-wrap gap-1.5">
                            {types.map((t) => <Etiquette key={t}>{TYPE_BLOCAGE_LABELS[t] ?? t}</Etiquette>)}
                          </div>
                        ) : null}
                        {c.exercicesEnAttente > 0 ? (
                          <p className="mt-2 text-xs font-medium text-brand-700">
                            {c.exercicesEnAttente} exercice{c.exercicesEnAttente > 1 ? "s" : ""} à faire
                          </p>
                        ) : null}
                      </li>
                    );
                  })}
                </ul>
              </Panneau>
            )}
          </section>

          {/* ---------- Exercices ---------- */}
          {enAttente.length + termines.length > 0 ? (
            <section aria-labelledby="titre-exercices">
              <SectionTitre compte={enAttente.length + termines.length}>
                <span id="titre-exercices">Mes exercices</span>
              </SectionTitre>
              <Panneau flush>
                <ul className="divide-y divide-sand-100">
                  {[...enAttente].reverse().map((e) => (
                    <li key={e.id}>
                      <Link href={`/tutorat/exercice/${e.id}`} className="flex items-center justify-between gap-4 px-4 py-3 text-sm hover:bg-sand-50 sm:px-5">
                        <span className="min-w-0">
                          <span className="block truncate font-medium text-ink-900">{titreExercice(e)}</span>
                          <span className="block truncate text-xs text-slate-500">
                            {nomCompetence(e.competency_id as string)} · {TYPE_EXERCICE_LABELS[e.exercise_type as TypeExercice]} · difficulté {e.difficulty}/5
                          </span>
                        </span>
                        <Etiquette ton="or">À faire</Etiquette>
                      </Link>
                    </li>
                  ))}
                  {termines.slice(0, 10).map((e) => (
                    <li key={e.id}>
                      <Link href={`/tutorat/exercice/${e.id}`} className="flex items-center justify-between gap-4 px-4 py-3 text-sm hover:bg-sand-50 sm:px-5">
                        <span className="min-w-0">
                          <span className="block truncate font-medium text-ink-900">{titreExercice(e)}</span>
                          <span className="block truncate text-xs text-slate-500">
                            {nomCompetence(e.competency_id as string)} · {TYPE_EXERCICE_LABELS[e.exercise_type as TypeExercice]}
                          </span>
                        </span>
                        <Etiquette ton={Number(e.score) >= 80 ? "succes" : "alerte"}>{Number(e.score)} %</Etiquette>
                      </Link>
                    </li>
                  ))}
                </ul>
              </Panneau>
            </section>
          ) : null}
        </div>

        <div className="space-y-8">
          {/* ---------- Recommandations : seulement quand il y en a ---------- */}
          {recommandations.length > 0 ? (
            <section aria-labelledby="titre-recommandations">
              <SectionTitre>
                <span id="titre-recommandations">Recommandations</span>
              </SectionTitre>
              <ul className="space-y-2">
                {recommandations.map((r, i) => (
                  <li key={`${r.type}-${r.competencyId}-${i}`} className="flex gap-3 rounded-xl border border-sand-200 bg-white p-4">
                    <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-brand-50 text-brand-700">
                      <Icone nom={r.type === "trainer_meeting" ? "groupe" : r.type === "peer_help" ? "mains" : r.type === "review" ? "revision" : "ampoule"} className="size-4" />
                    </span>
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-ink-900">{r.titre}</p>
                      <p className="text-xs leading-relaxed text-slate-500">{r.detail}</p>
                      {r.type === "peer_help" ? <Link href={`/entraide/nouveau?formation=${formation.id}&competence=${r.competencyId}`} className="mt-1 inline-block text-xs font-medium text-brand-700 hover:underline">Partager dans l&apos;Entraide</Link> : null}
                      {r.type === "review" ? <Link href="/revision" className="mt-1 inline-block text-xs font-medium text-brand-700 hover:underline">Ouvrir ma révision</Link> : null}
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          {/* ---------- Générer ---------- */}
          <section id="generer" aria-labelledby="titre-generer" className="scroll-mt-24">
            <SectionTitre>
              <span id="titre-generer">Préparer un exercice</span>
            </SectionTitre>
            <Panneau>
              {!tuteurDisponible ? (
                <p className="text-sm text-slate-600">Indisponible sans configuration IA.</p>
              ) : formation.competences.length === 0 ? (
                <p className="text-sm text-slate-600">Cette formation n&apos;a pas de compétence rattachée.</p>
              ) : generationsRestantes === 0 ? (
                <p className="text-sm text-slate-600">
                  Les {MAX_GENERATIONS_PAR_JOUR} préparations du jour sont faites. Revenez demain pour de nouveaux exercices.
                </p>
              ) : (
                <AuthForm action={genererExercices} submitLabel="Préparer" pendingLabel="Préparation en cours…">
                  <input type="hidden" name="course_id" value={formation.id} />
                  <div>
                    <ListeFlottante label="Compétence" icone="cible" id="competency_id" name="competency_id" required>
                      {triees.map((c) => (
                        <option key={c.competencyId} value={c.competencyId}>
                          {c.nom} — {TYPE_EXERCICE_LABELS[typeExerciceRecommande(c.bande, c.niveau)].toLowerCase()}
                        </option>
                      ))}
                    </ListeFlottante>
                  </div>
                  <div>
                    <ListeFlottante label="Nombre d'exercices" aide={`${generationsRestantes} préparation${generationsRestantes > 1 ? "s" : ""} restante${generationsRestantes > 1 ? "s" : ""} aujourd'hui`} id="nb" name="nb" defaultValue="2">
                      {[1, 2, 3].map((n) => <option key={n} value={n}>{n}</option>)}
                    </ListeFlottante>
                  </div>
                  <p className="text-xs leading-relaxed text-slate-500">Le type d&apos;exercice suit votre score de blocage et votre niveau.</p>
                </AuthForm>
              )}
            </Panneau>
          </section>

          {/* ---------- Repliés : historique et fonctionnement ---------- */}
          <div className="space-y-3">
            {(aides ?? []).length > 0 ? (
              <Repli titre="Dernières aides du tuteur" compte={(aides ?? []).length}>
                <ul className="-my-1 divide-y divide-sand-100">
                  {(aides ?? []).map((a) => {
                    const activite = premier(a.activity);
                    const lecon = premier(a.lesson);
                    const comp = premier(a.competency);
                    return (
                      <li key={a.id} className="py-3 text-sm">
                        <p className="text-xs font-medium text-slate-500">
                          {a.help_type === TYPE_AIDE_PASSAGE
                            ? `${LIBELLE_AIDE_PASSAGE}${a.passage ? ` « ${a.passage} »` : ""}`
                            : (TYPE_AIDE_LABELS[a.help_type as TypeAide] ?? a.help_type)}
                          {activite?.title ? ` · ${activite.title}` : lecon?.title ? ` · ${lecon.title}` : ""}
                          {comp?.name ? ` · ${comp.name}` : ""} ·{" "}
                          {new Date(a.created_at).toLocaleDateString("fr-FR", { day: "numeric", month: "short" })}
                        </p>
                        <p className="mt-1 line-clamp-3 leading-relaxed text-ink-900">{a.response_text}</p>
                      </li>
                    );
                  })}
                </ul>
              </Repli>
            ) : null}
            <Repli titre="Comment le tuteur vous aide">
              <ul className="space-y-2 text-sm text-slate-600">
                <li className="flex gap-2"><Icone nom="robot" className="mt-0.5 size-4 shrink-0 text-brand-700" /> Sur chaque question, à toute heure : il reformule, donne un indice ou un exemple, sans jamais donner la réponse.</li>
                <li className="flex gap-2"><Icone nom="mains" className="mt-0.5 size-4 shrink-0 text-brand-700" /><span>Vos pairs, dans l&apos;<Link href="/entraide" className="font-medium text-brand-700 underline underline-offset-2">Entraide</Link>.</span></li>
                <li className="flex gap-2"><Icone nom="groupe" className="mt-0.5 size-4 shrink-0 text-brand-700" /> Votre formateur, alerté dès qu&apos;un blocage devient important.</li>
              </ul>
            </Repli>
          </div>
        </div>
      </div>
    </div>
  );
}

function EnTete() {
  return (
    <EcranTitre intro="Il repère ce qui coince, compétence par compétence, et vous entraîne. Il aide à comprendre, sans donner la réponse.">
      Mon tutorat
    </EcranTitre>
  );
}

/** Bouton plein sur l'encart sombre, 48 px de haut. */
function BoutonEncre({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link
      href={href}
      className="inline-flex min-h-12 shrink-0 items-center justify-center rounded-full bg-brand-600 px-7 text-sm font-semibold text-white transition-colors hover:bg-brand-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-ink-950"
    >
      {children}
    </Link>
  );
}
