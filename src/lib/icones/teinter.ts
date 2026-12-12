/**
 * Recoloration des icônes animées (format Lottie JSON) aux couleurs de
 * la charte.
 *
 * Les icônes animées du commerce — Flaticon notamment, style « Basic
 * Accent Outline » — sont dessinées avec un trait sombre et une couleur
 * d'accent. Plutôt que de retoucher chaque fichier à la main, on classe
 * chaque couleur pleine du fichier :
 * - gris sombre ou noir     → couleur du trait (noir profond par défaut) ;
 * - couleur saturée         → couleur d'accent (orange d'action par défaut) ;
 * - blanc ou gris très clair → inchangé (fonds de pictogramme, reflets).
 * Les dégradés ne sont pas touchés.
 *
 * Fonction pure : elle rend une copie et ne modifie pas l'animation reçue.
 */

/** Composantes rouge, vert, bleu entre 0 et 1, comme dans Lottie. */
export type Rvb = [number, number, number];

export type Teinte = {
  /** Couleur des traits sombres, en hexadécimal (#rrggbb). */
  trait: string;
  /** Couleur des parties colorées, en hexadécimal (#rrggbb). */
  accent: string;
};

/**
 * Valeurs de la charte, recopiées de `src/app/globals.css` : Lottie ne lit
 * pas les variables CSS. À tenir en accord avec les jetons.
 */
export const COULEURS_CHARTE = {
  encre: "#111111", // ink-900
  gris: "#66615c", // slate-500
  action: "#b8441c", // brand-600
  orange: "#e85a2b", // brand-500, gold-500
  blanc: "#ffffff",
} as const;

export const TEINTE_CHARTE: Teinte = {
  trait: COULEURS_CHARTE.encre,
  accent: COULEURS_CHARTE.action,
};

export function hexVersRvb(hex: string): Rvb {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex.trim());
  if (!m) throw new Error(`Couleur hexadécimale invalide : ${hex}`);
  return [parseInt(m[1], 16) / 255, parseInt(m[2], 16) / 255, parseInt(m[3], 16) / 255];
}

export type RoleCouleur = "trait" | "accent" | "clair";

/** Classe une couleur Lottie selon son rôle probable dans le pictogramme. */
export function classerCouleur([r, g, b]: Rvb): RoleCouleur {
  const saturation = Math.max(r, g, b) - Math.min(r, g, b);
  const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  if (saturation < 0.15) return luminance > 0.8 ? "clair" : "trait";
  return "accent";
}

function remplacer(valeur: unknown, teinte: { trait: Rvb; accent: Rvb }): unknown {
  if (!Array.isArray(valeur) || valeur.length < 3) return valeur;
  if (!valeur.slice(0, 3).every((v) => typeof v === "number")) return valeur;
  const role = classerCouleur(valeur.slice(0, 3) as Rvb);
  if (role === "clair") return valeur;
  const [r, g, b] = teinte[role];
  // L'opacité éventuelle (4e composante) est conservée.
  return [r, g, b, ...valeur.slice(3)];
}

/**
 * Propriété de couleur Lottie : statique `{ a: 0, k: [r, g, b, a] }` ou
 * animée `{ a: 1, k: [{ s: [...], e?: [...] }, …] }`.
 */
function recolorerPropriete(prop: unknown, teinte: { trait: Rvb; accent: Rvb }) {
  if (!prop || typeof prop !== "object") return;
  const p = prop as { a?: number; k?: unknown };
  if (p.a === 1 && Array.isArray(p.k)) {
    for (const cle of p.k) {
      if (cle && typeof cle === "object") {
        const c = cle as { s?: unknown; e?: unknown };
        if (c.s !== undefined) c.s = remplacer(c.s, teinte);
        if (c.e !== undefined) c.e = remplacer(c.e, teinte);
      }
    }
  } else if (p.k !== undefined) {
    p.k = remplacer(p.k, teinte);
  }
}

function parcourir(noeud: unknown, teinte: { trait: Rvb; accent: Rvb }) {
  if (Array.isArray(noeud)) {
    for (const enfant of noeud) parcourir(enfant, teinte);
    return;
  }
  if (!noeud || typeof noeud !== "object") return;
  const objet = noeud as Record<string, unknown>;
  // `fl` : remplissage plein ; `st` : contour. Leur couleur est sous `c`.
  if ((objet.ty === "fl" || objet.ty === "st") && objet.c) {
    recolorerPropriete(objet.c, teinte);
  }
  for (const valeur of Object.values(objet)) parcourir(valeur, teinte);
}

export function teinterLottie<T>(animation: T, teinte: Teinte = TEINTE_CHARTE): T {
  const copie = structuredClone(animation);
  parcourir(copie, { trait: hexVersRvb(teinte.trait), accent: hexVersRvb(teinte.accent) });
  return copie;
}
