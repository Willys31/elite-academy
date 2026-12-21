/**
 * Demande Elite AI telle que la trace `ai_generations` la garde –
 * logique pure, partagée par les pages (suivi, liste) et les actions.
 */

import { estDomaineEliteAi } from "@/lib/elite-ai/conversion";

/**
 * Taille maximale du PDF envoyé par le formulaire. Le fichier traverse
 * une action serveur, plafonnée à 4 Mo pour tout le formulaire
 * (`serverActions.bodySizeLimit`, lui-même sous la limite de 4,5 Mo des
 * fonctions Vercel) : on garde de la marge pour les autres champs.
 */
export const TAILLE_MAX_PDF = 3.5 * 1024 * 1024;
export const TAILLE_MAX_PDF_LIBELLE = "3,5 Mo";

export type ModeEliteAi = "formulaire" | "document";

export interface DemandeEliteAi {
  mode: ModeEliteAi;
  domaine: string;
  formationId: string;
}

/** Lit `ai_generations.context` ; `null` si la trace n'est pas une demande Elite AI valide. */
export function lireDemandeEliteAi(contexte: unknown): DemandeEliteAi | null {
  if (!contexte || typeof contexte !== "object" || Array.isArray(contexte)) return null;
  const c = contexte as Record<string, unknown>;
  if (c.source !== "elite_ai" || !c.elite_ai || typeof c.elite_ai !== "object") return null;
  const e = c.elite_ai as Record<string, unknown>;
  const formationId = typeof e.formation_id === "string" ? e.formation_id : "";
  if (!estDomaineEliteAi(e.domaine) || !/^[a-z0-9-]{1,120}$/.test(formationId)) return null;
  return { mode: e.mode === "document" ? "document" : "formulaire", domaine: e.domaine, formationId };
}

/** Titre d'une demande pour les listes : le besoin exprimé, ou le nom du document. */
export function titreDemande(brief: unknown, mode: ModeEliteAi): string {
  const b = (brief && typeof brief === "object" && !Array.isArray(brief) ? brief : {}) as Record<string, unknown>;
  const source = mode === "document" ? b.document : b.besoin;
  const texte = typeof source === "string" ? source.trim() : "";
  if (!texte) return mode === "document" ? "Document importé" : "Formation";
  return texte.length > 90 ? `${texte.slice(0, 89).trimEnd()}…` : texte;
}
