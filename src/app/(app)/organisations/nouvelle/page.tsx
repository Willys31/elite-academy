import { ChampFlottant, ListeFlottante } from "@/components/public/ChampFlottant";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/profile";
import { canCreateOrganization } from "@/lib/auth/roles";
import { creerOrganisation } from "@/app/(app)/organisations/actions";
import { AuthForm } from "@/components/ui/AuthForm";
import { Card, PageTitle, Retour } from "@/components/ui";

export const metadata: Metadata = { title: "Créer une organisation" };

export default async function NouvelleOrganisationPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/connexion");
  if (!canCreateOrganization(user.memberships)) redirect("/sans-acces");

  return (
    <div className="max-w-xl">
      <Retour href="/organisations" ton="sobre" />
      <PageTitle>Créer une organisation</PageTitle>
      <Card>
        <AuthForm
          action={creerOrganisation}
          submitLabel="Créer l'organisation"
          pendingLabel="Création en cours…"
        >
          <div>
            <ChampFlottant label="Nom de l'organisation" icone="organisation" id="name" name="name" type="text" required />
          </div>
          <div>
            <ListeFlottante label="Type" id="type" name="type" required defaultValue="entreprise">
              <option value="entreprise">Entreprise</option>
              <option value="ecole">École ou université</option>
              <option value="centre_formation">Centre de formation</option>
              <option value="institution">Institution publique</option>
            </ListeFlottante>
          </div>
          <div>
            <ChampFlottant label="Secteur (facultatif)" aide="Ex. : santé, banque, restauration…" icone="mallette"
              id="sector"
              name="sector"
              type="text" />
          </div>
        </AuthForm>
      </Card>
    </div>
  );
}
