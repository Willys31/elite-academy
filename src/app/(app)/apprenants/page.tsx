import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getCurrentUser } from "@/lib/auth/profile";
import { encadreUneOrganisation } from "@/lib/auth/roles";
import { perimetreEncadrement } from "@/lib/apprenants/perimetre";
import { resumerApprenants, type ResumeApprenant } from "@/lib/apprenants/donnees";
import { joursDepuis, tonGravite } from "@/lib/apprenants/suivi";
import { ChampFlottant, ListeFlottante } from "@/components/public/ChampFlottant";
import { Icone } from "@/components/icons";
import { Chiffre, EcranTitre, Etiquette, Jauge, Panneau, Retour, Vide } from "@/components/app";

export const metadata: Metadata = { title: "Mes apprenants" };

/** Apprenants par page : la liste reste courte, même sur téléphone. */
const PAR_PAGE = 20;

type Vue = "tous" | "a-contacter";

/**
 * Mes apprenants.
 *
 * Répond à « qui dois-je appeler aujourd'hui ? » : les apprenants des
 * formations et des séances de l'encadrant, ceux qui ont besoin de lui
 * en premier (blocage, décrochage, résultats faibles, absences), puis
 * les autres par ordre alphabétique. Chaque ligne ouvre la fiche de
 * l'apprenant : sa progression et de quoi le joindre.
 */
export default async function ApprenantsPage({
  searchParams,
}: {
  searchParams: Promise<{ formation?: string; q?: string; vue?: string; page?: string }>;
}) {
  const user = await getCurrentUser();
  if (!user) redirect("/connexion");
  const params = await searchParams;

  if (!encadreUneOrganisation(user.memberships)) {
    return (
      <div>
        <EnTete />
        <Vide
          titre="Vous n'encadrez aucun apprenant"
          texte="Cet écran est réservé aux formateurs et aux responsables. Si c'est une erreur, demandez à votre administrateur de vérifier votre rôle."
          action={<Retour href="/accueil" historique={false} className="mb-0!">Retour au tableau de bord</Retour>}
        />
      </div>
    );
  }

  const supabase = await createClient();
  const perimetre = await perimetreEncadrement(supabase, user);
  const tous = await resumerApprenants(supabase, perimetre);

  if (tous.length === 0) {
    return (
      <div>
        <EnTete />
        <Vide
          titre="Aucun apprenant pour le moment"
          texte="Les apprenants apparaissent ici dès qu'ils s'inscrivent à une formation que vous concevez ou animez, ou qu'ils rejoignent l'une de vos séances."
          action={<Retour href="/accueil" historique={false} className="mb-0!">Retour au tableau de bord</Retour>}
        />
      </div>
    );
  }

  const formations = [...perimetre.formations.values()].sort((a, b) => a.titre.localeCompare(b.titre, "fr"));
  const formation = formations.some((f) => f.id === params.formation) ? params.formation : undefined;
  const vue: Vue = params.vue === "a-contacter" ? "a-contacter" : "tous";
  const recherche = (params.q ?? "").trim().toLocaleLowerCase("fr");

  const aContacter = tous.filter((a) => a.priorite >= 20);
  const bloques = tous.filter((a) => a.signaux.some((s) => s.cle === "blocage")).length;
  const inactifs = tous.filter((a) => a.signaux.some((s) => ["inactif", "decrochage", "pas_commence"].includes(s.cle))).length;

  const filtres = (vue === "a-contacter" ? aContacter : tous).filter(
    (a) =>
      (!formation || a.donnees.inscriptions.some((i) => i.courseId === formation)) &&
      (!recherche || a.nom.toLocaleLowerCase("fr").includes(recherche) || a.email.toLocaleLowerCase("fr").includes(recherche))
  );
  const pages = Math.max(1, Math.ceil(filtres.length / PAR_PAGE));
  const page = Math.min(pages, Math.max(1, Number.parseInt(params.page ?? "1", 10) || 1));
  const affiches = filtres.slice((page - 1) * PAR_PAGE, page * PAR_PAGE);

  const lien = (changes: Record<string, string | undefined>) => {
    const q = new URLSearchParams();
    const valeurs = { formation, q: params.q?.trim() || undefined, vue: vue === "tous" ? undefined : vue, ...changes };
    for (const [k, v] of Object.entries(valeurs)) if (v) q.set(k, v);
    const s = q.toString();
    return s ? `/apprenants?${s}` : "/apprenants";
  };

  return (
    <div>
      <EnTete />

      <dl className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Chiffre valeur={tous.length} libelle="Apprenants" detail="dans vos formations et séances" />
        <Chiffre valeur={aContacter.length} libelle="À contacter" detail="signal important" href={lien({ vue: "a-contacter", page: undefined })} />
        <Chiffre valeur={bloques} libelle="Bloqués" detail="sur au moins une compétence" />
        <Chiffre valeur={inactifs} libelle="Inactifs" detail="depuis 7 jours ou plus" />
      </dl>

      <Panneau className="mt-6">
        <form method="get" className="flex flex-wrap items-end gap-3">
          {vue !== "tous" ? <input type="hidden" name="vue" value={vue} /> : null}
          <div className="min-w-56 flex-1">
            <ChampFlottant label="Rechercher un apprenant" aide="nom ou e-mail" type="search" id="q" name="q" defaultValue={params.q ?? ""} />
          </div>
          <div className="min-w-56 flex-1">
            <ListeFlottante label="Formation" icone="formation" id="formation" name="formation" defaultValue={formation ?? ""}>
              <option value="">Toutes les formations</option>
              {formations.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.titre}
                </option>
              ))}
            </ListeFlottante>
          </div>
          <button
            type="submit"
            className="inline-flex min-h-11 items-center justify-center rounded-xl border border-sand-200 bg-white px-4 py-2.5 text-sm font-medium text-ink-900 transition duration-200 hover:border-slate-300 hover:bg-sand-50"
          >
            Afficher
          </button>
        </form>
        <nav aria-label="Vue" className="mt-4 flex flex-wrap gap-2">
          <PastilleVue href={lien({ vue: undefined, page: undefined })} actif={vue === "tous"}>
            Tous ({tous.length})
          </PastilleVue>
          <PastilleVue href={lien({ vue: "a-contacter", page: undefined })} actif={vue === "a-contacter"}>
            À contacter ({aContacter.length})
          </PastilleVue>
        </nav>
      </Panneau>

      <section className="mt-6" aria-label="Liste des apprenants">
        {affiches.length === 0 ? (
          <Vide
            titre={vue === "a-contacter" ? "Personne à contacter en priorité" : "Aucun apprenant ne correspond"}
            texte={vue === "a-contacter" ? "Aucun apprenant ne présente de signal important avec ces filtres." : "Modifiez la recherche ou la formation choisie."}
          />
        ) : (
          <Panneau flush>
            <ul className="divide-y divide-sand-200">
              {affiches.map((a) => (
                <LigneApprenant key={a.userId} a={a} />
              ))}
            </ul>
          </Panneau>
        )}

        {pages > 1 ? (
          <nav aria-label="Pages" className="mt-4 flex items-center justify-between gap-3 text-sm">
            {page > 1 ? (
              <Link href={lien({ page: String(page - 1) })} className="font-medium text-brand-700 hover:underline">
                ← Précédents
              </Link>
            ) : (
              <span />
            )}
            <span className="text-slate-500 tabular-nums">
              Page {page} sur {pages}
            </span>
            {page < pages ? (
              <Link href={lien({ page: String(page + 1) })} className="font-medium text-brand-700 hover:underline">
                Suivants →
              </Link>
            ) : (
              <span />
            )}
          </nav>
        ) : null}
      </section>
    </div>
  );
}

