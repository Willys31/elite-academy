import Link from "next/link";
import type { ReactNode } from "react";
import { ListeFlottante } from "@/components/public/ChampFlottant";
import { EcranTitre, Etiquette, LienSobre, Panneau, Retour } from "@/components/app";
import { Onglets, Repli, type Onglet } from "@/components/mobile";
import { NIVEAU_CALCULE_LABELS } from "@/lib/courses/progression";
import type { SyntheseActivite, SyntheseApprenant } from "@/lib/resultats/resultats";
import { bandeDeBlocage, TON_BANDE, TYPE_BLOCAGE_LABELS, type Bande, type TypeBlocage } from "@/lib/tutorat/blocage";

/**
 * Affichage de l'écran Résultats, séparé du chargement des données :
 * la page lit Supabase, ce composant ne fait que mettre en forme.
 */
export interface DonneesResultats {
  formations: Array<{ id: string; title: string }>;
  choisie: { id: string; title: string; organisation: string | null };
  /** Activités évaluées au programme de la formation. */
  nbActivites: number;
  /** Tentatives lues : zéro tant que personne n'a répondu. */
  nbLignes: number;
  parActivite: SyntheseActivite[];
  parApprenant: SyntheseApprenant[];
  moyenne: number | null;
  blocages: Array<{ nom: string; competence: string; score: number; types: TypeBlocage[] }>;
  /** Copies à corriger, toutes formations encadrées confondues. */
  copies: number;
  competencesFragiles: Array<{ nom: string; domaine: string; sansNiveau: number; moyenne: number | null }>;
}

/** Couleur d'un score : seuils alignés sur le barème de maîtrise. */
function tonScore(score: number): "alerte" | "neutre" | "succes" | "or" {
  if (score < 50) return "alerte";
  if (score < 75) return "neutre";
  if (score < 90) return "succes";
  return "or";
}

