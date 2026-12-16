/**
 * Mise en forme de la présentation d'une formation.
 *
 * La description est enregistrée comme un seul texte : l'assistant et
 * l'import de documents y ajoutent des rubriques « Objectifs
 * pédagogiques : » et « Notes d'import : ». Ce module les sépare à
 * l'affichage, sans toucher aux données : l'introduction se lit d'abord,
 * les objectifs deviennent une liste, et les notes d'import — des
 * remarques de conception — ne sont montrées qu'à l'encadrement.
 */

export type Presentation = {
  /** Paragraphes d'introduction, dans l'ordre. */
  intro: string[];
  objectifs: string[];
  notesImport: string[];
};

const RUBRIQUES: Array<{ cle: "objectifs" | "notesImport"; motif: RegExp }> = [
  { cle: "objectifs", motif: /^objectifs?\s+p[ée]dagogiques?\s*:\s*$/i },
  { cle: "notesImport", motif: /^notes?\s+d['’]import\s*:\s*$/i },
];

/** Découpe une description en introduction, objectifs et notes d'import. */
export function decouperPresentation(description: string | null | undefined): Presentation {
  const resultat: Presentation = { intro: [], objectifs: [], notesImport: [] };
  if (!description) return resultat;

  let rubrique: "intro" | "objectifs" | "notesImport" = "intro";
  let paragraphe: string[] = [];
  const fermerParagraphe = () => {
    const texte = paragraphe.join("\n").trim();
    if (texte) resultat.intro.push(texte);
    paragraphe = [];
  };

  for (const brute of description.replace(/\r\n/g, "\n").split("\n")) {
    const ligne = brute.trim();
    const titre = RUBRIQUES.find((r) => r.motif.test(ligne));
    if (titre) {
      fermerParagraphe();
      rubrique = titre.cle;
      continue;
    }
    if (rubrique === "intro") {
      if (ligne === "") fermerParagraphe();
      else paragraphe.push(ligne);
      continue;
    }
    if (ligne === "") continue;
    const liste = resultat[rubrique];
    const puce = ligne.match(/^[-•*]\s+(.*)$/);
    if (puce) liste.push(puce[1].trim());
    // Une ligne sans puce prolonge l'élément précédent (texte replié à la main).
    else if (liste.length > 0) liste[liste.length - 1] += ` ${ligne}`;
    else liste.push(ligne);
  }
  fermerParagraphe();
  return resultat;
}

/**
 * Titre d'un module sans le numéro qu'il porte parfois déjà : « Module 1 :
 * Fondamentaux » devient « Fondamentaux », pour ne pas afficher « Module 1 —
 * Module 1 : Fondamentaux » quand l'écran ajoute lui-même le numéro.
 */
export function titreModule(titre: string): string {
  const nettoye = titre.replace(/^\s*module\s*\d+\s*[:.\-–—]\s*/i, "").trim();
  return nettoye || titre.trim();
}

/** Durée lisible : 45 min, 2 h, 1 h 30. */
export function dureeLisible(minutes: number | null | undefined): string | null {
  if (!minutes || minutes <= 0) return null;
  const h = Math.floor(minutes / 60);
  const m = Math.round(minutes % 60);
  if (h === 0) return `${m} min`;
  return m === 0 ? `${h} h` : `${h} h ${String(m).padStart(2, "0")}`;
}
