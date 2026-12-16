import type { Bande } from "@/lib/tutorat/blocage";

/**
 * Suivi des apprenants par leur formateur — logique pure, testable.
 *
 * L'écran « Mes apprenants » répond à une question : « qui dois-je
 * appeler aujourd'hui, et pour lui parler de quoi ? ». Ce module
 * transforme les données brutes d'un apprenant en signaux lisibles
 * (décrochage, blocage, résultats faibles, absences), classés par
 * gravité, pour que le formateur sache ce qui coince avant de
 * décrocher son téléphone.
 *
 * Les signaux ne sont que des constats tirés des données : ils ne
 * jugent pas l'apprenant et ne remplacent pas l'échange.
 */

/** Une semaine sans activité : l'apprenant ralentit. */
export const JOURS_INACTIF = 7;
/** Deux semaines sans activité : il décroche. */
export const JOURS_DECROCHAGE = 14;
/** Inscrit depuis ce délai sans aucune activité : il n'a pas démarré. */
export const JOURS_DEMARRAGE = 3;
/** Maîtrise moyenne sous ce seuil : les résultats inquiètent. */
export const SCORE_FAIBLE = 50;

export interface InscriptionSuivie {
  courseId: string;
  titre: string;
  /** Statut d'inscription : active, completed, withdrawn, suspended. */
  statut: string;
  inscritLe: string;
  totalLecons: number;
  leconsTerminees: number;
}

export interface BlocageSuivi {
  competence: string;
  /** Score de blocage, de 0 à 1. */
  score: number;
  bande: Bande;
  types: string[];
}

export interface DonneesSuivi {
  inscriptions: InscriptionSuivie[];
  /** Dernière trace d'activité (leçon, QCM, maîtrise), ou null. */
  derniereActivite: string | null;
  /** Maîtrise moyenne des compétences évaluées, sur 100, ou null. */
  scoreMoyen: number | null;
  /** Compétences en alerte de blocage. */
  blocages: BlocageSuivi[];
  /** Séances clôturées où l'apprenant a été compté absent. */
  absences: number;
}

export type CleSignal =
  | "blocage"
  | "decrochage"
  | "pas_commence"
  | "inactif"
  | "score_faible"
  | "absences";

export type Gravite = 1 | 2 | 3;

export interface Signal {
  cle: CleSignal;
  gravite: Gravite;
  titre: string;
  detail: string;
}

const JOUR_MS = 24 * 60 * 60 * 1000;

/** Jours entiers écoulés depuis une date, ou null sans date. */
export function joursDepuis(date: string | null, maintenant: Date = new Date()): number | null {
  if (!date) return null;
  const t = new Date(date).getTime();
  if (Number.isNaN(t)) return null;
  return Math.max(0, Math.floor((maintenant.getTime() - t) / JOUR_MS));
}

/** Avancement d'une formation en pourcentage de leçons terminées. */
export function avancement(i: Pick<InscriptionSuivie, "totalLecons" | "leconsTerminees" | "statut">): number {
  if (i.statut === "completed") return 100;
  if (i.totalLecons <= 0) return 0;
  return Math.min(100, Math.round((i.leconsTerminees / i.totalLecons) * 100));
}

/** « 1 jour », « 12 jours ». */
function jours(n: number): string {
  return `${n} jour${n > 1 ? "s" : ""}`;
}

/**
 * Signaux d'un apprenant, du plus grave au moins grave. Une liste vide
 * veut dire : rien à signaler.
 */
