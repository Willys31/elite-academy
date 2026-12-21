import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { ChampFlottant, ListeFlottante, ZoneFlottante } from "@/components/public/ChampFlottant";
import { getCurrentUser } from "@/lib/auth/profile";
import { createClient } from "@/lib/supabase/server";
import { eliteAiConfigure } from "@/lib/elite-ai/client";
import { DOMAINES_ELITE_AI, NIVEAUX_ELITE_AI } from "@/lib/elite-ai/conversion";
import { organisationsPourCreation } from "@/lib/elite-ai/organisations";
import { lancerFormationEliteAi } from "@/app/(app)/catalogue/elite-ai/actions";
import { AuthForm } from "@/components/ui/AuthForm";
import { Alert, Card, PageTitle, Retour } from "@/components/ui";

export const metadata: Metadata = { title: "Elite AI – Générer une formation" };

/**
 * Mode formulaire : le concepteur décrit son besoin, Elite AI écrit la
 * formation complète. L'action ne fait que LANCER la génération (le
 * moteur travaille en tâche de fond) puis renvoie vers la page de suivi.
 */
export default async function GenererEliteAiPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/connexion");

  const supabase = await createClient();
  const organisations = await organisationsPourCreation(supabase, user);
  if (organisations.length === 0) redirect("/sans-acces");

  return (
    <div className="max-w-2xl">
      <Retour href="/catalogue/elite-ai" ton="sobre" />
      <PageTitle>Générer une formation</PageTitle>
      <p className="-mt-4 mb-6 text-sm text-slate-500">
        Décrivez votre besoin : Elite AI conçoit le plan, puis rédige pour chaque leçon le cours,
        deux exercices corrigés, un QCM et une étude de cas. Comptez{" "}
        <strong>10 à 40 minutes</strong> selon la taille de la formation ; vous suivez l&apos;avancement
        sur la page suivante et pouvez la quitter sans rien perdre.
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
          action={lancerFormationEliteAi}
          submitLabel="Lancer la génération"
          pendingLabel="Envoi de la demande…"
        >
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
          </div>
          <div>
            <ZoneFlottante
              label="Besoin de formation (obligatoire)"
              aide="Ex. : Former des conseillers clientèle débutants à l'accueil et au conseil des particuliers en agence bancaire, avec des cas tirés du terrain ivoirien."
              id="besoin"
              name="besoin"
              rows={4}
              required
            />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <ChampFlottant label="Public cible" aide="Ex. : conseillers débutants" icone="cible" id="public_cible" name="public_cible" />
            </div>
            <div>
              <ChampFlottant label="Secteur" aide="Ex. : banque de détail" icone="mallette" id="secteur" name="secteur" />
            </div>
            <div>
              <ChampFlottant label="Durée souhaitée" aide="Ex. : 1 jour, 6 heures…" icone="horloge" id="duree" name="duree" />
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
          </div>
          <div>
            <ZoneFlottante
              label="Notions obligatoires (facultatif)"
              aide="Notions qui doivent absolument être traitées, séparées par des virgules."
              id="notions_obligatoires"
              name="notions_obligatoires"
              rows={2}
            />
          </div>
          <div>
            <ZoneFlottante
              label="Contexte particulier (facultatif)"
              aide="Procédures internes, contraintes, environnement de travail…"
              icone="livre"
              id="contexte"
              name="contexte"
              rows={2}
            />
          </div>
        </AuthForm>
        <p className="mt-4 text-xs text-slate-400">
          Chaque demande est tracée. Le contenu généré reste un brouillon : rien n&apos;est publié sans
          validation humaine.
        </p>
      </Card>
    </div>
  );
}
