/**
 * Primitives d'interface partagées – volontairement simples.
 * Chaque composant sépare structure et affichage, sans logique métier.
 *
 * Habillage (charte Elite Experience) : surfaces blanches sur fond blanc,
 * orange pour l'action, orange foncé pour les repères. L'API n'a pas bougé : c'est ce qui permet de
 * rhabiller tous les écrans sans toucher à leur structure, donc sans
 * risquer d'en casser la logique.
 *
 * `@/components/app` reste distinct : il offre un vocabulaire plus
 * riche (Chiffre, Jauge, Panneau, Vide…) pensé pour les écrans de
 * suivi. Les deux jeux partagent la même matière.
 *
 * Règles responsives appliquées ici une fois pour toutes :
 * - toute cible tactile mesure au moins 44 px de haut (`min-h-11`) ;
 * - les champs de saisie affichent 16 px sous `sm` : en dessous, iOS
 *   zoome automatiquement à la mise au point et décale la page ;
 * - les rangées titre + action passent en colonne quand la largeur
 *   manque, au lieu de comprimer le texte.
 */

import Link from "next/link";
import type { ReactNode } from "react";
import { IconeAnimee } from "@/components/IconeAnimee";

/**
 * Bouton de retour standard : présent en tête de chaque écran, y compris
 * les écrans de premier niveau, pour qu'on puisse toujours revenir sans
 * passer par la navigation latérale.
 */
export { Retour } from "@/components/nav/Retour";

/**
 * Surface de contenu : la seule implémentation des cartes du site
 * (`Card` ici, `Panneau` dans `@/components/app`).
 *
 * `flush` supprime la marge intérieure pour les cartes qui contiennent un
 * tableau ou un média bord à bord : passer `p-0` par `className` ne
 * suffit pas, Tailwind n'arbitre pas les conflits de classes et l'ordre
 * du fichier CSS généré l'emporte.
 */
export function Panneau({
  children,
  className = "",
  flush = false,
  ton = "papier",
}: {
  children: ReactNode;
  className?: string;
  flush?: boolean;
  /**
   * `papier` : surface blanche courante.
   * `or` : surface de réussite (certificats, maîtrise atteinte), teintée
   *   orange des repères — le nom date de l'ancienne charte.
   * `encre` : surface d'appel d'un écran, noir profond — une seule par écran.
   */
  ton?: "papier" | "or" | "encre";
}) {
  const tons = {
    papier: "border-sand-200 bg-white shadow-surface",
    or: "border-gold-200 bg-gold-50",
    encre: "border-ink-950 bg-ink-950 text-white",
  }[ton];
  return (
    <div className={`rounded-xl border ${tons} ${flush ? "" : "p-5 sm:p-6"} ${className}`}>
      {children}
    </div>
  );
}

/** Carte de contenu : `Panneau` sur papier, sous son nom historique. */
export function Card({
  children,
  className = "",
  flush = false,
}: {
  children: ReactNode;
  className?: string;
  flush?: boolean;
}) {
  return (
    <Panneau className={className} flush={flush}>
      {children}
    </Panneau>
  );
}

export function PageTitle({
  children,
  action,
}: {
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="mb-6 flex flex-wrap items-start justify-between gap-x-4 gap-y-3 sm:items-center">
      <h1 className="min-w-0 text-2xl font-semibold tracking-[-0.025em] text-ink-900 sm:text-[1.75rem]">
        {children}
      </h1>
      {action ? <div className="flex shrink-0 flex-wrap gap-2">{action}</div> : null}
    </div>
  );
}

export function Label({ htmlFor, children }: { htmlFor: string; children: ReactNode }) {
  return (
    <label htmlFor={htmlFor} className="mb-1.5 block text-sm font-medium text-ink-900">
      {children}
    </label>
  );
}

/** Base commune aux champs : 16 px sur mobile (pas de zoom iOS), 14 px ensuite. */
export const CLASSES_CHAMP =
  "block min-h-11 w-full rounded-lg border border-sand-300 bg-white px-3.5 py-2.5 text-base text-ink-900 " +
  "shadow-[0_1px_2px_rgba(28,20,40,0.04)] placeholder:text-slate-400 outline-none transition duration-150 " +
  "hover:border-slate-300 focus:border-transparent focus:bg-brand-100 champ-sans-anneau " +
  "disabled:cursor-not-allowed disabled:bg-sand-100 disabled:text-slate-500 sm:text-sm";

