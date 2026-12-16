import { ChampFlottant } from "@/components/public/ChampFlottant";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getCurrentUser } from "@/lib/auth/profile";
import {
  activeMemberships,
  ORG_TYPE_LABELS,
  primaryRole,
  ROLE_LABELS,
} from "@/lib/auth/roles";
import { STATUTS_AVEC_ACCES } from "@/lib/courses/inscriptions";
import {
  formationsEncadrees,
  synthetiserEncadrement,
  type InscriptionEncadree,
} from "@/lib/profil/encadrement";
import { lirePreferences, PSEUDO_MAX, PSEUDO_MIN } from "@/lib/profil/preferences";
import {
  activerEntraide,
  changerMotDePasse,
  mettreAJourIdentite,
  mettreAJourPreferencesClassement,
} from "@/app/(app)/profil/actions";
import { AuthForm } from "@/components/ui/AuthForm";
import { Chiffre, EcranTitre, Etiquette, LienSobre, Panneau, Retour, SectionTitre } from "@/components/app";
import { Onglets } from "@/components/mobile";

export const metadata: Metadata = { title: "Mon profil" };

/**
 * Mon profil : ce que la plateforme sait de vous, et les deux seules
 * choses que vous pouvez y changer vous-même — votre nom et votre mot
 * de passe.
 *
 * Le rôle et l'organisation sont affichés en lecture seule à dessein :
 * ils sont attribués par l'encadrement, et un champ modifiable ici
 * laisserait croire le contraire. L'écran dit donc à qui s'adresser.
 *
 * L'écran a deux visages, parce que deux populations s'y retrouvent.
 * Un apprenant y lit son parcours : formations suivies, leçons
 * terminées, compétences acquises, certificats obtenus. Un formateur,
 * un concepteur, un responsable ou un administrateur ne s'inscrit
 * jamais à une formation dans ce produit — il la crée, l'anime, la
 * pilote. Lui servir les compteurs de l'apprenant affichait quatre
 * zéros à vie, et une carte vantant des certificats qu'il n'aura
 * jamais. Il lit donc son activité d'encadrement.
 */
