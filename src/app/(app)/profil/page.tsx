import { ChampFlottant } from "@/components/public/ChampFlottant";
import type { Metadata } from "next";
import Link from "next/link";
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
import { EcranTitre, Panneau, Retour, SectionTitre } from "@/components/app";
import { Onglets, Repli } from "@/components/mobile";

/** Un chiffre du profil, avec sa page quand il en a une. */
type ChiffreProfil = { valeur: number; libelle: string; href?: string };

/** Initiales d'un nom (deux lettres au plus), « ? » sans nom. */
function initiales(nom: string): string {
  const mots = nom.trim().split(/\s+/).filter(Boolean);
  if (mots.length === 0) return "?";
  return (mots[0][0] + (mots.length > 1 ? mots[mots.length - 1][0] : "")).toUpperCase();
}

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
  const [{ data: contact }, chiffres] = await Promise.all([
    supabase.from("profile_contacts").select("phone").eq("user_id", user.id).maybeSingle(),
    encadrant ? chiffresEncadrant(user.id) : chiffresApprenant(user.id),
  ]);

  const compte = (
    /* Deux blocs : ce que l'on modifie (identité), puis l'accès au compte
       (adresse de connexion, mot de passe replié). Apprenant : empilés,
       les préférences occupant l'autre colonne. Encadrant : côte à côte. */
    <div className={encadrant ? "grid items-start gap-6 lg:grid-cols-2" : "space-y-6"}>
      {/* ---------- Identité ---------- */}
      <Panneau>
        <SectionTitre>Identité</SectionTitre>
        <AuthForm action={mettreAJourIdentite} submitLabel="Enregistrer" pendingLabel="Enregistrement…">
          <div>
            <ChampFlottant
              label="Nom complet"
              aide={encadrant ? "Prénom et nom" : "Prénom et nom, tels qu'ils figureront sur vos certificats"}
              icone="profil"
              id="full_name"
              name="full_name"
              type="text"
              autoComplete="name"
              required
              minLength={2}
              maxLength={120}
              defaultValue={user.fullName}
            />
          </div>
          <div>
            <ChampFlottant
              label="Téléphone"
              aide="Avec l'indicatif (ex. +225 07 00 00 00 00). Visible seulement par vos formateurs et responsables."
              icone="telephone"
              id="phone"
              name="phone"
              type="tel"
              autoComplete="tel"
              inputMode="tel"
              maxLength={25}
              defaultValue={(contact?.phone as string | null) ?? ""}
            />
          </div>
        </AuthForm>
      </Panneau>

      {/* ---------- Connexion et sécurité ---------- */}
      <Panneau>
        <SectionTitre>Connexion et sécurité</SectionTitre>
        <div className="space-y-4">
          {/* L'e-mail identifie le compte auprès de Supabase : le changer
              suppose une revalidation par courriel, pas encore en place. */}
          <ChampFlottant label="Adresse de connexion" aide="Non modifiable ici" id="email" type="email" value={user.email} disabled readOnly />
          <p className="text-xs leading-relaxed text-slate-500">
            Pour changer d&apos;adresse e-mail ou de rôle, adressez-vous à votre responsable d&apos;organisation ou à Elite Experience.
          </p>
          {/* Mot de passe : rarement utile, donc replié. */}
          <Repli titre="Changer le mot de passe">
        <div className="pt-1">
          <AuthForm action={changerMotDePasse} submitLabel="Modifier le mot de passe" pendingLabel="Modification…" ton="sobre">
            <div>
              <ChampFlottant
                label="Nouveau mot de passe"
                aide="8 caractères minimum. Vous restez connecté sur cet appareil."
                id="password"
                name="password"
                type="password"
                autoComplete="new-password"
                minLength={8}
                required
              />
            </div>
            <div>
              <ChampFlottant label="Confirmer le mot de passe" id="confirm" name="confirm" type="password" autoComplete="new-password" minLength={8} required />
            </div>
          </AuthForm>
        </div>
      </Repli>
        </div>
      </Panneau>
    </div>
  );

  return (
    <div>
      <Retour href="/accueil" />
      <EcranTitre>Mon profil</EcranTitre>

      {/* ---------- Carte d'identité : l'encart sombre de l'écran ---------- */}
      <Panneau ton="encre">
        <div className="flex items-center gap-4">
          <span
            aria-hidden
            className="flex size-14 shrink-0 items-center justify-center rounded-full bg-brand-600 text-lg font-semibold text-white"
          >
            {initiales(user.fullName)}
          </span>
          <div className="min-w-0">
            <p className="truncate text-xl font-semibold tracking-[-0.02em] text-white">{user.fullName || "Sans nom"}</p>
            <p className="truncate text-sm text-white/60">{user.email}</p>
          </div>
        </div>
        <ul className="mt-4 flex flex-wrap gap-2" aria-label="Mes organisations">
          {memberships.length === 0 ? (
            <li className="text-sm text-white/70">
              Aucune organisation : demandez à votre responsable ou à Elite Experience de vous ajouter.
            </li>
          ) : (
            memberships.map((m) => (
              <li
                key={m.organization_id}
                className="inline-flex min-h-8 items-center gap-1.5 rounded-full bg-white/10 px-3 text-xs text-white"
              >
                <span className="font-semibold">{m.organization?.name ?? "Organisation"}</span>
                <span className="text-white/60">
                  · {ROLE_LABELS[m.role]}
                  {m.organization?.type ? ` · ${ORG_TYPE_LABELS[m.organization.type] ?? m.organization.type}` : ""}
                </span>
              </li>
            ))
          )}
        </ul>
        <dl className="mt-5 grid grid-cols-2 gap-x-2 gap-y-3 border-t border-white/10 pt-4 sm:grid-cols-4">
          {chiffres.map((c) => {
            const contenu = (
              <>
                <dt className="truncate text-xs text-white/60">{c.libelle}</dt>
                <dd className="text-lg font-semibold tabular-nums text-white sm:text-xl">{c.valeur}</dd>
              </>
            );
            return c.href ? (
              <Link
                key={c.libelle}
                href={c.href}
                className="-m-1.5 flex min-w-0 flex-col-reverse rounded-lg p-1.5 transition-colors duration-150 hover:bg-white/10"
              >
                {contenu}
              </Link>
            ) : (
              <div key={c.libelle} className="flex min-w-0 flex-col-reverse">
                {contenu}
              </div>
            );
          })}
        </dl>
      </Panneau>

      {encadrant ? (
        <div className="mt-8">{compte}</div>
      ) : (
        /* Sur téléphone, une rubrique à la fois ; sur grand écran, tout reste visible. */
        <Onglets
          className="mt-6 lg:mt-8"
          libelle="Rubriques du profil"
          colonnes="lg:grid lg:grid-cols-2 lg:items-start lg:gap-6"
          onglets={[
            { id: "compte", libelle: "Compte", contenu: compte, colonne: 0 },
            { id: "preferences", libelle: "Préférences", contenu: <PanneauClassement userId={user.id} />, colonne: 1 },
          ]}
        />
      )}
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
    <section className="space-y-6">
      <div>
      <SectionTitre>Entraide</SectionTitre>
      <Panneau>
        <p className="mb-4 max-w-2xl text-sm leading-relaxed text-slate-600">
          Partagez un point bloquant, anonymement, et aidez les autres apprenants.
          Désactivée tant que vous ne l&apos;activez pas.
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
          Limité à votre formation, remis à zéro chaque semaine et chaque mois.
          Sous votre nom, sous un pseudo, ou pas du tout.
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
async function chiffresApprenant(userId: string): Promise<ChiffreProfil[]> {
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

  return [
    { valeur: nbFormations ?? 0, libelle: (nbFormations ?? 0) > 1 ? "Formations" : "Formation", href: "/formations" },
    { valeur: nbLecons ?? 0, libelle: (nbLecons ?? 0) > 1 ? "Leçons" : "Leçon" },
    { valeur: nbCompetences, libelle: nbCompetences > 1 ? "Compétences" : "Compétence", href: "/progression" },
    { valeur: nbCertificats ?? 0, libelle: (nbCertificats ?? 0) > 1 ? "Certificats" : "Certificat", href: "/certificats" },
  ];
}

/**
 * Compteurs de l'encadrant : son activité.
 *
 * Le rattachement est personnel — conçue, affectée, ou animée par lui.
 * La RLS filtre déjà ce qu'il a le droit de lire ; les filtres
 * ci-dessous ne font que réduire au périmètre de la personne.
 */
async function chiffresEncadrant(userId: string): Promise<ChiffreProfil[]> {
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

  return [
    { valeur: synthese.formations, libelle: "Formations", href: "/formations" },
    { valeur: synthese.sessions, libelle: "Sessions", href: "/sessions" },
    { valeur: synthese.apprenants, libelle: "Apprenants", href: "/apprenants" },
    { valeur: synthese.certificats, libelle: "Certificats" },
  ];
}
