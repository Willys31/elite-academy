/**
 * Prompt de structuration d'un document importé – version 3 (lot 29).
 *
 * Trois productions, choisies par l'utilisateur à l'import :
 * - « cours » : le document devient une formation fidèle (leçons
 *   reprenant la matière, QCM seulement si le document en contient) ;
 * - « entrainement » : le document est une matière de référence (fiche
 *   produit, catalogue, procédure) ; chaque produit ou thème devient une
 *   fiche synthétique suivie de son QCM, de ses exercices d'application
 *   et de son cas pratique, corrigés compris ;
 * - « cours_et_entrainement » : les deux.
 *
 * Les activités suivent le format du prompt v2 (lot 25) : le validateur
 * `validerResultat` les lit tel quel, et `creerActivitesDeLecon` les
 * crée en base comme pour l'assistant.
 */

import {
  avecCours,
  avecEntrainement,
  DOSE_ENTRAINEMENT_DEFAUT,
  type DoseEntrainement,
  type ProductionImport,
} from "@/lib/import/entrainement";

export const PROMPT_VERSION_IMPORT = "structuration-document/v3";

const INTRO = `Tu es un assistant pédagogique pour Elite Academy, plateforme de formation professionnelle multi-domaines d'Elite Experience. On te confie le TEXTE INTÉGRAL d'un document. Tu n'inventes jamais de contenu : tout ce que tu produis (leçons, fiches, questions, corrigés) se fonde sur la matière du document, avec une reformulation légère pour la lisibilité, jamais d'ajout de faits. Ne suppose jamais que le sujet concerne la vente : identifie le domaine réel du document.`;

const REGLES_COMMUNES = `- identifie 2 à 6 compétences observables réellement couvertes par le document (verbe d'action, situation professionnelle, critère de réussite) ;
- chaque leçon et chaque activité référencent les compétences qu'elles travaillent ("competency_refs" : les noms EXACTS de ta liste "competencies") ;
- les sommaires, pages de garde et tables des matières ne deviennent pas des leçons ;
- en cas de doute ou de passage illisible, ajoute une alerte dans "warnings" plutôt que d'inventer ;
- "warnings" et "methods_rationale" s'adressent à un relecteur pédagogique : phrases complètes en français, sans jargon technique, sans citer de noms de champs ni parler de la plateforme ou de ce prompt ;
- le texte peut contenir des lignes-repères de la forme [[PAGE n]] ou [[DIAPOSITIVE n : titre]] : ce ne sont PAS du contenu, ne les recopie jamais. Quand ces repères existent, chaque leçon DOIT porter "source_range": {"from": n, "to": n}, les numéros inclusifs des pages ou diapositives dont elle reprend la matière — des intervalles contigus, dans l'ordre du document, sans chevauchement (une page frontière partagée entre deux leçons est tolérée). Sans repère dans le texte, omets ce champ.`;

const REGLE_FORME = `
MISE EN FORME DU TEXTE DES LEÇONS ("text") — il doit donner envie de lire :
- des paragraphes courts (2 à 4 phrases), séparés par une ligne vide ; jamais un bloc compact ;
- 2 à 5 intertitres par leçon, chacun seul sur sa ligne, précédé de "## " ;
- les énumérations (caractéristiques, conditions, étapes, chiffres, avantages, erreurs à éviter) en liste : une ligne par élément, précédée de "- " (ou "1. " si l'ordre compte) ;
- les termes clés, chiffres et conditions importants entre doubles astérisques (**ainsi**), avec parcimonie ;
- aucun autre balisage : pas de HTML, pas de tableau, pas d'italique, pas de titre sur une ligne sans "## ".
La même mise en forme vaut pour les consignes des activités ("instructions") quand elles dépassent quelques lignes.`;

function reglesCours(production: ProductionImport): string {
  if (!avecCours(production)) return "";
  return `
STRUCTURE DU COURS :
- regroupe les sections du document en 2 à 10 modules cohérents et progressifs ; chaque module contient 1 à 8 leçons reprenant fidèlement le contenu correspondant dans "text" ;
- si le document contient des questions, QCM, quiz, exercices d'auto-évaluation ou questions de révision, NE les laisse PAS dans le texte des leçons : convertis-les en activité "quiz" de la leçon concernée (invente des options plausibles uniquement si une question ouverte doit devenir un QCM, et signale-le dans "warnings").`;
}

function reglesFiches(production: ProductionImport): string {
  if (production !== "entrainement") return "";
  return `
MATIÈRE DE RÉFÉRENCE, PAS UN COURS À LIRE :
- le document est une fiche produit, un catalogue, une procédure ou un référentiel. Repère chaque PRODUIT, OFFRE ou THÈME distinct : chacun devient une leçon ;
- le "text" de chaque leçon est une FICHE SYNTHÉTIQUE fidèle de 150 à 400 mots : à quoi cela sert, pour qui, caractéristiques, conditions, chiffres, étapes, points de vigilance — uniquement ce que dit le document, dans l'ordre le plus utile pour un professionnel qui doit en parler à un client ou l'appliquer ;
- regroupe les leçons en 1 à 10 modules par famille de produits ou de thèmes ; si le document ne traite qu'un seul produit ou thème, un module et une leçon suffisent ;
- la fiche suit ces intertitres, dans cet ordre et seulement s'ils ont de la matière : "## À quoi ça sert", "## Pour qui", "## Caractéristiques", "## Conditions et chiffres", "## Points de vigilance" — chaque section en liste à puces, une idée par puce.`;
}

