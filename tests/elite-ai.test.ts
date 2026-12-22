import { describe, expect, it } from "vitest";
import {
  activitesDeLecon,
  avancementEliteAi,
  avertissementsFormation,
  bilanFormation,
  CRITERES_PAR_DEFAUT,
  descriptionFormation,
  estDomaineEliteAi,
  identifiantFormation,
  lireExportEliteAi,
  lireNiveauEliteAi,
  lireStatutEliteAi,
  phaseEliteAi,
  repartirCorrige,
  type LeconExport,
} from "@/lib/elite-ai/conversion";
import { lireDemandeEliteAi, titreDemande } from "@/lib/elite-ai/demande";
import { activiteDepuisPlan, LONGUEUR_MAX_CHAMP } from "@/lib/courses/activites-redigees";

/* ------------------------------------------------------------------
   Elite AI → catalogue : lecture des réponses du moteur et traduction
   vers les activités de la plateforme. Règle métier vérifiée ici : un
   corrigé ne se retrouve jamais dans ce que l'apprenant peut lire.
   ------------------------------------------------------------------ */

const QUESTION = {
  question: "Quelle est la règle des 4 × 20 ?",
  options: ["A", "B", "C", "D"],
  bonne_reponse: 1,
  explication: "Parce que B.",
  competence: "Accueil",
  difficulte: 3,
};

const LECON = {
  titre: "Les standards de l'accueil",
  objectif: "Accueillir",
  cours: "## Introduction\n\nContenu du cours [PAGE 2].",
  qcm: [QUESTION, { ...QUESTION, difficulte: 1 }],
  exercices: [
    { titre: "Exercice 1 : analyse", enonce: "Analysez la situation.", corrige: "Réponse SECRETE un." },
    { titre: "Exercice 2 : calcul", enonce: "Calculez le taux.", corrige: "Réponse SECRETE deux." },
  ],
  etude_de_cas: { titre: "Étude de cas : l'agence", enonce: "Le cas.", corrige: "Solution SECRETE du cas." },
};

const EXPORT = {
  formation_id: "accueil-ab12",
  domaine: "banque",
  complet: true,
  anomalies: {},
  formation: {
    titre: "Accueil en agence",
    description: "Une journée pour bien accueillir.",
    objectifs_pedagogiques: ["Accueillir", "Conseiller"],
    competences_visees: ["Accueil client"],
    prerequis: ["Aucun"],
    public_cible: "Conseillers débutants",
    niveau: "Moyen",
    duree: "1 journée",
  },
  modules: [{ titre: "Fondamentaux", lecons: [LECON] }],
};

describe("identifiant d'une demande", () => {
  it("donne un nom de dossier sûr, propre à la demande", () => {
    const id = identifiantFormation(
      "Accueillir & conseiller les clients — agence d'Abidjan !",
      "3F2A9C10-7b6d-4e21-9a55-0123456789ab"
    );
    expect(id).toBe("accueillir-conseiller-les-clients-agence-d-abidjan-3f2a9c107b6d");
    expect(id).toMatch(/^[a-z0-9-]{1,120}$/);
  });

  it("reste valide pour un titre vide, très long ou hostile", () => {
    expect(identifiantFormation("", "abc")).toBe("formation-abc");
    expect(identifiantFormation("../../etc/passwd", "0000-1111")).toBe("etc-passwd-00001111");
    const long = identifiantFormation("mot ".repeat(80), "3f2a9c10-7b6d-4e21-9a55-0123456789ab");
    expect(long.length).toBeLessThanOrEqual(120);
    expect(long).toMatch(/^[a-z0-9-]+$/);
    expect(long).not.toContain("--");
  });

  it("deux demandes du même besoin n'écrivent pas au même endroit", () => {
    expect(identifiantFormation("Accueil", "aaaaaaaa-0000-0000-0000-000000000000")).not.toBe(
      identifiantFormation("Accueil", "bbbbbbbb-0000-0000-0000-000000000000")
    );
  });
});

