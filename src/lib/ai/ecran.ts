/**
 * Messages de l'IA destinés à l'écran – logique pure.
 *
 * La couche IA (client, openai-compatible, appel-json, fournisseurs)
 * produit des erreurs précises : nom du fournisseur, modèle, variable
 * d'environnement à corriger, plafond de jetons. Ces détails servent à
 * l'administrateur, dans le journal du serveur et dans la trace
 * `ai_generations.error_message` ; ils n'ont rien à faire sous les yeux
 * d'un formateur ou d'un apprenant. Décision du 29 novembre 2026 : aucun
 * nom de moteur, de modèle ni de variable de configuration à l'écran.
 *
 * Les actions serveur passent donc par ici avant de renvoyer un message
 * à l'interface : `detailErreurIa` pour la trace et le journal,
 * `messageIaPourEcran` pour l'utilisateur.
 */

import { ErreurReponseTronquee } from "@/lib/ai/appel-json";

export const MESSAGE_IA_NON_CONFIGUREE =
  "L'IA n'est pas configurée sur cette installation. Contactez l'administrateur de la plateforme.";

export const MESSAGE_IA_INDISPONIBLE =
  "Le service d'IA n'a pas pu répondre. Réessayez dans quelques instants ; si le problème persiste, contactez l'administrateur de la plateforme.";

export const MESSAGE_IA_TRONQUEE =
  "La réponse de l'IA a été coupée : le contenu généré est incomplet et n'a pas été enregistré. Demandez un contenu plus court, ou contactez l'administrateur de la plateforme.";

/** Détail technique d'une erreur, pour le journal du serveur et la trace. */
export function detailErreurIa(erreur: unknown): string {
  if (erreur instanceof Error) return erreur.message;
  return erreur === undefined || erreur === null ? "échec" : String(erreur);
}

/**
 * Message à montrer à l'utilisateur : jamais de fournisseur, de modèle
 * ni de variable. Seule la réponse tronquée garde un message propre,
 * parce que l'utilisateur peut agir dessus (demander plus court).
 */
export function messageIaPourEcran(erreur: unknown): string {
  if (erreur instanceof ErreurReponseTronquee) return MESSAGE_IA_TRONQUEE;
  return MESSAGE_IA_INDISPONIBLE;
}
