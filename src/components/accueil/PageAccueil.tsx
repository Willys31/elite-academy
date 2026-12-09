/**
 * Page d'accueil publique d'Elite Academy.
 *
 * - Charte : celle du groupe, eliteexperience-group.com. Le blanc domine,
 *   l'orange est la couleur secondaire (boutons, progression, icônes,
 *   bandeau d'appel), le noir intervient par touches. Cormorant et Inter.
 * - Codes d'une plateforme e-learning : cartes de cours flottantes, grille
 *   des fonctionnalités, étapes, aperçu du tableau de bord, certificat.
 *   Tout ce qui est montré existe dans l'application (données d'exemple).
 * - Apparitions d'après la référence « Architectural Platform » (Shakuro) :
 *   titres balayés, images construites par blocs, cartes qui montent.
 *
 * Composant serveur sans redirection ni métadonnées : `app/page.tsx` les
 * porte. Seuls l'en-tête, les apparitions et la bande des métiers
 * s'exécutent dans le navigateur.
 */

import "./accueil.css";
import type { CSSProperties, ReactNode } from "react";
import Image from "next/image";
import Link from "next/link";
import { Icone, type NomIcone } from "@/components/icons";
import { Marque } from "@/components/Marque";
import { BandeMetiers } from "@/components/public/BandeMetiers";
import { Apparitions, ScriptApparitions } from "./Apparitions";
import { EnTete } from "./EnTete";
import { FilmAccueil } from "./FilmAccueil";
import { CatalogueVitrine } from "./CatalogueVitrine";
import { VitrinePlateforme } from "./VitrinePlateforme";
import { NiveauxCompetence } from "./NiveauxCompetence";
import { EtapesMethode } from "./EtapesMethode";
import { Rail } from "@/components/mobile";
import { cormorant, inter } from "./polices";

/* ------------------------------------------------------------------
   Photos
   ------------------------------------------------------------------ */

/**
 * Photos d'illustration sous licence Unsplash (crédit donné dans le pied de
 * page). WebP en 760 et 1400 px de large, dans public/landing/photos/.
 */
const PHOTOS = {
  apprenant: {
    alt: "Une apprenante sourit, assise devant son ordinateur portable.",
    l: 1400,
    h: 977,
    auteur: "Makmot Robin",
  },
  formateur: {
    alt: "Une formatrice souriante montre quelque chose du doigt.",
    l: 1400,
    h: 933,
    auteur: "West Kenya Union Conference Adventist Media",
  },
  organisation: {
    alt: "Trois collègues se félicitent d'un check du poing.",
    l: 1400,
    h: 933,
    auteur: "Ninthgrid",
  },
} as const;

type NomPhoto = keyof typeof PHOTOS;

/**
 * Une photo qui se construit par blocs à son entrée à l'écran : une grille
 * de pavés de la couleur du fond la couvre, puis s'efface en escalier, du
 * coin bas gauche vers le coin haut droit.
 */
function Briques({
  nom,
  sizes,
  className = "",
  fond = "var(--blanc)",
  colonnes = 6,
  rangees = 4,
  prioritaire = false,
  position,
}: {
  nom: NomPhoto;
  /** Largeur affichée, pour que le navigateur choisisse le bon fichier. */
  sizes: string;
  /** Classes du cadre : taille, proportions, arrondi. */
  className?: string;
  /** Couleur du fond autour de l'image : les pavés la reprennent. */
  fond?: string;
  colonnes?: number;
  rangees?: number;
  prioritaire?: boolean;
  /** Cadrage de l'image (object-position). */
  position?: string;
}) {
  const p = PHOTOS[nom];
  const paves: ReactNode[] = [];
  for (let r = 0; r < rangees; r++) {
    for (let c = 0; c < colonnes; c++) {
      // Escalier du bas gauche vers le haut droit, avec un léger désordre
      // fixe pour que les marches ne soient pas parfaitement régulières.
      const delai = c * 70 + (rangees - 1 - r) * 120 + ((c * 7 + r * 3) % 4) * 30;
      paves.push(
        <span
          key={`${r}-${c}`}
          aria-hidden
          className="pave"
          style={
            {
              left: `${(c / colonnes) * 100}%`,
              top: `${(r / rangees) * 100}%`,
              width: `calc(${100 / colonnes}% + 1px)`,
              height: `calc(${100 / rangees}% + 1px)`,
              "--d": `${delai}ms`,
              "--origine": (c + r) % 2 ? "top" : "bottom",
            } as CSSProperties
          }
        />,
      );
    }
  }
  return (
    <div className={`briques ${className}`} style={{ "--fond": fond } as CSSProperties}>
      {/* Simple <img> : les deux tailles WebP sont déjà optimisées. */}
      <img
        src={`/landing/photos/${nom}-760.webp`}
        srcSet={`/landing/photos/${nom}-760.webp 760w, /landing/photos/${nom}-1400.webp 1400w`}
        sizes={sizes}
        width={p.l}
        height={p.h}
        alt={p.alt}
        loading={prioritaire ? "eager" : "lazy"}
        fetchPriority={prioritaire ? "high" : undefined}
        decoding="async"
        className="size-full object-cover"
        style={position ? { objectPosition: position } : undefined}
      />
      {paves}
    </div>
  );
}

