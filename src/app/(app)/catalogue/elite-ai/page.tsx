import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/profile";
import { createClient } from "@/lib/supabase/server";
import { eliteAiConfigure } from "@/lib/elite-ai/client";
import { libelleDomaine, VERSION_ELITE_AI } from "@/lib/elite-ai/conversion";
import { lireDemandeEliteAi, titreDemande } from "@/lib/elite-ai/demande";
import { organisationsPourCreation } from "@/lib/elite-ai/organisations";
import { Alert, Badge, Card, PageTitle, Retour, SURVOL_CARTE } from "@/components/ui";

export const metadata: Metadata = { title: "Elite AI" };

const FORMAT_DATE = new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium", timeStyle: "short" });

/**
 * Elite AI : point d'entrée des deux façons de faire écrire une
 * formation complète par le moteur maison, et liste des demandes
 * récentes (une génération dure de longues minutes : on doit pouvoir
 * quitter la page et la retrouver).
 */
export default async function EliteAiPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/connexion");

  const supabase = await createClient();
  const organisations = await organisationsPourCreation(supabase, user);
  if (organisations.length === 0) redirect("/sans-acces");

  const { data: traces } = await supabase
    .from("ai_generations")
    .select("id, brief, context, status, result_course_id, created_at")
    .eq("prompt_version", VERSION_ELITE_AI)
    .eq("requested_by", user.id)
    .order("created_at", { ascending: false })
    .limit(12);

  const demandes = (traces ?? []).flatMap((t) => {
    const demande = lireDemandeEliteAi(t.context);
    return demande ? [{ trace: t, demande }] : [];
  });

  return (
    <div className="max-w-3xl">
      <Retour href="/catalogue" ton="sobre" />
      <PageTitle>Elite AI</PageTitle>
      <p className="-mt-4 mb-6 text-sm text-slate-500">
        Elite AI écrit une formation <strong>complète</strong> : pour chaque leçon, le cours, deux
        exercices corrigés, un QCM et une étude de cas corrigée. Le résultat arrive dans le
        catalogue en <strong>brouillon</strong> ; vous le relisez avant de le soumettre à validation.
      </p>

      {!eliteAiConfigure() ? (
        <div className="mb-6">
          <Alert kind="error">
            Elite AI n&apos;est pas branché sur cette installation. Contactez l&apos;administrateur de
            la plateforme.
          </Alert>
        </div>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-2">
        <Link href="/catalogue/elite-ai/generer">
          <Card className={`h-full ${SURVOL_CARTE}`}>
            <h2 className="font-display text-lg font-semibold tracking-tight text-ink-900">
              Générer depuis un besoin
            </h2>
            <p className="mt-1 text-sm text-slate-600">
              Vous décrivez le sujet, le public et le niveau : Elite AI conçoit le plan puis rédige
              chaque leçon.
            </p>
          </Card>
        </Link>
        <Link href="/catalogue/elite-ai/importer">
          <Card className={`h-full ${SURVOL_CARTE}`}>
            <h2 className="font-display text-lg font-semibold tracking-tight text-ink-900">
              Importer un PDF
            </h2>
            <p className="mt-1 text-sm text-slate-600">
              Vous déposez votre support de cours : Elite AI bâtit la formation dessus et cite les
              pages du document.
            </p>
          </Card>
        </Link>
      </div>

      <h2 className="mb-3 mt-10 text-base font-semibold text-ink-900">Mes demandes récentes</h2>
      {demandes.length === 0 ? (
        <p className="text-sm text-slate-500">
          Aucune demande pour le moment. Une génération prend de 10 à 40 minutes ; vous pouvez
          quitter la page et revenir ici pour la retrouver.
        </p>
      ) : (
        <ul className="divide-y divide-sand-200 rounded-xl border border-sand-200 bg-white">
          {demandes.map(({ trace, demande }) => {
            const enregistree = Boolean(trace.result_course_id);
            const echec = trace.status === "failed" && !enregistree;
            return (
              <li key={trace.id}>
                <Link
                  href={
                    enregistree
                      ? `/catalogue/${trace.result_course_id}/modifier`
                      : `/catalogue/elite-ai/suivi/${trace.id}`
                  }
                  className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-3 transition-colors hover:bg-sand-50"
                >
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-medium text-ink-900">
                      {titreDemande(trace.brief, demande.mode)}
                    </span>
                    <span className="block text-xs text-slate-500">
                      {demande.mode === "document" ? "Import PDF" : "Génération"} ·{" "}
                      {libelleDomaine(demande.domaine)} · {FORMAT_DATE.format(new Date(trace.created_at as string))}
                    </span>
                  </span>
                  <Badge ton={enregistree ? "succes" : echec ? "alerte" : "or"}>
                    {enregistree ? "Dans le catalogue" : echec ? "Non aboutie" : "À suivre"}
                  </Badge>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
