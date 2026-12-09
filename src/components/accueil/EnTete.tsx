"use client";

/**
 * En-tête de la page d'accueil, sur le modèle d'eliteexperience-group.com :
 * navigation à gauche, monogramme au centre, connexion et bouton orange à
 * droite. Transparent en haut de page, blanc dès qu'on défile.
 * Sous 1024 px, la navigation passe dans un menu plein écran.
 */

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Marque } from "@/components/Marque";
import { LienTransition } from "@/components/auth/Transition";
import { Icone } from "@/components/icons";

/**
 * Sous 1024 px : un bonhomme, qui ouvre l'écran de choix (/bienvenue :
 * se connecter ou créer un compte), derrière le voile de transition.
 */
function BoutonCompte() {
  return (
    <LienTransition
      href="/bienvenue"
      aria-label="Mon compte : se connecter ou créer un compte"
      className="flex size-11 items-center justify-center rounded-full bg-(--orange-50) text-(--orange-fonce) ring-1 ring-(--orange-100) transition-colors hover:bg-(--orange-100) lg:hidden"
    >
      <Icone nom="profil" className="size-5" />
    </LienTransition>
  );
}

/**
 * Grand écran : connexion et inscription dans un seul cadre. L'inscription,
 * l'action à pousser, est en orange plein ; la connexion reste discrète.
 */
function CadreCompte() {
  return (
    <div className="hidden items-center rounded-full bg-white/75 p-1 shadow-[0_1px_2px_rgb(13_11_10/0.04)] ring-1 ring-(--trait) backdrop-blur-md lg:flex">
      <LienTransition
        href="/connexion"
        className="flex h-9 items-center whitespace-nowrap rounded-full px-4 text-[14px] font-medium text-(--encre) transition-colors hover:bg-black/4 hover:text-(--orange-fonce)"
      >
        Connexion
      </LienTransition>
      <LienTransition
        href="/inscription"
        className="flex h-9 items-center gap-1.5 whitespace-nowrap rounded-full bg-(--orange-bouton) px-4 text-[14px] font-medium text-white shadow-[0_6px_16px_-8px_rgb(200_74_28/0.8)] transition-colors hover:bg-(--orange-fonce)"
      >
        Inscription
        <Icone nom="flecheDroite" className="size-3.5" epaisseur={2.25} />
      </LienTransition>
    </div>
  );
}

const LIENS = [
  ["#parcours", "Parcours"],
  ["#methode", "La méthode"],
  ["#publics", "Pour qui"],
  ["#certificats", "Certificats"],
] as const;

/* Monogramme et nom. Sur ordinateur entre 1024 et 1280 px, le nom
   s'efface pour laisser la place à la navigation, sans retour à la ligne. */
function MarqueEnTete({ className = "" }: { className?: string }) {
  return (
    <Link href="/" aria-label="Elite Academy, accueil" className={`items-center justify-center py-2 ${className.includes("hidden") ? "" : "flex"} ${className}`}>
      <Marque className="[&_img]:size-9" texte={false} />
      <span className="ml-3 hidden whitespace-nowrap font-display text-[17px] uppercase [--approche:0.22em] [--graisse:500] text-(--encre) sm:inline lg:hidden xl:inline">
        Elite Academy
      </span>
    </Link>
  );
}

