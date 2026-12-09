import { ChampFlottant, ListeFlottante, ZoneFlottante } from "@/components/public/ChampFlottant";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/profile";
import { isEliteAdmin } from "@/lib/auth/roles";
import { organizationsForCourseCreation } from "@/lib/courses/statuts";
import { createClient } from "@/lib/supabase/server";
import { genererFormation } from "@/app/(app)/catalogue/assistant/actions";
import { erreurConfigurationIa, iaConfiguree, modeSimulation } from "@/lib/ai/client";
import { MESSAGE_IA_NON_CONFIGUREE } from "@/lib/ai/ecran";
import { AuthForm } from "@/components/ui/AuthForm";
import { Alert, Card, PageTitle, Retour } from "@/components/ui";

export const metadata: Metadata = { title: "Assistant de création IA" };

/**
 * Durée maximale de l'action serveur `genererFormation` (Vercel) : une
 * génération réelle DeepSeek Flash prend 1 à 3 min, Pro jusqu'à 7 min.
 * Le plan Vercel plafonne la valeur réellement accordée (Hobby : 60 s).
 */
export const maxDuration = 300;

/**
 * Assistant de création (UX/UI §5.2) : le concepteur décrit son
 * besoin en langage naturel ; l'IA propose une formation complète
 * enregistrée en brouillon, à relire puis soumettre à validation.
 */
export default async function AssistantPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/connexion");

  const elite = isEliteAdmin(user.memberships);
  let organisations = organizationsForCourseCreation(user.memberships).map((m) => ({
    id: m.organization_id,
    name: m.organization?.name ?? "Organisation",
  }));
  if (elite) {
    const supabase = await createClient();
    const { data } = await supabase.from("organizations").select("id, name").order("name");
    organisations = data ?? organisations;
  }
  if (organisations.length === 0) redirect("/sans-acces");

  const simulation = modeSimulation();
  const cleConfiguree = simulation || iaConfiguree("conception");
  /* Le détail (variable manquante, fournisseur) va au journal du serveur,
     jamais à l'écran. */
  if (!cleConfiguree && !simulation) {
    console.error("[ia] assistant non configuré :", erreurConfigurationIa("conception"));
  }

  return (
    <div className="max-w-2xl">
      <Retour href="/catalogue" ton="sobre" />
      <PageTitle>Assistant de création IA</PageTitle>
      <p className="-mt-4 mb-6 text-sm text-slate-500">
        Décrivez votre besoin : l&apos;IA analyse le sujet et le public,
        choisit les méthodes pédagogiques adaptées (jamais de méthode
        commerciale imposée à un sujet non commercial) et produit un
        <strong> brouillon complet</strong> — fiche, compétences, modules et
        leçons — que vous relirez avant de le soumettre à validation.
      </p>

      {simulation ? (
        <div className="mb-6">
          <Alert kind="info">
            <strong>Mode simulation activé</strong> : aucune clé API n&apos;est
            utilisée. Le contenu produit est un exemple de démonstration,
            clairement étiqueté, destiné uniquement à tester le parcours de
            création et de validation. Retirez <code>ELITE_IA_MODE=simulation</code>{" "}
            de <code>.env.local</code> pour activer la vraie génération.
          </Alert>
        </div>
      ) : null}

      {!cleConfiguree ? (
        <div className="mb-6">
          <Alert kind="error">{MESSAGE_IA_NON_CONFIGUREE}</Alert>
        </div>
      ) : null}

      <Card>
        <AuthForm
          action={genererFormation}
          submitLabel="Générer la formation (brouillon)"
          pendingLabel="Génération en cours — cela peut prendre une à deux minutes…"
        >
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
            <ZoneFlottante label="Besoin de formation (obligatoire)" aide="Ex. : Créer une formation pour des managers débutants sur la gestion des conflits internes, avec des exemples adaptés aux entreprises ivoiriennes, des études de cas et une évaluation finale."
              id="sujet"
              name="sujet"
              rows={4}
              required />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <ChampFlottant label="Public cible" aide="Ex. : managers débutants" icone="cible" id="public_cible" name="public_cible" />
            </div>
            <div>
              <ChampFlottant label="Secteur" aide="Ex. : santé, banque, restauration…" icone="mallette" id="secteur" name="secteur" />
            </div>
            <div>
              <ChampFlottant label="Durée souhaitée" aide="Ex. : 1 jour, 6 heures…" icone="horloge" id="duree" name="duree" />
            </div>
            <div>
              <ListeFlottante label="Niveau visé" icone="progression" id="niveau" name="niveau" defaultValue="">
                <option value="">Laisser l&apos;IA proposer</option>
                <option value="Fondamentaux">Fondamentaux</option>
                <option value="Opérationnel">Opérationnel</option>
                <option value="Avancé">Avancé</option>
                <option value="Elite">Elite</option>
              </ListeFlottante>
            </div>
          </div>
          <div>
            <ZoneFlottante label="Notions obligatoires (facultatif)" aide="Notions qui doivent absolument être traitées, séparées par des virgules."
              id="notions_obligatoires"
              name="notions_obligatoires"
              rows={2} />
          </div>
          <div>
            <ZoneFlottante label="Contexte particulier (facultatif)" aide="Procédures internes, contraintes, environnement de travail…" icone="livre"
              id="contexte"
              name="contexte"
              rows={2} />
          </div>
        </AuthForm>
        <p className="mt-4 text-xs text-slate-400">
          Chaque génération est tracée. Le contenu généré reste un brouillon :
          rien n&apos;est publié sans validation humaine.
        </p>
      </Card>
    </div>
  );
}
