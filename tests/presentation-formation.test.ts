import { describe, expect, it } from "vitest";
import { decouperPresentation, dureeLisible, titreModule } from "@/lib/courses/presentation";

describe("decouperPresentation", () => {
  it("sépare l'introduction, les objectifs et les notes d'import", () => {
    const p = decouperPresentation(
      "Premier paragraphe.\nSuite du premier.\n\nDeuxième paragraphe.\n\nObjectifs pédagogiques :\n- Restituer une fiche\n- Choisir la référence\n\nNotes d'import :\n- Prix fictifs\n- Stock global"
    );
    expect(p.intro).toEqual(["Premier paragraphe.\nSuite du premier.", "Deuxième paragraphe."]);
    expect(p.objectifs).toEqual(["Restituer une fiche", "Choisir la référence"]);
    expect(p.notesImport).toEqual(["Prix fictifs", "Stock global"]);
  });

  it("rattache une ligne sans puce à l'élément précédent", () => {
    const p = decouperPresentation("Intro.\n\nNotes d'import :\n- Le stock est global,\nsans détail par contenance.\n- Autre note");
    expect(p.notesImport).toEqual(["Le stock est global, sans détail par contenance.", "Autre note"]);
  });

  it("accepte les fins de ligne Windows et l'apostrophe typographique", () => {
    const p = decouperPresentation("Intro.\r\n\r\nNotes d’import :\r\n- Une note");
    expect(p.intro).toEqual(["Intro."]);
    expect(p.notesImport).toEqual(["Une note"]);
  });

  it("garde tout en introduction sans rubrique reconnue", () => {
    expect(decouperPresentation("Texte simple.")).toEqual({ intro: ["Texte simple."], objectifs: [], notesImport: [] });
    expect(decouperPresentation(null)).toEqual({ intro: [], objectifs: [], notesImport: [] });
  });
});

describe("titreModule", () => {
  it("retire le numéro déjà présent dans le titre", () => {
    expect(titreModule("Module 1 : Fondamentaux des cartes")).toBe("Fondamentaux des cartes");
    expect(titreModule("Module 12 — Clôture")).toBe("Clôture");
    expect(titreModule("module 3. Écoute active")).toBe("Écoute active");
  });

  it("laisse intact un titre sans numéro", () => {
    expect(titreModule("Trois références, trois familles olfactives")).toBe("Trois références, trois familles olfactives");
    expect(titreModule("Modules avancés")).toBe("Modules avancés");
  });

  it("ne renvoie jamais un titre vide", () => {
    expect(titreModule("Module 2 :")).toBe("Module 2 :");
  });
});

describe("dureeLisible", () => {
  it("formate minutes et heures", () => {
    expect(dureeLisible(45)).toBe("45 min");
    expect(dureeLisible(120)).toBe("2 h");
    expect(dureeLisible(90)).toBe("1 h 30");
    expect(dureeLisible(0)).toBeNull();
    expect(dureeLisible(null)).toBeNull();
  });
});