export function VueResultats({
  formations,
  choisie,
  nbActivites,
  nbLignes,
  parActivite,
  parApprenant,
  moyenne,
  blocages,
  copies,
  competencesFragiles,
}: DonneesResultats) {
  const enDifficulte = parApprenant.filter((a) => (a.moyenne ?? 100) < 50).length;
  const plusFaible = parActivite[0];

  /* ---------- Rubriques : onglets sur téléphone, deux colonnes sur grand écran ---------- */
  const rubriqueAlertes = (
    <Rubrique
      titre="Alertes de blocage"
      compte={blocages.length}
      aide="Blocage dès 0,6 : exercice de remédiation ou point individuel. Dès 0,8 : pause et entretien."
    >
      <Panneau flush>
        <ul className="divide-y divide-sand-100">
          {blocages.map((b, i) => {
            const bande = bandeDeBlocage(b.score);
            return (
              <li key={i} className="flex flex-col gap-2 px-5 py-3.5 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
                <div className="min-w-0">
                  <p className="font-medium text-ink-900">{b.nom}</p>
                  <p className="mt-0.5 text-sm text-slate-600">{b.competence}</p>
                  <p className="mt-0.5 text-xs text-slate-500">
                    {b.types.length > 0 ? b.types.map((t) => TYPE_BLOCAGE_LABELS[t] ?? t).join(", ") + " · " : ""}
                    {bande.action}
                  </p>
                </div>
                <span className="shrink-0">
                  <Etiquette ton={TON_BANDE[bande.bande as Bande]}>
                    {b.score.toLocaleString("fr-FR")} · {bande.libelle}
                  </Etiquette>
                </span>
              </li>
            );
          })}
        </ul>
      </Panneau>
    </Rubrique>
  );

  const ligneApprenant = (a: (typeof parApprenant)[number]) => (
    <li key={a.userId} className="flex items-center justify-between gap-4 px-5 py-3.5">
      <div className="min-w-0">
        <p className="truncate font-medium text-ink-900">{a.nom}</p>
        <p className="mt-0.5 text-xs text-slate-500">
          {a.nbActivites} activité{a.nbActivites > 1 ? "s" : ""} sur {nbActivites}
        </p>
      </div>
      <Score valeur={a.moyenne} />
    </li>
  );

  const rubriqueApprenants = (
    <Rubrique titre="Qui décroche" compte={parApprenant.length} aide="Du plus en difficulté au plus à l'aise.">
      <ListeRepliee
        elements={parApprenant}
        rendu={ligneApprenant}
        visibles={8}
        nomAutres="apprenants"
      />
    </Rubrique>
  );

  const ligneActivite = (a: (typeof parActivite)[number]) => (
    <li key={a.activityId} className="px-5 py-4">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="line-clamp-2 font-medium text-ink-900">{a.titre}</p>
          <p className="mt-0.5 text-xs text-slate-500">
            {a.nbApprenants} apprenant{a.nbApprenants > 1 ? "s" : ""}
            {a.nbEnDifficulte > 0 ? ` · ${a.nbEnDifficulte} sous 50 %` : ""}
          </p>
        </div>
        <Score valeur={a.moyenne} />
      </div>
      <Repartition repartition={a.repartition} total={a.nbApprenants} />
    </li>
  );

  const rubriqueActivites = (
    <Rubrique titre="Où le groupe bute" compte={parActivite.length} aide={<LegendeTranches />}>
      <ListeRepliee elements={parActivite} rendu={ligneActivite} visibles={6} nomAutres="activités" />
    </Rubrique>
  );

  const rubriqueCompetences = (
    <Rubrique
      titre="Compétences les plus fragiles"
      aide={`Le niveau ${NIVEAU_CALCULE_LABELS.elite} ne se calcule pas : vous l'accordez depuis la fiche de l'apprenant.`}
    >
      <Panneau flush>
        <ul className="divide-y divide-sand-100">
          {competencesFragiles.map((c) => (
            <li key={c.nom} className="flex items-center justify-between gap-4 px-5 py-3.5">
              <div className="min-w-0">
                <p className="font-medium text-ink-900">{c.nom}</p>
                <p className="mt-0.5 text-xs text-slate-500">
                  {[c.domaine, c.sansNiveau > 0 ? `${c.sansNiveau} sans niveau` : ""].filter(Boolean).join(" · ") ||
                    "Tous ont un niveau"}
                </p>
              </div>
              {c.moyenne === null ? (
                <span className="shrink-0 text-xs text-slate-500">Pas encore mesurée</span>
              ) : (
                <Score valeur={c.moyenne} />
              )}
            </li>
          ))}
        </ul>
      </Panneau>
    </Rubrique>
  );

  const onglets: Onglet[] = [
    ...(blocages.length > 0
      ? [{ id: "alertes", libelle: "Alertes", compte: blocages.length, contenu: rubriqueAlertes, colonne: 0 }]
      : []),
    ...(nbLignes > 0
      ? [
          { id: "apprenants", libelle: "Apprenants", compte: parApprenant.length, contenu: rubriqueApprenants, colonne: 0 },
          { id: "activites", libelle: "Activités", compte: parActivite.length, contenu: rubriqueActivites, colonne: 1 },
        ]
      : []),
    ...(competencesFragiles.length > 0
      ? [{ id: "competences", libelle: "Compétences", contenu: rubriqueCompetences, colonne: 1 }]
      : []),
  ];

  return (
    <div>
      <Retour href="/accueil" />
      <EnTeteResultats />

      {/* ---------- Choix de la formation : seulement s'il y a un choix ---------- */}
      {formations.length > 1 ? (
        <form method="get" className="mb-4 flex items-end gap-2">
          <div className="min-w-0 flex-1">
            <ListeFlottante label="Formation" icone="formation" id="formation" name="formation" defaultValue={choisie.id}>
              {formations.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.title}
                </option>
              ))}
            </ListeFlottante>
          </div>
          <button
            type="submit"
            className="inline-flex min-h-11 shrink-0 items-center justify-center rounded-xl border border-sand-200 bg-white px-4 text-sm font-medium text-ink-900 transition-colors duration-200 hover:border-slate-300 hover:bg-sand-50"
          >
            Afficher
          </button>
        </form>
      ) : null}

      {/* ---------- Le bilan du groupe, en un bloc ---------- */}
      <Panneau ton="encre">
        <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-5">
          <div className="min-w-0 max-w-xl">
            <p className="text-sm text-white/65">
              {choisie.title}
              {choisie.organisation ? ` · ${choisie.organisation}` : ""}
            </p>
            {nbLignes > 0 ? (
              <>
                <p className="mt-2 flex items-baseline gap-3">
                  <span className="text-5xl font-semibold tabular-nums tracking-[-0.03em] text-white">
                    {moyenne === null ? "—" : moyenne}
                    {moyenne === null ? null : <span className="text-2xl"> %</span>}
                  </span>
                  <span className="text-sm text-white/65">de moyenne</span>
                </p>
                <p className="mt-2 text-sm text-white/85">
                  {enDifficulte === 0
                    ? "Personne n'est sous 50 % de moyenne."
                    : `${enDifficulte} apprenant${enDifficulte > 1 ? "s" : ""} sous 50 % de moyenne.`}
                </p>
                {plusFaible && plusFaible.moyenne !== null && plusFaible.moyenne < 75 ? (
                  <p className="mt-1 line-clamp-2 text-sm text-white/65">
                    Le plus difficile : {plusFaible.titre} ({plusFaible.moyenne} %)
                  </p>
                ) : null}
              </>
            ) : (
              <>
                <p className="mt-1 text-2xl font-semibold leading-tight tracking-[-0.02em] text-white">
                  Personne n&apos;a encore répondu
                </p>
                <p className="mt-2 text-sm text-white/65">
                  {nbActivites === 0
                    ? "Cette formation ne contient encore aucune activité évaluée."
                    : "Les résultats s'afficheront dès la première tentative."}
                </p>
              </>
            )}
          </div>
          {copies > 0 ? (
            <BoutonEncre href="/resultats/corrections">
              Corriger {copies} copie{copies > 1 ? "s" : ""}
            </BoutonEncre>
          ) : nbLignes === 0 ? (
            <BoutonEncre href={`/catalogue/${choisie.id}/modifier`}>Ouvrir la formation</BoutonEncre>
          ) : null}
        </div>

        {nbLignes > 0 ? (
          <dl className="mt-6 grid grid-cols-2 gap-x-6 gap-y-4 border-t border-white/10 pt-5 sm:grid-cols-4">
            <ValeurEncre libelle="Apprenants" valeur={parApprenant.length} />
            <ValeurEncre libelle="Activités faites" valeur={`${parActivite.length} / ${nbActivites}`} />
            <ValeurEncre libelle="Sous 50 %" valeur={enDifficulte} />
            <ValeurEncre libelle="Alertes de blocage" valeur={blocages.length} />
          </dl>
        ) : null}
        {copies > 0 ? (
          <p className="mt-4 text-xs text-white/60">
            Copies de questions ouvertes, toutes formations confondues : score et points attendent votre note.
          </p>
        ) : null}
      </Panneau>

      {onglets.length > 0 ? (
        <Onglets
          className="mt-6 lg:mt-8"
          libelle="Rubriques des résultats"
          colonnes="lg:grid lg:grid-cols-2 lg:items-start lg:gap-6"
          espaceColonne="lg:space-y-8"
          onglets={onglets}
        />
      ) : null}
    </div>
  );
}

