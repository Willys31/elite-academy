import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import {
  classerCouleur,
  hexVersRvb,
  teinterLottie,
  TEINTE_CHARTE,
} from "@/lib/icones/teinter";
import { ICONES_ANIMEES, creditsAAfficher, estIconeAnimee, type CreditIcone } from "@/lib/icones/animees";

const proche = (a: number[], b: number[]) =>
  a.every((v, i) => Math.abs(v - b[i]) < 1e-6);

/** Icône type Flaticon « Basic Accent Outline » : trait noir, accent turquoise, fond blanc. */
function iconeExemple() {
  return {
    layers: [
      {
        shapes: [
          {
            ty: "gr",
            it: [
              { ty: "st", c: { a: 0, k: [0, 0, 0, 1] } },
              { ty: "fl", c: { a: 0, k: [0.3, 0.8, 0.8, 1] } },
              { ty: "fl", c: { a: 0, k: [1, 1, 1, 1] } },
              {
                ty: "st",
                c: { a: 1, k: [{ t: 0, s: [0.1, 0.1, 0.1, 1] }, { t: 10, s: [0.9, 0.2, 0.1, 0.5] }] },
              },
            ],
          },
        ],
      },
    ],
  };
}

describe("teinterLottie", () => {
  it("classe trait sombre, accent saturé et blanc", () => {
    expect(classerCouleur([0, 0, 0])).toBe("trait");
    expect(classerCouleur([0.35, 0.35, 0.35])).toBe("trait");
    expect(classerCouleur([0.3, 0.8, 0.8])).toBe("accent");
    expect(classerCouleur([1, 1, 1])).toBe("clair");
  });

  it("ramène trait et accent aux couleurs de la charte, sans toucher au blanc", () => {
    const resultat = teinterLottie(iconeExemple());
    const [trait, accent, blanc, anime] = resultat.layers[0].shapes[0].it;
    expect(proche(trait.c.k as number[], [...hexVersRvb(TEINTE_CHARTE.trait), 1])).toBe(true);
    expect(proche(accent.c.k as number[], [...hexVersRvb(TEINTE_CHARTE.accent), 1])).toBe(true);
    expect(blanc.c.k).toEqual([1, 1, 1, 1]);
    // Couleur animée : chaque image clé est recolorée, l'opacité conservée.
    const cles = anime.c.k as { s: number[] }[];
    expect(proche(cles[0].s, [...hexVersRvb(TEINTE_CHARTE.trait), 1])).toBe(true);
    expect(proche(cles[1].s, [...hexVersRvb(TEINTE_CHARTE.accent), 0.5])).toBe(true);
  });

  it("ne modifie pas l'animation reçue", () => {
    const source = iconeExemple();
    teinterLottie(source, { trait: "#ffffff", accent: "#ffffff" });
    expect(source).toEqual(iconeExemple());
  });

  it("refuse une couleur mal formée", () => {
    expect(() => hexVersRvb("bleu")).toThrow();
  });
});

describe("registre des icônes animées", () => {
  it("chaque icône déclarée a son fichier Lottie lisible", () => {
    for (const nom of Object.keys(ICONES_ANIMEES)) {
      const fichier = path.resolve(__dirname, "../src/icones-animees", `${nom}.json`);
      expect(fs.existsSync(fichier), `${nom}.json manquant`).toBe(true);
      const json = JSON.parse(fs.readFileSync(fichier, "utf8"));
      expect(Array.isArray(json.layers), `${nom}.json n'est pas une animation Lottie`).toBe(true);
    }
  });

  it("chaque fichier déposé est déclaré au registre (crédit compris)", () => {
    const dossier = path.resolve(__dirname, "../src/icones-animees");
    for (const fichier of fs.readdirSync(dossier).filter((f) => f.endsWith(".json"))) {
      expect(estIconeAnimee(fichier.replace(/\.json$/, "")), `${fichier} non déclaré`).toBe(true);
    }
  });

  it("une icône Flaticon gratuite exige auteur et source pour le crédit", () => {
    for (const [nom, c] of Object.entries(ICONES_ANIMEES as Record<string, CreditIcone>)) {
      if (c.licence === "flaticon-gratuite") {
        expect(c.auteur && c.source, `${nom} : crédit incomplet`).toBeTruthy();
      }
    }
    expect(Array.isArray(creditsAAfficher())).toBe(true);
  });
});