/* ------------------------------------------------------------------
   Contenu
   ------------------------------------------------------------------ */

const ETAPES = [
  { titre: "Exprimez un besoin", texte: "En une phrase, ce que vos équipes doivent savoir faire." },
  { titre: "Validez le parcours", texte: "Modules, leçons et quiz se composent ; vos experts relisent." },
  { titre: "Formez", texte: "En ligne, en salle, ou les deux. Le tuteur accompagne chacun." },
  { titre: "Certifiez", texte: "Les compétences acquises sont prouvées, certificat à l'appui." },
];

const PUBLICS: Array<{
  photo: NomPhoto;
  /** Cadrage de la photo dans la carte en hauteur (object-position). */
  cadrage: string;
  public: string;
  titre: string;
  points: string[];
}> = [
  {
    photo: "apprenant",
    cadrage: "68% center",
    public: "Apprenants",
    titre: "Un parcours qui s'adapte à vous",
    points: [
      "Progression visible, compétence par compétence",
      "QCM corrigés tout de suite, avec explications",
      "Vos certificats, vérifiables partout",
    ],
  },
  {
    photo: "formateur",
    cadrage: "38% center",
    public: "Formateurs",
    titre: "Une session ouverte en une minute",
    points: [
      "Code et QR affichés à l'écran",
      "Présences enregistrées d'elles-mêmes",
      "Résultats gardés pour le débriefing",
    ],
  },
  {
    photo: "organisation",
    cadrage: "58% center",
    public: "Organisations",
    titre: "Votre savoir-faire, protégé",
    points: [
      "Un espace isolé pour chaque organisation",
      "Des rôles précis : admin, concepteur, formateur",
      "Des certificats délivrés sous votre autorité",
    ],
  },
];

/** Marges latérales : fluides, sans colonne étroite sur grand écran. */
const BORD = "px-5 sm:px-8 lg:px-12 2xl:px-20";
/** Rail jusqu'aux bords de l'écran, aligné sur les marges `BORD`. */
const DEBORD_RAIL = "-mx-5 px-5 scroll-px-5 sm:-mx-8 sm:px-8 sm:scroll-px-8";

/** Délai d'apparition, pour décaler les éléments d'un même groupe. */
const d = (ms: number) => ({ "--d": `${ms}ms` }) as CSSProperties;

/** En-tête de section : titre balayé, chapeau. */
function EnTeteSection({
  id,
  titre,
  chapeau,
  centre = true,
  clair = false,
}: {
  id: string;
  titre: ReactNode;
  chapeau?: ReactNode;
  centre?: boolean;
  clair?: boolean;
}) {
  return (
    <div className={centre ? "mx-auto max-w-3xl text-center" : "max-w-2xl"}>
      <h2
        id={id}
        data-a="balaye"
        style={d(100)}
        className={`titre-section ${clair ? "text-white!" : ""}`}
      >
        {titre}
      </h2>
      {chapeau ? (
        <p
          data-a="monte"
          style={d(200)}
          className={`mt-5 text-[17px] leading-relaxed ${clair ? "text-white/70" : "text-(--gris)"} ${
            centre ? "mx-auto max-w-xl" : "max-w-xl"
          }`}
        >
          {chapeau}
        </p>
      ) : null}
    </div>
  );
}

/* ------------------------------------------------------------------
   Aperçus du produit (illustrations, données d'exemple)
   ------------------------------------------------------------------ */

/** Carte « Reprendre » : un cours en cours, et sa progression. */
function CarteReprendre() {
  return (
    <div className="carte-flottante w-64 p-4">
      <div className="flex items-center gap-3">
        <span className="pastille size-10">
          <Icone nom="formation" className="size-5" />
        </span>
        <div className="min-w-0">
          <p className="text-[11px] font-medium text-(--gris)">Reprendre</p>
          <p className="truncate text-[14px] font-semibold text-(--encre)">Gestion des conflits</p>
        </div>
      </div>
      <div data-a="remplit" style={d(700)} className="barre mt-4">
        <span style={{ width: "64%" }} />
      </div>
      <p className="mt-2 flex justify-between text-[11px] text-(--gris)">
        <span>Module 3 sur 4</span>
        <span className="font-semibold text-(--orange-fonce)">64 %</span>
      </p>
    </div>
  );
}

/** Carte « Compétence validée ». */
function CarteCompetence() {
  return (
    <div className="carte-flottante flex items-center gap-3 p-3 pr-5">
      <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-(--orange) text-white">
        <Icone nom="medaille" className="size-5" />
      </span>
      <div>
        <p className="text-[13px] font-semibold text-(--encre)">Compétence validée</p>
        <p className="text-[11px] text-(--gris)">Communication · niveau Avancé</p>
      </div>
    </div>
  );
}

/** Carte « Quiz » : un résultat. */
function CarteQuiz() {
  return (
    <div className="carte-flottante flex items-center gap-3 p-3 pr-5">
      <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-(--noir) text-white">
        <Icone nom="coche" className="size-5" epaisseur={2.5} />
      </span>
      <div>
        <p className="text-[13px] font-semibold text-(--encre)">Quiz réussi</p>
        <p className="text-[11px] text-(--gris)">4 bonnes réponses sur 5</p>
      </div>
    </div>
  );
}

