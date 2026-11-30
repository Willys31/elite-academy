import { describe, expect, it } from "vitest";
import {
  aererParagraphe,
  decouperEnBlocs,
  estStructure,
  LONGUEUR_PARAGRAPHE_DENSE,
  segmenter,
  texteDesBlocs,
} from "@/lib/texte/mise-en-forme";

/* ------------------------------------------------------------------
   30/11/2026 – mise en forme du texte des leçons : balisage minimal
   (intertitres, listes, gras) et aération des blocs compacts.
   ------------------------------------------------------------------ */

const DENSE =
  "Roxkin est présenté comme la première matière qui se souvient d'elle-même. Développée et produite par Samsonite en Europe, elle absorbe les chocs puis retrouve naturellement sa forme, sans déformation permanente. " +
  "Sa structure multicouche est inspirée de la biologie des organismes vivants. Les forces de Roxkin 2.0 sont d'être développé, breveté et produit par Samsonite, résistant, léger et solide. " +
  "Le programme Samsonite WeCare accompagne le produit. Les collections citées sont Proxis et Nexis. Le procédé part de polypropylène 100 %, étiré en films très fins, avec environ 28 couches de haute résistance. " +
  "Curv est développé par Propex et adopté par Samsonite. Il est décrit comme incroyablement léger, sans gramme superflu. La collection citée est C-Lite.";

describe("segmenter", () => {
  it("isole les passages en gras et laisse le reste intact", () => {
    expect(segmenter("Le **50 ml** coûte **45 000 FCFA**.")).toEqual([
      { type: "texte", texte: "Le " },
      { type: "fort", texte: "50 ml" },
      { type: "texte", texte: " coûte " },
      { type: "fort", texte: "45 000 FCFA" },
      { type: "texte", texte: "." },
    ]);
  });

  it("un balisage non fermé reste du texte", () => {
    expect(segmenter("Un **oubli")).toEqual([{ type: "texte", texte: "Un **oubli" }]);
    expect(segmenter("")).toEqual([{ type: "texte", texte: "" }]);
  });
});

describe("aererParagraphe", () => {
  it("coupe un bloc dense en paragraphes de quelques phrases, sans perdre un mot", () => {
    const groupes = aererParagraphe(DENSE);
    expect(groupes.length).toBeGreaterThanOrEqual(3);
    for (const g of groupes) expect(g.length).toBeLessThanOrEqual(420);
    expect(groupes.join(" ")).toBe(DENSE);
  });

  it("ne coupe ni « Roxkin 2.0 » ni « 45 000 FCFA » ni une phrase unique", () => {
    expect(aererParagraphe("Le prix est de 45 000 FCFA. Roxkin 2.0 est breveté.", 10)).toEqual([
      "Le prix est de 45 000 FCFA.",
      "Roxkin 2.0 est breveté.",
    ]);
    expect(aererParagraphe("Une seule phrase sans fin")).toEqual(["Une seule phrase sans fin"]);
  });

  it("rattache une dernière phrase trop courte au groupe précédent", () => {
    const g = aererParagraphe("Première phrase assez longue pour compter. Deuxième phrase assez longue aussi. Fin.", 60);
    expect(g[g.length - 1]).toMatch(/Fin\.$/);
    expect(g).toHaveLength(2);
  });
});

describe("decouperEnBlocs", () => {
  it("lit intertitres, paragraphes, listes à puces et numérotées, gras", () => {
    const blocs = decouperEnBlocs(
      "## À quoi ça sert\n\nUne valise **rigide** et légère.\nDeuxième ligne du même paragraphe.\n\n- Résistante aux chocs\n- **Recyclable** à 100 %\n\n### Étapes\n1. Étirer le film\n2) Laminer\n"
    );
    expect(blocs.map((b) => b.type)).toEqual(["titre", "paragraphe", "liste", "titre", "liste"]);
    expect(blocs[0]).toEqual({ type: "titre", niveau: 2, texte: "À quoi ça sert" });
    expect(blocs[3]).toEqual({ type: "titre", niveau: 3, texte: "Étapes" });
    const liste = blocs[2];
    if (liste.type !== "liste") throw new Error("liste attendue");
    expect(liste.ordonnee).toBe(false);
    expect(liste.items[1]).toEqual([
      { type: "fort", texte: "Recyclable" },
      { type: "texte", texte: " à 100 %" },
    ]);
    const numerotee = blocs[4];
    if (numerotee.type !== "liste") throw new Error("liste attendue");
    expect(numerotee.ordonnee).toBe(true);
    expect(numerotee.items).toHaveLength(2);
    expect(texteDesBlocs(blocs)).toContain("Une valise rigide et légère. Deuxième ligne du même paragraphe.");
  });

  it("aère un texte compact en plusieurs paragraphes, et respecte un texte déjà structuré", () => {
    const aeres = decouperEnBlocs(DENSE);
    expect(aeres.length).toBeGreaterThanOrEqual(3);
    expect(aeres.every((b) => b.type === "paragraphe")).toBe(true);
    expect(texteDesBlocs(aeres).replace(/\n\n/g, " ")).toBe(DENSE);

    const court = decouperEnBlocs("Un paragraphe court.\n\nUn autre.");
    expect(court).toHaveLength(2);
    expect(decouperEnBlocs(DENSE, { aerer: false })).toHaveLength(1);
  });

  it("tolère les retours Windows, les lignes vides multiples et un texte vide", () => {
    expect(decouperEnBlocs("A\r\n\r\n\r\nB")).toHaveLength(2);
    expect(decouperEnBlocs("")).toEqual([]);
    expect(decouperEnBlocs("   \n\n  ")).toEqual([]);
  });
});

describe("estStructure", () => {
  it("reconnaît un texte balisé ou déjà aéré, et un bloc compact", () => {
    expect(estStructure("## Titre\n\ntexte")).toBe(true);
    expect(estStructure("- a\n- b")).toBe(true);
    expect(estStructure("Un.\n\nDeux.\n\nTrois.")).toBe(true);
    expect(estStructure(DENSE)).toBe(false);
    expect(DENSE.length).toBeGreaterThan(LONGUEUR_PARAGRAPHE_DENSE);
  });
});
