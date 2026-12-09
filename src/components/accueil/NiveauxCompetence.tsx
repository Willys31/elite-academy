"use client";

/**
 * Les quatre niveaux de compétence, illustrés.
 *
 * - Grand écran : à gauche l'en-tête puis la liste des niveaux ; à droite
 *   une grande photo qui suit le niveau survolé ou choisi au clavier. Sans
 *   interaction, les niveaux défilent seuls, lentement, tant que la section
 *   est à l'écran (jamais si le mouvement est réduit).
 * - Téléphone et tablette : l'en-tête, puis une diapositive par niveau
 *   (photo, chiffre, nom, description, jauge) qui défilent de côté.
 */

import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { Rail } from "@/components/mobile";

const NIVEAUX = [
  {
    nom: "Fondamentaux",
    detail: "Comprendre et appliquer avec guidage",
    src: "/landing/metiers/metier-06.webp",
    alt: "Une femme et un jeune homme examinent ensemble un écran d'ordinateur.",
    position: "50% 40%",
  },
  {
    nom: "Opérationnel",
    detail: "Agir seul en situation courante",
    src: "/landing/metiers/metier-10.webp",
    alt: "Une conseillère équipée d'un casque prend des notes devant son ordinateur.",
    position: "50% 40%",
  },
  {
    nom: "Avancé",
    detail: "Analyser et traiter la complexité",
    src: "/landing/metiers/metier-08.webp",
    alt: "Un homme analyse des documents, calculatrice et ordinateur à portée de main.",
    position: "50% 40%",
  },
  {
    nom: "Elite",
    detail: "Maîtriser, améliorer, transmettre",
    src: "/landing/photos/concevoir-1400.webp",
    alt: "Une responsable explique un point à son équipe, en réunion.",
    position: "62% 50%",
  },
] as const;

const d = (ms: number) => ({ "--d": `${ms}ms` }) as CSSProperties;

/** Jauge remplie d'un quart par niveau, qui se remplit à l'apparition. */
function Jauge({
  rang,
  attenuee = false,
}: {
  rang: number;
  attenuee?: boolean;
}) {
  return (
    <span
      aria-hidden
      data-a="remplit"
      style={d(rang * 120)}
      className="mt-3.5 block h-0.75 overflow-hidden rounded-full bg-white/10"
    >
      <span
        className={`block h-full rounded-full transition-colors duration-500 ${attenuee ? "bg-(--orange)/45" : "bg-(--orange)"}`}
        style={{ width: `${(rang + 1) * 25}%` }}
      />
    </span>
  );
}