export function Input(props: React.InputHTMLAttributes<HTMLInputElement>) {
  return <input {...props} className={`${CLASSES_CHAMP} ${props.className ?? ""}`} />;
}

export function Textarea(props: React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea {...props} className={`${CLASSES_CHAMP} ${props.className ?? ""}`} />;
}

export function Select(props: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return <select {...props} className={`${CLASSES_CHAMP} ${props.className ?? ""}`} />;
}

/** Socle commun aux boutons et aux liens-boutons. */
export const BASE_BOUTON =
  "inline-flex min-h-11 items-center justify-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold " +
  "transition-[background-color,border-color,color,box-shadow] duration-150 focus-visible:outline-none " +
  "focus-visible:ring-2 focus-visible:ring-brand-600 focus-visible:ring-offset-2 active:translate-y-px " +
  "disabled:cursor-not-allowed disabled:opacity-55";

export const BOUTON_PRINCIPAL =
  "bg-brand-600 text-white shadow-[0_1px_2px_rgb(28_20_40/0.2),inset_0_1px_0_rgb(255_255_255/0.12)] hover:bg-brand-700";

export const BOUTON_SOBRE =
  "border border-sand-300 bg-white font-medium text-ink-900 shadow-[0_1px_2px_rgba(28,20,40,0.05)] hover:border-slate-300 hover:bg-sand-50";

export function PrimaryButton(props: React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      {...props}
      className={`${BASE_BOUTON} ${BOUTON_PRINCIPAL} ${props.className ?? ""}`}
    />
  );
}

/** Action principale sous forme de lien. */
export function PrimaryLink({
  href,
  children,
  className = "",
}: {
  href: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <Link href={href} className={`${BASE_BOUTON} ${BOUTON_PRINCIPAL} ${className}`}>
      {children}
    </Link>
  );
}

export function SecondaryLink({
  href,
  children,
  className = "",
}: {
  href: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <Link href={href} className={`${BASE_BOUTON} ${BOUTON_SOBRE} ${className}`}>
      {children}
    </Link>
  );
}

/** Action secondaire sous forme de bouton (soumission d'un formulaire). */
export function SecondaryButton(props: React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      {...props}
      className={`${BASE_BOUTON} ${BOUTON_SOBRE} ${props.className ?? ""}`}
    />
  );
}

/**
 * Lien à l'intérieur d'un texte ou d'une carte. La couleur ET le souligné
 * signalent le lien : il reste reconnaissable sans dépendre de la
 * perception des couleurs.
 */
export function LienTexte({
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
      className={`rounded-sm font-medium text-brand-700 underline decoration-brand-700/30 underline-offset-[3px] transition-colors duration-150 hover:text-brand-800 hover:decoration-brand-800 ${className}`}
    >
      {children}
    </Link>
  );
}

/** Réaction au survol d'une carte cliquable. Même geste que `PanneauLien`. */
export const SURVOL_CARTE =
  "transition-[border-color,box-shadow] duration-150 hover:border-sand-300 hover:shadow-survol";

export function Alert({
  kind,
  children,
}: {
  kind: "error" | "success" | "info";
  children: ReactNode;
}) {
  const styles = {
    error: "border-red-200 bg-red-50 text-red-800",
    success: "border-succes-200 bg-succes-50 text-succes-800",
    info: "border-sand-300 bg-sand-100 text-ink-900",
  }[kind];
  return (
    <div
      role={kind === "error" ? "alert" : "status"}
      className={`rounded-lg border px-4 py-3 text-sm leading-relaxed ${styles}`}
    >
      {children}
    </div>
  );
}

/**
 * État vide : la seule implémentation du site (`EmptyState` ici, `Vide`
 * dans `@/components/app`). Il ne se contente pas de constater
 * l'absence : quand c'est possible, il propose l'action qui la fait
 * disparaître, sinon l'écran est un cul-de-sac.
 */