describe("domaines et niveaux", () => {
  it("n'accepte que les domaines du moteur", () => {
    expect(estDomaineEliteAi("banque")).toBe(true);
    expect(estDomaineEliteAi("sante")).toBe(true);
    expect(estDomaineEliteAi("Banque")).toBe(false);
    expect(estDomaineEliteAi("../banque")).toBe(false);
    expect(estDomaineEliteAi(null)).toBe(false);
  });

  it("retombe sur le niveau intermédiaire", () => {
    expect(lireNiveauEliteAi("expert")).toBe("expert");
    expect(lireNiveauEliteAi("n'importe quoi")).toBe("moyen");
    expect(lireNiveauEliteAi(null)).toBe("moyen");
  });
});

describe("demande gardée dans la trace", () => {
  const contexte = { source: "elite_ai", elite_ai: { mode: "document", domaine: "banque", formation_id: "cours-ab12" } };

  it("lit une demande valide", () => {
    expect(lireDemandeEliteAi(contexte)).toEqual({ mode: "document", domaine: "banque", formationId: "cours-ab12" });
  });

  it("refuse une trace d'une autre origine ou falsifiée", () => {
    expect(lireDemandeEliteAi(null)).toBeNull();
    expect(lireDemandeEliteAi({ source: "assistant_creation" })).toBeNull();
    expect(lireDemandeEliteAi({ ...contexte, elite_ai: { ...contexte.elite_ai, domaine: "inconnu" } })).toBeNull();
    expect(lireDemandeEliteAi({ ...contexte, elite_ai: { ...contexte.elite_ai, formation_id: "../x" } })).toBeNull();
    expect(lireDemandeEliteAi({ ...contexte, elite_ai: { ...contexte.elite_ai, formation_id: "" } })).toBeNull();
  });

  it("donne un titre de liste", () => {
    expect(titreDemande({ besoin: "Former les conseillers" }, "formulaire")).toBe("Former les conseillers");
    expect(titreDemande({ document: "cours.pdf" }, "document")).toBe("cours.pdf");
    expect(titreDemande({}, "document")).toBe("Document importé");
    expect(titreDemande({ besoin: "x".repeat(200) }, "formulaire").length).toBeLessThanOrEqual(90);
  });
});

describe("état renvoyé par le moteur", () => {
  it("distingue en cours, interrompue et terminée", () => {
    const enCours = lireStatutEliteAi({ etape: "lecons", termine: false, en_cours: true, lecons_total: 16, lecons_faites: 4 });
    const coupee = lireStatutEliteAi({ etape: "interrompu", termine: false, en_cours: false, lecons_total: 16, lecons_faites: 4, erreur: "503" });
    const finie = lireStatutEliteAi({ etape: "termine", termine: true, complet: true, lecons_total: 16, lecons_faites: 16, plan: { titre: "Accueil" } });
    expect(phaseEliteAi(enCours)).toBe("en_cours");
    expect(phaseEliteAi(coupee)).toBe("interrompue");
    expect(phaseEliteAi(finie)).toBe("terminee");
    expect(finie.titre).toBe("Accueil");
    expect(finie.complet).toBe(true);
  });

  it("calcule un avancement borné, qui n'atteint 100 qu'à la fin", () => {
    expect(avancementEliteAi(lireStatutEliteAi({ etape: "plan", termine: false }))).toBe(3);
    expect(avancementEliteAi(lireStatutEliteAi({ termine: false, lecons_total: 9, lecons_faites: 4 }))).toBe(50);
    expect(avancementEliteAi(lireStatutEliteAi({ termine: false, lecons_total: 9, lecons_faites: 9 }))).toBe(99);
    expect(avancementEliteAi(lireStatutEliteAi({ termine: false, lecons_total: 9, lecons_faites: 40 }))).toBe(99);
    expect(avancementEliteAi(lireStatutEliteAi({ termine: true }))).toBe(100);
  });

  it("liste les anomalies et n'annonce pas « complet » avec elles", () => {
    const s = lireStatutEliteAi({ termine: true, complet: false, anomalies: { m01_l02: ["Étude de cas", "QCM"] } });
    expect(s.anomalies).toEqual(["m01_l02 : Étude de cas, QCM"]);
    expect(s.complet).toBe(false);
  });

  it("résiste à une réponse vide ou mal typée", () => {
    const s = lireStatutEliteAi("pas un objet");
    expect(s.termine).toBe(false);
    expect(s.leconsTotal).toBeNull();
    expect(phaseEliteAi(s)).toBe("interrompue");
  });
});

