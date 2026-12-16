import { ListeFlottante } from "@/components/public/ChampFlottant";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getCurrentUser } from "@/lib/auth/profile";
import { STATUTS_AVEC_ACCES } from "@/lib/courses/inscriptions";
import { lirePreferences } from "@/lib/profil/preferences";
import {
  classerParticipants,
  FENETRE_LABELS,
  fenetreClassement,
  fenetreValide,
  medaille,
  TAILLE_TOP,
  type Fenetre,
  type LigneClassee,
  type LigneClassement,
} from "@/lib/gamification/classement";
import { Icone } from "@/components/icons";
import { Alert } from "@/components/ui";
import { EcranTitre, LienSobre, Panneau, Retour, SectionTitre, Vide } from "@/components/app";

export const metadata: Metadata = { title: "Classement" };

const COULEUR_MEDAILLE = {
  or: "bg-or-100 text-or-700 ring-or-300",
  argent: "bg-slate-100 text-slate-700 ring-slate-300",
  bronze: "bg-bronze-100 text-bronze-700 ring-bronze-300",
} as const;

/**
 * Classement par formation (addendum Gamification §7) : Top 10, position
 * personnelle, « les 5 autour de toi », fenêtre hebdomadaire ou
 * mensuelle. Jamais global à la plateforme ; les agrégats viennent de la
 * fonction SQL `classement_formation`, qui exclut les apprenants ayant
 * masqué leur classement.
 */
