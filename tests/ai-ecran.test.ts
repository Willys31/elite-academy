import { describe, expect, it } from "vitest";
import { ErreurReponseTronquee } from "@/lib/ai/appel-json";
import {
  MESSAGE_IA_INDISPONIBLE,
  MESSAGE_IA_NON_CONFIGUREE,
  MESSAGE_IA_TRONQUEE,
  detailErreurIa,
  messageIaPourEcran,
} from "@/lib/ai/ecran";

/* ------------------------------------------------------------------
   29/11/2026 – aucun nom de moteur, de modèle ni de variable de
   configuration ne doit atteindre l'écran. Le détail reste disponible
   pour le journal et la trace.
   ------------------------------------------------------------------ */

const INTERDIT = /deepseek|gemini|anthropic|ollama|openai|LLM_[A-Z_]+|jetons|max_tokens/i;

describe("messageIaPourEcran", () => {
  it("remplace une erreur technique par un message générique", () => {
    const e = new Error("La clé API DeepSeek est invalide ou expirée (LLM_API_KEY).");
    expect(messageIaPourEcran(e)).toBe(MESSAGE_IA_INDISPONIBLE);
    expect(messageIaPourEcran(e)).not.toMatch(INTERDIT);
  });

  it("garde un message utile, mais sans moteur, pour une réponse tronquée", () => {
    const e = new ErreurReponseTronquee(
      "La réponse de DeepSeek a été coupée au plafond de 65536 jetons. Augmentez LLM_MAX_TOKENS."
    );
    expect(messageIaPourEcran(e)).toBe(MESSAGE_IA_TRONQUEE);
    expect(MESSAGE_IA_TRONQUEE).not.toMatch(INTERDIT);
  });

  it("reste générique pour une valeur qui n'est pas une erreur", () => {
    expect(messageIaPourEcran("échec brut")).toBe(MESSAGE_IA_INDISPONIBLE);
    expect(messageIaPourEcran(undefined)).toBe(MESSAGE_IA_INDISPONIBLE);
  });

  it("aucun message d'écran ne nomme un moteur ni une variable", () => {
    for (const m of [MESSAGE_IA_INDISPONIBLE, MESSAGE_IA_NON_CONFIGUREE, MESSAGE_IA_TRONQUEE]) {
      expect(m).not.toMatch(INTERDIT);
    }
  });
});

describe("detailErreurIa", () => {
  it("conserve le message technique complet pour le journal", () => {
    const e = new Error("Le serveur Ollama refuse l'accès (403) : vérifiez LLM_API_KEY.");
    expect(detailErreurIa(e)).toBe(e.message);
  });

  it("transforme toute autre valeur en texte", () => {
    expect(detailErreurIa("x")).toBe("x");
    expect(detailErreurIa(null)).toBe("échec");
  });
});
