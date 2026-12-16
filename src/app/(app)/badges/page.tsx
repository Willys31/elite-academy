import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getCurrentUser } from "@/lib/auth/profile";
import {
  badgesClassiques,
  distinctions,
  FAMILLE_LABELS,
  FAMILLES,
  type Famille,
} from "@/lib/gamification/badges";
import { resumeGamification } from "@/lib/gamification/resume";
import { CarteBadge } from "@/components/gamification/CarteBadge";
import { EcranTitre, LienSobre, Panneau, Retour, SectionTitre } from "@/components/app";
import { Rail, Repli } from "@/components/mobile";

export const metadata: Metadata = { title: "Badges" };

const STATUT_MENTION: Record<string, { libelle: string; classes: string }> = {
  pending: { libelle: "En attente de validation", classes: "bg-sand-100 text-slate-700 ring-sand-300" },
  validated: { libelle: "Validée", classes: "bg-succes-50 text-succes-700 ring-succes-200" },
  rejected: { libelle: "Refusée", classes: "bg-red-50 text-red-700 ring-red-200" },
};

/**
 * Badges de l'apprenant (addendum Gamification §8.2).
 *
 * En tête, l'encart sombre : niveau, jauge et quatre chiffres. Puis les
 * badges à portée de main, ce qu'on peut viser cette semaine. La
 * collection suit, une famille par repli. Les badges verrouillés restent
 * visibles avec leur condition et leur avancement.
 */