export function EnTete() {
  const [defile, setDefile] = useState(false);
  const [ouvert, setOuvert] = useState(false);
  const [section, setSection] = useState<string | null>(null);
  const bouton = useRef<HTMLButtonElement>(null);
  const premierLien = useRef<HTMLAnchorElement>(null);

  // La capsule suit la lecture : la section qui occupe le milieu de
  // l'écran est surlignée. Rien n'est surligné pendant le film.
  useEffect(() => {
    const cibles = LIENS.map(([href]) => document.getElementById(href.slice(1))).filter(
      (el): el is HTMLElement => el !== null,
    );
    const visibles = new Set<string>();
    const io = new IntersectionObserver(
      (entrees) => {
        for (const e of entrees) {
          if (e.isIntersecting) visibles.add(e.target.id);
          else visibles.delete(e.target.id);
        }
        const premier = cibles.find((c) => visibles.has(c.id));
        setSection(premier ? premier.id : null);
      },
      { rootMargin: "-45% 0px -50% 0px" },
    );
    cibles.forEach((c) => io.observe(c));
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    // Pendant le film d'ouverture, l'en-tête reste transparent : une barre
    // blanche couperait l'image. Il prend son fond une fois le film passé.
    const surDefilement = () => {
      const film = document.querySelector(".film-course");
      setDefile(film ? film.getBoundingClientRect().bottom < 72 : window.scrollY > 24);
    };
    surDefilement();
    window.addEventListener("scroll", surDefilement, { passive: true });
    return () => window.removeEventListener("scroll", surDefilement);
  }, []);

  useEffect(() => {
    if (!ouvert) return;
    premierLien.current?.focus();
    const ancien = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const clavier = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOuvert(false);
        bouton.current?.focus();
      }
    };
    const largeur = window.matchMedia("(min-width: 1024px)");
    const fermer = () => largeur.matches && setOuvert(false);
    window.addEventListener("keydown", clavier);
    largeur.addEventListener("change", fermer);
    return () => {
      document.body.style.overflow = ancien;
      window.removeEventListener("keydown", clavier);
      largeur.removeEventListener("change", fermer);
    };
  }, [ouvert]);

  const plein = defile || ouvert;

  return (
    <header
      className={`fixed inset-x-0 top-0 z-40 transition-[background-color,box-shadow] duration-300 ${
        plein ? "bg-white shadow-[0_1px_0_var(--trait)]" : "bg-transparent"
      }`}
    >
      <div className="mx-auto grid h-18 grid-cols-[1fr_auto_1fr] items-center gap-4 px-5 sm:px-8 lg:px-10 2xl:px-20">
        {/* Gauche : menu (téléphone, tablette) ou marque (ordinateur) */}
        <div className="flex min-w-0 items-center">
          <button
            ref={bouton}
            type="button"
            aria-expanded={ouvert}
            aria-controls="menu-accueil"
            onClick={() => setOuvert((o) => !o)}
            className="-ml-2.5 flex size-11 items-center justify-center rounded-full transition-colors hover:bg-black/5 lg:hidden"
          >
            <span className="sr-only">{ouvert ? "Fermer le menu" : "Ouvrir le menu"}</span>
            <span aria-hidden className="relative block h-3 w-5.5">
              <span
                className={`absolute left-0 h-px w-full bg-(--encre) transition-transform duration-300 ${
                  ouvert ? "top-1.5 rotate-45" : "top-0"
                }`}
              />
              <span
                className={`absolute left-0 h-px w-full bg-(--encre) transition-transform duration-300 ${
                  ouvert ? "top-1.5 -rotate-45" : "top-3"
                }`}
              />
            </span>
          </button>
          <MarqueEnTete className="hidden lg:flex" />
        </div>

        {/* Centre : la navigation en capsule (ordinateur), la marque sinon */}
        <MarqueEnTete className="lg:hidden" />
        <nav aria-label="Sections de la page" className="hidden lg:block">
          <ul className="flex items-center gap-0.5 rounded-full bg-white/75 p-1 shadow-[0_1px_2px_rgb(13_11_10/0.04)] ring-1 ring-(--trait) backdrop-blur-md">
            {LIENS.map(([href, libelle]) => {
              const actif = section === href.slice(1);
              return (
                <li key={href}>
                  <a
                    href={href}
                    aria-current={actif ? "location" : undefined}
                    className={`flex h-9 items-center whitespace-nowrap rounded-full px-3.5 text-[14px] font-medium transition-colors duration-200 xl:px-4 ${
                      actif
                        ? "bg-(--orange-50) text-(--orange-fonce) ring-1 ring-(--orange-100)"
                        : "text-(--encre) hover:bg-black/4 hover:text-(--orange-fonce)"
                    }`}
                  >
                    {libelle}
                  </a>
                </li>
              );
            })}
          </ul>
        </nav>

        {/* Droite : compte */}
        <div className="flex items-center justify-end">
          <CadreCompte />
          <BoutonCompte />
        </div>
      </div>

      {/* Menu mobile */}
      <div
        id="menu-accueil"
        hidden={!ouvert}
        className="h-[calc(100dvh-4.5rem)] overflow-y-auto border-t border-(--trait) bg-white px-5 pb-10 pt-6 sm:px-8 lg:hidden"
      >
        <nav aria-label="Sections de la page">
          <ul>
            {LIENS.map(([href, libelle], i) => (
              <li key={href} className="border-b border-(--trait)">
                <a
                  ref={i === 0 ? premierLien : undefined}
                  href={href}
                  onClick={() => setOuvert(false)}
                  className="flex items-baseline gap-4 py-5 font-display text-3xl text-(--encre)"
                >
                  <span className="font-sans text-[11px] font-medium tracking-[0.2em] text-(--orange-fonce)">
                    {String(i + 1).padStart(2, "0")}
                  </span>
                  {libelle}
                </a>
              </li>
            ))}
          </ul>
        </nav>
        <div className="mt-8 flex flex-col gap-3 sm:flex-row">
          <Link href="/inscription" onClick={() => setOuvert(false)} className="bouton rounded-full!">
            Créer un compte
          </Link>
          <Link href="/connexion" onClick={() => setOuvert(false)} className="bouton contour rounded-full!">
            Se connecter
          </Link>
        </div>
      </div>
    </header>
  );
}
