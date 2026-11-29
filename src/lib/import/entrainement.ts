/**
 * Lot 29 – entraînement généré depuis un document : logique pure.
 *
 * À l'import, l'utilisateur choisit ce que l'IA produit : le cours, la
 * matière d'entraînement (QCM, exercices d'application, cas pratiques
 * avec corrigés) ou les deux. Ce module porte ce choix, la dose
 * d'activités attendue par leçon, le contrôle du résultat (quelles
 * leçons n'ont pas reçu le jeu complet), le résumé pour les notes
 * d'import, et l'entraînement de démonstration du mode simulation.
 */

import type { ActiviteGeneree, ResultatGeneration } from "@/lib/ai/schema";

export const PRODUCTIONS_IMPORT = ["cours_et_entrainement", "cours", "entrainement"] as const;
export type ProductionImport = (typeof PRODUCTIONS_IMPORT)[number];

export const PRODUCTION_IMPORT_DEFAUT: ProductionImport = "cours_et_entrainement";

export const PRODUCTION_LABELS: Record<ProductionImport, string> = {
  cours_et_entrainement: "Le cours et son entraînement",
  cours: "Le cours seulement",
  entrainement: "L'entraînement seulement",
};

/** Lecture tolérante du champ de formulaire. */
export function lireProductionImport(valeur: unknown): ProductionImport {
  const v = typeof valeur === "string" ? valeur.trim().toLowerCase() : "";
  return (PRODUCTIONS_IMPORT as readonly string[]).includes(v)
    ? (v as ProductionImport)
    : PRODUCTION_IMPORT_DEFAUT;
}

export function avecCours(p: ProductionImport): boolean {
  return p !== "entrainement";
}

export function avecEntrainement(p: ProductionImport): boolean {
  return p !== "cours";
}

/** Jeu d'activités attendu pour chaque leçon quand l'entraînement est demandé. */
export interface DoseEntrainement {
  questionsQcmMin: number;
  questionsQcmMax: number;
  exercices: number;
  casPratiques: number;
}

export const DOSE_ENTRAINEMENT_DEFAUT: DoseEntrainement = {
  questionsQcmMin: 4,
  questionsQcmMax: 6,
  exercices: 2,
  casPratiques: 1,
};

export interface BilanEntrainement {
  qcm: number;
  questions: number;
  exercices: number;
  casPratiques: number;
  autres: number;
  /** Phrases pour le relecteur : leçons où le jeu d'activités est incomplet. */
  avertissements: string[];
}

function estQuiz(a: ActiviteGeneree): boolean {
  return a.type === "quiz" && a.questions.length > 0;
}

/**
 * Compte ce que l'IA a produit et signale, leçon par leçon, ce qui
 * manque par rapport à la dose. Le manque n'est jamais bloquant : la
 * formation est créée, le relecteur complète dans l'éditeur.
 */
export function controlerEntrainement(
  resultat: ResultatGeneration,
  production: ProductionImport,
  dose: DoseEntrainement = DOSE_ENTRAINEMENT_DEFAUT
): BilanEntrainement {
  const bilan: BilanEntrainement = { qcm: 0, questions: 0, exercices: 0, casPratiques: 0, autres: 0, avertissements: [] };
  const attendu = avecEntrainement(production);

  for (const module of resultat.modules) {
    for (const lecon of module.lessons) {
      let qcm = lecon.quiz ? 1 : 0;
      let questions = lecon.quiz ? lecon.quiz.questions.length : 0;
      let exercices = 0;
      let cas = 0;
      for (const a of lecon.activities) {
        if (estQuiz(a)) {
          qcm += 1;
          questions += a.questions.length;
        } else if (a.type === "exercise" || a.type === "open_question") exercices += 1;
        else if (a.type === "case_study") cas += 1;
        else bilan.autres += 1;
      }
      bilan.qcm += qcm;
      bilan.questions += questions;
      bilan.exercices += exercices;
      bilan.casPratiques += cas;

      if (!attendu) continue;
      const manques: string[] = [];
      if (qcm === 0) manques.push("aucun QCM");
      else if (questions < dose.questionsQcmMin) manques.push(`QCM de ${questions} question${questions > 1 ? "s" : ""} seulement`);
      if (exercices < dose.exercices) {
        manques.push(exercices === 0 ? "aucun exercice d'application" : `${exercices} exercice d'application sur ${dose.exercices}`);
      }
      if (cas < dose.casPratiques) manques.push("aucun cas pratique");
      if (manques.length > 0) {
        bilan.avertissements.push(
          `Leçon « ${lecon.title} » : ${manques.join(", ")}. À compléter dans l'éditeur.`
        );
      }
    }
  }

  if (attendu && bilan.qcm + bilan.exercices + bilan.casPratiques === 0) {
    bilan.avertissements.unshift(
      "Aucune activité d'entraînement n'a été générée : relancez l'import, ou ajoutez les activités dans l'éditeur."
    );
  }
  return bilan;
}

