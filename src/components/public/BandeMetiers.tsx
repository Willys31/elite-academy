"use client";

/**
 * Carrousel incurvé de photos de métiers : les formations concernent tous les
 * métiers, montrés plutôt qu'énumérés.
 *
 * Les cartes défilent sans fin sur la paroi intérieure d'un cylindre : plus
 * grandes et tournées vers le centre sur les bords, plus petites au milieu.
 * Chaque carte est placée à chaque image d'animation selon sa distance au
 * centre (translation, rotation, échelle).
 *
 * - Aucun texte visible ; chaque photo garde un texte alternatif.
 * - On peut la faire glisser au doigt ou à la souris, avec élan, comme les
 *   carrousels de référence (21st.dev : « 3D Curved Carousel », « Infinite
 *   Perspective Slider »).
 * - Un bouton met en pause (WCAG 2.2.2), le survol à la souris aussi ;
 *   l'animation s'arrête d'elle-même quand la bande n'est pas à l'écran.
 * - Animation réduite : pas de défilement automatique, les cartes restent
 *   incurvées et se déplacent seulement à la main.
 *
 * Photos Unsplash (licence gratuite), 480 × 640 px, public/landing/metiers/.
 */

import { useEffect, useRef, useState } from "react";

const METIERS = [
  "Médecin en blouse blanche",
  "Réceptionniste d'hôtel à son comptoir",
  "Entrepreneuse, tablette à la main",
  "Commerçant dans sa boutique",
  "Infirmière en tenue de soin",
  "Deux collègues devant un écran d'ordinateur",
  "Cuisinier aux fourneaux",
  "Comptable vérifiant des factures",
  "Entrepreneuse en veste orange",
  "Conseillère clientèle au casque",
  "Employée de bureau à son ordinateur",
  "Entretien d'embauche",
  "Vendeuses dans une boutique de mode",
  "Assistant de direction au téléphone",
  "Cadre souriante dans son bureau",
];

/** Vitesse de défilement, en pixels par seconde. */
const VITESSE = 38;

/** Grossissement des cartes au bord de l'écran (0,28 = 28 % de plus). */
const GROSSISSEMENT = 0.28;

