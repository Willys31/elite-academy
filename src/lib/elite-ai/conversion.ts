/**
 * Elite AI → Elite Academy – logique pure, testable.
 *
 * Le moteur Elite AI (dossier `elite-ai/`, hébergé à part) produit une
 * formation complète : par leçon, un cours, un QCM, deux exercices
 * corrigés et une étude de cas corrigée. Ce module lit sa réponse avec
 * méfiance (rien n'est supposé présent ni bien typé) et la traduit dans
 * les formes que la plateforme sait déjà enregistrer : une leçon et des
 * `ActiviteGeneree`, créées ensuite par `creerActivitesDeLecon` — le
 * même code que l'assistant de création et l'import de document.
 *
 * Règle métier tenue ici : l'énoncé va dans la consigne, visible de
 * l'apprenant ; le corrigé va dans `expected_outcome` / `evaluation`,
 * que `creerActivitesDeLecon` range dans `questions.expected_answer`,
 * illisible par l'apprenant (migrations 0019 et 0025).
 */

import type { ActiviteGeneree, QuestionGeneree } from "@/lib/ai/schema";
import { LONGUEUR_MAX_CHAMP, LONGUEUR_MAX_CONSIGNE } from "@/lib/courses/activites-redigees";

/** Version inscrite dans les contenus créés (provenance, traçabilité). */
export const VERSION_ELITE_AI = "elite-ai-1";

/** Domaines que le moteur sait traiter (identifiant technique → libellé d'écran). */
export const DOMAINES_ELITE_AI: ReadonlyArray<{ id: string; libelle: string }> = [
  { id: "administration_publique", libelle: "Administration publique" },
  { id: "banque", libelle: "Banque" },
  { id: "education", libelle: "Éducation" },
  { id: "entrepreneuriat", libelle: "Entrepreneuriat" },
  { id: "hotellerie", libelle: "Hôtellerie" },
  { id: "luxe", libelle: "Luxe" },
  { id: "marketing", libelle: "Marketing" },
  { id: "restauration", libelle: "Restauration" },
  { id: "sante", libelle: "Santé" },
  { id: "telecommunications", libelle: "Télécommunications" },
  { id: "vente", libelle: "Vente" },
];

export function estDomaineEliteAi(valeur: unknown): valeur is string {
  return typeof valeur === "string" && DOMAINES_ELITE_AI.some((d) => d.id === valeur);
}

export function libelleDomaine(id: string): string {
  return DOMAINES_ELITE_AI.find((d) => d.id === id)?.libelle ?? id;
}

export const NIVEAUX_ELITE_AI: ReadonlyArray<{ id: string; libelle: string }> = [
  { id: "debutant", libelle: "Débutant" },
  { id: "moyen", libelle: "Intermédiaire" },
  { id: "expert", libelle: "Expert" },
];

export function lireNiveauEliteAi(valeur: unknown): string {
  return NIVEAUX_ELITE_AI.some((n) => n.id === valeur) ? (valeur as string) : "moyen";
}

/**
 * Identifiant d'une demande côté moteur : il devient un nom de dossier,
 * donc minuscules, chiffres et tirets seulement. La fin reprend
 * l'identifiant de la trace `ai_generations` : deux organisations qui
 * expriment le même besoin n'écrivent jamais dans le même dossier.
 */
export function identifiantFormation(titre: string, generationId: string): string {
  const base =
    titre
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 60)
      .replace(/-+$/g, "") || "formation";
  const suffixe = generationId.toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 12) || "demande";
  return `${base}-${suffixe}`;
}

/* ------------------------------------------------------------------
   Lecture tolérante des réponses du moteur
   ------------------------------------------------------------------ */

type Objet = Record<string, unknown>;

const objet = (v: unknown): Objet => (v && typeof v === "object" && !Array.isArray(v) ? (v as Objet) : {});
const texte = (v: unknown): string => (typeof v === "string" ? v.trim() : "");
const liste = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const textes = (v: unknown): string[] => liste(v).map(texte).filter(Boolean);
const entier = (v: unknown): number | null => (typeof v === "number" && Number.isInteger(v) ? v : null);