export function signauxApprenant(d: DonneesSuivi, maintenant: Date = new Date()): Signal[] {
  const signaux: Signal[] = [];

  // Formations encore à suivre : ni terminées, ni abandonnées.
  const enCours = d.inscriptions.filter((i) => i.statut === "active");

  if (d.blocages.length > 0) {
    const noms = d.blocages.map((b) => b.competence);
    const critique = d.blocages.some((b) => b.bande === "critique");
    signaux.push({
      cle: "blocage",
      gravite: 3,
      titre:
        d.blocages.length === 1
          ? "Bloqué sur une compétence"
          : `Bloqué sur ${d.blocages.length} compétences`,
      detail: `${noms.slice(0, 3).join(", ")}${noms.length > 3 ? "…" : ""}${
        critique ? " — un entretien est conseillé." : "."
      }`,
    });
  }

  if (enCours.length > 0) {
    const ecart = joursDepuis(d.derniereActivite, maintenant);
    if (ecart === null) {
      const anciennete = Math.max(
        ...enCours.map((i) => joursDepuis(i.inscritLe, maintenant) ?? 0)
      );
      if (anciennete >= JOURS_DEMARRAGE) {
        signaux.push({
          cle: "pas_commence",
          gravite: 2,
          titre: "N'a pas encore commencé",
          detail: `Inscrit depuis ${jours(anciennete)}, aucune leçon ni aucun QCM.`,
        });
      }
    } else if (ecart >= JOURS_DECROCHAGE) {
      signaux.push({
        cle: "decrochage",
        gravite: 3,
        titre: "Décroche",
        detail: `Aucune activité depuis ${jours(ecart)}.`,
      });
    } else if (ecart >= JOURS_INACTIF) {
      signaux.push({
        cle: "inactif",
        gravite: 2,
        titre: "Ralentit",
        detail: `Aucune activité depuis ${jours(ecart)}.`,
      });
    }
  }

  if (d.scoreMoyen !== null && d.scoreMoyen < SCORE_FAIBLE) {
    signaux.push({
      cle: "score_faible",
      gravite: 2,
      titre: "Résultats faibles",
      detail: `Maîtrise moyenne de ${Math.round(d.scoreMoyen)} %.`,
    });
  }

  if (d.absences > 0) {
    signaux.push({
      cle: "absences",
      gravite: d.absences >= 2 ? 2 : 1,
      titre: d.absences >= 2 ? `Absent à ${d.absences} séances` : "Absent à une séance",
      detail:
        d.absences >= 2
          ? "Absences répétées aux séances en direct."
          : "Une absence à une séance en direct.",
    });
  }

  return signaux.sort((a, b) => b.gravite - a.gravite);
}

/**
 * Rang de priorité pour classer la liste : le signal le plus grave
 * d'abord, puis le nombre de signaux. 0 = rien à signaler.
 */
export function priorite(signaux: Signal[]): number {
  if (signaux.length === 0) return 0;
  return Math.max(...signaux.map((s) => s.gravite)) * 10 + signaux.length;
}

/** Ton d'affichage d'une gravité. */
export function tonGravite(g: Gravite): "alerte" | "or" | "neutre" {
  return g === 3 ? "alerte" : g === 2 ? "or" : "neutre";
}

// ------------------------------------------------------------
// Téléphone
// ------------------------------------------------------------

/**
 * Valide et normalise un numéro saisi par l'apprenant au format
 * international (E.164) : « +225 07 08 09 10 11 » → « +2250708091011 ».
 * L'indicatif est exigé : sans lui, le formateur ne peut ni appeler
 * depuis un autre pays ni ouvrir WhatsApp. Un champ vide efface le
 * numéro.
 */
export function validerTelephone(
  saisie: string
): { ok: true; valeur: string | null } | { ok: false; raison: string } {
  const brut = saisie.trim();
  if (brut === "") return { ok: true, valeur: null };
  if (!/^[+\d][\d\s.\-()/]*$/.test(brut)) {
    return { ok: false, raison: "Le numéro ne peut contenir que des chiffres, des espaces et le signe +." };
  }
  let chiffres = brut.replace(/[^\d+]/g, "");
  if (chiffres.startsWith("00")) chiffres = `+${chiffres.slice(2)}`;
  if (!chiffres.startsWith("+")) {
    return { ok: false, raison: "Ajoutez l'indicatif du pays, par exemple +225 ou +33." };
  }
  if (!/^\+[1-9]\d{6,14}$/.test(chiffres)) {
    return { ok: false, raison: "Ce numéro ne semble pas valide. Vérifiez l'indicatif et le nombre de chiffres." };
  }
  return { ok: true, valeur: chiffres };
}

/** Lien d'appel `tel:`, ou null sans numéro. */
export function lienAppel(telephone: string | null): string | null {
  if (!telephone) return null;
  const n = telephone.replace(/[^\d+]/g, "");
  return n.length >= 7 ? `tel:${n}` : null;
}

/** Lien WhatsApp (numéro international sans le +), ou null. */
export function lienWhatsApp(telephone: string | null): string | null {
  if (!telephone || !telephone.trim().startsWith("+")) return null;
  const n = telephone.replace(/\D/g, "");
  return n.length >= 7 ? `https://wa.me/${n}` : null;
}

