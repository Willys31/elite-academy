import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

/* ------------------------------------------------------------------
   29/11/2026 – garde-fou : aucun écran ne nomme le moteur d'IA, le
   modèle utilisé ni une variable de configuration. Le balayage porte
   sur le code des pages et composants (hors commentaires) : une
   régression qui réafficherait `model_name` ou un fournisseur dans un
   écran ferait échouer ce test.
   ------------------------------------------------------------------ */

const RACINES = [
  path.resolve(__dirname, "..", "src", "app"),
  path.resolve(__dirname, "..", "src", "components"),
];

const INTERDITS: Array<[RegExp, string]> = [
  [/deepseek|gemini|anthropic|ollama|openrouter|groq|vllm/i, "nom d'un fournisseur d'IA"],
  [/LLM_[A-Z_]+|ANTHROPIC_API_KEY/, "variable de configuration de l'IA"],
  [/\{[^}]*\bmodel_name\b[^}]*\}/, "affichage du nom du modèle"],
  [/descriptionIa\(/, "description de la configuration IA"],
];

function fichiersTsx(dossier: string): string[] {
  if (!fs.existsSync(dossier)) return [];
  const resultat: string[] = [];
  for (const entree of fs.readdirSync(dossier, { withFileTypes: true })) {
    const chemin = path.join(dossier, entree.name);
    if (entree.isDirectory()) resultat.push(...fichiersTsx(chemin));
    else if (entree.name.endsWith(".tsx")) resultat.push(chemin);
  }
  return resultat;
}

/** Retire les commentaires : ils documentent, ils ne s'affichent pas. */
function sansCommentaires(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
}

describe("écrans sans mention du moteur d'IA", () => {
  it("aucune page ni aucun composant ne nomme un fournisseur, un modèle ou une variable", () => {
    const fichiers = RACINES.flatMap(fichiersTsx);
    expect(fichiers.length).toBeGreaterThan(50);
    const infractions: string[] = [];
    for (const fichier of fichiers) {
      const code = sansCommentaires(fs.readFileSync(fichier, "utf8"));
      for (const [motif, raison] of INTERDITS) {
        const m = code.match(motif);
        if (m) infractions.push(`${path.relative(process.cwd(), fichier)} : ${raison} (« ${m[0]} »)`);
      }
    }
    expect(infractions).toEqual([]);
  });
});
