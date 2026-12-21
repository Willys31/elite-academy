import "server-only";

/**
 * Appels au moteur Elite AI (dossier `elite-ai/`, hébergé à part).
 *
 * STRICTEMENT côté serveur : l'adresse du moteur et son jeton d'accès
 * ne quittent jamais le serveur (`server-only` fait échouer la
 * compilation si ce module est importé depuis du code client). Le
 * navigateur ne parle qu'aux actions serveur d'Elite Academy, qui
 * vérifient identité, rôle et organisation avant d'appeler le moteur.
 *
 * Une génération dure de longues minutes : le moteur la mène en tâche
 * de fond et répond tout de suite. Aucun appel d'ici n'attend donc la
 * fin d'une génération ; chacun est borné dans le temps.
 */

const DELAI_COURT_MS = 20_000;
/** Envoi d'un PDF ou lecture d'une formation complète : plus long. */
const DELAI_LONG_MS = 60_000;

/** Erreur du moteur : `message` va au journal et à la trace, jamais tel quel à l'écran. */
export class ErreurEliteAi extends Error {
  constructor(
    message: string,
    readonly statut: number | null = null
  ) {
    super(message);
    this.name = "ErreurEliteAi";
  }
}

function lire(nom: string): string {
  return (process.env[nom] ?? "").trim();
}

/** Le moteur est-il branché sur cette installation ? */
export function eliteAiConfigure(): boolean {
  return /^https?:\/\//.test(lire("ELITE_AI_URL"));
}

function adresse(chemin: string): string {
  const base = lire("ELITE_AI_URL").replace(/\/+$/, "");
  if (!/^https?:\/\//.test(base)) throw new ErreurEliteAi("ELITE_AI_URL n'est pas renseignée.");
  return `${base}${chemin}`;
}

function entetes(): Record<string, string> {
  const jeton = lire("ELITE_AI_API_TOKEN");
  return jeton ? { Authorization: `Bearer ${jeton}` } : {};
}

async function appeler(chemin: string, init: RequestInit, delaiMs: number): Promise<unknown> {
  let reponse: Response;
  try {
    reponse = await fetch(adresse(chemin), {
      ...init,
      headers: { ...entetes(), ...(init.headers as Record<string, string> | undefined) },
      cache: "no-store",
      signal: AbortSignal.timeout(delaiMs),
    });
  } catch (e) {
    if (e instanceof ErreurEliteAi) throw e;
    throw new ErreurEliteAi(`moteur injoignable : ${e instanceof Error ? e.message : String(e)}`);
  }
  let corps: unknown = null;
  try {
    corps = await reponse.json();
  } catch {
    corps = null;
  }
  if (!reponse.ok) {
    const detail =
      corps && typeof corps === "object" && "detail" in corps
        ? JSON.stringify((corps as { detail: unknown }).detail).slice(0, 400)
        : "";
    throw new ErreurEliteAi(`moteur : réponse ${reponse.status} ${detail}`.trim(), reponse.status);
  }
  return corps;
}

const segment = (valeur: string) => encodeURIComponent(valeur);

export interface DemandeFormulaire {
  formationId: string;
  domaine: string;
  besoin: string;
  niveau: string;
  organisation: string;
  publicCible: string;
  secteur: string;
  duree: string;
  notionsObligatoires: string;
  contexte: string;
}

/** Mode formulaire : besoin décrit → formation complète (tâche de fond). */
export async function lancerGeneration(d: DemandeFormulaire): Promise<void> {
  await appeler(
    "/generate-formation",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        domaine: d.domaine,
        besoin_formation: d.besoin,
        niveau: d.niveau,
        langue: "fr",
        organisation: d.organisation,
        public_cible: d.publicCible,
        secteur: d.secteur,
        duree_souhaitee: d.duree,
        notions_obligatoires: d.notionsObligatoires,
        contexte_particulier: d.contexte,
        formation_id: d.formationId,
        /* Le moteur s'appuie sur ses sources vérifiées quand le domaine en
           a ; sinon il rédige seul et le signale en tête de chaque leçon. */
        modele_seul: true,
      }),
    },
    DELAI_COURT_MS
  );
}

export interface DemandePdf {
  formationId: string;
  domaine: string;
  niveau: string;
  organisation: string;
  publicCible: string;
  secteur: string;
  duree: string;
  contexte: string;
}

/** Mode document : PDF → formation fidèle au document, citée page par page (tâche de fond). */
export async function lancerImportPdf(fichier: File, d: DemandePdf): Promise<void> {
  const formulaire = new FormData();
  formulaire.set("file", fichier, fichier.name || "document.pdf");
  formulaire.set("domaine", d.domaine);
  formulaire.set("niveau", d.niveau);
  formulaire.set("langue", "fr");
  formulaire.set("organisation", d.organisation);
  formulaire.set("public_cible", d.publicCible);
  formulaire.set("secteur", d.secteur);
  formulaire.set("duree_souhaitee", d.duree);
  formulaire.set("contexte_particulier", d.contexte);
  formulaire.set("formation_id", d.formationId);
  await appeler("/import-pdf", { method: "POST", body: formulaire }, DELAI_LONG_MS);
}

/** État d'une demande ; `null` si le moteur ne la connaît pas (encore). */
export async function lireStatutBrut(domaine: string, formationId: string): Promise<unknown | null> {
  try {
    return await appeler(`/formation/${segment(domaine)}/${segment(formationId)}`, { method: "GET" }, DELAI_COURT_MS);
  } catch (e) {
    if (e instanceof ErreurEliteAi && e.statut === 404) return null;
    throw e;
  }
}

/** Relance une demande interrompue là où elle s'était arrêtée. */
export async function reprendreGeneration(domaine: string, formationId: string): Promise<void> {
  await appeler(`/formation/${segment(domaine)}/${segment(formationId)}/reprendre`, { method: "POST" }, DELAI_COURT_MS);
}

/** Formation terminée, découpée leçon par leçon (contient les corrigés : serveur uniquement). */
export async function lireExportBrut(domaine: string, formationId: string): Promise<unknown> {
  return appeler(`/formation/${segment(domaine)}/${segment(formationId)}/export`, { method: "GET" }, DELAI_LONG_MS);
}
