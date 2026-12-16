/**
 * Rôles et permissions – logique pure, testable unitairement.
 *
 * Rappel PRD (§4) : administrateur Elite Experience, concepteur ou
 * expert pédagogique, formateur, responsable d'organisation, apprenant.
 *
 * Cette logique est un confort d'interface : la sécurité réelle est
 * appliquée par les politiques RLS et les vérifications serveur.
 */

export type MemberRole = "admin" | "designer" | "trainer" | "manager" | "learner";

export type OrgType =
  | "entreprise"
  | "ecole"
  | "centre_formation"
  | "institution"
  | "elite_experience";

export interface Membership {
  organization_id: string;
  role: MemberRole;
  status: string;
  organization?: {
    id: string;
    name: string;
    type: OrgType;
  } | null;
}

export const ROLE_LABELS: Record<MemberRole, string> = {
  admin: "Administrateur",
  designer: "Concepteur pédagogique",
  trainer: "Formateur",
  manager: "Responsable d'organisation",
  learner: "Apprenant",
};

export const ORG_TYPE_LABELS: Record<OrgType, string> = {
  entreprise: "Entreprise",
  ecole: "École ou université",
  centre_formation: "Centre de formation",
  institution: "Institution publique",
  elite_experience: "Elite Experience",
};

/** Adhésions actives uniquement. */
export function activeMemberships(memberships: Membership[]): Membership[] {
  return memberships.filter((m) => m.status === "active");
}

/** L'utilisateur est-il administrateur Elite Experience ? */
export function isEliteAdmin(memberships: Membership[]): boolean {
  return activeMemberships(memberships).some(
    (m) => m.role === "admin" && m.organization?.type === "elite_experience"
  );
}

/** Rôles qui encadrent une formation : lisent les résultats, corrigent les copies. */
export const ROLES_ENCADREMENT: MemberRole[] = ["admin", "designer", "trainer", "manager"];

/**
 * L'utilisateur encadre-t-il au moins une organisation (ou est-il
 * administrateur Elite Experience) ? Confort d'interface : le droit sur
 * une formation précise reste décidé par la RLS (`oversees_course`).
 */
export function encadreUneOrganisation(memberships: Membership[]): boolean {
  return isEliteAdmin(memberships) || hasAnyRole(memberships, ROLES_ENCADREMENT);
}

/** L'utilisateur possède-t-il l'un des rôles donnés (toutes organisations) ? */
export function hasAnyRole(
  memberships: Membership[],
  roles: MemberRole[]
): boolean {
  return activeMemberships(memberships).some((m) => roles.includes(m.role));
}

/**
 * Rôle « principal » pour choisir la navigation affichée.
 * Priorité : admin > designer > trainer > manager > learner.
 */
const ROLE_PRIORITY: MemberRole[] = [
  "admin",
  "designer",
  "trainer",
  "manager",
  "learner",
];

export function primaryRole(memberships: Membership[]): MemberRole {
  const active = activeMemberships(memberships);
  for (const role of ROLE_PRIORITY) {
    if (active.some((m) => m.role === role)) return role;
  }
  return "learner";
}

/**
 * Élément de navigation.
 *
 * `onglets` regroupe plusieurs écrans sous une seule entrée du menu :
 * l'entrée reste active sur chacun d'eux et le cadre affiche une barre
 * d'onglets en haut du contenu. Le premier onglet reprend d'ordinaire
 * le `href` de l'entrée elle-même.
 */
export interface NavItem {
  label: string;
  href: string;
  onglets?: NavItem[];
}

/** Le chemin courant appartient-il à cet écran (ou à l'un de ses sous-écrans) ? */
export function cheminDans(href: string, pathname: string): boolean {
  return pathname === href || pathname.startsWith(`${href}/`);
}

/** L'entrée de menu est-elle active, onglets regroupés compris ? */
export function entreeActive(item: NavItem, pathname: string): boolean {
  if (cheminDans(item.href, pathname)) return true;
  return (item.onglets ?? []).some((o) => cheminDans(o.href, pathname));
}

/**
 * Navigation principale par rôle
 * (référence : elite_academy_ux_ui_parcours_final.md §2).
 * Les écrans non couverts par le lot en cours pointent vers des
 * pages « à venir » clairement identifiées.
 */