export default async function ProfilPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/connexion");

  const memberships = activeMemberships(user.memberships);
  const encadrant = primaryRole(user.memberships) !== "learner";

  /* Téléphone : table à part (migration 0027), lisible par l'apprenant
     et ses seuls encadrants. Table absente : champ vide, sans erreur. */
  const supabase = await createClient();
  const { data: contact } = await supabase
    .from("profile_contacts")
    .select("phone")
    .eq("user_id", user.id)
    .maybeSingle();

  return (
    <div>
      <Retour href="/accueil" />
      <EcranTitre
        eyebrow="Votre compte"
        intro={
          encadrant
            ? "Ce que vous encadrez sur la plateforme, et les deux seules choses que vous pouvez changer vous-même : votre nom et votre mot de passe."
            : "Votre nom apparaît sur vos certificats : c'est celui qu'un recruteur verra en vérifiant un code."
        }
      >
        Mon profil
      </EcranTitre>

      {encadrant ? (
        <ChiffresEncadrant userId={user.id} />
      ) : (
        <ChiffresApprenant userId={user.id} />
      )}

      {/* Sur téléphone, une rubrique à la fois (onglets) : le profil tenait
          sur plus de trois écrans. Sur grand écran, tout reste visible. */}
      <Onglets
        className="mt-6 lg:mt-8"
        libelle="Rubriques du profil"
        onglets={[
          {
            id: "compte",
            libelle: "Compte",
            contenu: (
              <div className="grid gap-6 lg:grid-cols-2">
                {/* ---------- Identité ---------- */}
                <Panneau>
                  <SectionTitre>Identité</SectionTitre>
                  <AuthForm
                    action={mettreAJourIdentite}
                    submitLabel="Enregistrer"
                    pendingLabel="Enregistrement…"
                  >
                    <div>
                      <ChampFlottant label="Nom complet" aide="Prénom et nom" icone="profil"
                        id="full_name"
                        name="full_name"
                        type="text"
                        autoComplete="name"
                        required
                        minLength={2}
                        maxLength={120}
                        defaultValue={user.fullName} />
                    </div>
                    <div>
                      <ChampFlottant label="Téléphone" aide="avec l'indicatif, ex. +225 07 00 00 00 00" icone="telephone"
                        id="phone"
                        name="phone"
                        type="tel"
                        autoComplete="tel"
                        inputMode="tel"
                        maxLength={25}
                        defaultValue={(contact?.phone as string | null) ?? ""} />
                      <p className="mt-1.5 text-xs text-slate-500">
                        Visible uniquement par vos formateurs et responsables, pour vous
                        joindre si vous rencontrez une difficulté.
                      </p>
                    </div>
                    <div>
                      {/* L'e-mail identifie le compte auprès de Supabase : le
                          changer suppose une revalidation par courriel, qui n'est
                          pas encore en place. Le champ reste donc visible mais
                          désactivé, avec la marche à suivre. */}
                      <ChampFlottant label="Adresse e-mail" aide="non modifiable ici" id="email" type="email" value={user.email} disabled readOnly />
                      <p className="mt-1.5 text-xs text-slate-500">
                        Pour changer d&apos;adresse, demandez à votre responsable
                        d&apos;organisation ou à Elite Experience.
                      </p>
                    </div>
                  </AuthForm>
                </Panneau>

                {/* ---------- Sécurité ---------- */}
                <Panneau>
                  <SectionTitre>Mot de passe</SectionTitre>
                  <p className="mb-4 text-sm leading-relaxed text-slate-600">
                    Choisissez un mot de passe d&apos;au moins 8 caractères. Vous
                    resterez connecté sur cet appareil.
                  </p>
                  <AuthForm
                    action={changerMotDePasse}
                    submitLabel="Modifier le mot de passe"
                    pendingLabel="Modification…"
                  >
                    <div>
                      <ChampFlottant label="Nouveau mot de passe" aide="8 caractères minimum"
                        id="password"
                        name="password"
                        type="password"
                        autoComplete="new-password"
                        minLength={8}
                        required />
                    </div>
                    <div>
                      <ChampFlottant label="Confirmer le mot de passe"
                        id="confirm"
                        name="confirm"
                        type="password"
                        autoComplete="new-password"
                        minLength={8}
                        required />
                    </div>
                  </AuthForm>
                </Panneau>
              </div>
            ),
          },
          {
            id: "organisations",
            libelle: "Organisations",
            compte: memberships.length,
            contenu: (
              <section>
                <SectionTitre compte={memberships.length}>
                  Mes organisations
                </SectionTitre>
                {memberships.length === 0 ? (
                  <Panneau>
                    <p className="text-sm leading-relaxed text-slate-600">
                      Vous n&apos;êtes rattaché à aucune organisation. Sans
                      rattachement, aucune formation ne peut vous être proposée :
                      demandez à votre responsable ou à Elite Experience de vous
                      ajouter.
                    </p>
                  </Panneau>
                ) : (
                  <Panneau flush>
                    <ul className="divide-y divide-sand-200">
                      {memberships.map((m) => (
                        <li
                          key={m.organization_id}
                          className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-5 py-4"
                        >
                          <div className="min-w-0">
                            <p className="font-medium text-ink-900">
                              {m.organization?.name ?? "Organisation"}
                            </p>
                            {m.organization?.type ? (
                              <p className="text-xs text-slate-400">
                                {ORG_TYPE_LABELS[m.organization.type] ??
                                  m.organization.type}
                              </p>
                            ) : null}
                          </div>
                          <Etiquette ton="or">{ROLE_LABELS[m.role]}</Etiquette>
                        </li>
                      ))}
                    </ul>
                  </Panneau>
                )}
                <p className="mt-3 text-xs leading-relaxed text-slate-500">
                  Votre rôle est attribué par votre organisation. Il détermine ce que
                  vous voyez dans le menu et ne se modifie pas depuis cet écran.
                </p>
              </section>
            ),
          },
          ...(encadrant
            ? []
            : [
                {
                  id: "preferences",
                  libelle: "Préférences",
                  contenu: (
                    <>
                      <PanneauClassement userId={user.id} />
                      <section className="mt-6">
                        <Panneau ton="or">
                          <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
                            <div className="min-w-0">
                              <h2 className="font-display text-lg font-semibold text-ink-900">
                                Vos certificats sont publics
                              </h2>
                              <p className="mt-1 max-w-lg text-sm leading-relaxed text-slate-600">
                                Chaque certificat porte un code unique. Toute personne à qui
                                vous le communiquez peut en vérifier l&apos;authenticité, sans
                                compte et sans voir le reste de votre profil.
                              </p>
                            </div>
                            <LienSobre href="/certificats">Mes certificats</LienSobre>
                          </div>
                        </Panneau>
                      </section>
                    </>
                  ),
                },
              ]),
        ]}
      />
    </div>
  );
}

