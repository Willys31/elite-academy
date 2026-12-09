/**
 * Composants des écrans CONNECTÉS.
 *
 * Vocabulaire plus riche que `@/components/ui` (chiffres, jauges,
 * panneaux, états vides), sur la même matière : surfaces blanches sur
 * fond blanc, orange pour l'action, orange foncé pour les repères
 * (voir l'en-tête de globals.css).
 *
 * Règles conservées : cible tactile d'au moins 44 px, champs à 16 px sous
 * `sm` (pas de zoom iOS), rangées qui se replient plutôt que de comprimer.
 */

import Link from "next/link";
import type { ReactNode } from "react";
import { TexteRepliable } from "@/components/mobile";

/* ------------------------------------------------------------------
   En-têtes
   ------------------------------------------------------------------ */

export { Retour } from "@/components/nav/Retour";

/**
 * En-tête d'écran : contexte discret au-dessus, titre, phrase de
 * cadrage, actions à droite. La phrase n'est pas décorative — elle dit
 * ce que l'écran mesure ou permet, ce qui évite une page d'aide.
 */
export function EcranTitre({
  eyebrow,
  children,
  intro,
  action,
}: {
  eyebrow?: string;
  children: ReactNode;
  intro?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <header className="mb-6 flex flex-wrap items-end justify-between gap-x-6 gap-y-4 sm:mb-8">
      <div className="min-w-0">
        {eyebrow ? <p className="micro-titre">{eyebrow}</p> : null}
        <h1 className="mt-2 font-sans text-[1.875rem] font-bold leading-[1.1] tracking-[-0.03em] text-ink-950 sm:text-[2.25rem]">
          {children}
        </h1>
        {/* Sur téléphone, l'introduction se replie sur deux lignes
            (« Lire la suite ») : le contenu de l'écran remonte d'autant. */}
        {intro ? <TexteRepliable className="mt-3 max-w-2xl">{intro}</TexteRepliable> : null}
      </div>
      {action ? <div className="flex shrink-0 flex-wrap gap-2">{action}</div> : null}
    </header>
  );
}

/** Titre de section à l'intérieur d'un écran. */
export function SectionTitre({
  children,
  compte,
  action,
}: {
  children: ReactNode;
  compte?: number;
  action?: ReactNode;
}) {
  return (
    <div className="mb-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
      <h2 className="flex items-center gap-2 font-sans text-xl font-bold tracking-[-0.02em] text-ink-900">
        {children}
        {compte !== undefined ? (
          <span className="rounded-md bg-slate-100 px-1.5 py-0.5 font-sans text-xs font-medium tabular-nums text-slate-600">
            {compte}
          </span>
        ) : null}
      </h2>
      {action}
    </div>
  );
}

/* ------------------------------------------------------------------
   Surfaces
   ------------------------------------------------------------------ */

/** Surface de contenu : implémentation unique dans `@/components/ui`. */
export { Panneau } from "@/components/ui";

/** Panneau cliquable : même surface, plus une réaction au survol. */
export function PanneauLien({
  href,
  children,
  className = "",
}: {
  href: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <Link
      href={href}
      className={`group block rounded-xl border border-sand-200 bg-white p-5 shadow-surface transition-[border-color,box-shadow] duration-150 hover:border-sand-300 hover:shadow-survol focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 focus-visible:ring-offset-2 ${className}`}
    >
      {children}
    </Link>
  );
}

/* ------------------------------------------------------------------
   Chiffres
   ------------------------------------------------------------------ */

/** Tuile de chiffre : libellé, valeur, précision. */
export function Chiffre({
  valeur,
  libelle,
  detail,
  href,
}: {
  valeur: ReactNode;
  libelle: string;
  detail?: string;
  href?: string;
}) {
  const contenu = (
    <>
      <dt className="text-sm font-medium text-slate-500">{libelle}</dt>
      <dd className="mt-2 text-[1.75rem] font-semibold leading-none tracking-[-0.03em] tabular-nums text-ink-950">
        {valeur}
      </dd>
      {detail ? <p className="mt-2 text-xs text-slate-500">{detail}</p> : null}
    </>
  );
  const base =
    "rounded-xl border border-sand-200 bg-white p-4 shadow-surface sm:p-5";
  if (href) {
    return (
      <Link
        href={href}
        className={`${base} transition-[border-color,box-shadow] duration-150 hover:border-sand-300 hover:shadow-survol focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600`}
      >
        {contenu}
      </Link>
    );
  }
  return <div className={base}>{contenu}</div>;
}

