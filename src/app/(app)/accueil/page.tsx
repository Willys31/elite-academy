import type { Metadata } from "next";
import type { ReactNode } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getCurrentUser } from "@/lib/auth/profile";
import {
  activeMemberships,
  isEliteAdmin,
  navigationFor,
  primaryRole,
  ROLE_LABELS,
} from "@/lib/auth/roles";
import { calculerCompletion } from "@/lib/courses/progression";
import { lireTentative, questionsARevoir } from "@/lib/courses/revision";
import { STATUTS_AVEC_ACCES } from "@/lib/courses/inscriptions";
import { SESSION_STATUS_LABELS } from "@/lib/sessions/sessions";
import { lirePreferences } from "@/lib/profil/preferences";
import { libelleNiveau } from "@/lib/gamification/niveaux";
import { resumeGamification } from "@/lib/gamification/resume";
import {
  Chiffre,
  EcranTitre,
  Etiquette,
  Jauge,
  LienSobre,
  Panneau,
  PanneauLien,
  SectionTitre,
} from "@/components/app";
import { Rail } from "@/components/mobile";
import { decouperPresentation } from "@/lib/courses/presentation";
import { Icone, iconePourLien, type NomIcone } from "@/components/icons";
import CarteReprise from "@/components/ui/CarteReprise";
import { Apparition, CarteChaleur } from "@/components/graphiques";
import BadgePoussiere from "@/components/gamification/BadgePoussiere";
import { badgeParCle, PALIER_LABELS } from "@/lib/gamification/badges";

export const metadata: Metadata = { title: "Accueil" };

/** « Aucune leçon terminée », « 1 leçon terminée », « 4 leçons terminées ». */
function compteLecons(n: number): string {
  if (n === 0) return "Aucune leçon terminée";
  return `${n} leçon${n > 1 ? "s" : ""} terminée${n > 1 ? "s" : ""}`;
}

/**
 * Écran d'accueil.
 *
 * Apprenant et formateur ont chacun un vrai tableau de bord : chacun
 * répond d'abord à « que dois-je faire maintenant ? » avant de donner
 * les chiffres. Les rôles dont les écrans ne sont pas encore repris
 * gardent une vue de situation sobre — mieux vaut un écran honnête
 * qu'un tableau de bord qui simule des données.
 */