/* ------------------------------------------------------------------
   Éléments de l'écran
   ------------------------------------------------------------------ */

export function EnTeteResultats() {
  return (
    <EcranTitre
      intro="Meilleur essai de chaque apprenant : retenter ne fait jamais baisser la moyenne."
      action={
        <>
          <LienSobre href="/sessions">Mes sessions</LienSobre>
          <LienSobre href="/groupes">Mes groupes</LienSobre>
        </>
      }
    >
      Résultats
    </EcranTitre>
  );
}

/** Rubrique : son titre n'apparaît que sur grand écran, l'onglet le porte sur téléphone. */
function Rubrique({
  titre,
  compte,
  aide,
  children,
}: {
  titre: string;
  compte?: number;
  aide?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section>
      <h2 className="mb-1 hidden items-center gap-2 font-sans text-lg font-bold tracking-[-0.02em] text-ink-900 lg:flex">
        {titre}
        {compte !== undefined ? (
          <span className="rounded-full bg-sand-100 px-2 text-xs font-medium tabular-nums text-slate-600">{compte}</span>
        ) : null}
      </h2>
      {aide ? <div className="mb-3 text-sm text-slate-600">{aide}</div> : <div className="mb-3" />}
      {children}
    </section>
  );
}

/** Les premiers éléments à plat, le reste replié : la liste reste courte. */
function ListeRepliee<T>({
  elements,
  rendu,
  visibles,
  nomAutres,
}: {
  elements: T[];
  rendu: (e: T) => ReactNode;
  visibles: number;
  nomAutres: string;
}) {
  // Un seul élément de plus ne vaut pas un repli : on l'affiche.
  const coupe = elements.length > visibles + 1 ? visibles : elements.length;
  const tete = elements.slice(0, coupe);
  const reste = elements.slice(coupe);
  return (
    <div className="space-y-3">
      <Panneau flush>
        <ul className="divide-y divide-sand-100">{tete.map(rendu)}</ul>
      </Panneau>
      {reste.length > 0 ? (
        <Repli titre={`Les ${reste.length} autres ${nomAutres}`}>
          <ul className="-mx-4 -my-3 divide-y divide-sand-100">{reste.map(rendu)}</ul>
        </Repli>
      ) : null}
    </div>
  );
}