/* ------------------------------------------------------------------
   Progression et maîtrise
   ------------------------------------------------------------------ */

/** Barre de complétion d'une formation. */
export function Jauge({
  pourcent,
  libelle,
}: {
  pourcent: number;
  libelle?: string;
}) {
  const valeur = Math.max(0, Math.min(100, Math.round(pourcent)));
  return (
    <div>
      <div
        role="progressbar"
        aria-valuenow={valeur}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label={libelle ?? "Progression"}
        className="h-2 w-full overflow-hidden rounded-full bg-sand-200"
      >
        <div
          className={`h-full rounded-full transition-[width] duration-500 ${
            valeur === 100 ? "bg-succes-500" : "bg-brand-600"
          }`}
          style={{ width: `${valeur}%` }}
        />
      </div>
      {libelle ? <p className="mt-1.5 text-xs text-slate-500">{libelle}</p> : null}
    </div>
  );
}

/**
 * Jauge de maîtrise à quatre crans. Le quatrième reste creux tant qu'un
 * humain ne l'a pas accordé : le calcul automatique plafonne à « Avancé »
 * (règle §19 du document global), et l'interface doit le montrer plutôt
 * que de laisser croire à un plafond atteint.
 */
const RANG_NIVEAU: Record<string, number> = {
  fundamentals: 1,
  operational: 2,
  advanced: 3,
  elite: 4,
};

export function CransMaitrise({ niveau }: { niveau: string | null }) {
  const rang = niveau ? (RANG_NIVEAU[niveau] ?? 0) : 0;
  return (
    <span aria-hidden className="flex shrink-0 gap-1">
      {[1, 2, 3, 4].map((cran) => (
        <span
          key={cran}
          className={`h-2 w-5 rounded-[3px] ${
            cran <= rang ? (cran === 4 ? "bg-gold-500" : "bg-brand-600") : "bg-sand-200"
          }`}
        />
      ))}
    </span>
  );
}

/* ------------------------------------------------------------------
   Étiquettes et états
   ------------------------------------------------------------------ */

/*
 * Les composants ci-dessous ont une implémentation unique dans
 * `@/components/ui` ; ils sont réexportés ici sous les noms qu'emploient
 * les écrans connectés, pour qu'un même élément ait toujours le même
 * rendu, quel que soit le module importé.
 */

/** Pastille d'état (= `Badge`). */
export { Badge as Etiquette } from "@/components/ui";

/** État vide avec action (= `EmptyState`). */
export { Vide } from "@/components/ui";

/* ------------------------------------------------------------------
   Actions
   ------------------------------------------------------------------ */

/**
 * Action principale d'un écran, en orange d'action : une seule par zone.
 * Les noms « Or » datent de l'ancienne charte.
 */
export {
  PrimaryButton as BoutonOr,
  PrimaryLink as LienOr,
  SecondaryLink as LienSobre,
} from "@/components/ui";
/* ------------------------------------------------------------------
   Formulaires
   ------------------------------------------------------------------ */

export function Champ({
  htmlFor,
  children,
  hint,
}: {
  htmlFor: string;
  children: ReactNode;
  hint?: string;
}) {
  return (
    <label htmlFor={htmlFor} className="mb-1.5 flex items-baseline justify-between gap-3">
      <span className="text-sm font-medium text-ink-900">{children}</span>
      {hint ? <span className="text-xs text-slate-500">{hint}</span> : null}
    </label>
  );
}

/** Champ de saisie (= `Input`). */
export { Input as Saisie } from "@/components/ui";
