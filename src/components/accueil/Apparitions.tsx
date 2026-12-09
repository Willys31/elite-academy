"use client";

/**
 * Moteur des apparitions de la page d'accueil, et indicateur de chapitre.
 *
 * - Chaque élément marqué `data-a` (balayage, montée, filet) et chaque bloc
 *   `.briques` reçoit la classe `vu` quand il entre à l'écran, une seule fois.
 * - Les sections marquées `data-chapitre` alimentent l'indicateur du bord
 *   droit : numéro, nom du chapitre et jauge de lecture de la page.
 *
 * La classe `accueil-anime` est posée sur <html> par le script en ligne de
 * `ScriptApparitions`, avant le premier affichage : le contenu n'apparaît pas
 * puis ne disparaît pas pour se redévoiler.
 */

import { useEffect, useRef, useState } from "react";

export const CLASSE_ANIME = "accueil-anime";

/** Script en ligne, exécuté avant l'affichage du contenu qui le suit. */
export function ScriptApparitions() {
  const code = `(function(){try{if(matchMedia('(prefers-reduced-motion: reduce)').matches)return;var h=document.documentElement;h.classList.add('${CLASSE_ANIME}');setTimeout(function(){if(!window.__accueilPret)h.classList.remove('${CLASSE_ANIME}')},4000)}catch(e){}})();`;
  return <script dangerouslySetInnerHTML={{ __html: code }} />;
}

export function Apparitions() {
  const [chapitre, setChapitre] = useState({ rang: 1, nom: "", total: 0 });
  const jauge = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    (window as unknown as { __accueilPret?: boolean }).__accueilPret = true;
    const racine = document.querySelector(".accueil");
    if (!racine) return;

    // 1. Apparitions : une seule fois par élément.
    const cibles = racine.querySelectorAll<HTMLElement>("[data-a], .briques");
    const anime = document.documentElement.classList.contains(CLASSE_ANIME);
    let observateur: IntersectionObserver | null = null;
    if (anime) {
      // Un élément « balayé » est entièrement découpé tant qu'il n'est pas vu :
      // pour le navigateur, il n'occupe alors aucune surface à l'écran. On
      // surveille donc son conteneur, qui, lui, n'est pas découpé.
      const suivis = new Map<Element, HTMLElement[]>();
      cibles.forEach((c) => {
        const surveille = c.dataset.a === "balaye" ? (c.parentElement ?? c) : c;
        suivis.set(surveille, [...(suivis.get(surveille) ?? []), c]);
      });
      observateur = new IntersectionObserver(
        (entrees) => {
          for (const e of entrees) {
            if (e.isIntersecting) {
              suivis.get(e.target)?.forEach((c) => c.classList.add("vu"));
              observateur?.unobserve(e.target);
            }
          }
        },
        { rootMargin: "0px 0px -10% 0px", threshold: 0 },
      );
      suivis.forEach((_, surveille) => observateur!.observe(surveille));
    } else {
      cibles.forEach((c) => c.classList.add("vu"));
    }

    // 2. Indicateur de chapitre et jauge de lecture.
    const chapitres = [...racine.querySelectorAll<HTMLElement>("[data-chapitre]")];
    let demande = 0;
    function mesurer() {
      demande = 0;
      const milieu = window.innerHeight * 0.45;
      let rang = 1;
      chapitres.forEach((c, i) => {
        if (c.getBoundingClientRect().top <= milieu) rang = i + 1;
      });
      const nom = chapitres[rang - 1]?.dataset.chapitre ?? "";
      setChapitre((avant) =>
        avant.rang === rang && avant.nom === nom && avant.total === chapitres.length
          ? avant
          : { rang, nom, total: chapitres.length },
      );
      const max = document.documentElement.scrollHeight - window.innerHeight;
      const part = max > 0 ? Math.min(1, Math.max(0, window.scrollY / max)) : 0;
      if (jauge.current) jauge.current.style.transform = `scaleY(${part})`;
    }
    function planifier() {
      if (!demande) demande = requestAnimationFrame(mesurer);
    }
    mesurer();
    window.addEventListener("scroll", planifier, { passive: true });
    window.addEventListener("resize", planifier);

    return () => {
      observateur?.disconnect();
      window.removeEventListener("scroll", planifier);
      window.removeEventListener("resize", planifier);
      if (demande) cancelAnimationFrame(demande);
      // En quittant la page, le reste du site ne doit rien garder.
      document.documentElement.classList.remove(CLASSE_ANIME);
    };
  }, []);

  if (!chapitre.total) return null;
  const deux = (n: number) => String(n).padStart(2, "0");

  // Purement visuel : les titres de section portent déjà la structure.
  return (
    <div
      aria-hidden
      className="pointer-events-none fixed right-5 top-1/2 z-30 hidden -translate-y-1/2 flex-col items-center gap-4 text-[11px] font-medium uppercase tracking-[0.22em] text-[#f2f2f2] mix-blend-difference xl:flex 2xl:right-8"
    >
      <span className="[writing-mode:vertical-rl]">
        {deux(chapitre.rang)}/{deux(chapitre.total)}
      </span>
      <span className="[writing-mode:vertical-rl]">{chapitre.nom}</span>
      <span className="relative h-24 w-px bg-current/30">
        <span ref={jauge} className="jauge-remplie absolute inset-0 bg-current" style={{ transform: "scaleY(0)" }} />
      </span>
    </div>
  );
}