export function BandeMetiers() {
  const zoneRef = useRef<HTMLDivElement>(null);
  const cartesRef = useRef<Array<HTMLLIElement | null>>([]);
  const [pause, setPause] = useState(false);
  const pauseRef = useRef(false);
  const survolRef = useRef(false);

  useEffect(() => {
    pauseRef.current = pause;
  }, [pause]);

  useEffect(() => {
    const zone = zoneRef.current;
    if (!zone) return;
    const reduit = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let decalage = 0;
    let precedent = 0;
    let demande = 0;
    let visible = false;

    function placer() {
      if (!zone) return;
      const largeur = zone.clientWidth;
      // Environ 3 cartes visibles sur téléphone, 7 sur grand écran.
      const parEcran = largeur < 640 ? 3.2 : largeur < 1024 ? 5 : 7;
      const ecart = largeur < 640 ? 10 : 16;
      const carte = largeur / parEcran - ecart;
      const pas = carte + ecart;
      const total = METIERS.length * pas;
      zone.style.setProperty("--carte", `${carte}px`);
      cartesRef.current.forEach((el, i) => {
        if (!el) return;
        // Position du centre de la carte par rapport au centre de la zone,
        // ramenée dans [-total/2, total/2) pour boucler sans fin.
        let c = i * pas - decalage;
        c = ((((c + total / 2) % total) + total) % total) - total / 2;
        const u = c / (largeur / 2);
        // Les cartes grandissent vers les bords ; leur position s'écarte
        // d'autant (intégrale de l'échelle) pour garder un intervalle régulier.
        const echelle = 1 + GROSSISSEMENT * u * u;
        const x = c * (1 + (GROSSISSEMENT * u * u) / 3);
        const angle = -Math.max(-1.2, Math.min(1.2, u)) * 26;
        el.style.transform = `translate3d(${x - carte / 2}px, -50%, 0) rotateY(${angle}deg) scale(${echelle})`;
        el.style.visibility = Math.abs(x) - (carte * echelle) / 2 > largeur / 2 ? "hidden" : "";
      });
    }

    // Vitesse courante, en px/s : un lancer à la main la fait bondir, puis elle
    // revient en douceur vers le défilement automatique (ou vers l'arrêt).
    let vitesse = 0;
    let saisie: { id: number; x: number; t: number } | null = null;

    function tourner(t: number) {
      demande = 0;
      const dt = precedent ? Math.min(0.05, (t - precedent) / 1000) : 0;
      precedent = t;
      if (!saisie) {
        const cible = pauseRef.current || survolRef.current || reduit ? 0 : VITESSE;
        vitesse += (cible - vitesse) * Math.min(1, dt * 2.5);
        decalage += vitesse * dt;
      }
      placer();
      const enMouvement = !reduit || saisie || Math.abs(vitesse) > 1;
      if (visible && enMouvement) demande = requestAnimationFrame(tourner);
    }

    function relancer() {
      if (visible && !demande) {
        precedent = 0;
        demande = requestAnimationFrame(tourner);
      }
    }

    // Glisser la bande au doigt ou à la souris (le défilement vertical de la
    // page reste libre : `touch-action: pan-y`).
    function presser(e: PointerEvent) {
      if (e.button !== 0) return;
      saisie = { id: e.pointerId, x: e.clientX, t: e.timeStamp };
      vitesse = 0;
      zone?.setPointerCapture(e.pointerId);
      relancer();
    }
    function glisser(e: PointerEvent) {
      if (!saisie || e.pointerId !== saisie.id) return;
      const dx = e.clientX - saisie.x;
      const dt = Math.max(1, e.timeStamp - saisie.t) / 1000;
      decalage -= dx;
      vitesse = vitesse * 0.6 + (-dx / dt) * 0.4;
      saisie = { id: e.pointerId, x: e.clientX, t: e.timeStamp };
    }
    function lacher(e: PointerEvent) {
      if (!saisie || e.pointerId !== saisie.id) return;
      saisie = null;
      vitesse = Math.max(-2400, Math.min(2400, vitesse));
      relancer();
    }

    const observateur = new IntersectionObserver(([entree]) => {
      visible = entree.isIntersecting;
      if (visible && !reduit) relancer();
    });
    observateur.observe(zone);
    placer();
    window.addEventListener("resize", placer);
    zone.addEventListener("pointerdown", presser);
    zone.addEventListener("pointermove", glisser);
    zone.addEventListener("pointerup", lacher);
    zone.addEventListener("pointercancel", lacher);
    return () => {
      observateur.disconnect();
      window.removeEventListener("resize", placer);
      zone.removeEventListener("pointerdown", presser);
      zone.removeEventListener("pointermove", glisser);
      zone.removeEventListener("pointerup", lacher);
      zone.removeEventListener("pointercancel", lacher);
      if (demande) cancelAnimationFrame(demande);
    };
  }, []);

  return (
    <div>
      <div
        ref={zoneRef}
        onPointerEnter={(e) => (survolRef.current = e.pointerType === "mouse")}
        onPointerLeave={() => (survolRef.current = false)}
        className="relative h-[calc(var(--carte,9rem)*1.333*1.42)] cursor-grab touch-pan-y overflow-hidden select-none perspective-[1100px] active:cursor-grabbing"
      >
        <ul className="absolute inset-0 transform-3d">
          {METIERS.map((metier, i) => (
            <li
              key={metier}
              ref={(el) => {
                cartesRef.current[i] = el;
              }}
              className="absolute left-1/2 top-1/2 w-(--carte,9rem) will-change-transform"
            >
              {/* Simple <img> : fichiers WebP déjà à la bonne taille. Pas de
                  chargement différé, les photos entrent par le côté. */}
              <img
                src={`/landing/metiers/metier-${String(i + 1).padStart(2, "0")}.webp`}
                alt={metier}
                width={480}
                height={640}
                fetchPriority="low"
                decoding="async"
                draggable={false}
                className="aspect-3/4 w-full rounded-2xl object-cover shadow-[0_18px_36px_-18px_rgba(28,20,40,0.35)]"
              />
            </li>
          ))}
        </ul>
      </div>

      {/* Sous la bande, aligné sur la marge de la page : il ne couvre aucune photo. */}
      <div className="-mt-4 flex justify-end px-5 sm:px-8 lg:px-12 2xl:px-20 motion-reduce:hidden">
      <button
        type="button"
        onClick={() => setPause((p) => !p)}
        aria-pressed={pause}
        className="flex size-11 items-center justify-center rounded-full bg-white/80 text-ink-950 ring-1 ring-ink-950/10 backdrop-blur-md transition-colors hover:bg-white motion-reduce:hidden"
      >
        {pause ? (
          <svg aria-hidden viewBox="0 0 24 24" className="size-4 translate-x-px fill-current">
            <path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.5-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5Z" />
          </svg>
        ) : (
          <svg aria-hidden viewBox="0 0 24 24" className="size-4 fill-current">
            <rect x="6" y="5" width="4" height="14" rx="1.2" />
            <rect x="14" y="5" width="4" height="14" rx="1.2" />
          </svg>
        )}
        <span className="sr-only">
          {pause ? "Relancer le défilement des photos" : "Mettre en pause le défilement des photos"}
        </span>
      </button>
      </div>
    </div>
  );
}