describe("lecture de la formation exportée", () => {
  it("lit une formation complète", () => {
    const lecture = lireExportEliteAi(EXPORT);
    expect(lecture.ok).toBe(true);
    if (!lecture.ok) return;
    const f = lecture.formation;
    expect(f.titre).toBe("Accueil en agence");
    expect(f.modules).toHaveLength(1);
    expect(f.modules[0].lecons[0].qcm).toHaveLength(2);
    expect(f.modules[0].lecons[0].etudeDeCas?.titre).toBe("Étude de cas : l'agence");
    expect(bilanFormation(f)).toEqual({ modules: 1, lecons: 1, quiz: 1, exercices: 2, etudesDeCas: 1 });
    expect(descriptionFormation(f)).toBe(
      "Une journée pour bien accueillir.\n\nObjectifs pédagogiques :\n- Accueillir\n- Conseiller"
    );
  });

  it("prépare les alertes du relecteur selon l'origine de la formation", () => {
    const sourcee = lireExportEliteAi(EXPORT);
    const seule = lireExportEliteAi({ ...EXPORT, modele_seul: true, anomalies: { m01_l02: ["QCM"] } });
    if (!sourcee.ok || !seule.ok) throw new Error("export illisible");
    expect(avertissementsFormation(sourcee.formation, "formulaire")).toHaveLength(1);
    expect(avertissementsFormation(seule.formation, "formulaire")).toEqual([
      "Contenu rédigé par Elite AI : à relire et valider par un spécialiste avant publication.",
      "Rédigée sans source documentaire vérifiée pour ce domaine : chaque affirmation est à contrôler.",
      "Partie manquante — m01_l02 : QCM",
    ]);
    expect(avertissementsFormation(sourcee.formation, "document")[1]).toContain("[PAGE n]");
  });

  it("refuse une formation sans titre ou sans leçon", () => {
    expect(lireExportEliteAi({ ...EXPORT, formation: {} }).ok).toBe(false);
    expect(lireExportEliteAi({ ...EXPORT, modules: [] }).ok).toBe(false);
    expect(lireExportEliteAi({ ...EXPORT, modules: [{ titre: "Vide", lecons: [{ titre: "Sans cours", cours: "" }] }] }).ok).toBe(false);
    expect(lireExportEliteAi(null).ok).toBe(false);
  });

  it("écarte les questions injouables au lieu de les enregistrer fausses", () => {
    const lecon = {
      ...LECON,
      qcm: [
        QUESTION,
        { ...QUESTION, bonne_reponse: 4 }, // hors de la liste
        { ...QUESTION, bonne_reponse: "1" }, // mauvais type
        { ...QUESTION, options: ["Seule"] },
        { ...QUESTION, options: ["A", "", "C", "D"] },
        { ...QUESTION, question: "  " },
      ],
    };
    const lecture = lireExportEliteAi({ ...EXPORT, modules: [{ titre: "M", lecons: [lecon] }] });
    expect(lecture.ok && lecture.formation.modules[0].lecons[0].qcm).toHaveLength(1);
  });

  it("garde une leçon sans travaux (cours seul)", () => {
    const lecture = lireExportEliteAi({
      ...EXPORT,
      modules: [{ titre: "M", lecons: [{ titre: "Cours seul", cours: "Texte.", qcm: null, exercices: null, etude_de_cas: null }] }],
    });
    expect(lecture.ok).toBe(true);
    if (!lecture.ok) return;
    const l = lecture.formation.modules[0].lecons[0];
    expect(l.qcm).toEqual([]);
    expect(l.exercices).toEqual([]);
    expect(l.etudeDeCas).toBeNull();
    expect(activitesDeLecon(l)).toEqual([]);
  });
});

