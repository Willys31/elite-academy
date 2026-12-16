/**
 * Récompense d'un geste de l'apprenant (leçon terminée, QCM réussi) :
 * ce qu'il vient de gagner, renvoyé par l'action serveur pour que
 * l'écran le célèbre au moment où il se produit (« moment de
 * réussite »), au lieu d'un simple « +15 XP » dans un message.
 *
 * Module sans dépendance serveur : le type est partagé avec le
 * composant client qui affiche la récompense.
 */

export interface BadgeGagne {
  cle: string;
  nom: string;
  description: string;
}

export interface NiveauAtteint {
  niveau: number;
  titre: string;
}

export interface Recompense {
  /** Identifiant unique : rejoue l'animation à chaque nouvelle récompense. */
  id: string;
  /** Titre du moment : « Leçon terminée », « Score : 85 % ». */
  titre: string;
  xp: number;
  /** Niveau global franchi pendant ce geste, le plus haut s'il y en a plusieurs. */
  niveau: NiveauAtteint | null;
  badges: BadgeGagne[];
}

/** Rien à célébrer : ni XP, ni niveau, ni badge. */
export function recompenseVide(r: Pick<Recompense, "xp" | "niveau" | "badges">): boolean {
  return r.xp <= 0 && !r.niveau && r.badges.length === 0;
}
