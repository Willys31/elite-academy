import { describe, expect, it } from "vitest";
import {
  activitesDemo,
  avecCours,
  avecEntrainement,
  controlerEntrainement,
  DOSE_ENTRAINEMENT_DEFAUT,
  lireProductionImport,
  resumeEntrainement,
} from "@/lib/import/entrainement";
import {
  construirePromptStructuration,
  construireSystemImport,
  PROMPT_VERSION_IMPORT,
} from "@/lib/ai/prompts-import";
import { validerActiviteGeneree, validerResultat, type ResultatGeneration } from "@/lib/ai/schema";

/* ------------------------------------------------------------------
   Lot 29 – cours et entraînement générés depuis un document : le choix
   de production, le prompt v3, le contrôle du jeu d'activités et
   l'entraînement de démonstration.
   ------------------------------------------------------------------ */

describe("production demandée à l'import", () => {
  it("lit les trois valeurs et retombe sur « cours et entraînement »", () => {
    expect(lireProductionImport("cours")).toBe("cours");
    expect(lireProductionImport("ENTRAINEMENT ")).toBe("entrainement");
    expect(lireProductionImport("cours_et_entrainement")).toBe("cours_et_entrainement");
    expect(lireProductionImport(undefined)).toBe("cours_et_entrainement");
    expect(lireProductionImport("devoirs")).toBe("cours_et_entrainement");
  });

  it("sait ce que chaque production comprend", () => {
    expect(avecCours("cours")).toBe(true);
    expect(avecEntrainement("cours")).toBe(false);
    expect(avecCours("entrainement")).toBe(false);
    expect(avecEntrainement("entrainement")).toBe(true);
    expect(avecCours("cours_et_entrainement") && avecEntrainement("cours_et_entrainement")).toBe(true);
  });
});

describe("prompt de structuration v3", () => {
  it("porte une version distincte de la v2", () => {
    expect(PROMPT_VERSION_IMPORT).toBe("structuration-document/v3");
  });

  it("« cours » : structure fidèle, aucune activité inventée", () => {
    const s = construireSystemImport("cours");
    expect(s).toContain("STRUCTURE DU COURS");
    expect(s).toContain("n'invente aucune activité");
    expect(s).not.toContain("ENTRAÎNEMENT OBLIGATOIRE");
    expect(s).not.toContain("FICHE SYNTHÉTIQUE");
  });

  it("« entraînement » : fiches par produit et jeu complet par leçon, pas de cours", () => {
    const s = construireSystemImport("entrainement");
    expect(s).toContain("FICHE SYNTHÉTIQUE");
    expect(s).toContain("ENTRAÎNEMENT OBLIGATOIRE");
    expect(s).toContain(`de ${DOSE_ENTRAINEMENT_DEFAUT.questionsQcmMin} à ${DOSE_ENTRAINEMENT_DEFAUT.questionsQcmMax} questions`);
    expect(s).toContain(`${DOSE_ENTRAINEMENT_DEFAUT.exercices} activités "exercise"`);
    expect(s).toContain('"case_study"');
    expect(s).not.toContain("STRUCTURE DU COURS");
  });

  it("« cours et entraînement » : les deux jeux de règles", () => {
    const s = construireSystemImport("cours_et_entrainement");
    expect(s).toContain("STRUCTURE DU COURS");
    expect(s).toContain("ENTRAÎNEMENT OBLIGATOIRE");
    expect(s).not.toContain("FICHE SYNTHÉTIQUE");
  });

  it("la dose est paramétrable", () => {
    const s = construireSystemImport("entrainement", { questionsQcmMin: 8, questionsQcmMax: 10, exercices: 3, casPratiques: 2 });
    expect(s).toContain("de 8 à 10 questions");
    expect(s).toContain('3 activités "exercise"');
    expect(s).toContain('2 activités "case_study"');
  });

  it("le prompt utilisateur annonce la mission, le fichier, les repères et le document", () => {
    const p = construirePromptStructuration("fiches.pdf", "TEXTE", { type: "page", total: 12 }, "entrainement");
    expect(p).toContain("matière de référence");
    expect(p).toContain("fiches.pdf");
    expect(p).toContain("12 pages");
    expect(p).toContain("===== DÉBUT DU DOCUMENT =====\nTEXTE\n===== FIN DU DOCUMENT =====");
    expect(construirePromptStructuration("c.docx", "T")).toContain("son entraînement complet");
    expect(construirePromptStructuration("c.docx", "T", undefined, "cours")).toContain("le cours seulement");
  });

  it("exige un texte mis en forme : intertitres, paragraphes courts, listes (30/11/2026)", () => {
    for (const p of ["cours", "entrainement", "cours_et_entrainement"] as const) {
      const s = construireSystemImport(p);
      expect(s).toContain("MISE EN FORME DU TEXTE DES LEÇONS");
      expect(s).toContain('précédé de "## "');
      expect(s).toContain("jamais un bloc compact");
    }
    expect(construireSystemImport("entrainement")).toContain('"## Points de vigilance"');
    expect(construireSystemImport("cours")).not.toContain('"## Points de vigilance"');
  });

  it("aucune règle ne nomme de moteur ni de variable de configuration", () => {
    for (const p of ["cours", "entrainement", "cours_et_entrainement"] as const) {
      expect(construireSystemImport(p)).not.toMatch(/deepseek|gemini|LLM_/i);
    }
  });
});

