/**
 * Essai de bout en bout du branchement Elite AI, sans base de données :
 * interroge un moteur réel et passe sa réponse dans le code de
 * conversion du site. À lancer quand le moteur vient d'être hébergé,
 * pour vérifier l'adresse, le jeton et le contrat entre les deux.
 *
 *   ELITE_AI_URL=https://… ELITE_AI_API_TOKEN=… \
 *     npx vite-node -c vitest.config.ts tools/elite-ai-essai.ts -- <domaine> <formation_id>
 *
 * Sans argument : contrôle seulement que le moteur répond et que le
 * jeton est accepté.
 */

import {
  activitesDeLecon,
  bilanFormation,
  lireExportEliteAi,
  lireStatutEliteAi,
  phaseEliteAi,
} from "@/lib/elite-ai/conversion";
import { activiteDepuisPlan, LONGUEUR_MAX_CHAMP, LONGUEUR_MAX_CONSIGNE } from "@/lib/courses/activites-redigees";

const base = (process.env.ELITE_AI_URL ?? "").trim().replace(/\/+$/, "");
const jeton = (process.env.ELITE_AI_API_TOKEN ?? "").trim();
const [domaine, formationId] = process.argv.slice(2).filter((a) => a !== "--");

async function appeler(chemin: string, avecJeton = true): Promise<{ statut: number; corps: unknown }> {
  const reponse = await fetch(`${base}${chemin}`, {
    headers: avecJeton && jeton ? { Authorization: `Bearer ${jeton}` } : {},
    signal: AbortSignal.timeout(60_000),
  });
  let corps: unknown = null;
  try {
    corps = await reponse.json();
  } catch {
    corps = null;
  }
  return { statut: reponse.status, corps };
}

function echec(message: string): never {
  console.error(`ÉCHEC : ${message}`);
  process.exit(1);
}

async function principal() {
  if (!/^https?:\/\//.test(base)) echec("renseignez ELITE_AI_URL (ex. http://127.0.0.1:8000).");

  const sante = await appeler("/health", false);
  if (sante.statut !== 200) echec(`/health répond ${sante.statut}`);
  console.log("moteur joignable :", JSON.stringify(sante.corps));

  const domaines = await appeler("/domains");
  if (domaines.statut === 401) echec("jeton refusé : ELITE_AI_API_TOKEN ne correspond pas à celui du moteur.");
  if (domaines.statut !== 200) echec(`/domains répond ${domaines.statut}`);
  if (jeton) {
    const sansJeton = await appeler("/domains", false);
    console.log(
      sansJeton.statut === 401
        ? "jeton exigé par le moteur : oui"
        : "ATTENTION : le moteur répond sans jeton (ELITE_AI_API_TOKEN n'est pas défini côté moteur)."
    );
  }
  if (!domaine || !formationId) {
    console.log("OK : moteur joignable et jeton accepté. Ajoutez <domaine> <formation_id> pour contrôler une formation.");
    return;
  }

  const etat = await appeler(`/formation/${encodeURIComponent(domaine)}/${encodeURIComponent(formationId)}`);
  if (etat.statut !== 200) echec(`état de la formation : réponse ${etat.statut}`);
  const statut = lireStatutEliteAi(etat.corps);
  console.log(`état : ${phaseEliteAi(statut)} — ${statut.leconsFaites ?? 0}/${statut.leconsTotal ?? "?"} leçons — « ${statut.titre} »`);
  if (!statut.termine) {
    console.log("Formation non terminée : l'export n'est pas encore contrôlable.");
    return;
  }

  const exportBrut = await appeler(`/formation/${encodeURIComponent(domaine)}/${encodeURIComponent(formationId)}/export`);
  if (exportBrut.statut !== 200) echec(`export : réponse ${exportBrut.statut}`);
  const lecture = lireExportEliteAi(exportBrut.corps);
  if (!lecture.ok) echec(lecture.erreur);
  const formation = lecture.formation;
  console.log("bilan :", JSON.stringify(bilanFormation(formation)));

  const ecarts: string[] = [];
  let activites = 0;
  let corrigesCoupes = 0;
  for (const module of formation.modules) {
    for (const lecon of module.lecons) {
      const liste = activitesDeLecon(lecon);
      activites += liste.length;
      const types = liste.map((a) => a.type).join(",");
      if (types !== "quiz,exercise,exercise,case_study") ecarts.push(`${lecon.titre} : activités « ${types} »`);
      for (const a of liste) {
        if (a.type === "quiz") {
          if (a.questions.length < 5) ecarts.push(`${lecon.titre} : ${a.questions.length} questions`);
          continue;
        }
        const cree = activiteDepuisPlan(a, { prompt_version: "essai" });
        if (!cree) {
          ecarts.push(`${lecon.titre} : activité « ${a.title} » refusée`);
          continue;
        }
        if (/^#{1,6}\s.*corrig/im.test(cree.activite.instructions)) {
          ecarts.push(`${lecon.titre} : un corrigé figure dans la consigne de « ${a.title} »`);
        }
        if (cree.activite.instructions.length > LONGUEUR_MAX_CONSIGNE) ecarts.push(`${lecon.titre} : consigne trop longue`);
        const attendu = cree.question.expected_answer;
        if (!attendu.expected_outcome) ecarts.push(`${lecon.titre} : « ${a.title} » sans corrigé`);
        if (attendu.expected_outcome.length > LONGUEUR_MAX_CHAMP || attendu.evaluation.length > LONGUEUR_MAX_CHAMP) {
          ecarts.push(`${lecon.titre} : corrigé hors limite`);
        }
        if (attendu.evaluation.endsWith("[…]")) corrigesCoupes += 1;
      }
    }
  }
  console.log(`activités prêtes à enregistrer : ${activites} ; corrigés raccourcis (plus de 4 000 caractères) : ${corrigesCoupes}`);
  if (ecarts.length > 0) {
    console.error(`${ecarts.length} écart(s) :`);
    for (const e of ecarts.slice(0, 30)) console.error(" -", e);
    process.exit(1);
  }
  console.log("OK : la formation peut être enregistrée dans le catalogue.");
}

principal().catch((e) => echec(e instanceof Error ? e.message : String(e)));
