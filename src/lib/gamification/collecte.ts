import "server-only";

import { AsyncLocalStorage } from "node:async_hooks";
import { recompenseVide, type BadgeGagne, type NiveauAtteint, type Recompense } from "@/lib/gamification/recompense";

/**
 * Collecte des récompenses d'une action serveur.
 *
 * Le moteur de gamification attribue XP et badges en profondeur (XP du
 * QCM, badge de progression, badges à compteur, XP des badges…). Pour
 * savoir ce qu'UN geste a rapporté, sans faire remonter chaque valeur
 * à travers toutes ces fonctions, l'action exécute son travail dans
 * `avecRecompense` : `attribuerXp` et `decernerBadge` y notent ce
 * qu'ils créditent.
 *
 * `AsyncLocalStorage` isole chaque requête : deux apprenants qui
 * envoient un QCM au même instant ne mélangent jamais leurs
 * récompenses. Hors d'une collecte (clôture d'une séance, tâche de
 * fond), les fonctions de notation ne font rien.
 */

interface Collecte {
  xp: number;
  niveau: NiveauAtteint | null;
  badges: BadgeGagne[];
}

const stockage = new AsyncLocalStorage<Collecte>();

/** Note des XP crédités, et le niveau franchi le cas échéant. */
export function noterXp(montant: number, niveau: NiveauAtteint | null = null): void {
  const c = stockage.getStore();
  if (!c || montant <= 0) return;
  c.xp += Math.round(montant);
  if (niveau && (!c.niveau || niveau.niveau > c.niveau.niveau)) c.niveau = niveau;
}

/** Note un badge décerné (une fois par clé). */
export function noterBadge(badge: BadgeGagne): void {
  const c = stockage.getStore();
  if (!c || c.badges.some((b) => b.cle === badge.cle)) return;
  c.badges.push(badge);
}

/**
 * Exécute `travail` en collectant ce qu'il rapporte. `recompense` est
 * null quand il n'y a rien à célébrer.
 */
export async function avecRecompense<T>(
  titre: string,
  travail: () => Promise<T>
): Promise<{ resultat: T; recompense: Recompense | null }> {
  const collecte: Collecte = { xp: 0, niveau: null, badges: [] };
  const resultat = await stockage.run(collecte, travail);
  const recompense = recompenseVide(collecte)
    ? null
    : { id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, titre, ...collecte };
  return { resultat, recompense };
}
