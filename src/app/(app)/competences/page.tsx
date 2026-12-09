import { ChampFlottant, ListeFlottante, ZoneFlottante } from "@/components/public/ChampFlottant";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getCurrentUser } from "@/lib/auth/profile";
import { isEliteAdmin } from "@/lib/auth/roles";
import { canManageCompetencies } from "@/lib/courses/statuts";
import { creerCompetence } from "@/app/(app)/competences/actions";
import { AuthForm } from "@/components/ui/AuthForm";
import { Alert, Card, EmptyState, PageTitle, Retour } from "@/components/ui";
import { Repli, VoletMobile } from "@/components/mobile";

export const metadata: Metadata = { title: "Compétences" };

/**
 * Référentiel de compétences.
 * Les compétences globales (Elite Experience) sont visibles par tous ;
 * chaque organisation gère en plus son propre référentiel.
 */
export default async function CompetencesPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/connexion");

  const supabase = await createClient();
  const { data: competences, error } = await supabase
    .from("competencies")
    .select("id, organization_id, name, domain, description, organization:organizations(name)")
    .order("domain")
    .order("name");

  // Organisations où l'utilisateur peut créer des compétences.
  const orgsGerees = user.memberships.filter((m) =>
    canManageCompetencies(user.memberships, m.organization_id)
  );
  const peutCreerGlobale = isEliteAdmin(user.memberships);
  const peutCreer = peutCreerGlobale || orgsGerees.length > 0;

  const formulaire = (
    <AuthForm
      action={creerCompetence}
      submitLabel="Créer la compétence"
      pendingLabel="Création…"
    >
      <div>
        <ChampFlottant label="Nom (observable)" aide="Ex. : Conduire un entretien de recadrage" icone="cible"
          id="name"
          name="name"
          required />
      </div>
      <div>
        <ChampFlottant label="Domaine" aide="Ex. : management, santé, banque…" icone="mallette"
          id="domain"
          name="domain"
          required />
      </div>
      <div>
        <ZoneFlottante label="Description (facultatif)" id="description" name="description" rows={3} />
      </div>
      <div>
        <ListeFlottante label="Portée" icone="groupe"
          id="portee"
          name="portee"
          required
          defaultValue={peutCreerGlobale ? "globale" : orgsGerees[0]?.organization_id}>
          {peutCreerGlobale ? (
            <option value="globale">Globale (toutes organisations)</option>
          ) : null}
          {orgsGerees.map((m) => (
            <option key={m.organization_id} value={m.organization_id}>
              {m.organization?.name ?? "Mon organisation"}
            </option>
          ))}
        </ListeFlottante>
      </div>
    </AuthForm>
  );

  return (
    <div>
      <Retour href="/accueil" ton="sobre" />
      <PageTitle>Référentiel de compétences</PageTitle>

      <div className="grid gap-4 sm:gap-6 lg:grid-cols-[2fr_1fr] [&>*]:min-w-0">
        <section aria-label="Liste des compétences">
          {error ? (
            <Alert kind="error">
              Le chargement des compétences a échoué. Actualisez la page.
            </Alert>
          ) : !competences || competences.length === 0 ? (
            <EmptyState
              title="Aucune compétence pour le moment"
              hint="Créez les premières compétences observables : elles structureront les formations et la progression."
            />
          ) : (
            /* Rangées par domaine, repliables : la liste à plat tenait sur
               plus de huit écrans de téléphone. Le premier domaine est
               ouvert ; les autres s'ouvrent d'un geste. */
            <div className="space-y-3">
              {parDomaine(competences).map(([domaine, liste], i) => (
                <Repli key={domaine} titre={domaine} compte={liste.length} ouvert={i === 0}>
                  <ul className="divide-y divide-sand-100">
                    {liste.map((c) => {
                      const org = Array.isArray(c.organization)
                        ? c.organization[0]
                        : c.organization;
                      return (
                        <li key={c.id} className="py-3 first:pt-1 last:pb-1">
                          <h2 className="text-[15px] font-semibold leading-snug text-ink-900">{c.name}</h2>
                          {c.description ? (
                            <p className="mt-1 text-sm leading-relaxed text-slate-600 max-sm:line-clamp-3">
                              {c.description}
                            </p>
                          ) : null}
                          <p className="mt-1 text-xs text-slate-400">
                            {c.organization_id
                              ? `Organisation : ${org?.name ?? ""}`
                              : "Globale (Elite Experience)"}
                          </p>
                        </li>
                      );
                    })}
                  </ul>
                </Repli>
              ))}
            </div>
          )}
        </section>

        {peutCreer ? (
          <section aria-label="Créer une compétence" className="max-lg:order-first">
            {/* Sur téléphone, le formulaire est replié en tête de page :
                il ne repousse plus la liste sous plusieurs écrans. */}
            <VoletMobile libelle="Nouvelle compétence">
              <Card>
                <h2 className="mb-3 font-semibold max-lg:sr-only">Nouvelle compétence</h2>
                {formulaire}
              </Card>
            </VoletMobile>
          </section>
        ) : null}
      </div>
    </div>
  );
}

type Competence = {
  id: string;
  organization_id: string | null;
  name: string;
  domain: string | null;
  description: string | null;
  organization: { name: string } | { name: string }[] | null;
};

/** Range les compétences par domaine, dans l'ordre déjà trié par la requête. */
function parDomaine(liste: Competence[]): [string, Competence[]][] {
  const groupes = new Map<string, Competence[]>();
  for (const c of liste) {
    const cle = c.domain?.trim() || "Sans domaine";
    groupes.set(cle, [...(groupes.get(cle) ?? []), c]);
  }
  return [...groupes.entries()];
}