/** État d'une demande, tel que le moteur le renvoie. */
export interface StatutEliteAi {
  etape: string;
  termine: boolean;
  /** Une tâche travaille réellement dessus ; faux + non terminé = interrompue. */
  enCours: boolean;
  complet: boolean;
  leconsTotal: number | null;
  leconsFaites: number | null;
  derniereLecon: string;
  /** Leçons dont une partie manque après plusieurs essais (nom → pièces manquantes). */
  anomalies: string[];
  erreur: string;
  titre: string;
}

export function lireStatutEliteAi(brut: unknown): StatutEliteAi {
  const s = objet(brut);
  const plan = objet(s.plan);
  const anomalies = Object.entries(objet(s.anomalies)).map(([nom, manque]) => {
    const detail = textes(manque).join(", ") || texte(manque);
    return detail ? `${nom} : ${detail}` : nom;
  });
  const termine = s.termine === true;
  return {
    etape: texte(s.etape),
    termine,
    enCours: s.en_cours === true,
    complet: termine && (s.complet === true || (s.complet === undefined && anomalies.length === 0)),
    leconsTotal: entier(s.lecons_total),
    leconsFaites: entier(s.lecons_faites),
    derniereLecon: texte(s.derniere_lecon),
    anomalies,
    erreur: texte(s.erreur),
    titre: texte(plan.titre),
  };
}

export type PhaseEliteAi = "terminee" | "en_cours" | "interrompue";

/** Où en est la demande, pour l'écran de suivi. */
export function phaseEliteAi(s: StatutEliteAi): PhaseEliteAi {
  if (s.termine) return "terminee";
  return s.enCours ? "en_cours" : "interrompue";
}

/** Avancement de 0 à 100 (le plan compte pour une étape). */
export function avancementEliteAi(s: StatutEliteAi): number {
  if (s.termine) return 100;
  if (!s.leconsTotal || s.leconsTotal <= 0) return s.etape === "plan" ? 3 : 0;
  const faites = Math.max(0, Math.min(s.leconsFaites ?? 0, s.leconsTotal));
  return Math.min(99, Math.round(((faites + 1) / (s.leconsTotal + 1)) * 100));
}

export interface QuestionExport {
  question: string;
  options: string[];
  bonneReponse: number;
  explication: string | null;
  difficulte: number;
}

export interface TravailExport {
  titre: string;
  enonce: string;
  corrige: string;
}

export interface LeconExport {
  titre: string;
  objectif: string;
  cours: string;
  qcm: QuestionExport[];
  exercices: TravailExport[];
  etudeDeCas: TravailExport | null;
}

export interface ModuleExport {
  titre: string;
  lecons: LeconExport[];
}

export interface FormationExport {
  titre: string;
  description: string;
  objectifs: string[];
  competences: string[];
  prerequis: string[];
  publicCible: string;
  niveau: string;
  duree: string;
  complet: boolean;
  /** Rédigée sans source documentaire vérifiée (le moteur le signale en tête de chaque leçon). */
  sansSources: boolean;
  anomalies: string[];
  modules: ModuleExport[];
}

export type LectureExport = { ok: true; formation: FormationExport } | { ok: false; erreur: string };

function bornerDifficulte(v: unknown): number {
  const n = Number(v);
  return Number.isInteger(n) && n >= 1 && n <= 5 ? n : 2;
}

/** Une question n'est gardée que si elle est jouable : énoncé, 2 à 6 options, bonne réponse dans la liste. */
function lireQuestion(brut: unknown): QuestionExport | null {
  const q = objet(brut);
  const question = texte(q.question);
  const options = liste(q.options).map(texte);
  const bonneReponse = entier(q.bonne_reponse);
  if (!question || options.length < 2 || options.length > 6 || options.some((o) => !o)) return null;
  if (bonneReponse === null || bonneReponse < 0 || bonneReponse >= options.length) return null;
  return {
    question,
    options,
    bonneReponse,
    explication: texte(q.explication) || null,
    difficulte: bornerDifficulte(q.difficulte),
  };
}

