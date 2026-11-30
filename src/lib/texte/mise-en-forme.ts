/**
 * Mise en forme du texte d'une leçon ou d'une consigne – logique pure.
 *
 * Le texte produit par l'IA (ou saisi par le concepteur) suit un
 * balisage minimal, lisible même brut :
 *   - une ligne vide sépare deux blocs ;
 *   - `## Intertitre` (ou `#`, `###`) ouvre une section ;
 *   - `- élément` ou `• élément` fait une liste, `1. élément` une liste
 *     numérotée ;
 *   - `**mot**` met en avant un terme, un chiffre, une condition.
 *
 * Un texte sans aucun balisage (les leçons importées avant le 30/11/2026
 * arrivaient en un seul bloc compact) est **aéré** : les paragraphes trop
 * longs sont coupés en paragraphes de deux à quatre phrases. Rien n'est
 * ajouté ni retiré au contenu : seule la présentation change.
 */

export type Segment = { type: "texte" | "fort"; texte: string };

export type Bloc =
  | { type: "titre"; niveau: 2 | 3; texte: string }
  | { type: "paragraphe"; segments: Segment[] }
  | { type: "liste"; ordonnee: boolean; items: Segment[][] };

/** Au-delà de cette longueur, un paragraphe sans structure est aéré. */
export const LONGUEUR_PARAGRAPHE_DENSE = 420;
/** Longueur visée d'un paragraphe après aération. */
export const LONGUEUR_PARAGRAPHE_CIBLE = 300;

const TITRE = /^(#{1,6})\s+(.+?)\s*#*\s*$/;
const PUCE = /^\s*(?:[-•*·]|–)\s+(.+)$/;
const NUMERO = /^\s*\d{1,3}[.)]\s+(.+)$/;

/** Découpe `**gras**` ; un balisage non fermé reste du texte brut. */
export function segmenter(ligne: string): Segment[] {
  const segments: Segment[] = [];
  const motif = /\*\*([^*]+?)\*\*/g;
  let dernier = 0;
  for (const m of ligne.matchAll(motif)) {
    const debut = m.index ?? 0;
    if (debut > dernier) segments.push({ type: "texte", texte: ligne.slice(dernier, debut) });
    segments.push({ type: "fort", texte: m[1] });
    dernier = debut + m[0].length;
  }
  if (dernier < ligne.length) segments.push({ type: "texte", texte: ligne.slice(dernier) });
  return segments.length > 0 ? segments : [{ type: "texte", texte: "" }];
}

/**
 * Coupe un paragraphe dense en phrases regroupées. Les frontières de
 * phrase sont un point, un point d'exclamation ou d'interrogation, ou
 * des points de suspension suivis d'un espace et d'une majuscule (ou
 * d'un guillemet, d'une parenthèse, d'un chiffre). « Roxkin 2.0 » ou
 * « 45 000 FCFA » ne sont pas coupés.
 */
export function aererParagraphe(texte: string, cible = LONGUEUR_PARAGRAPHE_CIBLE): string[] {
  const phrases = texte
    .split(/(?<=[.!?…])\s+(?=[A-ZÀ-ÖØ-Þ«"(\d])/u)
    .map((p) => p.trim())
    .filter(Boolean);
  if (phrases.length <= 1) return [texte.trim()];
  const groupes: string[] = [];
  let courant = "";
  for (const phrase of phrases) {
    if (courant && courant.length + 1 + phrase.length > cible) {
      groupes.push(courant);
      courant = phrase;
    } else {
      courant = courant ? `${courant} ${phrase}` : phrase;
    }
  }
  if (courant) groupes.push(courant);
  // Une dernière phrase isolée et très courte rejoint le paragraphe
  // précédent, s'il reste raisonnable.
  const dernier = groupes[groupes.length - 1];
  const precedent = groupes[groupes.length - 2];
  if (groupes.length > 1 && dernier.length < 60 && precedent.length + 1 + dernier.length <= cible * 1.25) {
    groupes.pop();
    groupes[groupes.length - 1] = `${precedent} ${dernier}`;
  }
  return groupes;
}

/** Le texte contient-il déjà une structure (intertitres, listes, paragraphes) ? */
export function estStructure(texte: string): boolean {
  const lignes = texte.replace(/\r\n/g, "\n").split("\n");
  const nonVides = lignes.filter((l) => l.trim().length > 0);
  if (nonVides.some((l) => TITRE.test(l) || PUCE.test(l) || NUMERO.test(l))) return true;
  // Plusieurs paragraphes courts : déjà aéré.
  return nonVides.length >= 3 && nonVides.every((l) => l.length <= LONGUEUR_PARAGRAPHE_DENSE);
}

/**
 * Texte → blocs. Avec `aerer` (par défaut), les paragraphes trop longs
 * d'un texte sans structure sont coupés en paragraphes plus courts.
 */
export function decouperEnBlocs(texte: string, options: { aerer?: boolean } = {}): Bloc[] {
  const aerer = options.aerer ?? true;
  const lignes = texte.replace(/\r\n/g, "\n").split("\n");
  const blocs: Bloc[] = [];
  let paragraphe: string[] = [];
  let liste: { ordonnee: boolean; items: string[] } | null = null;

  const fermerParagraphe = () => {
    if (paragraphe.length === 0) return;
    const brut = paragraphe.join(" ").replace(/\s+/g, " ").trim();
    paragraphe = [];
    if (!brut) return;
    const morceaux = aerer && brut.length > LONGUEUR_PARAGRAPHE_DENSE ? aererParagraphe(brut) : [brut];
    for (const m of morceaux) blocs.push({ type: "paragraphe", segments: segmenter(m) });
  };
  const fermerListe = () => {
    if (!liste) return;
    blocs.push({ type: "liste", ordonnee: liste.ordonnee, items: liste.items.map(segmenter) });
    liste = null;
  };

  for (const ligne of lignes) {
    if (ligne.trim() === "") {
      fermerParagraphe();
      fermerListe();
      continue;
    }
    const titre = TITRE.exec(ligne);
    if (titre) {
      fermerParagraphe();
      fermerListe();
      blocs.push({ type: "titre", niveau: titre[1].length <= 2 ? 2 : 3, texte: titre[2].replace(/\*\*/g, "") });
      continue;
    }
    const puce = PUCE.exec(ligne);
    const numero = puce ? null : NUMERO.exec(ligne);
    if (puce || numero) {
      fermerParagraphe();
      const ordonnee = Boolean(numero);
      const item = (puce ?? numero)![1].trim();
      if (liste && liste.ordonnee !== ordonnee) fermerListe();
      if (!liste) liste = { ordonnee, items: [] };
      liste.items.push(item);
      continue;
    }
    fermerListe();
    paragraphe.push(ligne.trim());
  }
  fermerParagraphe();
  fermerListe();
  return blocs;
}

/** Texte des blocs, sans balisage (contrôles et tests). */
export function texteDesBlocs(blocs: Bloc[]): string {
  return blocs
    .map((b) => {
      if (b.type === "titre") return b.texte;
      if (b.type === "paragraphe") return b.segments.map((s) => s.texte).join("");
      return b.items.map((i) => i.map((s) => s.texte).join("")).join("\n");
    })
    .join("\n\n");
}
