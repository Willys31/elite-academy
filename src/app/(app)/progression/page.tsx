import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getCurrentUser } from "@/lib/auth/profile";
import { NIVEAU_CALCULE_LABELS } from "@/lib/courses/progression";
import { CransMaitrise, EcranTitre, Etiquette, LienOr, Panneau, Retour, SectionTitre, Vide } from "@/components/app";
import { Repli } from "@/components/mobile";

export const metadata: Metadata = { title: "Ma progression" };

/** Ordre d'affichage des niveaux dans la légende et le décompte. */
const NIVEAUX = ["fundamentals", "operational", "advanced", "elite"] as const;

/** Rang d'un niveau, 0 pour « en cours d'acquisition » : sert au tri. */
const RANG: Record<string, number> = { fundamentals: 1, operational: 2, advanced: 3, elite: 4 };

/** Teinte de chaque palier dans la barre de l'encart sombre. */
const TEINTE: Record<string, string> = {
  // Sur fond sombre, chaque palier s'éclaire un peu plus ; Elite en blanc.
  en_cours: "bg-white/20",
  fundamentals: "bg-brand-700",
  operational: "bg-brand-500",
  advanced: "bg-brand-300",
  elite: "bg-white",
};

/**
 * Ma progression : maîtrise par compétence, formation par formation.
 * Rappel : le niveau est mesuré compétence par compétence ; le niveau
 * Elite n'est jamais attribué automatiquement.
 */