function lireTravail(brut: unknown, titreParDefaut: string): TravailExport | null {
  const t = objet(brut);
  const enonce = texte(t.enonce);
  if (!enonce) return null;
  return { titre: texte(t.titre) || titreParDefaut, enonce, corrige: texte(t.corrige) };
}

/** Lit l'export complet d'une formation terminée. Refuse ce qui ne peut pas faire une formation. */
export function lireExportEliteAi(brut: unknown): LectureExport {
  const e = objet(brut);
  const fiche = objet(e.formation);
  const titre = texte(fiche.titre);
  if (!titre) return { ok: false, erreur: "La formation reçue n'a pas de titre." };

  const modules: ModuleExport[] = [];
  for (const [i, m] of liste(e.modules).entries()) {
    const mod = objet(m);
    const lecons: LeconExport[] = [];
    for (const l of liste(mod.lecons)) {
      const lec = objet(l);
      const titreLecon = texte(lec.titre);
      const cours = texte(lec.cours);
      if (!titreLecon || !cours) continue;
      lecons.push({
        titre: titreLecon,
        objectif: texte(lec.objectif),
        cours,
        qcm: liste(lec.qcm)
          .map(lireQuestion)
          .filter((q): q is QuestionExport => q !== null),
        exercices: liste(lec.exercices)
          .map((x, n) => lireTravail(x, `Exercice ${n + 1}`))
          .filter((x): x is TravailExport => x !== null),
        etudeDeCas: lireTravail(lec.etude_de_cas, "Étude de cas professionnelle"),
      });
    }
    if (lecons.length > 0) modules.push({ titre: texte(mod.titre) || `Module ${i + 1}`, lecons });
  }
  if (modules.length === 0) return { ok: false, erreur: "La formation reçue ne contient aucune leçon." };

  const anomalies = Object.entries(objet(e.anomalies)).map(([nom, manque]) => {
    const detail = textes(manque).join(", ") || texte(manque);
    return detail ? `${nom} : ${detail}` : nom;
  });
  return {
    ok: true,
    formation: {
      titre,
      description: texte(fiche.description),
      objectifs: textes(fiche.objectifs_pedagogiques),
      competences: textes(fiche.competences_visees),
      prerequis: textes(fiche.prerequis),
      publicCible: texte(fiche.public_cible),
      niveau: texte(fiche.niveau),
      duree: texte(fiche.duree),
      complet: e.complet === true,
      sansSources: e.modele_seul === true,
      anomalies,
      modules,
    },
  };
}

/* ------------------------------------------------------------------
   Traduction vers les formes de la plateforme
   ------------------------------------------------------------------ */

/** Critères par défaut quand le corrigé tient entier dans « résultat attendu ». */
export const CRITERES_PAR_DEFAUT =
  "Comparer la réponse au corrigé : exactitude du résultat, justesse de la démarche, clarté de la justification.";

const MARQUE_COUPE = " […]";

function couperAuParagraphe(source: string, max: number): [string, string] {
  if (source.length <= max) return [source, ""];
  const fenetre = source.slice(0, max);
  let coupe = fenetre.lastIndexOf("\n\n");
  if (coupe < max * 0.5) coupe = fenetre.lastIndexOf("\n");
  if (coupe < max * 0.5) coupe = fenetre.lastIndexOf(". ") + 1;
  if (coupe < max * 0.5) coupe = max;
  return [source.slice(0, coupe).trimEnd(), source.slice(coupe).trimStart()];
}

/**
 * Corrigé du moteur → les deux champs du correcteur, 2 000 caractères
 * chacun (limite de l'éditeur : au-delà, le formateur ne pourrait plus
 * enregistrer ses retouches). Un corrigé long continue dans le second
 * champ ; au-delà de 4 000 caractères, la fin est coupée et marquée.
 */
