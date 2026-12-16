import { Card } from "@/components/ui";
import { TexteLecon } from "@/components/texte/TexteLecon";
import {
  TYPE_ACTIVITE_REDIGEE_LABELS,
  lireContenuActiviteRedigee,
  type CorrigeActiviteRedigee,
  type TypeActiviteRedigee,
} from "@/lib/courses/activites-redigees";

/**
 * En-tête d'une activité rédigée pour l'apprenant (lot 26) : consigne,
 * difficulté, compétences, média à venir. Composant serveur, sans état.
 *
 * Le corrigé (résultat attendu, critères) n'est PAS affiché avant la
 * réponse (décision du 29/11/2026, qui remplace l'hypothèse H4) : il
 * n'est d'ailleurs plus dans `content` (migration 0025). Il arrive ici
 * par `corrige`, fourni par la page seulement une fois la copie
 * corrigée, et s'affiche alors sous la consigne.
 */
export function ActiviteRedigee({
  type,
  instructions,
  content,
  difficulty,
  competences,
  corrige,
}: {
  type: TypeActiviteRedigee;
  instructions: string | null;
  content: unknown;
  difficulty: number;
  competences: string[];
  corrige: CorrigeActiviteRedigee | null;
}) {
  const c = lireContenuActiviteRedigee(content);
  return (
    <>
      {/* Une ligne de repères, comme pour un QCM : les étiquettes débordaient sur téléphone. */}
      <p className="-mt-4 mb-6 text-sm text-slate-500">
        {[TYPE_ACTIVITE_REDIGEE_LABELS[type], `difficulté ${difficulty}/5`, competences.length > 0 ? competences.join(", ") : null]
          .filter(Boolean)
          .join(" · ")}
      </p>

      <Card className="mb-6">
        <div className="space-y-4 text-sm text-slate-800">
          {instructions ? <TexteLecon texte={instructions} compact /> : null}
          {c.media_brief ? (
            <p className="text-xs text-slate-500">
              Un support ({c.media_brief.kind}) accompagnera cette activité : {c.media_brief.purpose || c.media_brief.description}.
            </p>
          ) : null}
          <p className="text-xs text-slate-500">
            Votre réponse est corrigée automatiquement dès l&apos;envoi : vous recevez un résultat et un commentaire
            détaillé, critère par critère. Le corrigé s&apos;affiche ensuite.
          </p>
        </div>
      </Card>

      {corrige ? (
        <Card className="mb-6 border-brand-200">
          <h2 className="font-semibold">Corrigé</h2>
          <div className="mt-2 space-y-3 text-sm text-slate-800">
            {corrige.expected_outcome ? (
              <p>
                <span className="font-medium text-ink-900">Résultat attendu : </span>
                <span className="whitespace-pre-line">{corrige.expected_outcome}</span>
              </p>
            ) : null}
            {corrige.evaluation ? (
              <div className="rounded-lg border border-sand-200 bg-sand-50 px-3 py-2">
                <p className="text-xs font-medium uppercase tracking-wide text-slate-500">Critères d&apos;évaluation</p>
                <p className="mt-1 whitespace-pre-line">{corrige.evaluation}</p>
              </div>
            ) : null}
          </div>
        </Card>
      ) : null}
    </>
  );
}