describe("activités créées dans le catalogue", () => {
  const lecture = lireExportEliteAi(EXPORT);
  const lecon: LeconExport = lecture.ok ? lecture.formation.modules[0].lecons[0] : (null as never);

  it("donne quiz, exercices puis étude de cas, dans cet ordre", () => {
    const activites = activitesDeLecon(lecon);
    expect(activites.map((a) => a.type)).toEqual(["quiz", "exercise", "exercise", "case_study"]);
    const quiz = activites[0];
    expect(quiz.title).toBe("Quiz — Les standards de l'accueil");
    expect(quiz.difficulty).toBe(2); // moyenne de 3 et 1
    expect(quiz.questions[0]).toEqual({
      prompt: "Quelle est la règle des 4 × 20 ?",
      options: ["A", "B", "C", "D"],
      correct_index: 1,
      explanation: "Parce que B.",
    });
  });

  it("ne met jamais un corrigé dans ce que l'apprenant lit", () => {
    for (const a of activitesDeLecon(lecon).filter((x) => x.type !== "quiz")) {
      const cree = activiteDepuisPlan(a, { prompt_version: "elite-ai-1" });
      expect(cree).not.toBeNull();
      if (!cree) continue;
      // Visible de l'apprenant : titre, consigne, énoncé de la question, contenu public.
      const visible = JSON.stringify([cree.activite, cree.question.prompt]);
      expect(visible).not.toContain("SECRETE");
      // Réservé au correcteur : questions.expected_answer.
      expect(cree.question.expected_answer.expected_outcome).toContain("SECRETE");
      expect(cree.question.expected_answer.rubric).toContain("SECRETE");
      expect(cree.question.expected_answer.evaluation).toBe(CRITERES_PAR_DEFAUT);
    }
  });
});

describe("corrigé réparti sur les deux champs du correcteur", () => {
  it("laisse un corrigé court tel quel", () => {
    expect(repartirCorrige("  Réponse.  ")).toEqual({ expected_outcome: "Réponse.", evaluation: CRITERES_PAR_DEFAUT });
  });

  it("poursuit un corrigé long dans le second champ, sans rien perdre", () => {
    const paragraphes = Array.from({ length: 12 }, (_, i) => `Paragraphe ${i + 1}. ` + "mot ".repeat(60).trim());
    const corrige = paragraphes.join("\n\n");
    expect(corrige.length).toBeGreaterThan(LONGUEUR_MAX_CHAMP);
    expect(corrige.length).toBeLessThan(2 * LONGUEUR_MAX_CHAMP - 100);
    const r = repartirCorrige(corrige);
    expect(r.expected_outcome.length).toBeLessThanOrEqual(LONGUEUR_MAX_CHAMP);
    expect(r.evaluation.length).toBeLessThanOrEqual(LONGUEUR_MAX_CHAMP);
    expect(r.evaluation.startsWith("Suite du corrigé :\n")).toBe(true);
    // La coupe tombe entre deux paragraphes et tout le texte est retrouvé.
    const reconstitue = `${r.expected_outcome}\n\n${r.evaluation.replace("Suite du corrigé :\n", "")}`;
    expect(reconstitue).toBe(corrige);
  });

  it("coupe et le signale au-delà de 4 000 caractères", () => {
    const r = repartirCorrige("phrase longue. ".repeat(600));
    expect(r.expected_outcome.length).toBeLessThanOrEqual(LONGUEUR_MAX_CHAMP);
    expect(r.evaluation.length).toBeLessThanOrEqual(LONGUEUR_MAX_CHAMP);
    expect(r.evaluation.endsWith(" […]")).toBe(true);
  });

  it("tient les limites même sans aucune coupure naturelle", () => {
    const r = repartirCorrige("x".repeat(9000));
    expect(r.expected_outcome).toHaveLength(LONGUEUR_MAX_CHAMP);
    expect(r.evaluation.length).toBeLessThanOrEqual(LONGUEUR_MAX_CHAMP);
  });
});