export default async function AccueilPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/connexion");

  const memberships = activeMemberships(user.memberships);
  const role = primaryRole(user.memberships);
  const prenom = user.fullName ? user.fullName.split(" ")[0] : "";

  if (role === "trainer") {
    return <VueFormateur userId={user.id} prenom={prenom} />;
  }

  if (role !== "learner") {
    return (
      <VueRoleNonApprenant
        prenom={prenom}
        role={role}
        admin={isEliteAdmin(user.memberships)}
        organisations={memberships.map((m) => ({
          id: m.organization_id,
          nom: m.organization?.name ?? "Organisation",
          role: ROLE_LABELS[m.role],
        }))}
      />
    );
  }

  const supabase = await createClient();

  const [
    { data: inscriptions },
    { data: leconsFaites },
    { data: competences },
    { count: nbCertificats },
    { data: tentatives },
  ] = await Promise.all([
    supabase
      .from("enrollments")
      .select(
        "id, status, course:courses(id, title, current_version_id, description, sector, duration_minutes)"
      )
      .eq("user_id", user.id)
      .in("status", [...STATUTS_AVEC_ACCES])
      .order("created_at", { ascending: false }),
    supabase
      .from("progress_records")
      .select("course_id, lesson_id, updated_at")
      .eq("user_id", user.id)
      .not("lesson_id", "is", null)
      .order("updated_at", { ascending: false }),
    supabase
      .from("progress_records")
      .select("mastery_level")
      .eq("user_id", user.id)
      .not("competency_id", "is", null),
    supabase
      .from("certificates")
      .select("id", { count: "exact", head: true })
      .eq("user_id", user.id)
      .eq("status", "valid"),
    supabase
      .from("attempts")
      .select("activity_id, score, submitted_at, started_at, feedback")
      .eq("user_id", user.id),
  ]);

  const lignes = (inscriptions ?? [])
    .map((i) => {
      const course = Array.isArray(i.course) ? i.course[0] : i.course;
      return course ? { statut: i.status, course } : null;
    })
    .filter(Boolean) as Array<{
    statut: string;
    course: {
      id: string;
      title: string;
      current_version_id: string | null;
      description: string | null;
      sector: string | null;
      duration_minutes: number | null;
    };
  }>;

  const enCours = lignes.filter((l) => l.statut === "active");
  const terminees = lignes.filter((l) => l.statut === "completed");

  const faitesParCours = new Map<string, number>();
  for (const p of leconsFaites ?? []) {
    faitesParCours.set(p.course_id, (faitesParCours.get(p.course_id) ?? 0) + 1);
  }

  const nbCompetencesAcquises = (competences ?? []).filter(
    (c) => c.mastery_level !== null
  ).length;

  const aRevoir = questionsARevoir((tentatives ?? []).map(lireTentative));

  /* Formation à reprendre : celle sur laquelle l'apprenant a travaillé en
     dernier, si elle est toujours en cours. Sinon, la plus récemment
     rejointe. Reprendre là où on s'est arrêté vaut mieux que présenter
     une liste dans laquelle il faut se retrouver. */
  const dernierCours = (leconsFaites ?? [])[0]?.course_id ?? null;
  const aReprendre =
    enCours.find((l) => l.course.id === dernierCours) ?? enCours[0] ?? null;

  let completionReprise = 0;
  let totalLeconsReprise = 0;
  if (aReprendre?.course.current_version_id) {
    const { data: modules } = await supabase
      .from("modules")
      .select("id")
      .eq("course_version_id", aReprendre.course.current_version_id);
    const ids = (modules ?? []).map((m) => m.id);
    if (ids.length > 0) {
      const { count } = await supabase
        .from("lessons")
        .select("id", { count: "exact", head: true })
        .in("module_id", ids);
      totalLeconsReprise = count ?? 0;
      completionReprise = calculerCompletion(
        faitesParCours.get(aReprendre.course.id) ?? 0,
        totalLeconsReprise
      );
    }
  }

  /* Leçons terminées par semaine, sur les huit dernières : la courbe de
     la carte « Ma progression ». */
  const parSemaine = compterParSemaine((leconsFaites ?? []).map((l) => l.updated_at));
  const nbLecons = (leconsFaites ?? []).length;

  /* Les autres formations : celle de la carte de reprise n'est pas répétée. */
  const autres = lignes.filter((l) => l.course.id !== aReprendre?.course.id);
  const resumeReprise = aReprendre
    ? decouperPresentation(aReprendre.course.description).intro[0]
    : undefined;

  return (
    <div>
      <EcranTitre>Bonjour{prenom ? ` ${prenom}` : ""}</EcranTitre>

      {/* ---------- Ligne 1 : l'action du jour, puis ce qui motive ----------
          Sur téléphone, l'ordre du code est l'ordre de lecture : reprendre
          d'abord, niveau et série ensuite, les autres formations après. */}
      <div className="grid grid-cols-[minmax(0,1fr)] gap-8 xl:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
        {aReprendre ? (
          <section aria-labelledby="titre-reprise" className="min-w-0">
            <Rubrique id="titre-reprise">Reprenez où vous en étiez</Rubrique>
            <CarteReprise
              titre={aReprendre.course.title}
              sousTitre={aReprendre.course.sector || "Formation en cours"}
              resume={
                resumeReprise ||
                "Reprenez à la prochaine leçon : votre progression est enregistrée à chaque étape terminée."
              }
              chiffres={chiffresReprise({
                completion: completionReprise,
                faites: faitesParCours.get(aReprendre.course.id) ?? 0,
                total: totalLeconsReprise,
                dureeMinutes: aReprendre.course.duration_minutes,
                derniereActivite:
                  (leconsFaites ?? []).find((l) => l.course_id === aReprendre.course.id)?.updated_at ?? null,
              })}
              scenes={SCENES_REPRISE}
              href={`/formations/${aReprendre.course.id}`}
              hauteur="min(30rem, calc(100svh - 12rem))"
            />
          </section>
        ) : (
          <section aria-labelledby="titre-demarrer" className="min-w-0">
            {/* Pas de formation en cours : l'action du jour dépend de la
                situation. Rien encore, réviser ce qui a coincé, ou choisir
                la suite. */}
            <Rubrique id="titre-demarrer">Pour aujourd&apos;hui</Rubrique>
            {lignes.length === 0 ? (
              <EncartSombre>
                <p className="text-[2rem] font-bold leading-[1.15] tracking-[-0.02em]">
                  Votre première formation vous attend
                </p>
                <p className="mt-4 text-sm text-white/70">
                  Parcourez le catalogue de votre organisation et inscrivez-vous à une formation publiée.
                </p>
                <BoutonEncart href="/catalogue">Parcourir le catalogue</BoutonEncart>
              </EncartSombre>
            ) : aRevoir.length > 0 ? (
              <EncartSombre>
                <p className="text-[2rem] font-bold leading-[1.15] tracking-[-0.02em]">
                  <span className="tabular-nums text-brand-300">{aRevoir.length}</span> question
                  {aRevoir.length > 1 ? "s" : ""} à revoir
                </p>
                <p className="mt-4 text-sm text-white/70">
                  Les questions manquées de vos QCM, reprises une à une : quelques minutes suffisent pour fixer ce qui a
                  coincé.
                </p>
                <BoutonEncart href="/revision">Réviser maintenant</BoutonEncart>
              </EncartSombre>
            ) : (
              <EncartSombre>
                <p className="text-[2rem] font-bold leading-[1.15] tracking-[-0.02em]">
                  Choisissez votre prochaine formation
                </p>
                <p className="mt-4 text-sm text-white/70">
                  Vos formations sont terminées. Le catalogue de votre organisation propose la suite.
                </p>
                <div className="flex flex-wrap items-center gap-x-5">
                  <BoutonEncart href="/catalogue">Parcourir le catalogue</BoutonEncart>
                  <Link
                    href="/rejoindre"
                    className="mt-7 inline-flex min-h-12 items-center text-sm font-medium text-white/80 underline decoration-white/30 underline-offset-4 hover:text-white"
                  >
                    Rejoindre une session en salle
                  </Link>
                </div>
              </EncartSombre>
            )}
          </section>
        )}

        <div className="min-w-0 space-y-8">
          <section aria-labelledby="titre-elan">
            <Rubrique id="titre-elan">Niveau et série</Rubrique>
            <PanneauJeu userId={user.id} />
          </section>

          {autres.length > 0 || aRevoir.length > 0 ? (
            <section aria-labelledby="titre-formations">
              <Rubrique
                id="titre-formations"
                action={
                  <div className="flex gap-2">
                    {aRevoir.length > 0 && aReprendre ? <Pilule href="/revision">Réviser · {aRevoir.length}</Pilule> : null}
                    <Pilule href="/catalogue">
                      Catalogue
                      <Icone nom="chevronBas" className="size-4 -rotate-90" epaisseur={2} />
                    </Pilule>
                  </div>
                }
              >
                {aReprendre ? "Mes autres formations" : "Mes formations"}
              </Rubrique>
              {autres.length > 0 ? (
                <ul className="divide-y divide-sand-200/70">
                  {autres.slice(0, 5).map((l) => {
                    const faites = faitesParCours.get(l.course.id) ?? 0;
                    const finie = l.statut === "completed";
                    return (
                      <li key={l.course.id} className="flex items-center gap-3 py-2.5">
                        <PastilleNoire icone={finie ? "certificat" : "livre"} />
                        <div className="min-w-0 flex-1">
                          <p className="truncate font-semibold text-ink-900">{l.course.title}</p>
                          <p className="text-xs text-slate-500">
                            <span className={finie ? "text-succes-700" : "text-brand-700"}>
                              {finie ? "Terminée" : "En cours"}
                            </span>{" "}
                            · {compteLecons(faites)}
                          </p>
                        </div>
                        <FlecheLigne
                          href={`/formations/${l.course.id}`}
                          libelle={`${finie ? "Revoir" : "Continuer"} : ${l.course.title}`}
                        />
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p className="text-sm text-slate-500">
                  {aRevoir.length} question{aRevoir.length > 1 ? "s" : ""} de vos QCM à revoir.
                </p>
              )}
            </section>
          ) : null}
        </div>
      </div>

      {/* ---------- Ligne 2 : le chemin parcouru ---------- */}
      <div className="mt-10 grid grid-cols-[minmax(0,1fr)] gap-8 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)]">
        <section aria-labelledby="titre-progression">
          <Rubrique id="titre-progression">Ma progression</Rubrique>
          <Courbe
            valeur={`${nbLecons} leçon${nbLecons > 1 ? "s" : ""}`}
            legende="terminées depuis le début"
            parSemaine={parSemaine}
            unite={["leçon", "leçons"]}
          />
        </section>

        <section aria-labelledby="titre-chiffres">
          <Rubrique id="titre-chiffres" action={<Pilule href="/progression">Détail</Pilule>}>
            Mes acquis
          </Rubrique>
          <Rail libelle="Mes acquis" grille="sm:grid-cols-3" largeur="w-[62%]" ecart="gap-3 sm:gap-4">
            <TuileAcquis
              fond="bg-brand-100"
              accent="text-brand-700"
              valeur={`${enCours.length} en cours`}
              detail={terminees.length > 0 ? `${terminees.length} terminée${terminees.length > 1 ? "s" : ""}` : "formations suivies"}
              icone="formation"
              note="Mes formations"
              href="/formations"
            />
            <TuileAcquis
              fond="bg-[#f5efe8]"
              accent="text-brand-800"
              valeur={`${nbCompetencesAcquises} compétence${nbCompetencesAcquises > 1 ? "s" : ""}`}
              detail="avec un niveau attribué"
              icone="cible"
              note="Progrès"
              href="/progression"
            />
            <TuileAcquis
              fond="bg-sand-100"
              accent="text-ink-900"
              valeur={`${nbCertificats ?? 0} certificat${(nbCertificats ?? 0) > 1 ? "s" : ""}`}
              detail="valides et vérifiables"
              icone="certificat"
              note="Certificats"
              href="/certificats"
            />
          </Rail>
        </section>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------
   Briques du tableau de bord (modèle fourni le 7 décembre 2026) :
   courbe sur fond orange pâle, tuiles pastel, tableau à pastilles
   noires, encart noir. Partagées par tous les rôles.
   ------------------------------------------------------------------ */

/** Photos du carrousel de la carte « Reprenez où vous en étiez » (photos Unsplash de l'accueil public). */
const SCENES_REPRISE = [
  { src: "/landing/photos/apprenant-1400.webp", alt: "Une apprenante souriante devant son ordinateur portable" },
  { src: "/landing/photos/organisation-1400.webp", alt: "Trois collègues qui se saluent du poing, en tenue de bureau" },
  { src: "/landing/photos/formateur-1400.webp", alt: "Une formatrice souriante qui pointe du doigt vers la suite" },
  { src: "/landing/photos/certifier-1400.webp", alt: "Une diplômée en toque qui tend son diplôme" },
];

/** « aujourd'hui », « hier », « il y a 3 j », « il y a 2 sem. » */
function depuis(iso: string | null): string {
  if (!iso) return "—";
  const jours = Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000);
  if (jours <= 0) return "Aujourd'hui";
  if (jours === 1) return "Hier";
  if (jours < 14) return `Il y a ${jours} j`;
  return `Il y a ${Math.floor(jours / 7)} sem.`;
}

/** « 45 min », « 6 h », « 2 h 30 ». */
function duree(minutes: number): string {
  if (minutes < 60) return `${minutes} min`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m ? `${h} h ${String(m).padStart(2, "0")}` : `${h} h`;
}

/** Les quatre chiffres de la carte de reprise ; le dernier ne se voit que sur la face sombre. */
function chiffresReprise({
  completion,
  faites,
  total,
  dureeMinutes,
  derniereActivite,
}: {
  completion: number;
  faites: number;
  total: number;
  dureeMinutes: number | null;
  derniereActivite: string | null;
}) {
  const reste = Math.max(total - faites, 0);
  return [
    { valeur: `${completion} %`, libelle: "Progression" },
    { valeur: total > 0 ? `${faites}/${total}` : `${faites}`, libelle: "Leçons" },
    dureeMinutes
      ? { valeur: duree(dureeMinutes), libelle: "Durée" }
      : { valeur: `${reste}`, libelle: "À faire" },
    { valeur: depuis(derniereActivite), libelle: "Dernière leçon", reposSeulement: true },
  ];
}

const NB_SEMAINES = 8;

/** Nombre d'événements par semaine (lundi), des huit dernières semaines. */
function compterParSemaine(dates: Array<string | null | undefined>): number[] {
  const debut = (d: Date) => {
    const x = new Date(d);
    x.setHours(0, 0, 0, 0);
    x.setDate(x.getDate() - ((x.getDay() + 6) % 7));
    return x.getTime();
  };
  const cetteSemaine = debut(new Date());
  const compte = Array.from({ length: NB_SEMAINES }, () => 0);
  for (const d of dates) {
    if (!d) continue;
    const ecart = Math.round((cetteSemaine - debut(new Date(d))) / (7 * 86400000));
    if (ecart >= 0 && ecart < NB_SEMAINES) compte[NB_SEMAINES - 1 - ecart] += 1;
  }
  return compte;
}

/** Titre de rubrique du tableau de bord, avec une action à droite. */
function Rubrique({ id, children, action }: { id: string; children: ReactNode; action?: ReactNode }) {
  return (
    <div className="mb-4 flex min-h-10 flex-wrap items-center justify-between gap-3">
      <h2 id={id} className="font-sans text-xl font-bold tracking-[-0.02em] text-ink-900">
        {children}
      </h2>
      {action}
    </div>
  );
}

/** Bouton-pilule gris clair (« Catalogue », « Réviser »…). */
function Pilule({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link
      href={href}
      className="inline-flex min-h-10 items-center gap-1.5 rounded-full bg-sand-100 px-4 text-sm font-medium text-ink-900 transition-colors hover:bg-sand-200"
    >
      {children}
    </Link>
  );
}

/** Carte à courbe : total, courbe des huit dernières semaines, bulle sombre
 *  sur la meilleure semaine. Pur SVG, sans bibliothèque. */
function Courbe({
  valeur,
  legende,
  parSemaine,
  unite,
}: {
  valeur: string;
  legende: string;
  parSemaine: number[];
  unite: [string, string];
}) {
  const L = 320;
  const H = 120;
  const max = Math.max(1, ...parSemaine);
  const pts = parSemaine.map((v, i) => [
    (i / (parSemaine.length - 1)) * L,
    H - 10 - (v / max) * (H - 30),
  ]);
  const ligne = pts.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`).join(" ");
  const aire = `${ligne} L${L} ${H} L0 ${H} Z`;
  const iMax = parSemaine.indexOf(Math.max(...parSemaine));
  const [xm, ym] = pts[iMax];
  const meilleure = parSemaine[iMax];

  return (
    <div className="relative overflow-hidden rounded-[1.75rem] bg-brand-50 pt-6">
      <div className="px-6">
        <p className="text-[1.75rem] font-bold tracking-[-0.02em] text-ink-950 tabular-nums">{valeur}</p>
        <p className="mt-0.5 text-sm text-slate-600">{legende}</p>
      </div>
      <div className="relative mt-4">
        <svg viewBox={`0 0 ${L} ${H}`} preserveAspectRatio="none" className="block h-36 w-full" aria-hidden>
          <path d={aire} className="fill-brand-200/50" />
          <path d={ligne} fill="none" className="stroke-brand-500" strokeWidth="2" vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
          {meilleure > 0 ? (
            <line x1={xm} x2={xm} y1={ym} y2={H} className="stroke-brand-400" strokeDasharray="3 3" vectorEffect="non-scaling-stroke" />
          ) : null}
        </svg>
        {meilleure > 0 ? (
          <>
            <span
              aria-hidden
              className="absolute size-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-brand-500 ring-4 ring-white"
              style={{ left: `${(xm / L) * 100}%`, top: `${(ym / H) * 100}%` }}
            />
            <span
              className="absolute -translate-x-1/2 -translate-y-[calc(100%+0.9rem)] whitespace-nowrap rounded-xl bg-ink-950 px-3 py-1.5 text-xs font-semibold text-white"
              style={{ left: `clamp(6rem, ${(xm / L) * 100}%, calc(100% - 6rem))`, top: `${(ym / H) * 100}%` }}
            >
              {meilleure} {meilleure > 1 ? unite[1] : unite[0]} cette semaine-là
            </span>
          </>
        ) : null}
        <div className="absolute inset-x-0 bottom-3 flex justify-between px-6 text-[11px] text-slate-500">
          <span>il y a 8 semaines</span>
          <span className="font-semibold text-ink-900">cette semaine</span>
        </div>
      </div>
    </div>
  );
}

/** Encart noir du tableau de bord, cartes au trait en décor. */
function EncartSombre({ children }: { children: ReactNode }) {
  return (
    <aside className="relative isolate overflow-hidden rounded-[1.75rem] bg-ink-950 p-7 text-white sm:p-8">
      <svg aria-hidden viewBox="0 0 200 160" className="absolute -bottom-6 -right-6 -z-10 w-56 text-white/25" fill="none" stroke="currentColor" strokeWidth="1.2">
        <rect x="60" y="20" width="120" height="150" rx="14" transform="rotate(-14 120 95)" />
        <rect x="40" y="35" width="120" height="150" rx="14" transform="rotate(-6 100 110)" />
      </svg>
      {children}
    </aside>
  );
}

/** Bouton orange arrondi de l'encart noir. */
function BoutonEncart({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link
      href={href}
      className="mt-7 inline-flex min-h-12 items-center rounded-full bg-brand-600 px-7 text-sm font-semibold text-white shadow-[0_10px_24px_-12px_rgb(200_74_28/0.8)] transition-colors hover:bg-brand-500"
    >
      {children}
    </Link>
  );
}

/** Pastille noire carrée d'une ligne de tableau. */
function PastilleNoire({ icone }: { icone: NomIcone }) {
  return (
    <span aria-hidden className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-ink-950 text-white">
      <Icone nom={icone} className="size-5" />
    </span>
  );
}

/** Flèche ronde en bout de ligne. */
function FlecheLigne({ href, libelle }: { href: string; libelle: string }) {
  return (
    <Link
      href={href}
      aria-label={libelle}
      className="inline-flex size-10 items-center justify-center rounded-full text-slate-400 transition-colors hover:bg-sand-100 hover:text-brand-600"
    >
      <Icone nom="flecheDroite" className="size-5" />
    </Link>
  );
}

/** Tuile pastel de « Mes acquis » : chiffre, précision, pastille blanche. */
function TuileAcquis({
  fond,
  accent,
  valeur,
  detail,
  icone,
  note,
  href,
}: {
  fond: string;
  accent: string;
  valeur: string;
  detail?: string;
  icone: NomIcone;
  note: string;
  href: string;
}) {
  /* Au survol (souris seulement : Tailwind v4 réserve hover: aux écrans
     qui survolent), la tuile passe en orange et la mention d'ouverture
     apparaît ; au repos, elle reste cachée. Le clavier la révèle aussi. */
  return (
    <Link
      href={href}
      className={`group flex h-full min-h-[11.5rem] flex-col justify-between rounded-[1.75rem] p-5 transition-[background-color,transform] duration-200 ease-out hover:-translate-y-0.5 hover:bg-brand-600 focus-visible:bg-brand-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 focus-visible:ring-offset-2 motion-reduce:hover:translate-y-0 ${fond}`}
    >
      <div>
        <p className="text-lg font-bold leading-tight tracking-[-0.015em] text-ink-950 transition-colors duration-200 group-hover:text-white group-focus-visible:text-white">{valeur}</p>
        {detail ? (
          <p className="mt-1 text-sm text-slate-600 transition-colors duration-200 group-hover:text-white/80 group-focus-visible:text-white/80">{detail}</p>
        ) : null}
      </div>
      <div className="mt-6 flex items-center justify-between gap-2">
        <span className="flex size-11 items-center justify-center rounded-xl bg-white text-ink-950 shadow-sm">
          <Icone nom={icone} className="size-5" epaisseur={2} />
        </span>
        <span
          aria-hidden
          className={`translate-x-[-4px] text-xs font-medium opacity-0 transition-[opacity,transform,color] duration-200 ease-out group-hover:translate-x-0 group-hover:text-white group-hover:opacity-100 group-focus-visible:translate-x-0 group-focus-visible:text-white group-focus-visible:opacity-100 motion-reduce:translate-x-0 ${accent}`}
        >
          {note} →
        </span>
      </div>
    </Link>
  );
}

/* ------------------------------------------------------------------
   Gamification de l'accueil apprenant (addendum §8.1)
   ------------------------------------------------------------------ */

/**
 * Barre de niveau global, prochain badge en cours, série de jours,
 * accès au classement. Reste discret : c'est une couche de motivation,
 * pas le cœur de l'écran.
 */
async function PanneauJeu({ userId }: { userId: string }) {
  const supabase = await createClient();
  const [resume, { data: profil }] = await Promise.all([
    resumeGamification(supabase, userId),
    supabase.from("profiles").select("preferences").eq("id", userId).maybeSingle(),
  ]);
  const prefs = lirePreferences(profil?.preferences);

  /* Dernier badge obtenu depuis moins de 14 jours : il arrive en ticket
     qui se dissout en poussière vers la jauge de niveau (une fois par
     appareil, voir BadgePoussiere). */
  const dernier = resume.obtenus[0];
  const defDernier = dernier ? badgeParCle(dernier.key) : undefined;
  const recent =
    dernier && defDernier && Date.now() - new Date(dernier.earnedAt).getTime() < 14 * 86_400_000;

  return (
    <>
    {recent && dernier && defDernier ? (
      <BadgePoussiere
        cle={`${dernier.key}:${dernier.contextKey}:${dernier.earnedAt}`}
        nom={defDernier.nom}
        description={defDernier.description}
        palier={defDernier.palier ? PALIER_LABELS[defDernier.palier] : null}
        cibleId="jauge-niveau"
      />
    ) : null}
    <Rail libelle="Niveau, prochain badge et série" grille="md:grid-cols-3 xl:grid-cols-1" largeur="w-[80%]" ecart="gap-3 md:gap-4">
      <Panneau className="h-full">
        <div className="flex items-baseline justify-between gap-3">
          <p className="text-sm font-medium text-slate-500">Niveau global</p>
          <Link href="/badges" className="text-xs font-medium text-brand-700 hover:text-brand-800">
            Mes badges
          </Link>
        </div>
        <p className="mt-1 text-xl font-semibold tracking-[-0.02em] text-ink-950">
          Niveau {resume.niveau.niveau} · {resume.niveau.titre}
        </p>
        <div id="jauge-niveau" className="mt-3 rounded-lg">
          <Jauge pourcent={resume.niveau.progressionPourcent} libelle={libelleNiveau(resume.niveau)} />
        </div>
      </Panneau>

      <Panneau className="h-full">
        <p className="text-sm font-medium text-slate-500">Prochain badge</p>
        {resume.prochain ? (
          <>
            <p className="mt-1 text-base font-semibold text-ink-900">{resume.prochain.badge.nom}</p>
            <p className="text-xs text-slate-500">{resume.prochain.badge.description}</p>
            <div className="mt-3">
              <Jauge
                pourcent={(resume.prochain.actuel / resume.prochain.cible) * 100}
                libelle={`${resume.prochain.actuel}/${resume.prochain.cible}`}
              />
            </div>
          </>
        ) : (
          <p className="mt-1 text-sm text-slate-600">Tous les badges à compteur sont obtenus.</p>
        )}
      </Panneau>

      <Panneau className="h-full">
        <div className="flex items-baseline justify-between gap-3">
          <p className="text-sm font-medium text-slate-500">Série en cours</p>
          {prefs.classement.visible ? (
            <Link href="/classement" className="text-xs font-medium text-brand-700 hover:text-brand-800">
              Voir le classement
            </Link>
          ) : null}
        </div>
        <p className="mt-1 text-xl font-semibold tracking-[-0.02em] text-ink-950">
          {resume.serieJours} jour{resume.serieJours > 1 ? "s" : ""} d&apos;affilée
        </p>
        <p className="mt-1 text-xs text-slate-500">
          {resume.serieJours === 0
            ? "Terminez une leçon ou un QCM aujourd'hui pour démarrer une série."
            : "Une leçon ou un QCM par jour suffit à la prolonger."}
        </p>
      </Panneau>
    </Rail>
    </>
  );
}

/* ------------------------------------------------------------------
   Tableau de bord du formateur
   ------------------------------------------------------------------ */

/**
 * Ce qu'un formateur veut savoir en arrivant : ai-je une session
 * ouverte en ce moment (et quel est son code, puisqu'il doit
 * l'annoncer en salle), et qu'est-ce qui est remonté depuis.
 */
async function VueFormateur({
  userId,
  prenom,
}: {
  userId: string;
  prenom: string;
}) {
  const supabase = await createClient();

  const { data: sessions } = await supabase
    .from("live_sessions")
    .select(
      "id, title, session_code, status, starts_at, created_at, course:courses(title)"
    )
    .eq("trainer_id", userId)
    .order("created_at", { ascending: false })
    .limit(30);

  const liste: SessionFormateur[] = (sessions ?? []).map((s) => {
    const course = Array.isArray(s.course) ? s.course[0] : s.course;
    return {
      id: s.id as string,
      titre: s.title as string,
      code: s.session_code as string,
      statut: s.status as string,
      formation: course?.title ?? null,
      debut: (s.starts_at as string | null) ?? null,
      date: (s.starts_at as string) ?? (s.created_at as string),
    };
  });

  const idsSessions = liste.map((s) => s.id);

  const [{ data: participations }, { count: alertesBlocage }, { count: nbCopies }] = await Promise.all([
    idsSessions.length > 0
      ? supabase
          .from("session_participants")
          .select("session_id, user_id")
          .in("session_id", idsSessions)
      : Promise.resolve({ data: [] as Array<Record<string, unknown>> }),
    /* Alertes de blocage (lot 18) : apprenants des formations encadrées
       dont le score de blocage atteint 0,6 — la RLS limite aux formations
       que ce formateur encadre. */
    supabase
      .from("competency_blocking_scores")
      .select("user_id", { count: "exact", head: true })
      .gte("score", 0.6),
    /* Copies de questions ouvertes en attente de note (même règle que
       l'écran Résultats : la RLS fait le tri, ses propres essais exclus). */
    supabase
      .from("attempts")
      .select("id", { count: "exact", head: true })
      .eq("status", "pending_review")
      .neq("user_id", userId),
  ]);

  const apprenantsDistincts = new Set(
    (participations ?? []).map((p) => p.user_id as string)
  ).size;
  return (
    <AffichageFormateur
      prenom={prenom}
      liste={liste}
      apprenants={apprenantsDistincts}
      alertes={alertesBlocage ?? 0}
      copies={nbCopies ?? 0}
    />
  );
}

type SessionFormateur = {
  id: string;
  titre: string;
  code: string;
  statut: string;
  formation: string | null;
  debut: string | null;
  date: string;
};

/** Mise en forme du tableau de bord formateur, sans accès aux données. */
function AffichageFormateur({
  prenom,
  liste,
  apprenants: apprenantsDistincts,
  alertes,
  copies,
}: {
  prenom: string;
  liste: SessionFormateur[];
  apprenants: number;
  alertes: number;
  copies: number;
}) {
  const ouvertes = liste.filter((s) => s.statut === "open");

  /* Une seule carte « pour aujourd'hui » : la session ouverte, sinon la
     prochaine programmée, sinon ce qui attend le formateur. La session
     mise en avant n'est pas répétée dans la liste. */
  const enCours = ouvertes[0] ?? null;
  const maintenant = new Date().toISOString();
  const prochaine = enCours
    ? null
    : (liste
        .filter((s) => s.statut === "scheduled" && (!s.debut || s.debut >= maintenant))
        .sort((a, b) => (a.debut ?? "9999").localeCompare(b.debut ?? "9999"))[0] ?? null);
  const vedette = enCours ?? prochaine;
  const recentes = liste.filter((s) => s.id !== vedette?.id).slice(0, 4);

  const parSemaine = compterParSemaine(liste.map((s) => s.date));
  const dateCourte = (d: string | null) =>
    d ? new Date(d).toLocaleDateString("fr-FR", { day: "numeric", month: "short" }) : "—";
  const dateLongue = (d: string | null) =>
    d
      ? new Date(d).toLocaleString("fr-FR", { weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" })
      : "date à fixer";

  return (
    <div>
      <EcranTitre>Bonjour{prenom ? ` ${prenom}` : ""}</EcranTitre>

      {/* ---------- L'action du moment et le rythme, puis le suivi ----------
          Sur grand écran, deux colonnes indépendantes : pas de vide sous la
          carte. Sur téléphone, les colonnes s'effacent (contents) et l'ordre
          de lecture devient : action, suivi, sessions, activité. */}
      <div className="flex flex-col gap-8 xl:grid xl:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] xl:items-start">
        <div className="contents xl:block xl:min-w-0 xl:space-y-8">
        <section aria-labelledby="titre-jour" className="order-1 min-w-0">
          <Rubrique id="titre-jour">Pour aujourd&apos;hui</Rubrique>
          <EncartSombre>
            {enCours ? (
              <>
                <p className="text-sm font-medium text-brand-300">
                  Session ouverte{ouvertes.length > 1 ? ` · ${ouvertes.length} en ce moment` : ""}
                </p>
                <p className="mt-2 line-clamp-2 text-[1.75rem] font-bold leading-[1.15] tracking-[-0.02em]">{enCours.titre}</p>
                {enCours.formation ? <p className="mt-1 text-sm text-white/60">{enCours.formation}</p> : null}
                <p className="mt-6 font-mono text-5xl font-semibold tracking-[0.22em]">{enCours.code}</p>
                <p className="mt-1.5 text-xs text-white/55">Code à annoncer ou à afficher en salle</p>
                <BoutonEncart href={`/sessions/${enCours.id}`}>Piloter la session</BoutonEncart>
              </>
            ) : prochaine ? (
              <>
                <p className="text-sm font-medium text-brand-300">Prochaine session · {dateLongue(prochaine.debut)}</p>
                <p className="mt-2 line-clamp-2 text-[1.75rem] font-bold leading-[1.15] tracking-[-0.02em]">{prochaine.titre}</p>
                <p className="mt-4 text-sm text-white/70">
                  Ouvrez-la le jour J : son code s&apos;affichera ici, prêt à être annoncé en salle.
                </p>
                <BoutonEncart href={`/sessions/${prochaine.id}`}>Ouvrir la fiche</BoutonEncart>
              </>
            ) : copies > 0 ? (
              <>
                <p className="text-[2rem] font-bold leading-[1.15] tracking-[-0.02em]">
                  <span className="tabular-nums text-brand-300">{copies}</span> copie{copies > 1 ? "s" : ""} à corriger
                </p>
                <p className="mt-4 text-sm text-white/70">
                  Des réponses à des questions ouvertes attendent votre note : score, niveau et points en dépendent.
                </p>
                <BoutonEncart href="/resultats/corrections">Corriger</BoutonEncart>
              </>
            ) : (
              <>
                <p className="text-[2rem] font-bold leading-[1.15] tracking-[-0.02em]">
                  Ouvrez une session{" "}
                  <span className="inline-block rounded-xl border-2 border-white/80 px-2 py-0.5 text-brand-300">en direct</span>
                </p>
                <p className="mt-4 text-sm text-white/70">
                  Les participants la rejoignent avec un code ou un QR code, et leurs réponses arrivent en temps réel.
                </p>
                <BoutonEncart href="/sessions?nouvelle=1#nouvelle">Créer une session</BoutonEncart>
              </>
            )}
          </EncartSombre>
        </section>

        {liste.length > 0 ? (
          <section aria-labelledby="titre-activite" className="order-4 min-w-0">
            <Rubrique id="titre-activite">Mon activité</Rubrique>
            <Courbe
              valeur={`${liste.length} session${liste.length > 1 ? "s" : ""}`}
              legende="animées à ce jour"
              parSemaine={parSemaine}
              unite={["session", "sessions"]}
            />
          </section>
        ) : null}
        </div>

        <div className="contents xl:block xl:min-w-0 xl:space-y-8">
          <section aria-labelledby="titre-suivi" className="order-2 min-w-0">
            <Rubrique id="titre-suivi" action={<Pilule href="/resultats">Résultats</Pilule>}>
              Mon suivi
            </Rubrique>
            <Rail libelle="Mon suivi" grille="sm:grid-cols-3" largeur="w-[62%]" ecart="gap-3 sm:gap-4">
              <TuileAcquis
                fond="bg-brand-100"
                accent="text-brand-700"
                valeur={`${apprenantsDistincts} apprenant${apprenantsDistincts > 1 ? "s" : ""}`}
                detail="rencontrés en session"
                icone="groupe"
                note="Mes apprenants"
                href="/apprenants"
              />
              <TuileAcquis
                fond="bg-[#f5efe8]"
                accent="text-brand-800"
                valeur={`${copies} copie${copies > 1 ? "s" : ""}`}
                detail={copies > 0 ? "à corriger" : "rien à corriger"}
                icone="crayon"
                note="Corrections"
                href="/resultats/corrections"
              />
              <TuileAcquis
                fond="bg-sand-100"
                accent="text-ink-900"
                valeur={`${alertes} alerte${alertes > 1 ? "s" : ""}`}
                detail={alertes > 0 ? "blocages à traiter" : "aucun blocage important"}
                icone="cible"
                note="Résultats"
                href="/resultats"
              />
            </Rail>
          </section>

          {recentes.length > 0 ? (
            <section aria-labelledby="titre-sessions" className="order-3 min-w-0">
              <Rubrique
                id="titre-sessions"
                action={
                  <Pilule href="/sessions">
                    Toutes
                    <Icone nom="chevronBas" className="size-4 -rotate-90" epaisseur={2} />
                  </Pilule>
                }
              >
                {vedette ? "Autres sessions" : "Sessions récentes"}
              </Rubrique>
              <ul className="divide-y divide-sand-200/70">
                {recentes.map((s) => {
                  const ouverte = s.statut === "open";
                  return (
                    <li key={s.id} className="flex items-center gap-3 py-2.5">
                      <PastilleNoire icone="qrcode" />
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-semibold text-ink-900">{s.titre}</p>
                        <p className="truncate text-xs text-slate-500">
                          <span className={ouverte ? "text-succes-700" : undefined}>
                            {SESSION_STATUS_LABELS[s.statut] ?? s.statut}
                          </span>
                          {" · "}
                          {dateCourte(s.date)}
                          {s.formation ? ` · ${s.formation}` : ""}
                        </p>
                      </div>
                      {ouverte ? (
                        <span className="shrink-0 font-mono text-sm font-semibold tracking-[0.14em] text-ink-900">{s.code}</span>
                      ) : null}
                      <FlecheLigne href={`/sessions/${s.id}`} libelle={`Ouvrir la session ${s.titre}`} />
                    </li>
                  );
                })}
              </ul>
            </section>
          ) : null}
        </div>
      </div>

      {/* ---------- Les créneaux, sur toute la largeur ----------
          Masqués sur téléphone : la grille y serait illisible. */}
      {liste.length > 0 ? (
        <section aria-labelledby="titre-creneaux" className="mt-10 hidden md:block">
          <Rubrique id="titre-creneaux">Mes créneaux</Rubrique>
          <Apparition className="rounded-[1.75rem] border border-sand-200 bg-white p-6">
            <p className="mb-2 text-sm text-slate-500">
              Vos {liste.length} dernières sessions, heure d&apos;Abidjan : vos habitudes et les créneaux libres.
            </p>
            <CarteChaleur
              lignes={MOMENTS}
              lignesCourtes={MOMENTS_COURTS}
              colonnes={JOURS_COURTS}
              valeurs={creneaux(liste.map((s) => s.date))}
              unite={["session", "sessions"]}
              libelle="Sessions par jour et par moment de la journée"
            />
          </Apparition>
        </section>
      ) : null}
    </div>
  );
}

const JOURS_COURTS = ["Lun", "Mar", "Mer", "Jeu", "Ven", "Sam", "Dim"];
const MOMENTS = ["Matin (avant 12 h)", "Midi (12 h – 14 h)", "Après-midi (14 h – 18 h)", "Soir (après 18 h)"];
const MOMENTS_COURTS = ["Matin", "Midi", "Ap.-midi", "Soir"];

/** Sessions par moment (lignes) et jour de la semaine (colonnes, lundi d'abord), à l'heure d'Abidjan. */
function creneaux(dates: Array<string | null>): number[][] {
  const grille = MOMENTS.map(() => JOURS_COURTS.map(() => 0));
  const fmt = new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Abidjan", weekday: "short", hour: "numeric", hour12: false });
  const rangJour: Record<string, number> = { Mon: 0, Tue: 1, Wed: 2, Thu: 3, Fri: 4, Sat: 5, Sun: 6 };
  for (const d of dates) {
    if (!d) continue;
    const parts = fmt.formatToParts(new Date(d));
    const jour = rangJour[parts.find((p) => p.type === "weekday")?.value ?? ""];
    const heure = Number(parts.find((p) => p.type === "hour")?.value ?? NaN);
    if (jour === undefined || Number.isNaN(heure)) continue;
    const moment = heure < 12 ? 0 : heure < 14 ? 1 : heure < 18 ? 2 : 3;
    grille[moment][jour] += 1;
  }
  return grille;
}

/* ------------------------------------------------------------------
   Vue des rôles dont les écrans ne sont pas encore repris
   ------------------------------------------------------------------ */

function VueRoleNonApprenant({
  prenom,
  role,
  admin,
  organisations,
}: {
  prenom: string;
  role: Parameters<typeof navigationFor>[0];
  admin: boolean;
  organisations: Array<{ id: string; nom: string; role: string }>;
}) {
  /* La navigation du rôle sert de sommaire : elle est déjà calculée
     ailleurs, autant s'en servir plutôt que de tenir une seconde liste
     qui finirait par diverger. */
  const raccourcis = navigationFor(role).filter((n) => n.href !== "/accueil");

  const FONDS = [
    ["bg-brand-100", "text-brand-700"],
    ["bg-[#f5efe8]", "text-brand-800"],
    ["bg-sand-100", "text-ink-900"],
  ] as const;
  const principaux = raccourcis.slice(0, 3);
  /* Une ligne propre à chaque espace plutôt qu'un « Ouvrir cet espace » répété. */
  const DESCRIPTIONS: Record<string, string> = {
    "/organisations": "Structures et membres",
    "/catalogue": "Formations publiées",
    "/competences": "Référentiel des compétences",
    "/utilisateurs": "Comptes et rôles",
    "/validation": "Contenus à relire",
    "/rapports": "Indicateurs et exports",
    "/sources": "Documents importés",
    "/situations": "Mises en situation",
    "/sessions": "Séances en salle",
    "/groupes": "Classes et cohortes",
    "/resultats": "Scores et blocages",
    "/apprenants": "Suivi des apprenants",
    "/formations": "Formations suivies",
    "/parametres": "Préférences du compte",
  };

  return (
    <div>
      <EcranTitre>Bonjour{prenom ? ` ${prenom}` : ""}</EcranTitre>

      {/* ---------- Ligne 1 : le rôle et trois accès principaux ---------- */}
      <div className="grid grid-cols-[minmax(0,1fr)] gap-8 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)]">
        <section aria-labelledby="titre-role">
          <Rubrique id="titre-role">Mon rôle</Rubrique>
          <div className="flex min-h-[15.5rem] flex-col justify-between rounded-[1.75rem] bg-brand-50 p-6">
            <div>
              <p className="text-[1.75rem] font-bold leading-tight tracking-[-0.02em] text-ink-950">{ROLE_LABELS[role]}</p>
              <p className="mt-1 text-sm text-slate-600">
                {admin
                  ? "Administrateur de la plateforme Elite Experience"
                  : `${organisations.length} organisation${organisations.length > 1 ? "s" : ""} rattachée${organisations.length > 1 ? "s" : ""}`}
              </p>
            </div>
            <ul className="mt-6 flex flex-wrap gap-2">
              {organisations.length === 0 ? (
                <li className="text-sm text-slate-500">Aucune organisation pour le moment.</li>
              ) : (
                organisations.map((o) => (
                  <li key={o.id} className="inline-flex min-h-9 items-center gap-2 rounded-full bg-white px-3.5 text-sm text-ink-900 shadow-sm">
                    <span className="font-semibold">{o.nom}</span>
                    <span className="text-slate-500">{o.role}</span>
                  </li>
                ))
              )}
            </ul>
          </div>
        </section>

        <section aria-labelledby="titre-acces">
          <Rubrique id="titre-acces">Accès rapides</Rubrique>
          <Rail libelle="Accès rapides" grille="sm:grid-cols-3" largeur="w-[62%]" ecart="gap-3 sm:gap-4">
            {principaux.map((r, i) => (
              <TuileAcquis
                key={r.href}
                fond={FONDS[i][0]}
                accent={FONDS[i][1]}
                valeur={r.label}
                detail={DESCRIPTIONS[r.href]}
                icone={iconePourLien(r.href)}
                note="Ouvrir"
                href={r.href}
              />
            ))}
          </Rail>
        </section>
      </div>

      {/* ---------- Ligne 2 : tous les espaces et encart sombre ---------- */}
      <div className="mt-10 grid grid-cols-[minmax(0,1fr)] gap-8 xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <section aria-labelledby="titre-espaces">
          <Rubrique id="titre-espaces">Mes espaces</Rubrique>
          <ul>
            {raccourcis.map((r) => (
              <li key={r.href} className="flex items-center gap-3 py-2.5">
                <PastilleNoire icone={iconePourLien(r.href)} />
                <Link href={r.href} className="min-w-0 flex-1 truncate font-semibold text-ink-900 hover:text-brand-700">
                  {r.label}
                </Link>
                <FlecheLigne href={r.href} libelle={`Ouvrir : ${r.label}`} />
              </li>
            ))}
          </ul>
        </section>

        <EncartSombre>
          {admin ? (
            <>
              <p className="text-[2rem] font-bold leading-[1.15] tracking-[-0.02em]">
                Concevez une{" "}
                <span className="inline-block rounded-xl border-2 border-white/80 px-2 py-0.5 text-brand-300">formation</span>
              </p>
              <p className="mt-4 text-sm text-white/70">
                Partez d&apos;un besoin ou d&apos;un document : l&apos;assistant propose le parcours, les leçons et les activités.
              </p>
              <BoutonEncart href="/catalogue/nouvelle">Nouvelle formation</BoutonEncart>
            </>
          ) : (
            <>
              <p className="text-[2rem] font-bold leading-[1.15] tracking-[-0.02em]">
                Suivez vos{" "}
                <span className="inline-block rounded-xl border-2 border-white/80 px-2 py-0.5 text-brand-300">équipes</span>
              </p>
              <p className="mt-4 text-sm text-white/70">
                Progression, compétences acquises et certificats : tout est réuni dans les rapports.
              </p>
              <BoutonEncart href={raccourcis.find((r) => r.href === "/rapports")?.href ?? raccourcis[0]?.href ?? "/profil"}>
                {raccourcis.some((r) => r.href === "/rapports") ? "Voir les rapports" : "Commencer"}
              </BoutonEncart>
            </>
          )}
        </EncartSombre>
      </div>
    </div>
  );
}