export default async function ProgressionPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/connexion");

  const supabase = await createClient();
  const { data: progres } = await supabase
    .from("progress_records")
    .select(
      "course_id, mastery_level, score, competency:competencies(name, domain), course:courses(id, title)"
    )
    .eq("user_id", user.id)
    .not("competency_id", "is", null)
    .order("updated_at", { ascending: false });

  // Regrouper par formation.
  const parCours = new Map<
    string,
    {
      titre: string;
      lignes: Array<{
        nom: string;
        domaine: string;
        niveau: string | null;
        score: number | null;
      }>;
    }
  >();
  const compteNiveaux: Record<string, number> = {};
  let enCoursAcquisition = 0;

  for (const p of progres ?? []) {
    const course = Array.isArray(p.course) ? p.course[0] : p.course;
    const comp = Array.isArray(p.competency) ? p.competency[0] : p.competency;
    if (!course || !comp) continue;
    if (!parCours.has(course.id)) {
      parCours.set(course.id, { titre: course.title, lignes: [] });
    }
    parCours.get(course.id)!.lignes.push({
      nom: comp.name,
      domaine: comp.domain ?? "",
      niveau: p.mastery_level,
      score: p.score === null ? null : Number(p.score),
    });
    if (p.mastery_level) {
      compteNiveaux[p.mastery_level] = (compteNiveaux[p.mastery_level] ?? 0) + 1;
    } else {
      enCoursAcquisition += 1;
    }
  }

  const totalNiveaux = NIVEAUX.reduce(
    (n, niveau) => n + (compteNiveaux[niveau] ?? 0),
    0
  );
  const totalEvaluees = totalNiveaux + enCoursAcquisition;
  // Ce qui reste à travailler d'abord : sans niveau, puis du plus bas au plus haut.
  for (const bloc of parCours.values()) {
    bloc.lignes.sort((a, b) => (RANG[a.niveau ?? ""] ?? 0) - (RANG[b.niveau ?? ""] ?? 0) || (a.score ?? 0) - (b.score ?? 0));
  }
  const paliers = [
    { cle: "en_cours", libelle: "En cours", nombre: enCoursAcquisition },
    ...NIVEAUX.map((n) => ({ cle: n as string, libelle: NIVEAU_CALCULE_LABELS[n], nombre: compteNiveaux[n] ?? 0 })),
  ];

  return (
    <div>
      <Retour href="/accueil" />
      <EcranTitre intro="Votre niveau, compétence par compétence, établi sur vos meilleurs résultats et jamais sur une moyenne.">
        Ma progression
      </EcranTitre>

      {parCours.size === 0 ? (
        <Vide
          titre="Pas encore de résultats"
          texte="Réalisez les QCM de vos formations : chaque compétence évaluée apparaîtra ici avec son niveau."
          action={<LienOr href="/formations">Aller à mes formations</LienOr>}
        />
      ) : (
        <>
          {/* Répartition : l'encart sombre de l'écran, une barre par palier. */}
          <Panneau ton="encre">
            <p className="text-sm text-white/65">Compétences évaluées</p>
            <p className="mt-1 text-2xl font-semibold tracking-[-0.02em] text-white">
              <span className="tabular-nums">{totalNiveaux}</span> sur <span className="tabular-nums">{totalEvaluees}</span> ont un niveau
            </p>
            <div
              role="img"
              aria-label={paliers.map((p) => `${p.libelle} : ${p.nombre}`).join(", ")}
              className="mt-4 flex h-2.5 gap-0.5 overflow-hidden rounded-full"
            >
              {paliers
                .filter((p) => p.nombre > 0)
                .map((p) => (
                  <span key={p.cle} className={TEINTE[p.cle]} style={{ flexGrow: p.nombre, flexBasis: 0 }} />
                ))}
            </div>
            <dl className="mt-4 grid grid-cols-3 gap-x-2 gap-y-3 border-t border-white/10 pt-4 sm:grid-cols-5">
              {paliers.map((p) => (
                <div key={p.cle} className="flex min-w-0 flex-col-reverse">
                  <dt className="flex items-center gap-1.5 truncate text-xs text-white/60">
                    <span aria-hidden className={`size-2 shrink-0 rounded-full ${TEINTE[p.cle]}`} />
                    {p.libelle}
                  </dt>
                  <dd className="text-lg font-semibold tabular-nums text-white sm:text-xl">{p.nombre}</dd>
                </div>
              ))}
            </dl>
          </Panneau>

          <div className="mt-8 space-y-8">
            {[...parCours.entries()].map(([courseId, bloc]) => (
              <section key={courseId}>
                <SectionTitre
                  compte={bloc.lignes.length}
                  action={
                    <Link
                      href={`/formations/${courseId}`}
                      className="text-sm font-medium text-brand-700 underline-offset-4 transition duration-200 hover:text-brand-800 hover:underline"
                    >
                      Ouvrir la formation
                    </Link>
                  }
                >
                  {bloc.titre}
                </SectionTitre>
                <Panneau flush>
                  <ul className="divide-y divide-sand-200">
                    {bloc.lignes.map((l, i) => (
                      <li
                        key={i}
                        className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-3.5 sm:px-5"
                      >
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-ink-900">
                            {l.nom}
                          </p>
                          <p className="text-xs text-slate-500">
                            {[l.domaine || null, l.score !== null ? `meilleur résultat ${l.score} %` : null].filter(Boolean).join(" · ")}
                          </p>
                        </div>
                        <div className="flex shrink-0 items-center gap-3">
                          {l.niveau ? (
                            <Etiquette ton={l.niveau === "elite" ? "or" : "neutre"}>
                              {NIVEAU_CALCULE_LABELS[l.niveau] ?? l.niveau}
                            </Etiquette>
                          ) : (
                            <span className="text-xs text-slate-500">
                              En cours d&apos;acquisition
                            </span>
                          )}
                          <CransMaitrise niveau={l.niveau} />
                        </div>
                      </li>
                    ))}
                  </ul>
                </Panneau>
              </section>
            ))}
          </div>

          {/* Légende repliée : quatre crans, dont le dernier ne s'automatise pas. */}
          <div className="mt-8">
            <Repli titre="Comment lire les quatre crans">
              <ul className="grid gap-3 sm:grid-cols-2">
                {[
                  ["Fondamentaux", "comprendre et appliquer avec guidage"],
                  ["Opérationnel", "agir seul en situation courante"],
                  ["Avancé", "analyser et traiter la complexité"],
                  ["Elite", "maîtriser, améliorer, transmettre"],
                ].map(([nom, detail], i) => (
                  <li key={nom} className="flex items-center gap-3">
                    <CransMaitrise niveau={NIVEAUX[i]} />
                    <span className="min-w-0 text-sm">
                      <span className="font-medium text-ink-900">{nom}</span>
                      <span className="text-slate-500"> — {detail}</span>
                    </span>
                  </li>
                ))}
              </ul>
              <p className="mt-4 border-l-2 border-brand-300 pl-4 text-sm leading-relaxed text-slate-600">
                Le quatrième cran ne s&apos;obtient jamais par le calcul. Il est
                accordé par un formateur ou un administrateur qui atteste que
                vous savez transmettre la compétence.
              </p>
            </Repli>
          </div>
        </>
      )}
    </div>
  );
}