/**
 * Tableau de bord apprenant dans une fenêtre de navigateur. Reprend la
 * structure de l'écran `/accueil` : ce qu'on voit ici est ce qu'on obtient.
 */
function FenetreTableauDeBord() {
  const nav: Array<[NomIcone, string, boolean]> = [
    ["accueil", "Accueil", true],
    ["livre", "Catalogue", false],
    ["formation", "Mes formations", false],
    ["progression", "Ma progression", false],
    ["revision", "Ma révision", false],
    ["certificat", "Mes certificats", false],
  ];
  const cours: Array<[string, string, number]> = [
    ["Gestion des conflits en équipe", "Management", 64],
    ["Accueil et relation client", "Relation client", 30],
    ["Hygiène en restauration", "Restauration", 100],
  ];
  return (
    <div className="overflow-hidden rounded-2xl bg-white shadow-[0_1px_2px_rgb(13_11_10/0.05),0_50px_100px_-40px_rgb(13_11_10/0.35)] ring-1 ring-(--trait)">
      {/* Barre du navigateur */}
      <div className="flex items-center gap-3 border-b border-(--trait) bg-(--perle) px-4 py-2.5">
        <span className="flex gap-1.5">
          <span className="size-2.5 rounded-full bg-(--orange)" />
          <span className="size-2.5 rounded-full bg-(--orange-200)" />
          <span className="size-2.5 rounded-full bg-(--trait)" />
        </span>
        <span className="mx-auto w-full max-w-xs truncate rounded-md bg-white px-3 py-1 text-center text-xs text-(--gris) ring-1 ring-(--trait)">
          elite-academy.app/accueil
        </span>
        <span className="w-10.5" />
      </div>

      <div className="grid md:grid-cols-[210px_1fr]">
        {/* Barre latérale */}
        <div className="hidden border-r border-(--trait) p-3 md:block">
          <div className="px-2 py-2">
            <Marque texte={false} className="[&_img]:size-7" />
          </div>
          <ul className="mt-3 space-y-0.5">
            {nav.map(([icone, libelle, actif]) => (
              <li
                key={libelle}
                className={`flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13px] font-medium ${
                  actif ? "bg-(--orange-50) text-(--orange-fonce)" : "text-(--gris)"
                }`}
              >
                <Icone nom={icone} className="size-4" />
                {libelle}
              </li>
            ))}
          </ul>
        </div>

        {/* Contenu */}
        <div className="p-5 sm:p-7">
          <p className="text-xs text-(--gris)">Espace apprenant · Groupe Horizon</p>
          <p className="mt-0.5 font-display text-2xl text-(--encre)">Bonjour Awa</p>

          <div className="mt-5 grid gap-4 lg:grid-cols-[1.4fr_1fr]">
            <div className="rounded-xl bg-(--orange) p-5 text-white">
              <p className="text-xs font-medium text-white/80">Reprendre où vous en étiez</p>
              <p className="mt-1 text-lg font-semibold">Gestion des conflits en équipe</p>
              <div className="mt-4 h-1.5 w-full max-w-64 overflow-hidden rounded-full bg-white/30">
                <div className="h-full w-[64%] rounded-full bg-white" />
              </div>
              <p className="mt-2 text-[11px] text-white/85">64 % des leçons terminées</p>
              <span className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-(--noir) px-3.5 py-2 text-xs font-semibold">
                Continuer
                <Icone nom="flecheDroite" className="size-3.5" epaisseur={2.25} />
              </span>
            </div>
            <div className="grid grid-cols-2 gap-3">
              {[
                ["En cours", "3"],
                ["Leçons", "27"],
                ["Compétences", "8"],
                ["Certificats", "2"],
              ].map(([libelle, valeur]) => (
                <div key={libelle} className="rounded-xl bg-(--perle) p-3">
                  <p className="text-[11px] text-(--gris)">{libelle}</p>
                  <p className="mt-1 text-xl font-semibold tabular-nums text-(--encre)">{valeur}</p>
                </div>
              ))}
            </div>
          </div>

          <p className="mt-6 text-[13px] font-semibold text-(--encre)">Mes formations</p>
          <ul className="mt-3 divide-y divide-(--trait) rounded-xl ring-1 ring-(--trait)">
            {cours.map(([titre, domaine, part]) => (
              <li key={titre} className="flex items-center gap-4 px-4 py-3">
                <span className="pastille size-9">
                  <Icone nom={part === 100 ? "certificat" : "livre"} className="size-4" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13px] font-medium text-(--encre)">{titre}</p>
                  <p className="text-[11px] text-(--gris)">{domaine}</p>
                </div>
                <div className="hidden w-32 sm:block">
                  <div className="barre">
                    <span style={{ width: `${part}%` }} />
                  </div>
                </div>
                <span className="w-10 text-right text-[12px] font-semibold tabular-nums text-(--orange-fonce)">
                  {part} %
                </span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}

/** Un certificat, tel qu'il est délivré (exemple). */
function ApercuCertificat() {
  return (
    <div className="relative overflow-hidden rounded-2xl bg-white p-7 shadow-[0_50px_100px_-40px_rgb(13_11_10/0.35)] ring-1 ring-(--trait) sm:p-10">
      <span aria-hidden className="absolute inset-x-0 top-0 h-1.5 bg-(--orange)" />
      <div className="flex items-start justify-between gap-4">
        <Marque />
        <span className="rounded-full bg-(--orange-50) px-3 py-1 text-[11px] font-semibold text-(--orange-fonce)">
          Exemple
        </span>
      </div>
      <p className="mt-10 text-[11px] font-semibold uppercase tracking-[0.18em] text-(--gris)">
        Certificat de compétence
      </p>
      <p className="mt-3 font-display text-4xl text-(--encre)">Awa Koné</p>
      <p className="mt-3 text-[15px] text-(--gris)">
        a validé la formation <span className="font-semibold text-(--encre)">Gestion des conflits en équipe</span>,
        niveau <span className="font-semibold text-(--orange-fonce)">Avancé</span>.
      </p>
      <div className="mt-8 flex items-end justify-between gap-4 border-t border-(--trait) pt-6">
        <div>
          <p className="text-[11px] text-(--gris)">Code de vérification</p>
          <p className="mt-1 font-mono text-[15px] font-semibold tracking-[0.08em] text-(--encre)">EA-7K2M-4XQ9</p>
        </div>
        <span className="flex size-16 items-center justify-center rounded-lg bg-(--perle) text-(--encre)">
          <Icone nom="qrcode" className="size-9" />
        </span>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------
   Page
   ------------------------------------------------------------------ */

/* Les comptes d'Elite Experience (bloc « Suivez-nous » de
   eliteexperience-group.com, relevé le 6 décembre 2026). Icônes dessinées ici,
   en aplat, pour ne pas ajouter de bibliothèque. */
const RESEAUX: { nom: string; href: string; icone: ReactNode }[] = [
  {
    nom: "Facebook",
    href: "https://www.facebook.com/people/Elite-Experience-ci/61579622399956/",
    icone: <path fill="currentColor" d="M13.5 21.5v-7.6h2.6l.4-3.1h-3V8.9c0-.9.3-1.5 1.5-1.5h1.6V4.6c-.3 0-1.2-.1-2.3-.1-2.3 0-3.9 1.4-3.9 4v2.3H7.8v3.1h2.6v7.6z" />,
  },
  {
    nom: "Instagram",
    href: "https://www.instagram.com/eliteexperience.ci/",
    icone: (
      <g fill="none" stroke="currentColor" strokeWidth="1.9">
        <rect x="3.5" y="3.5" width="17" height="17" rx="5" />
        <circle cx="12" cy="12" r="4" />
        <circle cx="17.3" cy="6.7" r="0.6" fill="currentColor" />
      </g>
    ),
  },
  {
    nom: "LinkedIn",
    href: "https://www.linkedin.com/company/elite-experience-ci/",
    icone: <path fill="currentColor" d="M4.6 9.2h3.1V20H4.6zM6.2 3.8a1.8 1.8 0 1 1 0 3.6 1.8 1.8 0 0 1 0-3.6zM10 9.2h3v1.5c.4-.8 1.5-1.7 3.1-1.7 3.3 0 3.9 2.1 3.9 4.9V20h-3.1v-5.4c0-1.3 0-2.9-1.8-2.9s-2 1.4-2 2.8V20H10z" />,
  },
  {
    nom: "TikTok",
    href: "https://www.tiktok.com/@eliteexperience.ci",
    icone: <path fill="currentColor" d="M16.3 3.5c.3 2.1 1.6 3.5 3.7 3.7v3c-1.3.1-2.6-.3-3.7-1v5.9c0 3.5-2.5 5.9-5.7 5.9-3.1 0-5.6-2.4-5.6-5.5 0-3.3 2.8-5.8 6.3-5.3v3.1c-1.6-.4-3.1.6-3.1 2.2 0 1.3 1 2.2 2.3 2.2 1.5 0 2.4-1 2.4-2.8V3.5z" />,
  },
  {
    nom: "YouTube",
    href: "https://www.youtube.com/@EliteExperience-ci",
    icone: <path fill="currentColor" fillRule="evenodd" d="M21.6 7.4a2.6 2.6 0 0 0-1.8-1.8C18.2 5.2 12 5.2 12 5.2s-6.2 0-7.8.4a2.6 2.6 0 0 0-1.8 1.8C2 9 2 12 2 12s0 3 .4 4.6a2.6 2.6 0 0 0 1.8 1.8c1.6.4 7.8.4 7.8.4s6.2 0 7.8-.4a2.6 2.6 0 0 0 1.8-1.8C22 15 22 12 22 12s0-3-.4-4.6zM10 15.1V8.9l5.3 3.1z" />,
  },
  {
    nom: "X",
    href: "https://x.com/eliteexperienci",
    icone: <path fill="currentColor" d="M17.2 3.5h3l-6.6 7.5 7.8 9.5h-6.1l-4.8-6.1-5.4 6.1H2l7-8L1.6 3.5h6.2l4.3 5.6zm-1 15.2h1.7L7.1 5.2H5.3z" />,
  },
];

/* Trois coups de crayon, comme dans la marge d'un cahier. */
function TraitsCrayon({ className = "" }: { className?: string }) {
  return (
    <svg aria-hidden viewBox="0 0 60 40" fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" className={className}>
      <path d="M8 30 L22 10" />
      <path d="M22 34 L38 8" />
      <path d="M38 34 L52 14" />
    </svg>
  );
}

/* Un soulignement tracé à main levée, sous un mot. */
function Soulignement({ className = "" }: { className?: string }) {
  return (
    <svg aria-hidden viewBox="0 0 200 14" preserveAspectRatio="none" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" className={`h-3 ${className}`}>
      <path d="M3 9 C 50 3, 120 2, 197 7" />
      <path d="M30 12 C 80 8, 140 8, 180 11" strokeWidth="2" opacity="0.6" />
    </svg>
  );
}

/* Une flèche dessinée qui pointe vers le bouton. */
function FlecheDessinee({ className = "" }: { className?: string }) {
  return (
    <svg aria-hidden viewBox="0 0 120 60" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" className={className}>
      <path d="M6 50 C 30 52, 60 40, 78 26 S 104 10, 112 8" />
      <path d="M98 4 L113 8 L104 20" />
    </svg>
  );
}

export function PageAccueil() {
  return (
    <div className={`accueil ${cormorant.variable} ${inter.variable} min-h-dvh`}>
      <ScriptApparitions />
      <EnTete />
      <Apparitions />

      <main>
        {/* ---------- Ouverture : le film du carnet ---------- */}
        <FilmAccueil />

        {/* ---------- La plateforme : le héros e-learning ----------
            Une photo bord à bord, de la hauteur de l'écran, et une légende
            posée dessus à la manière d'une campagne de maison de couture :
            une ligne d'appel, un titre court en Inter fin, un seul lien
            souligné. La photo suit la forme de l'écran, pas sa largeur :
            verticale sur un écran en hauteur (téléphone, tablette tenue
            droite), large dès que l'écran s'élargit (générées avec Canva). */}
        <section
          data-chapitre="La plateforme"
          aria-labelledby="titre-heros"
          className="relative -mt-12 bg-white lg:-mt-10"
        >
          <div
            data-a="monte"
            className="relative isolate h-svh min-h-[30rem] w-full overflow-hidden bg-(--noir)"
          >
            <picture>
              <source
                media="(min-aspect-ratio: 4/5)"
                srcSet="/landing/photos/heros-large-1280.webp 1280w, /landing/photos/heros-large-1920.webp 1920w"
                sizes="100vw"
              />
              <img
                src="/landing/photos/heros-vertical-1080.webp"
                alt="Une jeune professionnelle travaille sur son ordinateur portable dans une salle de formation lumineuse, à Abidjan."
                loading="lazy"
                decoding="async"
                className="absolute inset-0 size-full object-cover object-[50%_20%] [@media(min-aspect-ratio:4/5)]:object-[65%_22%]"
              />
            </picture>
            {/* Voile léger sur le bas seulement : la légende reste lisible
                sans assombrir la photo. */}
            <div
              aria-hidden
              className="absolute inset-x-0 bottom-0 h-3/5 bg-[linear-gradient(to_top,rgb(13_11_10/0.62),rgb(13_11_10/0.2)_50%,transparent)]"
            />
            <div className="absolute inset-x-0 bottom-[max(9%,calc(env(safe-area-inset-bottom)+2rem))] flex flex-col items-center px-8 text-center [text-shadow:0_1px_12px_rgb(13_11_10/0.45)]">
              <p className="text-[13px] font-medium tracking-[0.04em] text-(--orange-100)">Commencez votre parcours</p>
              <h2
                id="titre-heros"
                className="mt-3 font-sans! text-[clamp(1.75rem,3vw,2.5rem)] leading-[1.15] tracking-[-0.015em] text-(--perle) [--approche:-0.015em] [--graisse:300]"
              >
                Apprenez où que vous soyez.
              </h2>
              <Link
                href="/inscription"
                className="mt-5 bg-[linear-gradient(var(--orange),var(--orange))] bg-size-[0%_1px] bg-bottom-left bg-no-repeat pb-1 text-[14px] font-medium text-white transition-[background-size] duration-500 ease-out hover:bg-size-[100%_1px] focus-visible:bg-size-[100%_1px]"
              >
                Commencer une formation
              </Link>
            </div>
          </div>
        </section>

        {/* ---------- Parcours : le catalogue ---------- */}
        <section
          id="parcours"
          data-chapitre="Parcours"
          aria-labelledby="titre-parcours"
          className={`${BORD} scroll-mt-16 bg-white pb-8 pt-10 sm:pb-10 sm:pt-12 lg:pb-12 lg:pt-14`}
        >
          <CatalogueVitrine />
        </section>

        {/* ---------- Fonctionnalités : la vitrine de la plateforme ----------
            Sur le blanc de la page : un anneau 3D de métiers, et devant lui le tableau
            de bord d'un apprenant (composition du modèle « mode.txt »). */}
        <section
          id="fonctionnalites"
          data-chapitre="Fonctionnalités"
          aria-labelledby="titre-fonctionnalites"
          className={`${BORD} scroll-mt-16 bg-white pb-6 pt-2 sm:pb-8`}
        >
          <VitrinePlateforme />
        </section>

        {/* ---------- La méthode : étapes et tableau de bord ---------- */}
        <section
          id="methode"
          data-chapitre="La méthode"
          aria-labelledby="titre-methode"
          className={`${BORD} scroll-mt-16 bg-white pb-10 pt-8 sm:pb-14 sm:pt-10 lg:pb-20 lg:pt-12`}
        >
          <EnTeteSection
            id="titre-methode"
            titre={
              <>
                La <span className="surligne">compétence</span>, en quatre étapes
              </>
            }
          />
          {/* Grand écran : quatre panneaux plein écran qui s'empilent au défilement. */}
          <div className="mt-10 -mx-12 hidden lg:block 2xl:-mx-20">
            <EtapesMethode />
          </div>

          {/* Téléphone et tablette : les étapes défilent de côté. */}
          <div className="relative mt-8 sm:mt-10 lg:hidden">
            <Rail
              libelle="Les quatre étapes"
              grille="md:grid-cols-2 lg:grid-cols-4"
              largeur="w-[70%]"
              ecart="gap-6 md:gap-10 lg:gap-8"
              debord={DEBORD_RAIL}
            >
            {ETAPES.map((e, i) => (
              <div key={e.titre} data-a="monte" style={d(i * 140)} className="relative">
                <span className="relative flex size-14 items-center justify-center rounded-full bg-(--orange) font-display text-2xl font-semibold text-white ring-8 ring-white">
                  {i + 1}
                </span>
                <h3 className="mt-6 text-2xl text-(--encre)">{e.titre}</h3>
                <p className="mt-2 max-w-64 text-[15px] leading-relaxed text-(--gris)">{e.texte}</p>
              </div>
            ))}
            </Rail>
          </div>

          <div data-a="monte" className="relative mt-10 sm:mt-12 lg:mt-16" aria-hidden>
            <div className="absolute inset-x-[6%] -bottom-6 top-16 -z-10 rounded-[2.5rem] bg-(--orange-50)" />
            <div className="mx-auto max-w-6xl">
              <FenetreTableauDeBord />
            </div>
          </div>
        </section>

        {/* ---------- Niveaux : le bloc noir ---------- */}
        <section
          data-chapitre="Niveaux"
          aria-labelledby="titre-niveaux"
          className={`${BORD} bg-white pb-10 sm:pb-14 lg:pb-20`}
        >
          <div className="rounded-[2rem] bg-(--noir) px-6 py-14 sm:px-12 lg:px-16 lg:py-20">
            <NiveauxCompetence
              debord="-mx-6 px-6 scroll-px-6 sm:-mx-12 sm:px-12 sm:scroll-px-12"
              entete={
                <EnTeteSection
                  id="titre-niveaux"
                  titre={
                    <>
                      Des compétences, <span className="surligne">une à une.</span>
                    </>
                  }
                  chapeau="Chaque compétence se mesure à part, sur quatre niveaux. Seul le meilleur résultat compte, et le dernier niveau ne s'automatise pas."
                  centre={false}
                  clair
                />
              }
            />
          </div>
        </section>

        {/* ---------- Pour qui ---------- */}
        <section
          id="publics"
          data-chapitre="Pour qui"
          aria-labelledby="titre-publics"
          className={`${BORD} scroll-mt-16 bg-(--perle) py-10 sm:py-14 lg:py-20`}
        >
          <EnTeteSection
            id="titre-publics"
            titre={
              <>
                Un écran pour <span className="surligne">chacun</span>
              </>
            }
            chapeau="Apprenants, formateurs, organisations : chacun retrouve ce qui le concerne."
          />
          <Rail
            libelle="Pour qui"
            className="mt-8 sm:mt-10"
            grille="md:grid-cols-3"
            largeur="w-[86%]"
            ecart="gap-4 md:gap-6"
            debord={DEBORD_RAIL}
          >
            {PUBLICS.map((p, i) => (
              /* Une photo qui prend toute la carte, et dessus, à la manière
                 d'une maison de couture, une étiquette en capitales espacées
                 et un titre fin. Au survol (ou au clavier), les lignes de
                 détail montent une à une sous le titre et le voile s'épaissit.
                 Sans souris (téléphone, tablette), elles restent affichées. */
              <article
                key={p.public}
                tabIndex={0}
                data-a="monte"
                style={d(i * 150)}
                className="group relative isolate aspect-9/16 overflow-hidden rounded-[1.25rem] bg-(--noir) text-white outline-none focus-visible:ring-2 focus-visible:ring-(--orange) focus-visible:ring-offset-2 xl:aspect-3/4"
              >
                <div className="absolute inset-0 -z-10 transition-transform duration-1200 ease-out group-hover:scale-[1.04] group-focus-visible:scale-[1.04]">
                  <Briques
                    nom={p.photo}
                    sizes="(min-width: 768px) 32vw, 86vw"
                    colonnes={4}
                    rangees={4}
                    fond="var(--perle)"
                    position={p.cadrage}
                    className="size-full"
                  />
                </div>
                <div
                  aria-hidden
                  className="absolute inset-0 -z-10 bg-[linear-gradient(to_top,rgb(13_11_10/0.72),rgb(13_11_10/0.3)_34%,transparent_58%)]"
                />
                <div
                  aria-hidden
                  className="absolute inset-0 -z-10 bg-[linear-gradient(to_top,rgb(13_11_10/0.55),rgb(13_11_10/0.25)_45%,transparent_70%)] opacity-0 transition-opacity duration-700 group-hover:opacity-100 group-focus-visible:opacity-100 [@media(hover:none)]:opacity-100"
                />
                <div className="absolute inset-x-0 bottom-0 px-6 pb-7 sm:px-7 sm:pb-8">
                  <p className="text-[11px] font-medium uppercase tracking-[0.28em] text-white/80">{p.public}</p>
                  <h3 className="mt-3 text-[clamp(1.75rem,2.4vw,2.125rem)] font-light leading-[1.08] text-white">
                    {p.titre}
                  </h3>
                  <div className="grid grid-rows-[0fr] transition-[grid-template-rows] duration-600 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:grid-rows-[1fr] group-focus-visible:grid-rows-[1fr] [@media(hover:none)]:grid-rows-[1fr]">
                    <ul className="min-h-0 space-y-2 overflow-hidden">
                      {p.points.map((point, k) => (
                        <li
                          key={point}
                          style={{ transitionDelay: `${120 + k * 90}ms` }}
                          className="translate-y-3 text-[13.5px] font-light leading-snug tracking-[0.01em] text-white/85 opacity-0 transition-[opacity,translate] duration-600 ease-out first:mt-4 group-hover:translate-y-0 group-hover:opacity-100 group-focus-visible:translate-y-0 group-focus-visible:opacity-100 [@media(hover:none)]:translate-y-0 [@media(hover:none)]:opacity-100"
                        >
                          {point}
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>
              </article>
            ))}
          </Rail>
        </section>

        {/* ---------- Métiers ---------- */}
        <section
          id="metiers"
          data-chapitre="Métiers"
          aria-labelledby="titre-metiers"
          className="scroll-mt-16 bg-white pb-8 pt-12 sm:pt-14 lg:pt-20"
        >
          <div className={BORD}>
            <EnTeteSection
              id="titre-metiers"
              titre={
                <>
                  Compétences métiers et <span className="surligne">transversales</span>
                </>
              }
              chapeau="Banque, commerce, hôtellerie, gestion, ressources humaines, relation client : les métiers du tertiaire, chacun avec ses parcours."
            />
          </div>
          <div data-a="monte" style={d(200)} className="mt-8 sm:mt-10">
            <BandeMetiers />
          </div>
        </section>

        {/* ---------- Certificats ---------- */}
        <section
          id="certificats"
          data-chapitre="Certificats"
          aria-labelledby="titre-certificats"
          className={`${BORD} scroll-mt-16 bg-(--orange-50) py-10 sm:py-14 lg:py-20`}
        >
          <div className="grid items-center gap-14 lg:grid-cols-2 lg:gap-20">
            <div>
              <EnTeteSection
                id="titre-certificats"
                titre={
                  <>
                    Vérifier un <span className="surligne">certificat</span>
                  </>
                }
                chapeau="Chaque certificat porte un code unique et un QR code. Un employeur le saisit ici et sait aussitôt s'il est authentique."
                centre={false}
              />
              {/* Vrai formulaire : il mène au résultat, pas à une page de plus. */}
              <form data-a="monte" style={d(300)} action="/verifier" method="get" className="mt-8 max-w-lg">
                <label htmlFor="code-accueil" className="text-[14px] font-semibold text-(--encre)">
                  Code du certificat
                </label>
                <div className="mt-3 flex flex-col gap-2 rounded-2xl bg-white p-2 shadow-[0_20px_40px_-28px_rgb(13_11_10/0.4)] ring-1 ring-(--orange-100) focus-within:ring-2 focus-within:ring-(--orange) xs:flex-row">
                  <input
                    id="code-accueil"
                    name="code"
                    placeholder="EA-XXXX-XXXX-XXXX"
                    autoComplete="off"
                    spellCheck={false}
                    className="block min-h-12 w-full min-w-0 rounded-xl bg-transparent px-4 font-mono text-base uppercase tracking-[0.08em] text-(--encre) outline-none placeholder:text-[#9a9a9a] sm:text-sm"
                  />
                  <button type="submit" className="bouton shrink-0">
                    <Icone nom="loupe" className="size-4" epaisseur={2.25} />
                    Vérifier
                  </button>
                </div>
              </form>
            </div>
            <div data-a="monte" style={d(200)} aria-hidden className="lg:pl-8">
              <div className="-rotate-2">
                <ApercuCertificat />
              </div>
            </div>
          </div>
        </section>

        {/* ---------- Devenez formateur ---------- */}
        <section aria-labelledby="titre-formateur" className={`${BORD} bg-white pt-8`}>
          <div
            data-a="monte"
            className="relative grid items-center gap-8 overflow-hidden rounded-[2rem] bg-(--orange-50) px-6 py-12 ring-1 ring-(--orange-100) sm:px-12 lg:grid-cols-[minmax(0,1.3fr)_auto_auto] lg:gap-12 lg:py-14"
          >
            <TraitsCrayon className="absolute right-6 top-5 w-12 text-(--orange)" />
            <TraitsCrayon className="absolute bottom-5 left-5 w-10 rotate-180 text-(--orange)" />
            <div>
              <p className="text-[15px] font-medium text-(--orange-fonce)">Devenez formateur</p>
              <h2 id="titre-formateur" className="mt-3 text-[clamp(2rem,3.4vw,3rem)] leading-[1.08] text-(--encre)">
                Transmettez votre métier{" "}
                <span className="relative inline-block italic text-(--orange-bouton)">
                  sur Elite Academy.
                  <Soulignement className="absolute -bottom-2 left-0 w-full text-(--orange)" />
                </span>
              </h2>
            </div>
            <FlecheDessinee className="hidden w-32 text-(--orange) lg:block" />
            <div className="flex flex-wrap gap-3">
              <Link href="/inscription" className="bouton">
                Proposer mon expertise
              </Link>
            </div>
          </div>
        </section>

        {/* ---------- Appel final : le bandeau orange ---------- */}
        <section
          data-chapitre="Commencer"
          aria-labelledby="titre-final"
          className={`${BORD} bg-white pb-14 pt-6 lg:pb-20 lg:pt-8`}
        >
          <div
            data-a="monte"
            className="relative overflow-hidden rounded-[2rem] bg-(--orange) px-6 py-16 text-center sm:px-12 lg:py-24"
          >
            {/* Grands anneaux en filigrane, comme des cibles atteintes. */}
            <span aria-hidden className="absolute -left-24 -top-24 size-80 rounded-full border-40 border-white/10" />
            <span aria-hidden className="absolute -bottom-32 -right-20 size-96 rounded-full border-48 border-(--noir)/10" />
            <h2
              id="titre-final"
              data-a="balaye"
              style={d(200)}
              className="relative mx-auto max-w-3xl text-[clamp(2.25rem,5vw,4.25rem)] leading-[1.05] text-white!"
            >
              Prêt à former autrement&nbsp;?
            </h2>
            <p className="relative mx-auto mt-5 max-w-lg text-lg font-medium text-(--noir)">
              Créez votre compte et commencez votre premier parcours aujourd&apos;hui.
            </p>
            <div className="relative mt-10 flex flex-wrap justify-center gap-3">
              <Link href="/inscription" className="bouton noir">
                Créer un compte
                <Icone nom="flecheDroite" className="size-4" epaisseur={2.25} />
              </Link>
              <Link href="/connexion" className="bouton blanc">
                Se connecter
              </Link>
            </div>
          </div>
        </section>
      </main>

      {/* ---------- Pied de page : noir, centré, compact ---------- */}
      <footer className="bg-(--noir) px-5 pb-[max(1.75rem,env(safe-area-inset-bottom))] pt-10 text-center text-white sm:pt-12">
        <ul aria-label="Elite Experience sur les réseaux" className="flex items-center justify-center gap-x-3 xs:gap-x-5 sm:gap-x-9">
          {RESEAUX.map((r) => (
            <li key={r.nom}>
              <a
                href={r.href}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={`${r.nom} d'Elite Experience (nouvel onglet)`}
                className="flex size-10 items-center justify-center rounded-full text-white transition-colors duration-200 hover:bg-white/10 hover:text-(--orange)"
              >
                <svg aria-hidden viewBox="0 0 24 24" className="size-5">
                  {r.icone}
                </svg>
              </a>
            </li>
          ))}
        </ul>

        <p className="mt-6 text-[14px] text-white/60">Accès rapide :</p>
        <nav aria-label="Accès rapide" className="mt-4">
          <ul className="flex flex-wrap items-center justify-center gap-2.5">
            {[
              ["#parcours", "Parcours"],
              ["/verifier", "Vérifier un certificat"],
              ["/connexion", "Se connecter"],
              ["https://www.eliteexperience-group.com/contact", "Nous contacter"],
            ].map(([href, libelle]) => (
              <li key={href}>
                <Link
                  href={href}
                  className="inline-flex h-9 items-center whitespace-nowrap border border-white/70 px-4 text-[13px] text-white transition-colors duration-200 hover:border-white hover:bg-white hover:text-(--noir)"
                >
                  {libelle}
                </Link>
              </li>
            ))}
          </ul>
        </nav>

        <p className="mt-7 font-display text-[22px] uppercase leading-none tracking-[0.18em] text-white">Elite Academy</p>
        <p className="mt-4 text-[12px] leading-relaxed text-white/55">
          © {new Date().getFullYear()} Elite Experience · Abidjan, Côte d&apos;Ivoire
          <br />
          Tous droits réservés · Photos :{" "}
          <span className="hidden sm:inline">{Object.values(PHOTOS).map((p) => p.auteur).join(", ")} et d&apos;autres sur </span>
          <a href="https://unsplash.com/" className="underline underline-offset-2 hover:text-white" rel="noreferrer" target="_blank">
            Unsplash
          </a>
        </p>
      </footer>
    </div>
  );
}