export function navigationFor(role: MemberRole): NavItem[] {
  switch (role) {
    /* L'administrateur a toute la plateforme : l'administration et la
       conception en entrées directes, puis ce que voient le formateur et
       l'apprenant, regroupés en deux entrées à onglets pour ne pas
       tripler la longueur du menu. Chaque écran s'ouvre sur les données
       de l'administrateur lui-même (ses sessions, sa progression…) : il
       voit l'application exactement comme eux. */
    case "admin":
      return [
        { label: "Vue générale", href: "/accueil" },
        { label: "Organisations", href: "/organisations" },
        { label: "Catalogue", href: "/catalogue" },
        { label: "Compétences", href: "/competences" },
        { label: "Sources", href: "/sources" },
        { label: "Validation", href: "/validation" },
        { label: "Utilisateurs", href: "/utilisateurs" },
        { label: "Rapports", href: "/rapports" },
        {
          label: "Espace formateur",
          href: "/groupes",
          onglets: [
            { label: "Mes groupes", href: "/groupes" },
            { label: "Mes apprenants", href: "/apprenants" },
            { label: "Mes sessions", href: "/sessions" },
            { label: "Formations", href: "/formations" },
            { label: "Résultats", href: "/resultats" },
            { label: "Situations de travail", href: "/situations" },
            { label: "Entraide", href: "/entraide" },
            { label: "Distinctions", href: "/distinctions" },
          ],
        },
        {
          label: "Espace apprenant",
          href: "/progression",
          onglets: [
            { label: "Ma progression", href: "/progression" },
            { label: "À revoir", href: "/revision" },
            { label: "Tutorat IA", href: "/tutorat" },
            { label: "Badges", href: "/badges" },
            { label: "Classement", href: "/classement" },
            { label: "Mes certificats", href: "/certificats" },
          ],
        },
        { label: "Profil", href: "/profil" },
        { label: "Paramètres", href: "/parametres" },
      ];
    /* Le concepteur partageait la navigation de l'administrateur. C'était
       une erreur : « Utilisateurs » et « Paramètres » supposent un rôle
       `admin` (politiques profiles_select, organizations_update,
       brands_*), qu'un concepteur n'a pas. Les lui proposer menait à
       deux écrans vides. Son menu se limite donc à la chaîne de
       production pédagogique. */
    case "designer":
      return [
        { label: "Vue générale", href: "/accueil" },
        { label: "Organisations", href: "/organisations" },
        { label: "Catalogue", href: "/catalogue" },
        { label: "Compétences", href: "/competences" },
        { label: "Sources", href: "/sources" },
        { label: "Validation", href: "/validation" },
      ];
    case "trainer":
      return [
        { label: "Tableau de bord", href: "/accueil" },
        { label: "Mes groupes", href: "/groupes" },
        { label: "Mes apprenants", href: "/apprenants" },
        { label: "Mes sessions", href: "/sessions" },
        { label: "Mes formations", href: "/formations" },
        /* Le formateur crée des formations depuis la migration 0010 et
           importe ses documents depuis la 0024 : les trois boutons vivent
           sur le catalogue, qui doit donc être à portée de menu. */
        { label: "Catalogue", href: "/catalogue" },
        { label: "Résultats", href: "/resultats" },
        { label: "Entraide", href: "/entraide" },
        { label: "Situations de travail", href: "/situations" },
        { label: "Distinctions", href: "/distinctions" },
        { label: "Profil", href: "/profil" },
      ];
    case "manager":
      return [
        { label: "Tableau de bord", href: "/accueil" },
        { label: "Mon organisation", href: "/organisations" },
        { label: "Parcours attribués", href: "/formations" },
        { label: "Apprenants", href: "/apprenants" },
        { label: "Rapports", href: "/rapports" },
        { label: "Distinctions", href: "/distinctions" },
        { label: "Profil", href: "/profil" },
      ];
    case "learner":
    default:
      return [
        { label: "Accueil", href: "/accueil" },
        { label: "Catalogue", href: "/catalogue" },
        { label: "Mes formations", href: "/formations" },
        { label: "Ma progression", href: "/progression" },
        /* Tutorat IA et Entraide servent le même moment que la révision
           (« je bloque, comment je m'en sors ? ») : ils vivent sous la
           même entrée, en onglets, plutôt que d'allonger le menu. */
        {
          label: "Ma révision",
          href: "/revision",
          onglets: [
            { label: "À revoir", href: "/revision" },
            { label: "Tutorat IA", href: "/tutorat" },
            { label: "Entraide", href: "/entraide" },
          ],
        },
        { label: "Situations de travail", href: "/situations" },
        { label: "Badges", href: "/badges" },
        { label: "Classement", href: "/classement" },
        { label: "Mes certificats", href: "/certificats" },
        { label: "Mon profil", href: "/profil" },
      ];
  }
}

/** Peut créer une organisation (interface). RLS revérifie côté base. */
export function canCreateOrganization(memberships: Membership[]): boolean {
  return isEliteAdmin(memberships);
}

/** Peut gérer les membres d'une organisation donnée (interface). */
export function canManageMembers(
  memberships: Membership[],
  organizationId: string
): boolean {
  if (isEliteAdmin(memberships)) return true;
  return activeMemberships(memberships).some(
    (m) =>
      m.organization_id === organizationId &&
      (m.role === "admin" || m.role === "manager")
  );
}