function resultatAvec(activites: Array<Record<string, unknown>>, quiz: unknown = null): ResultatGeneration {
  const brut = {
    course: { title: "Cartes bancaires" },
    competencies: [{ name: "Présenter une carte à un client", domain: "banque" }],
    modules: [
      {
        title: "Cartes",
        lessons: [{ title: "Carte Visa Premier", text: "Fiche", activities: activites, quiz }],
      },
    ],
  };
  const analyse = validerResultat(brut);
  if (!analyse.ok) throw new Error(analyse.erreur);
  return analyse.resultat;
}

const QUESTIONS = Array.from({ length: 4 }, (_, i) => ({
  prompt: `Q${i + 1}`,
  options: ["a", "b", "c"],
  correct_index: 0,
  explanation: "e",
}));

describe("contrôle de l'entraînement généré", () => {
  it("compte le jeu complet et ne signale rien", () => {
    const r = resultatAvec([
      { type: "quiz", title: "QCM", questions: QUESTIONS },
      { type: "exercise", title: "Ex 1", instructions: "c" },
      { type: "exercise", title: "Ex 2", instructions: "c" },
      { type: "case_study", title: "Cas", instructions: "c" },
    ]);
    const b = controlerEntrainement(r, "entrainement");
    expect(b).toMatchObject({ qcm: 1, questions: 4, exercices: 2, casPratiques: 1, autres: 0 });
    expect(b.avertissements).toEqual([]);
    expect(resumeEntrainement(b)).toBe(
      "Entraînement généré : 1 QCM (4 questions), 2 exercices d'application, 1 cas pratique."
    );
  });

  it("signale, leçon par leçon, ce qui manque par rapport à la dose", () => {
    const r = resultatAvec([
      { type: "quiz", title: "QCM", questions: QUESTIONS.slice(0, 2) },
      { type: "exercise", title: "Ex 1", instructions: "c" },
    ]);
    const b = controlerEntrainement(r, "cours_et_entrainement");
    expect(b.avertissements).toHaveLength(1);
    expect(b.avertissements[0]).toContain("Leçon « Carte Visa Premier »");
    expect(b.avertissements[0]).toContain("QCM de 2 questions seulement");
    expect(b.avertissements[0]).toContain("1 exercice d'application sur 2");
    expect(b.avertissements[0]).toContain("aucun cas pratique");
  });

  it("un quiz détecté dans le document (champ quiz) compte comme QCM", () => {
    const r = resultatAvec([{ type: "case_study", title: "Cas", instructions: "c" }], { title: "Q", questions: QUESTIONS });
    const b = controlerEntrainement(r, "entrainement");
    expect(b.qcm).toBe(1);
    expect(b.avertissements[0]).toContain("aucun exercice d'application");
    expect(b.avertissements[0]).not.toContain("QCM");
  });

  it("« cours seulement » : on compte, on ne réclame rien", () => {
    const b = controlerEntrainement(resultatAvec([]), "cours");
    expect(b.avertissements).toEqual([]);
  });

  it("aucune activité alors que l'entraînement était demandé : alerte générale en tête", () => {
    const b = controlerEntrainement(resultatAvec([]), "entrainement");
    expect(b.avertissements[0]).toContain("Aucune activité d'entraînement");
    expect(b.avertissements).toHaveLength(2);
  });
});

describe("entraînement de démonstration (simulation)", () => {
  it("fournit la dose, étiquetée [DÉMO], dans un format que le validateur accepte", () => {
    const demo = activitesDemo("Carte Visa Premier");
    expect(demo.map((a) => a.type)).toEqual(["quiz", "exercise", "exercise", "case_study"]);
    for (const a of demo) {
      expect(a.title).toContain("[DÉMO]");
      expect(validerActiviteGeneree(a)).not.toBeNull();
    }
    expect(demo[0].questions.length).toBeGreaterThanOrEqual(2);
    expect(demo[0].questions.every((q) => q.correct_index === 0)).toBe(true);
  });

  it("respecte une dose différente", () => {
    const demo = activitesDemo("X", { questionsQcmMin: 2, questionsQcmMax: 3, exercices: 1, casPratiques: 2 });
    expect(demo.map((a) => a.type)).toEqual(["quiz", "exercise", "case_study", "case_study"]);
  });
});