export function Vide({
  titre,
  texte,
  action,
}: {
  titre: string;
  texte?: string;
  action?: ReactNode;
}) {
  return (
    <div className="rounded-xl border border-dashed border-sand-300 bg-white/70 px-6 py-12 text-center">
      <p className="text-base font-semibold text-ink-900">{titre}</p>
      {texte ? (
        <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-slate-500">{texte}</p>
      ) : null}
      {action ? <div className="mt-5 flex justify-center">{action}</div> : null}
    </div>
  );
}

export function EmptyState({ title, hint }: { title: string; hint?: string }) {
  return <Vide titre={title} texte={hint} />;
}

/**
 * Pastille d'état. Même forme que `Etiquette` de `@/components/app` :
 * un statut de formation doit se lire pareil, qu'on soit concepteur ou
 * apprenant.
 */
export const TONS_PASTILLE = {
  neutre: "bg-slate-100 text-slate-700 ring-slate-200",
  or: "bg-gold-50 text-gold-600 ring-gold-200",
  succes: "bg-succes-50 text-succes-700 ring-succes-200",
  alerte: "bg-red-50 text-red-700 ring-red-200",
} as const;

export function Badge({
  children,
  ton = "neutre",
}: {
  children: ReactNode;
  ton?: keyof typeof TONS_PASTILLE;
}) {
  return (
    <span
      className={`inline-flex items-center whitespace-nowrap rounded-md px-2 py-0.5 text-xs font-medium ring-1 ring-inset first-letter:uppercase ${TONS_PASTILLE[ton]}`}
    >
      {children}
    </span>
  );
}

/**
 * Pastille d'avancement d'une étape (leçon, activité, module) :
 * - `a_faire` : anneau neutre, rien à signaler ;
 * - `en_cours` : anneau orange, c'est là que l'on reprend ;
 * - `termine` : disque vert coché.
 * La forme change avec l'état (anneau vide, point, coche) : l'état se lit
 * sans dépendre des couleurs. Décorative : le texte voisin doit dire
 * l'état (badge « Terminée », libellé d'action…).
 */
export function StatutEtape({
  etat,
  className = "",
}: {
  etat: "a_faire" | "en_cours" | "termine";
  className?: string;
}) {
  const base = `inline-flex size-5 shrink-0 items-center justify-center rounded-full ${className}`;
  if (etat === "termine") {
    return (
      <span aria-hidden className={`${base} bg-succes-500 text-white`}>
        {/* La coche se trace à l'apparition : petit moment de réussite. */}
        <IconeAnimee
          nom="coche"
          repli="coche"
          lecture="apparition"
          teinte={{ trait: "#ffffff", accent: "#ffffff" }}
          className="size-3.5"
          epaisseurRepli={3}
        />
      </span>
    );
  }
  if (etat === "en_cours") {
    return (
      <span aria-hidden className={`${base} border-2 border-brand-600`}>
        <span className="size-2 rounded-full bg-brand-600" />
      </span>
    );
  }
  return <span aria-hidden className={`${base} border-2 border-slate-300`} />;
}

/**
 * Rangée « libellé + actions » d'une liste : sur mobile les actions
 * passent sous le libellé plutôt que de le réduire à quelques mots.
 * `min-w-0` sur la partie texte autorise la troncature à l'intérieur.
 */
export function ListRow({
  children,
  actions,
  className = "",
}: {
  children: ReactNode;
  actions?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`flex flex-col gap-2 rounded-lg border border-sand-200 bg-sand-50 px-3.5 py-2.5 sm:flex-row sm:items-center sm:justify-between sm:gap-3 ${className}`}
    >
      <div className="min-w-0 text-sm">{children}</div>
      {actions ? <div className="flex shrink-0 flex-wrap gap-2">{actions}</div> : null}
    </div>
  );
}

/**
 * Conteneur de tableau large : défile horizontalement dans sa carte au
 * lieu d'élargir la page entière. `-mx` + `px` conservent la marge
 * visuelle tout en laissant le tableau atteindre les bords à l'écran.
 */
export function TableScroll({ children }: { children: ReactNode }) {
  return (
    <div className="-mx-4 overflow-x-auto overscroll-x-contain px-4 sm:mx-0 sm:px-0">
      <div className="inline-block min-w-full align-middle">{children}</div>
    </div>
  );
}