function EnTete() {
  return (
    <>
      <Retour href="/accueil" />
      <EcranTitre
        eyebrow="Suivi"
        intro="Les apprenants de vos formations et de vos séances, ceux qui ont besoin de vous en premier. Ouvrez une fiche pour voir sa progression et le joindre."
      >
        Mes apprenants
      </EcranTitre>
    </>
  );
}

function PastilleVue({ href, actif, children }: { href: string; actif: boolean; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      aria-current={actif ? "page" : undefined}
      className={`inline-flex min-h-9 items-center rounded-full px-3.5 text-sm font-medium transition-colors ${
        actif ? "bg-brand-600 text-white" : "bg-sand-100 text-ink-900 hover:bg-sand-200"
      }`}
    >
      {children}
    </Link>
  );
}

function initiales(nom: string): string {
  const mots = nom.trim().split(/\s+/).filter(Boolean);
  return ((mots[0]?.[0] ?? "") + (mots.length > 1 ? mots[mots.length - 1][0] : "")).toUpperCase() || "?";
}

function activite(date: string | null): string {
  const j = joursDepuis(date);
  if (j === null) return "Aucune activité";
  if (j === 0) return "Actif aujourd'hui";
  if (j === 1) return "Actif hier";
  return `Actif il y a ${j} jours`;
}

function LigneApprenant({ a }: { a: ResumeApprenant }) {
  return (
    <li>
      <Link
        href={`/apprenants/${a.userId}`}
        className="group flex items-center gap-4 px-4 py-4 transition-colors hover:bg-sand-50 focus-visible:bg-sand-50 focus-visible:outline-none sm:px-5"
      >
        <span
          aria-hidden
          className="flex size-11 shrink-0 items-center justify-center rounded-full bg-brand-50 text-sm font-semibold text-brand-700"
        >
          {initiales(a.nom)}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <p className="truncate font-medium text-ink-900">{a.nom}</p>
            {a.signaux.slice(0, 2).map((s) => (
              <Etiquette key={s.cle} ton={tonGravite(s.gravite)}>
                {s.titre}
              </Etiquette>
            ))}
            {a.signaux.length === 0 ? <Etiquette ton="succes">Rien à signaler</Etiquette> : null}
          </div>
          <p className="mt-0.5 truncate text-xs text-slate-500">
            {a.donnees.inscriptions.length} formation{a.donnees.inscriptions.length > 1 ? "s" : ""} ·{" "}
            {activite(a.donnees.derniereActivite)}
          </p>
          {a.avancementMoyen !== null ? (
            <div className="mt-2 max-w-sm">
              <Jauge pourcent={a.avancementMoyen} libelle={`${a.avancementMoyen} % du parcours`} />
            </div>
          ) : null}
        </div>
        <Icone nom="profil" className="size-5 shrink-0 text-slate-400 transition-colors group-hover:text-brand-600" />
      </Link>
    </li>
  );
}
