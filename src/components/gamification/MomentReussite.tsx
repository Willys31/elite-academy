"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { Icone } from "@/components/icons";
import type { Recompense } from "@/lib/gamification/recompense";

/** Courbe de sortie de la charte (celle de `lever` dans globals.css). */
const COURBE = "cubic-bezier(0.22, 1, 0.36, 1)";
/** La carte se retire d'elle-même, sauf si on la survole ou la parcourt. */
const DUREE_AFFICHAGE_MS = 7000;
/** Décompte des XP : assez long pour être vu, assez court pour ne pas faire attendre. */
const DUREE_COMPTEUR_MS = 800;
const DELAI_COMPTEUR_MS = 180;

function mouvementReduit(): boolean {
  return typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** Monte de 0 à `cible`, en ralentissant à l'arrivée. */
function useCompteur(cible: number): number {
  const [valeur, setValeur] = useState(0);
  useEffect(() => {
    if (cible <= 0) return;
    if (mouvementReduit()) {
      setValeur(cible);
      return;
    }
    let image = 0;
    const debut = performance.now() + DELAI_COMPTEUR_MS;
    const pas = (t: number) => {
      const p = Math.min(1, Math.max(0, (t - debut) / DUREE_COMPTEUR_MS));
      setValeur(Math.round(cible * (1 - Math.pow(1 - p, 3))));
      if (p < 1) image = requestAnimationFrame(pas);
    };
    image = requestAnimationFrame(pas);
    return () => cancelAnimationFrame(image);
  }, [cible]);
  return valeur;
}

/**
 * Moment de réussite : ce que l'apprenant vient de gagner (XP, niveau
 * franchi, badges), au moment où il le gagne.
 *
 * Mouvement (philosophie d'Emil Kowalski, skill `animate`) :
 * - geste rare (fin de leçon, QCM) : c'est là que l'interface peut se
 *   permettre de célébrer, et nulle part ailleurs ;
 * - entrée par le bas (transform + opacité, 360 ms, sortie forte),
 *   jamais depuis `scale(0)` ; sortie par le même chemin en 200 ms ;
 * - les XP défilent jusqu'au total, en chiffres tabulaires dont la
 *   largeur est réservée d'avance : rien ne bouge autour ;
 * - niveau et badges entrent l'un après l'autre (70 ms d'écart), le
 *   pictogramme émet une seule onde ;
 * - mouvement réduit : fondu seul, valeur finale directe.
 *
 * Remonter le composant avec `key={recompense.id}` rejoue le moment.
 */
export function MomentReussite({ recompense }: { recompense: Recompense }) {
  const [present, setPresent] = useState(true);
  const [retenue, setRetenue] = useState(false);
  const carte = useRef<HTMLDivElement>(null);
  const sortieEnCours = useRef(false);
  const xp = useCompteur(recompense.xp);

  const fermer = useCallback(() => {
    if (sortieEnCours.current) return;
    sortieEnCours.current = true;
    const el = carte.current;
    if (!el || typeof el.animate !== "function") {
      setPresent(false);
      return;
    }
    const sortie = el.animate(
      mouvementReduit()
        ? [{ opacity: 1 }, { opacity: 0 }]
        : [
            { opacity: 1, transform: "none" },
            { opacity: 0, transform: "translateY(16px)" },
          ],
      { duration: 200, easing: COURBE, fill: "forwards" }
    );
    sortie.onfinish = () => setPresent(false);
  }, []);

  useEffect(() => {
    if (retenue) return;
    const minuterie = window.setTimeout(fermer, DUREE_AFFICHAGE_MS);
    return () => window.clearTimeout(minuterie);
  }, [retenue, fermer]);

  if (!present) return null;

  const elements: Array<{ cle: string; icone: "podium" | "medaille"; titre: string; detail: string }> = [
    ...(recompense.niveau
      ? [{
          cle: "niveau",
          icone: "podium" as const,
          titre: `Niveau ${recompense.niveau.niveau} atteint`,
          detail: recompense.niveau.titre,
        }]
      : []),
    ...recompense.badges.map((b) => ({
      cle: b.cle,
      icone: "medaille" as const,
      titre: `Badge ${b.nom}`,
      detail: b.description,
    })),
  ];

  const resume = [
    recompense.titre,
    recompense.xp > 0 ? `${recompense.xp} XP gagnés` : null,
    ...elements.map((e) => e.titre),
  ]
    .filter(Boolean)
    .join(". ");

  return (
    <div
      ref={carte}
      role="status"
      aria-live="polite"
      aria-label={resume}
      onMouseEnter={() => setRetenue(true)}
      onMouseLeave={() => setRetenue(false)}
      onFocus={() => setRetenue(true)}
      onBlur={() => setRetenue(false)}
      className="succes-carte fixed inset-x-4 bottom-[calc(6.5rem+env(safe-area-inset-bottom))] z-50 rounded-2xl border border-sand-200 bg-white p-4 shadow-survol md:inset-x-auto md:right-6 md:bottom-6 md:w-[22rem]"
    >
      <div className="flex items-start gap-3">
        <span className="relative grid size-11 shrink-0 place-items-center rounded-full bg-brand-600 text-white">
          <span aria-hidden className="succes-onde absolute inset-0 rounded-full border-2 border-brand-600" />
          <Icone nom="etoile" className="size-5" />
        </span>
        <div className="min-w-0 flex-1" aria-hidden>
          <p className="truncate text-sm font-medium text-slate-600">{recompense.titre}</p>
          {recompense.xp > 0 ? (
            <p className="mt-1 flex items-baseline gap-1.5 leading-none">
              {/* Largeur réservée par la valeur finale : le décompte ne pousse rien. */}
              <span className="inline-grid text-[1.75rem] font-semibold tabular-nums tracking-[-0.03em] text-ink-950">
                <span className="invisible col-start-1 row-start-1">+{recompense.xp}</span>
                <span className="col-start-1 row-start-1">+{xp}</span>
              </span>
              <span className="text-sm font-semibold text-brand-700">XP</span>
            </p>
          ) : null}
        </div>
        <button
          type="button"
          onClick={fermer}
          aria-label="Fermer"
          className="-mr-1 -mt-1 grid size-8 shrink-0 place-items-center rounded-full text-slate-500 transition-colors duration-150 hover:bg-sand-100 hover:text-ink-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600"
        >
          <Icone nom="croix" className="size-4" />
        </button>
      </div>

      {elements.length > 0 ? (
        <ul className="mt-3 space-y-2.5 border-t border-sand-200 pt-3" aria-hidden>
          {elements.map((e, i) => (
            <li
              key={e.cle}
              className="succes-element flex items-start gap-3"
              style={{ animationDelay: `${280 + i * 70}ms` }}
            >
              <span className="grid size-8 shrink-0 place-items-center rounded-full bg-brand-50 text-brand-700">
                <Icone nom={e.icone} className="size-4" />
              </span>
              <span className="min-w-0">
                <span className="block text-sm font-semibold text-ink-900">{e.titre}</span>
                <span className="block text-xs leading-relaxed text-slate-500">{e.detail}</span>
              </span>
            </li>
          ))}
        </ul>
      ) : null}

      {recompense.badges.length > 0 || recompense.niveau ? (
        <Link
          href="/badges"
          className="mt-3 inline-flex min-h-8 items-center text-sm font-medium text-brand-700 hover:underline"
        >
          Voir mes badges et mon niveau
        </Link>
      ) : null}
    </div>
  );
}
