"use client";

/**
 * Transition vers les pages de compte (connexion, inscription, choix).
 *
 * Au clic, un disque orange s'ouvre depuis le bouton touché et couvre
 * l'écran, le monogramme au centre dans un médaillon blanc. La navigation
 * part dès le clic, en même temps que l'animation : la page se charge
 * pendant que le disque s'ouvre. À l'arrivée, `LeverVoile` (posé dans les
 * pages de compte) attend la fin de l'ouverture, puis fait remonter le
 * voile et découvre la page.
 *
 * Le voile vit hors de React, directement dans <body> : il survit ainsi au
 * changement de page. Garde-fous :
 *  - animation réduite demandée : navigation directe, sans voile ;
 *  - clic avec Ctrl, Cmd, Maj ou molette : comportement normal du lien
 *    (nouvel onglet…) ;
 *  - si la page n'arrive pas, le voile se retire seul après 6 s.
 */

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, type ComponentProps, type MouseEvent } from "react";

const ID = "voile-compte";
const DUREE_OUVERTURE = 520;

function animationReduite() {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function poserVoile(x: number, y: number) {
  document.getElementById(ID)?.remove();
  const voile = document.createElement("div");
  voile.id = ID;
  voile.setAttribute("aria-hidden", "true");
  const rayon = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
  Object.assign(voile.style, {
    position: "fixed",
    inset: "0",
    zIndex: "100",
    display: "grid",
    placeItems: "center",
    background: "#e85a2b",
    clipPath: `circle(0px at ${x}px ${y}px)`,
    transition: `clip-path ${DUREE_OUVERTURE}ms cubic-bezier(0.7, 0, 0.2, 1)`,
    pointerEvents: "all",
  } satisfies Partial<CSSStyleDeclaration>);
  voile.innerHTML =
    '<span style="display:grid;place-items:center;width:88px;height:88px;border-radius:999px;background:#fff;box-shadow:0 20px 50px -20px rgb(13 11 10/.45);opacity:0;transform:scale(.8);transition:opacity .3s .25s,transform .45s .25s cubic-bezier(.16,1,.3,1)">' +
    '<img src="/marque/e-fil.png" alt="" width="48" height="48" style="width:48px;height:48px"></span>';
  document.body.appendChild(voile);
  // Deux images d'affichage : le point de départ doit être peint avant l'ouverture.
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      voile.style.clipPath = `circle(${Math.ceil(rayon)}px at ${x}px ${y}px)`;
      const medaillon = voile.firstElementChild as HTMLElement | null;
      if (medaillon) {
        medaillon.style.opacity = "1";
        medaillon.style.transform = "none";
      }
    }),
  );
  finOuverture = performance.now() + DUREE_OUVERTURE;
  window.clearTimeout(minuterie);
  minuterie = window.setTimeout(retirerVoile, 6000);
}

let minuterie = 0;
/** Instant où le disque aura fini de s'ouvrir. */
let finOuverture = 0;

function retirerVoile() {
  const voile = document.getElementById(ID);
  if (!voile || voile.dataset.depart) return;
  // Page arrivée avant la fin de l'ouverture : on laisse le geste finir.
  const reste = finOuverture - performance.now();
  if (reste > 0) {
    window.setTimeout(retirerVoile, reste);
    return;
  }
  voile.dataset.depart = "1";
  voile.style.transition = "transform 640ms cubic-bezier(0.7, 0, 0.2, 1)";
  voile.style.transform = "translateY(-100%)";
  window.setTimeout(() => voile.remove(), 700);
}

/** Un lien qui ouvre sa page derrière le voile orange. */
export function LienTransition({ href, onClick, ...reste }: ComponentProps<typeof Link> & { href: string }) {
  const router = useRouter();
  // Le monogramme du voile est chargé d'avance : sinon, au premier clic,
  // le médaillon blanc apparaîtrait vide.
  useEffect(() => {
    const img = new window.Image();
    img.src = "/marque/e-fil.png";
  }, []);
  const surClic = (e: MouseEvent<HTMLAnchorElement>) => {
    onClick?.(e);
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    if (animationReduite()) return;
    e.preventDefault();
    const r = e.currentTarget.getBoundingClientRect();
    // Au clavier, le clic n'a pas de position : on part du centre du bouton.
    const x = e.clientX || r.left + r.width / 2;
    const y = e.clientY || r.top + r.height / 2;
    poserVoile(x, y);
    router.push(href);
  };
  return <Link href={href} onClick={surClic} {...reste} />;
}

/** À poser sur les pages d'arrivée : le voile remonte et découvre la page. */
export function LeverVoile() {
  // Le gabarit des pages de compte reste monté d'une page à l'autre :
  // c'est le changement d'adresse qui déclenche la levée.
  const chemin = usePathname();
  useEffect(() => {
    // Laisse la page se peindre une fois sous le voile avant de le lever.
    const t = window.setTimeout(retirerVoile, 120);
    return () => window.clearTimeout(t);
  }, [chemin]);
  return null;
}