export default async function ClassementPage({
  searchParams,
}: {
  searchParams: Promise<{ formation?: string; fenetre?: string }>;
}) {
  const user = await getCurrentUser();
  if (!user) redirect("/connexion");

  const params = await searchParams;
  const fenetre: Fenetre = fenetreValide(params.fenetre) ? params.fenetre : "semaine";

  const supabase = await createClient();
  const [{ data: inscriptions }, { data: profil }] = await Promise.all([
    supabase
      .from("enrollments")
      .select("course:courses(id, title)")
      .eq("user_id", user.id)
      .in("status", [...STATUTS_AVEC_ACCES])
      .order("created_at", { ascending: false }),
    supabase.from("profiles").select("preferences").eq("id", user.id).maybeSingle(),
  ]);

  const formations = (inscriptions ?? [])
    .map((i) => (Array.isArray(i.course) ? i.course[0] : i.course))
    .filter((c): c is { id: string; title: string } => Boolean(c));
  const preferences = lirePreferences(profil?.preferences);

  const formationChoisie =
    formations.find((f) => f.id === params.formation) ?? formations[0] ?? null;

  const bornes = fenetreClassement(fenetre);
  let lignes: LigneClassement[] = [];
  let erreur: string | null = null;
  if (formationChoisie) {
    const { data, error } = await supabase.rpc("classement_formation", {
      cid: formationChoisie.id,
      debut: bornes.debut,
      fin: bornes.fin,
    });
    if (error) {
      erreur =
        error.code === "42883" || error.code === "PGRST202"
          ? "Le classement n'est pas encore disponible : appliquez la migration 0013."
          : "Le classement n'a pas pu être chargé.";
    } else {
      lignes = (data ?? []).map((l: Record<string, unknown>) => ({
        user_id: String(l.user_id),
        nom_affiche: String(l.nom_affiche ?? "Apprenant"),
        xp_total: Number(l.xp_total ?? 0),
        nb_badges: Number(l.nb_badges ?? 0),
        score_moyen: l.score_moyen === null || l.score_moyen === undefined ? null : Number(l.score_moyen),
        inscrit_le: l.inscrit_le ? String(l.inscrit_le) : null,
      }));
    }
  }
  const classement = classerParticipants(lignes, user.id);

  // L'écart qui compte : avec la place juste devant, ou l'avance sur la suivante.
  const moi = classement.maPosition;
  const indexMoi = moi ? classement.classes.findIndex((l) => l.moi) : -1;
  const devant = indexMoi > 0 ? classement.classes.slice(0, indexMoi).reverse().find((l) => l.xp_total > moi!.xp_total) ?? null : null;
  const derriere = indexMoi >= 0 ? classement.classes[indexMoi + 1] ?? null : null;
  const joursRestants = Math.max(1, Math.ceil((Date.parse(bornes.fin) - Date.now()) / 86_400_000));
  const lienFenetre = (f: Fenetre) =>
    `/classement?fenetre=${f}${formationChoisie && formations.length > 1 ? `&formation=${formationChoisie.id}` : ""}`;
  const horsTop = Boolean(moi && moi.rang > TAILLE_TOP);

  return (
    <div>
      <Retour href="/accueil" />
      <EcranTitre
        intro="Les points gagnés sur la période, dans votre formation. Tout repart de zéro à chaque période."
        action={<LienSobre href="/badges">Mes badges</LienSobre>}
      >
        Classement
      </EcranTitre>

      {!preferences.classement.visible ? (
        <div className="mb-6">
          <Alert kind="info">
            Vous avez choisi de ne pas apparaître dans les classements. Vous pouvez
            consulter celui-ci, mais votre position n&apos;est pas calculée.{" "}
            <Link href="/profil" className="font-medium underline">
              Modifier dans mon profil
            </Link>
          </Alert>
        </div>
      ) : null}

      {formations.length === 0 ? (
        <Vide
          titre="Aucune formation suivie"
          texte="Le classement se fait formation par formation : inscrivez-vous à une formation pour y apparaître."
          action={<LienSobre href="/catalogue">Parcourir le catalogue</LienSobre>}
        />
      ) : (
        <>
          {/* ---------- Période et formation ---------- */}
          <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-end">
            {formations.length > 1 ? (
              <form method="get" className="flex min-w-0 flex-1 items-end gap-2">
                <input type="hidden" name="fenetre" value={fenetre} />
                <div className="min-w-0 flex-1">
                  <ListeFlottante label="Formation" icone="formation" name="formation" defaultValue={formationChoisie?.id}>
                    {formations.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.title}
                      </option>
                    ))}
                  </ListeFlottante>
                </div>
                <button type="submit" className="inline-flex min-h-11 shrink-0 items-center rounded-lg border border-sand-300 bg-white px-4 text-sm font-medium text-ink-900 hover:bg-sand-50">
                  Afficher
                </button>
              </form>
            ) : null}
            <nav aria-label="Période" className="grid shrink-0 grid-cols-2 gap-1 rounded-xl bg-sand-100 p-1 sm:inline-grid">
              {(Object.keys(FENETRE_LABELS) as Fenetre[]).map((f) => (
                <Link
                  key={f}
                  href={lienFenetre(f)}
                  aria-current={f === fenetre ? "page" : undefined}
                  className={`inline-flex min-h-10 items-center justify-center rounded-lg px-4 text-sm font-medium transition-colors duration-150 ${
                    f === fenetre ? "bg-white text-ink-900 shadow-sm" : "text-slate-600 hover:text-ink-900"
                  }`}
                >
                  {FENETRE_LABELS[f]}
                </Link>
              ))}
            </nav>
          </div>

          {erreur ? <Alert kind="error">{erreur}</Alert> : null}

          {!erreur && classement.nbParticipants === 0 ? (
            <Vide
              titre="Personne n'a encore marqué de points"
              texte={`${bornes.libelle} · Terminez une leçon ou réussissez un QCM pour ouvrir le classement.`}
            />
          ) : null}

          {!erreur && classement.nbParticipants > 0 ? (
            <>
              {/* ---------- Ma place : l'encart sombre de l'écran ---------- */}
              <Panneau ton="encre">
                <p className="text-sm text-white/65">{bornes.libelle}</p>
                <p className="truncate text-xs text-white/45">{formationChoisie?.title}</p>
                {moi ? (
                  <>
                    <p className="mt-2 flex items-baseline gap-2 text-white">
                      <span className="text-4xl font-semibold tracking-[-0.03em] tabular-nums">
                        {moi.rang}
                        <sup className="ml-0.5 text-base font-medium">{moi.rang === 1 ? "re" : "e"}</sup>
                      </span>
                      <span className="text-sm text-white/65">
                        place sur {classement.nbParticipants} · {moi.xp_total} XP
                      </span>
                    </p>
                    <p className="mt-3 text-sm text-white/80">
                      {devant
                        ? `${devant.xp_total - moi.xp_total} XP vous séparent de la ${devant.rang}${devant.rang === 1 ? "re" : "e"} place.`
                        : derriere
                          ? `En tête, avec ${moi.xp_total - derriere.xp_total} XP d'avance sur la place suivante.`
                          : "Personne d'autre n'a encore de points sur la période."}
                    </p>
                  </>
                ) : (
                  <p className="mt-2 text-lg font-semibold text-white">
                    {preferences.classement.visible
                      ? "Pas encore de points sur la période"
                      : "Votre position n'est pas calculée"}
                  </p>
                )}
                <p className="mt-4 border-t border-white/10 pt-3 text-xs text-white/55">
                  Remise à zéro {joursRestants === 1 ? "demain" : `dans ${joursRestants} jours`}
                </p>
              </Panneau>

              <div className={`mt-8 grid gap-8 ${horsTop ? "lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]" : ""}`}>
                <section aria-labelledby="titre-top">
                  <SectionTitre compte={classement.nbParticipants}>
                    <span id="titre-top">Top {TAILLE_TOP}</span>
                  </SectionTitre>
                  <Panneau flush>
                    <ol className="divide-y divide-sand-100">
                      {classement.top.map((l) => (
                        <LigneClassementItem key={l.user_id} ligne={l} />
                      ))}
                    </ol>
                  </Panneau>
                </section>

                {/* Autour de vous : seulement hors du Top, sinon la même ligne revient deux fois. */}
                {horsTop ? (
                  <section aria-labelledby="titre-autour">
                    <SectionTitre>
                      <span id="titre-autour">Autour de vous</span>
                    </SectionTitre>
                    <Panneau flush>
                      <ol className="divide-y divide-sand-100">
                        {classement.autourDeMoi.map((l) => (
                          <LigneClassementItem key={l.user_id} ligne={l} compact />
                        ))}
                      </ol>
                    </Panneau>
                  </section>
                ) : null}
              </div>
            </>
          ) : null}
        </>
      )}
    </div>
  );
}

