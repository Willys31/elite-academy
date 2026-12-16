import { describe, expect, it } from "vitest";
import {
  activeMemberships,
  canCreateOrganization,
  canManageMembers,
  entreeActive,
  hasAnyRole,
  isEliteAdmin,
  navigationFor,
  primaryRole,
  type Membership,
} from "@/lib/auth/roles";

const ORG_ELITE = "org-elite";
const ORG_A = "org-a";
const ORG_B = "org-b";

function membership(
  role: Membership["role"],
  organization_id = ORG_A,
  status = "active",
  orgType: NonNullable<Membership["organization"]>["type"] = "entreprise"
): Membership {
  return {
    organization_id,
    role,
    status,
    organization: { id: organization_id, name: "Test", type: orgType },
  };
}

const eliteAdmin = membership("admin", ORG_ELITE, "active", "elite_experience");

describe("activeMemberships", () => {
  it("ne conserve que les adhésions actives", () => {
    const list = [
      membership("learner"),
      membership("trainer", ORG_B, "suspended"),
    ];
    expect(activeMemberships(list)).toHaveLength(1);
    expect(activeMemberships(list)[0].role).toBe("learner");
  });

  it("retourne un tableau vide sans adhésion", () => {
    expect(activeMemberships([])).toEqual([]);
  });
});

describe("isEliteAdmin", () => {
  it("reconnaît l'administrateur Elite Experience", () => {
    expect(isEliteAdmin([eliteAdmin])).toBe(true);
  });

  it("refuse un admin d'une organisation ordinaire", () => {
    expect(isEliteAdmin([membership("admin")])).toBe(false);
  });

  it("refuse un membre Elite Experience non admin", () => {
    expect(
      isEliteAdmin([
        membership("trainer", ORG_ELITE, "active", "elite_experience"),
      ])
    ).toBe(false);
  });

  it("refuse une adhésion admin suspendue", () => {
    expect(
      isEliteAdmin([
        membership("admin", ORG_ELITE, "suspended", "elite_experience"),
      ])
    ).toBe(false);
  });
});

describe("primaryRole", () => {
  it("retourne learner par défaut", () => {
    expect(primaryRole([])).toBe("learner");
  });

  it("respecte la priorité admin > designer > trainer > manager > learner", () => {
    expect(primaryRole([membership("learner"), membership("trainer", ORG_B)])).toBe(
      "trainer"
    );
    expect(
      primaryRole([membership("manager"), membership("designer", ORG_B)])
    ).toBe("designer");
    expect(primaryRole([membership("learner"), eliteAdmin])).toBe("admin");
  });

  it("ignore les adhésions inactives", () => {
    expect(
      primaryRole([membership("admin", ORG_A, "archived"), membership("learner")])
    ).toBe("learner");
  });
});

describe("hasAnyRole", () => {
  it("détecte un rôle présent", () => {
    expect(hasAnyRole([membership("trainer")], ["trainer", "manager"])).toBe(true);
  });

  it("refuse un rôle absent ou inactif", () => {
    expect(hasAnyRole([membership("learner")], ["trainer"])).toBe(false);
    expect(
      hasAnyRole([membership("trainer", ORG_A, "suspended")], ["trainer"])
    ).toBe(false);
  });
});

describe("canCreateOrganization", () => {
  it("autorise uniquement l'admin Elite Experience", () => {
    expect(canCreateOrganization([eliteAdmin])).toBe(true);
    expect(canCreateOrganization([membership("admin")])).toBe(false);
    expect(canCreateOrganization([membership("manager")])).toBe(false);
    expect(canCreateOrganization([])).toBe(false);
  });
});

describe("canManageMembers", () => {
  it("autorise l'admin Elite Experience sur toute organisation", () => {
    expect(canManageMembers([eliteAdmin], ORG_B)).toBe(true);
  });

  it("autorise l'admin et le manager de l'organisation concernée", () => {
    expect(canManageMembers([membership("admin", ORG_A)], ORG_A)).toBe(true);
    expect(canManageMembers([membership("manager", ORG_A)], ORG_A)).toBe(true);
  });

  it("refuse sur une autre organisation", () => {
    expect(canManageMembers([membership("admin", ORG_A)], ORG_B)).toBe(false);
  });

  it("refuse les rôles trainer, designer et learner", () => {
    expect(canManageMembers([membership("trainer", ORG_A)], ORG_A)).toBe(false);
    expect(canManageMembers([membership("designer", ORG_A)], ORG_A)).toBe(false);
    expect(canManageMembers([membership("learner", ORG_A)], ORG_A)).toBe(false);
  });
});