function Score({ valeur }: { valeur: number | null }) {
  if (valeur === null) return <span className="shrink-0 text-sm text-slate-400">—</span>;
  return (
    <span className="shrink-0">
      <Etiquette ton={tonScore(valeur)}>{valeur} %</Etiquette>
    </span>
  );
}

/* Tranches de score : rouge, neutre, vert, orange de la charte pour l'excellence. */
const COULEURS_TRANCHES = ["bg-red-500", "bg-slate-300", "bg-succes-500", "bg-brand-600"];

/** Répartition des apprenants par tranche, en une seule barre segmentée. */
function Repartition({
  repartition,
  total,
}: {
  repartition: Array<{ tranche: string; nombre: number }>;
  total: number;
}) {
  const description = repartition
    .filter((r) => r.nombre > 0)
    .map((r) => `${r.nombre} entre ${r.tranche}`)
    .join(", ");
  return (
    <div
      role="img"
      aria-label={`Répartition : ${description || "aucun score"}`}
      className="mt-3 flex h-2 gap-0.5 overflow-hidden rounded-full bg-sand-100"
    >
      {total > 0
        ? repartition.map((r, i) =>
            r.nombre > 0 ? (
              <span key={r.tranche} className={COULEURS_TRANCHES[i]} style={{ flexGrow: r.nombre }} />
            ) : null
          )
        : null}
    </div>
  );
}

function LegendeTranches() {
  const tranches = ["Sous 50 %", "50 à 74 %", "75 à 89 %", "90 % et plus"];
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-600">
      {tranches.map((t, i) => (
        <li key={t} className="flex items-center gap-1.5">
          <span aria-hidden className={`size-2 rounded-full ${COULEURS_TRANCHES[i]}`} />
          {t}
        </li>
      ))}
    </ul>
  );
}

function ValeurEncre({ libelle, valeur }: { libelle: string; valeur: ReactNode }) {
  return (
    <div className="flex flex-col-reverse">
      <dt className="text-xs text-white/60">{libelle}</dt>
      <dd className="text-lg font-semibold tabular-nums text-white">{valeur}</dd>
    </div>
  );
}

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