export default async function BadgesPage({
  searchParams,
}: {
  searchParams: Promise<{ famille?: string }>;
}) {
  const user = await getCurrentUser();
  if (!user) redirect("/connexion");

  const params = await searchParams;
  const familleFiltre = (FAMILLES as readonly string[]).includes(params.famille ?? "")
    ? (params.famille as Famille)
    : null;

  const supabase = await createClient();
  const [resume, { data: mentions }] = await Promise.all([
    resumeGamification(supabase, user.id),
    supabase
      .from("special_mentions")
      .select("id, status, comment, created_at, validated_at, badge:badges(badge_key, name, description)")
      .eq("user_id", user.id)
      .order("created_at", { ascending: false }),
  ]);

  const premiereObtention = new Map<string, string>();
  const nbParCle = new Map<string, number>();
  for (const b of resume.obtenus) {
    nbParCle.set(b.key, (nbParCle.get(b.key) ?? 0) + 1);
    const existant = premiereObtention.get(b.key);
    if (!existant || b.earnedAt < existant) premiereObtention.set(b.key, b.earnedAt);
  }

  const tousClassiques = badgesClassiques();
  const nbObtenus = tousClassiques.filter((b) => premiereObtention.has(b.key)).length;
  const nbDistinctions = resume.obtenus.filter((b) => distinctions().some((d) => d.key === b.key)).length;
  const avancement = (b: (typeof tousClassiques)[number]) =>
    b.cible && b.compteur ? Math.min(1, (resume.compteurs[b.compteur] ?? 0) / b.cible) : 0;

  /* Les prochains badges : ceux à compteur, pas encore obtenus, les plus
     avancés d'abord. C'est ce qu'on peut viser cette semaine. */
  const prochains = tousClassiques
    .filter((b) => !premiereObtention.has(b.key) && b.cible !== null && b.compteur)
    .sort((a, b) => avancement(b) - avancement(a) || (a.cible ?? 0) - (b.cible ?? 0))
    // Un badge par famille : trois objectifs variés plutôt que trois paliers voisins.
    .filter((b, i, liste) => liste.findIndex((x) => x.famille === b.famille) === i)
    .slice(0, 3);

  const niveau = resume.niveau;
  const resteXp = niveau.xpNiveauSuivant === null ? null : niveau.xpNiveauSuivant - niveau.xpTotal;

  return (
    <div>
      <Retour href="/accueil" />
      <EcranTitre
        intro="Ils récompensent votre régularité et vos réussites, sans changer vos niveaux de compétence, seule référence pour la certification."
        action={<LienSobre href="/classement">Voir le classement</LienSobre>}
      >
        Mes badges
      </EcranTitre>

      {/* ---------- Niveau et chiffres : l'encart sombre de l'écran ---------- */}
      <Panneau ton="encre">
        <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
          <div>
            <p className="text-sm text-white/65">Niveau {niveau.niveau}</p>
            <p className="mt-0.5 text-2xl font-semibold tracking-[-0.02em] text-white">{niveau.titre}</p>
          </div>
          <p className="text-sm tabular-nums text-white/65">
            {resteXp === null ? "Niveau maximal atteint" : `${resteXp} XP avant le niveau ${niveau.niveau + 1}`}
          </p>
        </div>
        <div
          role="progressbar"
          aria-label="Progression vers le niveau suivant"
          aria-valuenow={Math.round(niveau.progressionPourcent)}
          aria-valuemin={0}
          aria-valuemax={100}
          className="mt-3 h-2 overflow-hidden rounded-full bg-white/15"
        >
          <div
            className="h-full rounded-full bg-brand-500"
            style={{ width: `${Math.max(0, Math.min(100, niveau.progressionPourcent))}%` }}
          />
        </div>
        <dl className="mt-5 grid grid-cols-4 gap-2 border-t border-white/10 pt-4">
          {[
            { valeur: resume.xpTotal, libelle: "XP" },
            { valeur: `${nbObtenus}/${tousClassiques.length}`, libelle: "Badges" },
            { valeur: `${resume.serieJours} j`, libelle: "Série" },
            { valeur: nbDistinctions, libelle: nbDistinctions > 1 ? "Distinctions" : "Distinction" },
          ].map((c) => (
            <div key={c.libelle} className="flex min-w-0 flex-col-reverse">
              <dt className="truncate text-xs text-white/60">{c.libelle}</dt>
              <dd className="text-lg font-semibold tabular-nums text-white sm:text-xl">{c.valeur}</dd>
            </div>
          ))}
        </dl>
      </Panneau>

      {/* ---------- À viser ---------- */}
      {prochains.length > 0 ? (
        <section className="mt-8" aria-labelledby="titre-prochains">
          <SectionTitre>
            <span id="titre-prochains">À votre portée</span>
          </SectionTitre>
          <Rail libelle="Prochains badges" grille="md:grid-cols-3" largeur="w-[84%]">
            {prochains.map((b) => (
              <CarteBadge
                key={b.key}
                element="div"
                badge={b}
                obtenuLe={null}
                actuel={b.compteur ? (resume.compteurs[b.compteur] ?? 0) : undefined}
              />
            ))}
          </Rail>
        </section>
      ) : null}

      {/* ---------- Collection : une famille par repli ----------
          Repliées par défaut : la liste complète tenait sur plusieurs
          écrans. Une famille déjà entamée, ou demandée par ?famille=,
          s'ouvre d'elle-même. */}
      <section className="mt-8" aria-labelledby="titre-collection">
        <SectionTitre compte={tousClassiques.length}>
          <span id="titre-collection">Collection</span>
        </SectionTitre>
        <div className="space-y-3">
          {FAMILLES.filter((f) => f !== "distinction").map((f) => {
            const badges = tousClassiques
              .filter((b) => b.famille === f)
              .sort((a, b) => Number(premiereObtention.has(b.key)) - Number(premiereObtention.has(a.key)));
            if (badges.length === 0) return null;
            const obtenus = badges.filter((b) => premiereObtention.has(b.key)).length;
            return (
              <Repli key={f} titre={`${FAMILLE_LABELS[f]} · ${obtenus}/${badges.length}`} ouvert={f === familleFiltre}>
                <ul className="grid gap-3 py-1 sm:grid-cols-2 xl:grid-cols-3">
                  {badges.map((b) => (
                    <CarteBadge
                      key={b.key}
                      badge={b}
                      obtenuLe={premiereObtention.get(b.key) ?? null}
                      actuel={b.compteur ? (resume.compteurs[b.compteur] ?? 0) : undefined}
                      nbObtentions={nbParCle.get(b.key) ?? 0}
                    />
                  ))}
                </ul>
              </Repli>
            );
          })}

          <Repli
            titre={`Distinctions · ${nbDistinctions}/${distinctions().length}`}
            ouvert={familleFiltre === "distinction" || (mentions ?? []).length > 0}
          >
            <p className="mb-3 text-sm leading-relaxed text-slate-600">
              Rares et validées par un formateur : elles restent acquises même quand le classement change.
            </p>
            <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {distinctions().map((b) => (
                <CarteBadge key={b.key} badge={b} obtenuLe={premiereObtention.get(b.key) ?? null} />
              ))}
            </ul>
            {(mentions ?? []).length > 0 ? (
              <ul className="mt-4 divide-y divide-sand-100 rounded-xl border border-sand-200">
                {(mentions ?? []).map((m) => {
                  const badge = Array.isArray(m.badge) ? m.badge[0] : m.badge;
                  const statut = STATUT_MENTION[m.status as string] ?? STATUT_MENTION.pending;
                  return (
                    <li key={m.id} className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 px-4 py-3">
                      <div className="min-w-0">
                        <p className="font-medium text-ink-900">{badge?.name}</p>
                        <p className="text-xs text-slate-500">
                          Proposée le{" "}
                          {new Date(m.created_at).toLocaleDateString("fr-FR", { day: "numeric", month: "long" })}
                        </p>
                        {m.comment ? (
                          <p className="mt-1 text-sm leading-relaxed text-slate-600">« {m.comment} »</p>
                        ) : null}
                      </div>
                      <span className={`rounded-md px-2 py-0.5 text-xs font-medium ring-1 ring-inset ${statut.classes}`}>
                        {statut.libelle}
                      </span>
                    </li>
                  );
                })}
              </ul>
            ) : null}
          </Repli>
        </div>
      </section>
    </div>
  );
}