describe("navigationFor", () => {
  it("fournit une navigation par rôle conforme à la spécification UX", () => {
    expect(navigationFor("learner").map((n) => n.label)).toContain(
      "Ma révision"
    );
    expect(navigationFor("trainer").map((n) => n.label)).toContain(
      "Mes sessions"
    );
    expect(navigationFor("admin").map((n) => n.label)).toContain("Validation");
    expect(navigationFor("manager").map((n) => n.label)).toContain("Rapports");
  });

  it("réserve Utilisateurs et Paramètres à l'administrateur", () => {
    // Ces deux écrans exigent le rôle `admin` en base : les proposer au
    // concepteur ne lui donnerait que des écrans vides.
    const concepteur = navigationFor("designer").map((n) => n.label);
    expect(concepteur).not.toContain("Utilisateurs");
    expect(concepteur).not.toContain("Paramètres");

    const administrateur = navigationFor("admin").map((n) => n.label);
    expect(administrateur).toContain("Utilisateurs");
    expect(administrateur).toContain("Paramètres");
  });

  it("garde au concepteur toute la chaîne de production pédagogique", () => {
    const concepteur = navigationFor("designer").map((n) => n.label);
    for (const ecran of ["Catalogue", "Compétences", "Sources", "Validation"]) {
      expect(concepteur).toContain(ecran);
    }
  });

  it("donne à l'administrateur les écrans du formateur et de l'apprenant", () => {
    const admin = navigationFor("admin");
    const formateur = admin.find((n) => n.label === "Espace formateur");
    const apprenant = admin.find((n) => n.label === "Espace apprenant");
    expect(formateur?.onglets?.map((o) => o.href)).toEqual(
      expect.arrayContaining([
        "/groupes",
        "/sessions",
        "/formations",
        "/resultats",
        "/situations",
        "/entraide",
        "/distinctions",
      ])
    );
    expect(apprenant?.onglets?.map((o) => o.href)).toEqual(
      expect.arrayContaining([
        "/progression",
        "/revision",
        "/tutorat",
        "/badges",
        "/classement",
        "/certificats",
      ])
    );
    // Chaque groupe s'ouvre sur son premier onglet.
    expect(formateur?.href).toBe(formateur?.onglets?.[0].href);
    expect(apprenant?.href).toBe(apprenant?.onglets?.[0].href);
    // Et il garde toute l'administration et la conception.
    const labels = admin.map((n) => n.label);
    for (const ecran of [
      "Organisations",
      "Catalogue",
      "Compétences",
      "Sources",
      "Validation",
      "Utilisateurs",
      "Rapports",
      "Paramètres",
    ]) {
      expect(labels).toContain(ecran);
    }
  });

  it("mène le formateur au catalogue, d'où partent l'import et la création", () => {
    expect(navigationFor("trainer").map((n) => n.label)).toContain("Catalogue");
  });

  it("ne laisse plus aucune entrée de menu sans écran", () => {
    // Les trois derniers écrans manquants (/utilisateurs, /parametres,
    // /rapports) tombaient sur la page « Écran en préparation ».
    const ECRANS_LIVRES = [
      "/accueil",
      "/organisations",
      "/catalogue",
      "/competences",
      "/sources",
      "/validation",
      "/utilisateurs",
      "/rapports",
      "/parametres",
      "/groupes",
      // Suivi des apprenants par leur formateur (16/12/2026)
      "/apprenants",
      "/sessions",
      "/formations",
      "/resultats",
      "/profil",
      "/progression",
      "/revision",
      "/certificats",
      // Lot 14 – gamification
      "/badges",
      "/classement",
      "/distinctions",
      // Lot 15 – entraide
      "/entraide",
      // Lot 16 – situations de travail
      "/situations",
      // Lot 18 – tutorat IA
      "/tutorat",
    ];
    for (const role of ["admin", "designer", "trainer", "manager", "learner"] as const) {
      for (const item of navigationFor(role)) {
        expect(ECRANS_LIVRES).toContain(item.href);
        for (const onglet of item.onglets ?? []) {
          expect(ECRANS_LIVRES).toContain(onglet.href);
        }
      }
    }
  });

  it("regroupe Tutorat IA et Entraide sous « Ma révision » pour l'apprenant", () => {
    const nav = navigationFor("learner");
    const hrefs = nav.map((n) => n.href);
    expect(hrefs).not.toContain("/tutorat");
    expect(hrefs).not.toContain("/entraide");

    const revision = nav.find((n) => n.href === "/revision");
    expect(revision?.onglets?.map((o) => o.href)).toEqual([
      "/revision",
      "/tutorat",
      "/entraide",
    ]);
  });

  it("garde « Ma révision » active sur les écrans regroupés", () => {
    const revision = navigationFor("learner").find((n) => n.href === "/revision")!;
    expect(entreeActive(revision, "/revision")).toBe(true);
    expect(entreeActive(revision, "/tutorat/exercice/abc")).toBe(true);
    expect(entreeActive(revision, "/entraide/nouveau")).toBe(true);
    expect(entreeActive(revision, "/progression")).toBe(false);
    // Un préfixe commun ne suffit pas : /revisions n'est pas /revision.
    expect(entreeActive(revision, "/revisions")).toBe(false);
  });

  it("laisse l'entraide en entrée directe au formateur", () => {
    const entraide = navigationFor("trainer").find((n) => n.href === "/entraide");
    expect(entraide).toBeDefined();
    expect(entraide?.onglets).toBeUndefined();
  });

  it("chaque élément possède un chemin absolu", () => {
    for (const role of ["admin", "designer", "trainer", "manager", "learner"] as const) {
      for (const item of navigationFor(role)) {
        expect(item.href.startsWith("/")).toBe(true);
      }
    }
  });
});