export function NiveauxCompetence({
  entete,
  debord,
}: {
  entete: ReactNode;
  debord: string;
}) {
  const [actif, setActif] = useState(0);
  const [main, setMain] = useState(false);
  const bloc = useRef<HTMLDivElement>(null);

  // Défilement automatique, seulement sur grand écran, section visible,
  // sans survol ni focus dans la liste, et si le mouvement n'est pas réduit.
  useEffect(() => {
    const el = bloc.current;
    if (!el || main) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let visible = false;
    let minuterie: number | undefined;
    const lancer = () => {
      window.clearInterval(minuterie);
      if (!visible || !window.matchMedia("(min-width: 1024px)").matches) return;
      minuterie = window.setInterval(
        () => setActif((a) => (a + 1) % NIVEAUX.length),
        4200,
      );
    };
    const obs = new IntersectionObserver(
      ([e]) => {
        visible = e.isIntersecting;
        lancer();
      },
      { threshold: 0.35 },
    );
    obs.observe(el);
    return () => {
      obs.disconnect();
      window.clearInterval(minuterie);
    };
  }, [main]);

  return (
    /* L'en-tête n'est écrit qu'une fois : sur grand écran, une grille le
       place en haut à gauche, la liste dessous et la photo à droite. */
    <div
      ref={bloc}
      className="lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,0.85fr)] lg:grid-rows-[auto_auto] lg:gap-x-20"
    >
      <div className="lg:col-start-1 lg:row-start-1 lg:self-end">{entete}</div>

      {/* ---------- Grand écran : liste à gauche, photo à droite ---------- */}
      <ol
        className="mt-12 hidden space-y-2 lg:col-start-1 lg:row-start-2 lg:block lg:self-start"
        onMouseEnter={() => setMain(true)}
        onMouseLeave={() => setMain(false)}
        onFocus={() => setMain(true)}
        onBlur={() => setMain(false)}
      >
        {NIVEAUX.map((n, i) => {
          const estActif = i === actif;
          return (
            <li key={n.nom} data-a="monte" style={d(i * 120)}>
              <button
                type="button"
                aria-pressed={estActif}
                onMouseEnter={() => setActif(i)}
                onFocus={() => setActif(i)}
                onClick={() => setActif(i)}
                className="grid w-full cursor-pointer grid-cols-[4.25rem_1fr] gap-x-5 rounded-xl py-3.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-(--orange)/60"
              >
                <span
                  className={`font-display text-[3rem] leading-[0.9] font-light whitespace-nowrap lining-nums tabular-nums transition-colors duration-500 ${estActif ? "text-(--orange)" : "text-(--orange)/40"}`}
                >
                  0{i + 1}
                </span>
                <span className="min-w-0">
                  <span
                    className={`block font-display text-[1.875rem] leading-none transition-colors duration-500 ${estActif ? "text-white" : "text-white/45"}`}
                  >
                    {n.nom}
                  </span>
                  <span
                    className={`mt-1.5 block text-[14px] transition-colors duration-500 ${estActif ? "text-white/70" : "text-white/35"}`}
                  >
                    {n.detail}
                  </span>
                  <Jauge rang={i} attenuee={!estActif} />
                </span>
              </button>
            </li>
          );
        })}
      </ol>

      <figure
        data-a="monte"
        style={d(200)}
        className="relative hidden aspect-4/5 overflow-hidden rounded-[1.75rem] lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:block lg:self-center"
      >
        {NIVEAUX.map((n, i) => (
          <img
            key={n.src}
            src={n.src}
            alt={i === actif ? n.alt : ""}
            aria-hidden={i !== actif}
            loading="lazy"
            decoding="async"
            className={`absolute inset-0 size-full object-cover transition-[opacity,scale] duration-1000 ease-out ${i === actif ? "scale-100 opacity-100" : "scale-[1.04] opacity-0"}`}
            style={{ objectPosition: n.position }}
          />
        ))}
        <div
          aria-hidden
          className="absolute inset-x-0 bottom-0 h-2/5 bg-linear-to-t from-black/70 to-transparent"
        />
        <figcaption className="absolute inset-x-7 bottom-6 flex items-baseline gap-3 text-white">
          <span className="text-[11px] tracking-[0.28em] text-white/70 uppercase">
            Niveau 0{actif + 1}
          </span>
          <span className="font-display text-[1.5rem] leading-none font-light">
            {NIVEAUX[actif].nom}
          </span>
        </figcaption>
      </figure>

      {/* ---------- Téléphone et tablette : une diapositive par niveau ---------- */}
      <div className="lg:hidden">
        <Rail
          libelle="Les quatre niveaux"
          className="mt-10"
          grille="md:grid-cols-2"
          largeur="w-[78%]"
          ecart="gap-4 md:gap-6"
          debord={debord}
        >
          {NIVEAUX.map((n, i) => (
            <div key={n.nom} data-a="monte" style={d(i * 120)}>
              <div className="relative aspect-4/5 overflow-hidden rounded-[1.25rem]">
                <img
                  src={n.src}
                  alt={n.alt}
                  loading="lazy"
                  decoding="async"
                  className="size-full object-cover"
                  style={{ objectPosition: n.position }}
                />
                <span className="absolute top-4 left-4 font-display text-[2.5rem] leading-none font-light text-white lining-nums tabular-nums [text-shadow:0_1px_12px_rgb(0_0_0/0.35)]">
                  0{i + 1}
                </span>
              </div>
              <p className="mt-5 font-display text-[1.625rem] leading-none text-white">
                {n.nom}
              </p>
              <p className="mt-1.5 text-[13.5px] text-white/60">{n.detail}</p>
              <Jauge rang={i} />
            </div>
          ))}
        </Rail>
      </div>
    </div>
  );
}
