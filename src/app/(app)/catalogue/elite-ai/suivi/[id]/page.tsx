import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/profile";
import { createClient } from "@/lib/supabase/server";
import { eliteAiConfigure, lireStatutBrut } from "@/lib/elite-ai/client";
import {
  avancementEliteAi,
  libelleDomaine,
  lireStatutEliteAi,
  phaseEliteAi,
  type StatutEliteAi,
} from "@/lib/elite-ai/conversion";
import { lireDemandeEliteAi, titreDemande } from "@/lib/elite-ai/demande";
import { enregistrerEliteAi, reprendreEliteAi } from "@/app/(app)/catalogue/elite-ai/actions";
import { ActualisationSuivi } from "@/components/elite-ai/ActualisationSuivi";
import { AuthForm } from "@/components/ui/AuthForm";
import { Alert, Badge, Card, PageTitle, PrimaryLink, Retour, SecondaryLink } from "@/components/ui";

export const metadata: Metadata = { title: "Elite AI – Suivi" };

/**
 * Durée maximale de l'action « Enregistrer dans le catalogue » : elle
 * écrit la formation leçon par leçon (une quinzaine de leçons, quatre
 * activités chacune). Le plan Vercel plafonne la valeur accordée.
 */
export const maxDuration = 300;

/** L'état vient du moteur à chaque affichage : jamais de page en cache. */
export const dynamic = "force-dynamic";

/**
 * Suivi d'une demande Elite AI. La page interroge le moteur à chaque
 * affichage et se relit seule tant que la génération tourne :
 *   en cours     → avancement leçon par leçon ;
 *   interrompue  → bouton « Reprendre » (rien n'est perdu) ;
 *   terminée     → bouton « Enregistrer dans le catalogue (brouillon) ».
 */