export function repartirCorrige(corrige: string): { expected_outcome: string; evaluation: string } {
  const [debut, reste] = couperAuParagraphe(corrige.trim(), LONGUEUR_MAX_CHAMP);
  if (!reste) return { expected_outcome: debut, evaluation: CRITERES_PAR_DEFAUT };
  const entete = "Suite du corrigé :\n";
  const place = LONGUEUR_MAX_CHAMP - entete.length;
  const suite =
    reste.length <= place
      ? reste
      : couperAuParagraphe(reste, place - MARQUE_COUPE.length)[0] + MARQUE_COUPE;
  return { expected_outcome: debut, evaluation: entete + suite };
}

function activiteRedigee(type: "exercise" | "case_study", t: TravailExport): ActiviteGeneree {
  const corrige = repartirCorrige(t.corrige);
  return {
    type,
    title: t.titre.slice(0, 200),
    instructions: t.enonce.slice(0, LONGUEUR_MAX_CONSIGNE),
    expected_outcome: corrige.expected_outcome,
    evaluation: corrige.evaluation,
    difficulty: 2,
    competency_refs: [],
    situation_type: null,
    media_brief: null,
    questions: [],
  };
}

/** Activités d'une leçon, dans l'ordre de travail : quiz, exercices, étude de cas. */
export function activitesDeLecon(lecon: LeconExport): ActiviteGeneree[] {
  const activites: ActiviteGeneree[] = [];
  if (lecon.qcm.length > 0) {
    const questions: QuestionGeneree[] = lecon.qcm.map((q) => ({
      prompt: q.question,
      options: q.options,
      correct_index: q.bonneReponse,
      explanation: q.explication,
    }));
    const moyenne = Math.round(lecon.qcm.reduce((somme, q) => somme + q.difficulte, 0) / lecon.qcm.length);
    activites.push({
      type: "quiz",
      title: `Quiz — ${lecon.titre}`.slice(0, 200),
      instructions: "Cochez la seule bonne réponse à chaque question.",
      expected_outcome: "",
      evaluation: "",
      difficulty: Math.max(1, Math.min(5, moyenne)),
      competency_refs: [],
      situation_type: null,
      media_brief: null,
      questions,
    });
  }
  for (const exercice of lecon.exercices) activites.push(activiteRedigee("exercise", exercice));
  if (lecon.etudeDeCas) activites.push(activiteRedigee("case_study", lecon.etudeDeCas));
  return activites;
}

/** Description de la fiche formation : texte du moteur, puis objectifs en liste. */
export function descriptionFormation(f: FormationExport): string {
  let description = f.description;
  if (f.objectifs.length > 0) {
    description += `\n\nObjectifs pédagogiques :\n${f.objectifs.map((o) => `- ${o}`).join("\n")}`;
  }
  return description.trim();
}

/**
 * Alertes montrées au relecteur dans l'éditeur (bandeau « provenance
 * IA », qui lit `ai_generations.result.warnings`).
 */
export function avertissementsFormation(f: FormationExport, mode: "formulaire" | "document"): string[] {
  const alertes = ["Contenu rédigé par Elite AI : à relire et valider par un spécialiste avant publication."];
  if (mode === "document") {
    alertes.push("Construite sur le document importé : les renvois [PAGE n] indiquent la page d'origine, à contrôler.");
  } else if (f.sansSources) {
    alertes.push("Rédigée sans source documentaire vérifiée pour ce domaine : chaque affirmation est à contrôler.");
  }
  for (const anomalie of f.anomalies.slice(0, 20)) alertes.push(`Partie manquante — ${anomalie}`);
  return alertes;
}

/** Bilan chiffré, pour l'écran de suivi et le résumé de version. */
export function bilanFormation(f: FormationExport): {
  modules: number;
  lecons: number;
  quiz: number;
  exercices: number;
  etudesDeCas: number;
} {
  const lecons = f.modules.flatMap((m) => m.lecons);
  return {
    modules: f.modules.length,
    lecons: lecons.length,
    quiz: lecons.filter((l) => l.qcm.length > 0).length,
    exercices: lecons.reduce((n, l) => n + l.exercices.length, 0),
    etudesDeCas: lecons.filter((l) => l.etudeDeCas !== null).length,
  };
}
