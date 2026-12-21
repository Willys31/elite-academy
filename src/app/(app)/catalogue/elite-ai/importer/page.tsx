import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { ChampFlottant, ListeFlottante, ZoneFlottante } from "@/components/public/ChampFlottant";
import { getCurrentUser } from "@/lib/auth/profile";
import { createClient } from "@/lib/supabase/server";
import { eliteAiConfigure } from "@/lib/elite-ai/client";
import { DOMAINES_ELITE_AI, NIVEAUX_ELITE_AI } from "@/lib/elite-ai/conversion";
import { TAILLE_MAX_PDF, TAILLE_MAX_PDF_LIBELLE } from "@/lib/elite-ai/demande";
import { organisationsPourCreation } from "@/lib/elite-ai/organisations";
import { importerPdfEliteAi } from "@/app/(app)/catalogue/elite-ai/actions";
import { ChampPdf } from "@/components/elite-ai/ChampPdf";
import { AuthForm } from "@/components/ui/AuthForm";
import { Alert, Card, PageTitle, Retour } from "@/components/ui";

export const metadata: Metadata = { title: "Elite AI – Importer un PDF" };

/** L'envoi du PDF au moteur peut prendre quelques dizaines de secondes sur une liaison lente. */
export const maxDuration = 120;

/**
 * Mode document : le concepteur dépose un PDF, Elite AI bâtit la
 * formation sur ce document et cite les pages. Comme pour le mode
 * formulaire, l'action ne fait que lancer le travail.
 */
export default async function ImporterPdfEliteAiPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/connexion");

  const supabase = await createClient();
  const organisations = await organisationsPourCreation(supabase, user);
  if (organisations.length === 0) redirect("/sans-acces");

  return (
    <div className="max-w-2xl">
      <Retour href="/catalogue/elite-ai" ton="sobre" />
      <PageTitle>Importer un PDF</PageTitle>
      <p className="-mt-4 mb-6 text-sm text-slate-500">
        Déposez votre support de cours : Elite AI en tire le plan, puis rédige chaque leçon en
        restant <strong>fidèle au document</strong> — chaque affirmation renvoie à sa page
        (« [PAGE 12] »). Il ajoute les exercices corrigés, le QCM et l&apos;étude de cas. Comptez{" "}
        <strong>10 à 40 minutes</strong> selon la longueur du document.
      </p>

      {!eliteAiConfigure() ? (
        <div className="mb-6">
          <Alert kind="error">
            Elite AI n&apos;est pas branché sur cette installation. Contactez l&apos;administrateur de
            la plateforme.
          </Alert>
        </div>
      ) : null}

      <Card>
        <AuthForm
          action={importerPdfEliteAi}
          submitLabel="Importer et lancer"
          pendingLabel="Envoi du document…"
        >
          <ChampPdf tailleMax={TAILLE_MAX_PDF} libelleTaille={TAILLE_MAX_PDF_LIBELLE} />
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <ListeFlottante label="Organisation" icone="organisation" id="organization_id" name="organization_id" required>
                {organisations.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name}
                  </option>
                ))}
              </ListeFlottante>
            </div>
            <div>
              <ListeFlottante label="Domaine" icone="mallette" id="domaine" name="domaine" required defaultValue="">
                <option value="" disabled>
                  Choisir un domaine
                </option>
                {DOMAINES_ELITE_AI.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.libelle}
                  </option>
                ))}
              </ListeFlottante>
            </div>
            <div>
              <ChampFlottant label="Public cible" aide="Ex. : conseillers débutants" icone="cible" id="public_cible" name="public_cible" />
            </div>
            <div>
              <ListeFlottante label="Niveau" icone="progression" id="niveau" name="niveau" defaultValue="moyen">
                {NIVEAUX_ELITE_AI.map((n) => (
                  <option key={n.id} value={n.id}>
                    {n.libelle}
                  </option>
                ))}
              </ListeFlottante>
            </div>
            <div>
              <ChampFlottant label="Secteur" aide="Ex. : banque de détail" icone="mallette" id="secteur" name="secteur" />
            </div>
            <div>
              <ChampFlottant label="Durée souhaitée" aide="Ex. : 1 jour, 6 heures…" icone="horloge" id="duree" name="duree" />
            </div>
          </div>
          <div>
            <ZoneFlottante
              label="Contexte particulier (facultatif)"
              aide="Ce que le document ne dit pas : public réel, contraintes, usage prévu…"
              icone="livre"
              id="contexte"
              name="contexte"
              rows={2}
            />
          </div>
        </AuthForm>
        <p className="mt-4 text-xs text-slate-400">
          Le document est transmis à Elite AI pour construire la formation. N&apos;importez que des
          documents que vous avez le droit d&apos;utiliser. Le résultat reste un brouillon : rien
          n&apos;est publié sans validation humaine.
        </p>
      </Card>
    </div>
  );
}
