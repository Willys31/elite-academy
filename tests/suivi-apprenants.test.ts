import { describe, expect, it } from "vitest";
import {
  avancement,
  joursDepuis,
  lienAppel,
  lienWhatsApp,
  priorite,
  signauxApprenant,
  validerTelephone,
  type DonneesSuivi,
} from "@/lib/apprenants/suivi";

const MAINTENANT = new Date("2026-12-16T12:00:00Z");
const ilYa = (jours: number) => new Date(MAINTENANT.getTime() - jours * 86_400_000).toISOString();

function donnees(partiel: Partial<DonneesSuivi> = {}): DonneesSuivi {
  return {
    inscriptions: [
      { courseId: "c-1", titre: "Accueil client", statut: "active", inscritLe: ilYa(30), totalLecons: 10, leconsTerminees: 4 },
    ],
    derniereActivite: ilYa(1),
    scoreMoyen: 72,
    blocages: [],
    absences: 0,
    ...partiel,
  };
}

describe("joursDepuis", () => {
  it("compte les jours entiers écoulés", () => {
    expect(joursDepuis(ilYa(3), MAINTENANT)).toBe(3);
    expect(joursDepuis(null, MAINTENANT)).toBeNull();
    expect(joursDepuis("pas une date", MAINTENANT)).toBeNull();
  });
});

describe("avancement", () => {
  it("rapporte les leçons terminées au total", () => {
    expect(avancement({ statut: "active", totalLecons: 10, leconsTerminees: 4 })).toBe(40);
  });
  it("vaut 100 pour une formation terminée, 0 sans leçon", () => {
    expect(avancement({ statut: "completed", totalLecons: 10, leconsTerminees: 2 })).toBe(100);
    expect(avancement({ statut: "active", totalLecons: 0, leconsTerminees: 0 })).toBe(0);
  });
});

describe("signauxApprenant", () => {
  it("ne signale rien pour un apprenant actif aux bons résultats", () => {
    const s = signauxApprenant(donnees(), MAINTENANT);
    expect(s).toEqual([]);
    expect(priorite(s)).toBe(0);
  });

  it("distingue ralentissement et décrochage", () => {
    expect(signauxApprenant(donnees({ derniereActivite: ilYa(8) }), MAINTENANT)[0].cle).toBe("inactif");
    expect(signauxApprenant(donnees({ derniereActivite: ilYa(20) }), MAINTENANT)[0].cle).toBe("decrochage");
  });

  it("repère l'inscrit qui n'a jamais commencé, après un délai", () => {
    const jamais = donnees({ derniereActivite: null });
    expect(signauxApprenant(jamais, MAINTENANT)[0].cle).toBe("pas_commence");
    const recent = donnees({
      derniereActivite: null,
      inscriptions: [{ courseId: "c-1", titre: "F", statut: "active", inscritLe: ilYa(1), totalLecons: 5, leconsTerminees: 0 }],
    });
    expect(signauxApprenant(recent, MAINTENANT)).toEqual([]);
  });

  it("ne reproche pas l'inactivité à qui a terminé ses formations", () => {
    const fini = donnees({
      derniereActivite: ilYa(60),
      inscriptions: [{ courseId: "c-1", titre: "F", statut: "completed", inscritLe: ilYa(90), totalLecons: 5, leconsTerminees: 5 }],
    });
    expect(signauxApprenant(fini, MAINTENANT)).toEqual([]);
  });

  it("place le blocage en tête et nomme les compétences", () => {
    const s = signauxApprenant(
      donnees({
        scoreMoyen: 40,
        absences: 1,
        blocages: [{ competence: "Gérer une réclamation", score: 0.85, bande: "critique", types: ["methodologique"] }],
      }),
      MAINTENANT
    );
    expect(s.map((x) => x.cle)).toEqual(["blocage", "score_faible", "absences"]);
    expect(s[0].detail).toContain("Gérer une réclamation");
    expect(s[0].detail).toContain("entretien");
    expect(priorite(s)).toBe(33);
  });

  it("aggrave les absences répétées", () => {
    expect(signauxApprenant(donnees({ absences: 1 }), MAINTENANT)[0].gravite).toBe(1);
    expect(signauxApprenant(donnees({ absences: 3 }), MAINTENANT)[0].gravite).toBe(2);
  });
});

describe("validerTelephone", () => {
  it("normalise un numéro international", () => {
    expect(validerTelephone("+225 07 08 09 10 11")).toEqual({ ok: true, valeur: "+2250708091011" });
    expect(validerTelephone("0033 6 12 34 56 78")).toEqual({ ok: true, valeur: "+33612345678" });
  });
  it("efface le numéro quand le champ est vide", () => {
    expect(validerTelephone("   ")).toEqual({ ok: true, valeur: null });
  });
  it("exige l'indicatif et refuse les lettres", () => {
    expect(validerTelephone("07 08 09 10 11").ok).toBe(false);
    expect(validerTelephone("+225 abc").ok).toBe(false);
    expect(validerTelephone("+12").ok).toBe(false);
  });
});

describe("liens de contact", () => {
  it("construit les liens d'appel et WhatsApp", () => {
    expect(lienAppel("+2250708091011")).toBe("tel:+2250708091011");
    expect(lienWhatsApp("+2250708091011")).toBe("https://wa.me/2250708091011");
  });
  it("ne propose rien sans numéro exploitable", () => {
    expect(lienAppel(null)).toBeNull();
    expect(lienWhatsApp("0708091011")).toBeNull();
  });
});