function LigneClassementItem({ ligne, compact = false }: { ligne: LigneClassee; compact?: boolean }) {
  const m = medaille(ligne.rang);
  return (
    <li
      className={`flex items-center gap-3 px-4 py-3 ${ligne.moi ? "bg-brand-50/70" : ""}`}
      aria-current={ligne.moi ? "true" : undefined}
    >
      <span
        className={`flex size-8 shrink-0 items-center justify-center rounded-full text-sm font-semibold tabular-nums ring-1 ring-inset ${
          m ? COULEUR_MEDAILLE[m] : "bg-white text-slate-600 ring-sand-200"
        }`}
      >
        {m ? (
          <>
            <Icone nom="medaille" className="size-4" />
            <span className="sr-only">{ligne.rang}</span>
          </>
        ) : (
          ligne.rang
        )}
      </span>
      <div className="min-w-0 flex-1">
        <p className={`truncate text-sm ${ligne.moi ? "font-semibold text-brand-900" : "font-medium text-ink-900"}`}>
          {ligne.nom_affiche}
          {ligne.moi ? <span className="ml-1.5 text-xs font-normal text-brand-700">(vous)</span> : null}
        </p>
        {!compact ? (
          <p className="text-xs text-slate-500">
            {ligne.nb_badges} badge{ligne.nb_badges > 1 ? "s" : ""}
            {ligne.score_moyen !== null
              ? ` · ${ligne.score_moyen.toLocaleString("fr-FR", { maximumFractionDigits: 1 })} % de moyenne`
              : ""}
          </p>
        ) : null}
      </div>
      <span className="shrink-0 text-sm font-semibold tabular-nums text-ink-900">{ligne.xp_total} XP</span>
    </li>
  );
}