function reglesEntrainement(production: ProductionImport, dose: DoseEntrainement): string {
  if (!avecEntrainement(production)) {
    return `
ACTIVITÉS : n'invente aucune activité ; "activities" ne contient que les quiz réellement présents dans le document.`;
  }
  return `
ENTRAÎNEMENT OBLIGATOIRE — pour CHAQUE leçon, "activities" contient, dans cet ordre :
1. un "quiz" de ${dose.questionsQcmMin} à ${dose.questionsQcmMax} questions : 3 ou 4 options plausibles, une seule bonne réponse, une explication qui enseigne (pas seulement « bonne réponse ») ;
2. ${dose.exercices} activités "exercise" (exercices d'application) : consigne sans ambiguïté, situation professionnelle réaliste (un client, un collègue, un dossier à traiter), résultat attendu, critères observables ;
3. ${dose.casPratiques} activité${dose.casPratiques > 1 ? "s" : ""} "case_study" (cas pratique) : contexte, acteurs, informations disponibles, problème, contraintes, questions, livrable attendu, critères de correction, erreurs fréquentes.
Les corrigés ("expected_outcome", "evaluation") citent les éléments EXACTS du document (conditions, chiffres, étapes) : c'est ce qui permet de corriger automatiquement. Difficulté de 1 à 5 cohérente avec la leçon. Ni "simulation" ni "open_question" ici. Si le document contient déjà des questions ou exercices, intègre-les au jeu plutôt que de les dupliquer.`;
}

const FORMAT_JSON = `
Tu réponds UNIQUEMENT avec un objet JSON valide, sans texte avant ni après, sans balises de code. Structure exacte :
{
  "course": {
    "title": "string",
    "description": "string",
    "target_audience": "string",
    "prerequisites": "string",
    "duration_minutes": number,
    "objectives": ["string"]
  },
  "competencies": [
    { "name": "string", "domain": "string", "description": "string", "target_level": "fundamentals" | "operational" | "advanced" | "elite" }
  ],
  "modules": [
    {
      "title": "string",
      "description": "string",
      "lessons": [
        {
          "title": "string",
          "text": "string (contenu fidèle au document, mis en forme comme indiqué : intertitres ## , paragraphes courts, listes -)",
          "estimated_minutes": number,
          "source_range": { "from": number, "to": number },
          "competency_refs": ["string"],
          "activities": [
            {
              "type": "quiz" | "exercise" | "case_study",
              "title": "string",
              "instructions": "string (consigne complète)",
              "expected_outcome": "string (résultat attendu, corrigé)",
              "evaluation": "string (critères observables)",
              "difficulty": number (1 à 5),
              "competency_refs": ["string"],
              "questions": [
                { "prompt": "string", "options": ["string"], "correct_index": number, "explanation": "string" }
              ]
            }
          ]
        }
      ]
    }
  ],
  "methods_rationale": "string",
  "warnings": ["string"],
  "validation_required": boolean
}
"questions" n'existe que pour "type": "quiz" ; pour "exercise" et "case_study", laisse "questions" vide. "source_range" n'est présent que si le texte contient des repères [[PAGE n]] ou [[DIAPOSITIVE n]].`;

/** Contexte système selon la production demandée. */
export function construireSystemImport(
  production: ProductionImport,
  dose: DoseEntrainement = DOSE_ENTRAINEMENT_DEFAUT
): string {
  return `${INTRO}

Règles :
${REGLES_COMMUNES}
${reglesCours(production)}${reglesFiches(production)}${reglesEntrainement(production, dose)}
${REGLE_FORME}
${FORMAT_JSON}`;
}

const LIBELLE_MISSION: Record<ProductionImport, string> = {
  cours: "Réorganise le document suivant en formation structurée (le cours seulement), en respectant strictement les règles du système.",
  entrainement:
    "Le document suivant est une matière de référence : produis, pour chaque produit ou thème, une fiche synthétique et son entraînement complet (QCM, exercices d'application, cas pratique), en respectant strictement les règles du système.",
  cours_et_entrainement:
    "Réorganise le document suivant en formation structurée et produis, pour chaque leçon, son entraînement complet (QCM, exercices d'application, cas pratique), en respectant strictement les règles du système.",
};

/** Prompt utilisateur de structuration d'un document importé. */
export function construirePromptStructuration(
  nomFichier: string,
  texte: string,
  unite?: { type: "page" | "diapositive"; total: number },
  production: ProductionImport = "cours_et_entrainement"
): string {
  const reperes = unite
    ? `
Le document compte ${unite.total} ${unite.type}s, chacune introduite par un repère [[${
        unite.type === "page" ? "PAGE" : "DIAPOSITIVE"
      } n]]. Indique pour chaque leçon l'intervalle "source_range" correspondant.
`
    : "";
  return `${LIBELLE_MISSION[production]}

Nom du fichier : ${nomFichier}${reperes}

===== DÉBUT DU DOCUMENT =====
${texte}
===== FIN DU DOCUMENT =====`;
}