/**
 * Préférences de classement : opt-out et pseudo (addendum Gamification
 * §7.1). Le masquage est appliqué en base par `classement_formation`.
 */
async function PanneauClassement({ userId }: { userId: string }) {
  const supabase = await createClient();
  const { data: profil } = await supabase
    .from("profiles")
    .select("preferences")
    .eq("id", userId)
    .maybeSingle();
  const prefs = lirePreferences(profil?.preferences);

  return (
    <section className="grid gap-6 lg:grid-cols-2">
      <div>
      <SectionTitre>Entraide</SectionTitre>
      <Panneau>
        <p className="mb-4 max-w-2xl text-sm leading-relaxed text-slate-600">
          L&apos;Entraide vous permet de partager un point bloquant — de façon
          anonyme — et d&apos;aider les autres apprenants. Elle est désactivée
          par défaut : c&apos;est vous qui décidez.
        </p>
        <AuthForm action={activerEntraide} submitLabel="Enregistrer" pendingLabel="Enregistrement…" ton="sobre">
          <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm text-ink-900">
            <input
              type="checkbox"
              name="actif"
              defaultChecked={prefs.entraide.actif}
              className="size-4 accent-brand-700"
            />
            Activer l&apos;Entraide
          </label>
        </AuthForm>
      </Panneau>
      </div>
      <div>
      <SectionTitre>Classement</SectionTitre>
      <Panneau>
        <p className="mb-4 max-w-2xl text-sm leading-relaxed text-slate-600">
          Les classements sont limités à votre formation et remis à zéro chaque
          semaine ou chaque mois. Vous pouvez y apparaître sous votre nom, sous
          un pseudo, ou ne pas y apparaître du tout.
        </p>
        <AuthForm
          action={mettreAJourPreferencesClassement}
          submitLabel="Enregistrer"
          pendingLabel="Enregistrement…"
          ton="sobre"
        >
          <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm text-ink-900">
            <input
              type="checkbox"
              name="visible"
              defaultChecked={prefs.classement.visible}
              className="size-4 accent-brand-700"
            />
            Apparaître dans les classements de mes formations
          </label>
          <div>
            <ChampFlottant label="Pseudo affiché" aide={`vide = votre nom · ${PSEUDO_MIN} à ${PSEUDO_MAX} caractères`} icone="crayon"
              id="pseudo"
              name="pseudo"
              type="text"
              maxLength={PSEUDO_MAX}
              defaultValue={prefs.classement.pseudo ?? ""} />
          </div>
        </AuthForm>
      </Panneau>
      </div>
    </section>
  );
}