export default async function SuiviEliteAiPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user) redirect("/connexion");
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();

  const supabase = await createClient();
  const { data: trace } = await supabase
    .from("ai_generations")
    .select("id, brief, context, status, result_course_id, created_at")
    .eq("id", id)
    .maybeSingle();
  const demande = lireDemandeEliteAi(trace?.context);
  if (!trace || !demande) notFound();

  const titreSaisi = titreDemande(trace.brief, demande.mode);
  const sousTitre = `${demande.mode === "document" ? "Import PDF" : "Génération"} · ${libelleDomaine(demande.domaine)}`;

  // Déjà dans le catalogue : plus rien à suivre.
  if (trace.result_course_id) {
    return (
      <Cadre titre={titreSaisi} sousTitre={sousTitre}>
        <Alert kind="success">Cette formation est enregistrée dans le catalogue, en brouillon.</Alert>
        <div className="mt-4">
          <PrimaryLink href={`/catalogue/${trace.result_course_id}/modifier`}>Ouvrir la formation</PrimaryLink>
        </div>
      </Cadre>
    );
  }

  if (!eliteAiConfigure()) {
    return (
      <Cadre titre={titreSaisi} sousTitre={sousTitre}>
        <Alert kind="error">
          Elite AI n&apos;est pas branché sur cette installation. Contactez l&apos;administrateur de la
          plateforme.
        </Alert>
      </Cadre>
    );
  }

  let statut: StatutEliteAi | null = null;
  let injoignable = false;
  try {
    const brut = await lireStatutBrut(demande.domaine, demande.formationId);
    statut = brut === null ? null : lireStatutEliteAi(brut);
  } catch (e) {
    injoignable = true;
    console.error("[elite-ai] suivi :", e instanceof Error ? e.message : e);
  }

  if (injoignable) {
    return (
      <Cadre titre={titreSaisi} sousTitre={sousTitre}>
        <ActualisationSuivi secondes={30} />
        <Alert kind="info">
          Elite AI ne répond pas pour le moment. Votre demande n&apos;est pas perdue : cette page se
          relit toute seule et affichera l&apos;avancement dès que le service reviendra.
        </Alert>
      </Cadre>
    );
  }

  // Le moteur ne connaît pas (ou plus) la demande : le lancement n'a pas abouti.
  if (!statut) {
    return (
      <Cadre titre={titreSaisi} sousTitre={sousTitre}>
        <Alert kind="error">
          Cette demande n&apos;a pas démarré. Relancez-la depuis le formulaire.
        </Alert>
        <div className="mt-4">
          <SecondaryLink href={demande.mode === "document" ? "/catalogue/elite-ai/importer" : "/catalogue/elite-ai/generer"}>
            Refaire une demande
          </SecondaryLink>
        </div>
      </Cadre>
    );
  }

  const phase = phaseEliteAi(statut);
  const avancement = avancementEliteAi(statut);
  const titre = statut.titre || titreSaisi;

  return (
    <Cadre titre={titre} sousTitre={sousTitre}>
      {phase === "en_cours" ? <ActualisationSuivi secondes={15} /> : null}

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Badge ton={phase === "terminee" ? "succes" : phase === "en_cours" ? "or" : "alerte"}>
          {phase === "terminee" ? "Terminée" : phase === "en_cours" ? "En cours" : "Interrompue"}
        </Badge>
        {statut.leconsTotal ? (
          <span className="text-sm text-slate-600">
            {Math.min(statut.leconsFaites ?? 0, statut.leconsTotal)} leçon
            {(statut.leconsFaites ?? 0) > 1 ? "s" : ""} sur {statut.leconsTotal}
          </span>
        ) : (
          <span className="text-sm text-slate-600">Conception du plan de formation…</span>
        )}
      </div>

      <div
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={avancement}
        aria-label="Avancement de la génération"
        className="h-2 w-full overflow-hidden rounded-full bg-sand-200"
      >
        <div
          className={`h-full rounded-full transition-[width] duration-500 ${phase === "interrompue" ? "bg-slate-400" : "bg-brand-600"}`}
          style={{ width: `${avancement}%` }}
        />
      </div>

      {phase === "en_cours" ? (
        <p className="mt-4 text-sm text-slate-600">
          {statut.derniereLecon ? (
            <>
              Dernière leçon écrite : <strong>{statut.derniereLecon}</strong>.{" "}
            </>
          ) : null}
          Cette page se met à jour toute seule. Vous pouvez la quitter : la génération continue, et
          vous la retrouverez dans « Mes demandes récentes ».
        </p>
      ) : null}

      {phase === "interrompue" ? (
        <div className="mt-4 space-y-4">
          <Alert kind="info">
            La génération s&apos;est arrêtée avant la fin (service saturé ou redémarré). Les leçons
            déjà écrites sont conservées : la reprise continue là où elle s&apos;était arrêtée.
          </Alert>
          <AuthForm action={reprendreEliteAi} submitLabel="Reprendre la génération" pendingLabel="Relance…">
            <input type="hidden" name="generation_id" value={trace.id as string} />
          </AuthForm>
        </div>
      ) : null}

      {phase === "terminee" ? (
        <div className="mt-4 space-y-4">
          {statut.anomalies.length > 0 ? (
            <Alert kind="info">
              <strong>À vérifier à la relecture</strong> : malgré plusieurs essais, une partie manque
              dans {statut.anomalies.length} leçon{statut.anomalies.length > 1 ? "s" : ""}.
              <ul className="mt-2 list-disc pl-5">
                {statut.anomalies.slice(0, 8).map((a) => (
                  <li key={a}>{a}</li>
                ))}
              </ul>
            </Alert>
          ) : (
            <Alert kind="success">
              La formation est complète : chaque leçon a son cours, ses exercices corrigés, son QCM et
              son étude de cas.
            </Alert>
          )}
          <AuthForm
            action={enregistrerEliteAi}
            submitLabel="Enregistrer dans le catalogue (brouillon)"
            pendingLabel="Enregistrement des leçons — environ une minute…"
          >
            <input type="hidden" name="generation_id" value={trace.id as string} />
          </AuthForm>
          <p className="text-xs text-slate-400">
            La formation est créée en brouillon dans votre organisation. Les corrigés sont rangés à
            part : l&apos;apprenant ne les voit qu&apos;après la correction de sa copie.
          </p>
        </div>
      ) : null}
    </Cadre>
  );
}

function Cadre({ titre, sousTitre, children }: { titre: string; sousTitre: string; children: React.ReactNode }) {
  return (
    <div className="max-w-2xl">
      <Retour href="/catalogue/elite-ai" ton="sobre" />
      <PageTitle>{titre}</PageTitle>
      <p className="-mt-4 mb-6 text-sm text-slate-500">{sousTitre}</p>
      <Card>{children}</Card>
    </div>
  );
}
