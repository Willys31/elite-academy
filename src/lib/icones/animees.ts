/**
 * Registre des icônes animées (Lottie JSON).
 *
 * AJOUTER UNE ICÔNE (par exemple depuis Flaticon, « Icônes animées ») :
 * 1. Télécharger l'icône au format « JSON / Lottie ». Les formats GIF et
 *    MP4 ne conviennent pas : couleurs figées, transparence médiocre sur
 *    le fond pêche.
 * 2. Déposer le fichier dans `src/icones-animees/<nom>.json` (nom en
 *    minuscules, sans accent, tirets autorisés).
 * 3. Ajouter ci-dessous une entrée `<nom>` avec son crédit.
 * Les couleurs sont ramenées à la charte au chargement (voir teinter.ts) :
 * inutile de les retoucher.
 *
 * Les fichiers vivent sous `src/` et non sous `public/` : ils sont chargés
 * à la demande comme des modules (un petit fichier par icône), sans passer
 * par le middleware d'authentification, qui intercepte les `.json`
 * publics.
 *
 * CRÉDITS — La licence gratuite de Flaticon exige de créditer le graphiste
 * (« Icône animée de <auteur> sur Flaticon », avec lien). Le crédit est
 * noté ici pour pouvoir être affiché ; un abonnement Premium en dispense.
 */

export type CreditIcone = {
  /** Auteur à créditer, ou `null` pour une icône dessinée pour le projet. */
  auteur: string | null;
  /** Page d'origine de l'icône. */
  source: string | null;
  licence: "interne" | "flaticon-gratuite" | "flaticon-premium";
};

export const ICONES_ANIMEES = {
  /** Coche qui se trace — dessinée pour Elite Academy. */
  coche: { auteur: null, source: null, licence: "interne" },
} as const satisfies Record<string, CreditIcone>;

export type NomIconeAnimee = keyof typeof ICONES_ANIMEES;

export function estIconeAnimee(nom: string): nom is NomIconeAnimee {
  return Object.hasOwn(ICONES_ANIMEES, nom);
}

/** Icônes dont la licence impose un crédit visible. */
export function creditsAAfficher(): { nom: string; auteur: string; source: string }[] {
  return Object.entries(ICONES_ANIMEES as Record<string, CreditIcone>)
    .filter(([, c]) => c.licence === "flaticon-gratuite" && c.auteur && c.source)
    .map(([nom, c]) => ({ nom, auteur: c.auteur as string, source: c.source as string }));
}

const cache = new Map<string, Promise<unknown>>();

/** Charge l'animation brute d'une icône (une seule fois par session). */
export function chargerIconeAnimee(nom: NomIconeAnimee): Promise<unknown> {
  let promesse = cache.get(nom);
  if (!promesse) {
    promesse = import(`@/icones-animees/${nom}.json`).then((m) => m.default as unknown);
    cache.set(nom, promesse);
  }
  return promesse;
}