/** Compteurs de l'apprenant : son parcours. */
async function ChiffresApprenant({ userId }: { userId: string }) {
  const supabase = await createClient();

  const [
    { count: nbFormations },
    { count: nbLecons },
    { data: competences },
    { count: nbCertificats },
  ] = await Promise.all([
    supabase
      .from("enrollments")
      .select("id", { count: "exact", head: true })
      .eq("user_id", userId)
      .in("status", [...STATUTS_AVEC_ACCES]),
    supabase
      .from("progress_records")
      .select("id", { count: "exact", head: true })
      .eq("user_id", userId)
      .not("lesson_id", "is", null),
    supabase
      .from("progress_records")
      .select("mastery_level")
      .eq("user_id", userId)
      .not("competency_id", "is", null),
    supabase
      .from("certificates")
      .select("id", { count: "exact", head: true })
      .eq("user_id", userId)
      .eq("status", "valid"),
  ]);

  const nbCompetences = (competences ?? []).filter(
    (c) => c.mastery_level !== null
  ).length;

  return (
    <dl className="grid grid-cols-2 gap-4 lg:grid-cols-4">
      <Chiffre
        valeur={nbFormations ?? 0}
        libelle="Formations"
        detail="suivies"
        href="/formations"
      />
      <Chiffre valeur={nbLecons ?? 0} libelle="Leçons" detail="terminées" />
      <Chiffre
        valeur={nbCompetences}
        libelle="Compétences"
        detail="avec un niveau"
        href="/progression"
      />
      <Chiffre
        valeur={nbCertificats ?? 0}
        libelle="Certificats"
        detail="valides"
        href="/certificats"
      />
    </dl>
  );
}

/**
 * Compteurs de l'encadrant : son activité.
 *
 * Le rattachement est personnel — conçue, affectée, ou animée par lui.
 * La RLS filtre déjà ce qu'il a le droit de lire ; les filtres
 * ci-dessous ne font que réduire au périmètre de la personne.
 */
async function ChiffresEncadrant({ userId }: { userId: string }) {
  const supabase = await createClient();

  const [{ data: conçues }, { data: affectations }, { data: sessions }] =
    await Promise.all([
      supabase.from("courses").select("id").eq("owner_id", userId),
      supabase.from("course_trainers").select("course_id").eq("user_id", userId),
      supabase.from("live_sessions").select("id, course_id").eq("trainer_id", userId),
    ]);

  const formations = formationsEncadrees({
    conception: (conçues ?? []).map((c) => c.id as string),
    affectation: (affectations ?? []).map((a) => a.course_id as string),
    session: (sessions ?? []).map((s) => (s.course_id as string) ?? ""),
  });

  const [{ data: inscriptions }, { count: certificatsDelivres }] =
    await Promise.all([
      formations.length > 0
        ? supabase
            .from("enrollments")
            .select("course_id, user_id, status")
            .in("course_id", formations)
        : Promise.resolve({ data: [] as InscriptionEncadree[] }),
      supabase
        .from("certificates")
        .select("id", { count: "exact", head: true })
        .eq("issued_by", userId)
        .eq("status", "valid"),
    ]);

  const synthese = synthetiserEncadrement({
    formations,
    sessions: (sessions ?? []).length,
    inscriptions: (inscriptions ?? []) as InscriptionEncadree[],
    certificatsDelivres: certificatsDelivres ?? 0,
  });

  return (
    <dl className="grid grid-cols-2 gap-4 lg:grid-cols-4">
      <Chiffre
        valeur={synthese.formations}
        libelle="Formations"
        detail="conçues ou animées"
        href="/formations"
      />
      <Chiffre
        valeur={synthese.sessions}
        libelle="Sessions"
        detail="animées"
        href="/sessions"
      />
      <Chiffre
        valeur={synthese.apprenants}
        libelle="Apprenants"
        detail="encadrés"
        href="/apprenants"
      />
      <Chiffre
        valeur={synthese.certificats}
        libelle="Certificats"
        detail="délivrés par vous"
      />
    </dl>
  );
}