/** Une phrase pour les notes d'import. */
export function resumeEntrainement(b: BilanEntrainement): string {
  const pluriel = (n: number, mot: string) => `${n} ${mot}${n > 1 ? "s" : ""}`;
  return (
    `Entraînement généré : ${pluriel(b.qcm, "QCM")} (${pluriel(b.questions, "question")}), ` +
    `${pluriel(b.exercices, "exercice")} d'application, ${pluriel(b.casPratiques, "cas pratique")}.`
  );
}

const MARQUE_DEMO =
  "[DÉMONSTRATION — activité générée en mode simulation, sans IA. À remplacer par une vraie génération avant toute utilisation pédagogique.]";

/**
 * Entraînement de démonstration pour une leçon (mode simulation) : le
 * même jeu que la dose, étiqueté [DÉMO], pour tester le parcours de bout
 * en bout sans clé. Ne s'appuie sur aucun contenu réel.
 */
export function activitesDemo(
  titreLecon: string,
  dose: DoseEntrainement = DOSE_ENTRAINEMENT_DEFAUT
): ActiviteGeneree[] {
  const titre = titreLecon.trim() || "la leçon";
  const base = {
    competency_refs: [] as string[],
    media_brief: null,
  };
  const quiz: ActiviteGeneree = {
    ...base,
    type: "quiz",
    title: `[DÉMO] QCM — ${titre}`,
    instructions: `${MARQUE_DEMO}\n\nRépondez aux questions de démonstration sur « ${titre} ».`,
    expected_outcome: "Toutes les bonnes réponses.",
    evaluation: "Correction automatique du QCM.",
    difficulty: 1,
    situation_type: "evaluation",
    questions: [
      {
        prompt: `[DÉMO] Quel est le sujet de « ${titre} » ?`,
        options: [titre, "Un autre sujet", "Aucun des deux"],
        correct_index: 0,
        explanation: "Contenu de démonstration : la bonne réponse reprend le titre de la leçon.",
      },
      {
        prompt: `[DÉMO] Dans « ${titre} », quelle attitude adopter face à un point que l'on ne maîtrise pas ?`,
        options: ["Vérifier dans la fiche avant de répondre", "Improviser une réponse", "Ignorer la question"],
        correct_index: 0,
        explanation: "Contenu de démonstration : on s'appuie toujours sur la matière de référence.",
      },
    ],
  };
  const exercices: ActiviteGeneree[] = Array.from({ length: dose.exercices }, (_, i) => ({
    ...base,
    type: "exercise",
    title: `[DÉMO] Exercice d'application ${i + 1} — ${titre}`,
    instructions: `${MARQUE_DEMO}\n\nUn client ou un collègue vous interroge sur « ${titre} ». Rédigez en quelques lignes la réponse que vous lui donneriez, en vous appuyant sur la fiche.`,
    expected_outcome: "Une réponse structurée qui reprend les points clés de la fiche.",
    evaluation: "Exactitude des éléments cités, clarté, adaptation à l'interlocuteur.",
    difficulty: 2,
    situation_type: "exercice_autonome",
    questions: [],
  }));
  const cas: ActiviteGeneree[] = Array.from({ length: dose.casPratiques }, (_, i) => ({
    ...base,
    type: "case_study",
    title: `[DÉMO] Cas pratique ${i + 1} — ${titre}`,
    instructions: `${MARQUE_DEMO}\n\nContexte : une situation professionnelle réaliste autour de « ${titre} ». Analysez la situation, identifiez le besoin, proposez une réponse et justifiez-la.`,
    expected_outcome: "Analyse du besoin, proposition adaptée, justification fondée sur la fiche.",
    evaluation: "Pertinence de l'analyse, exactitude des éléments, qualité de la justification.",
    difficulty: 3,
    situation_type: "etude_de_cas",
    questions: [],
  }));
  return [quiz, ...exercices, ...cas];
}
