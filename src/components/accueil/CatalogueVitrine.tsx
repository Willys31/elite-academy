"use client";

/**
 * Catalogue de la vitrine (page d'accueil publique), sur le modèle des pages
 * d'accueil e-learning : filtre des domaines et recherche,
 * cartes de parcours, « Voir d'autres parcours ».
 *
 * Ce sont des PARCOURS D'EXEMPLE, rédigés pour la vitrine et annoncés comme
 * tels : les formations publiées en base mêlent des essais et des
 * formations internes de clients, qui n'ont pas à être exposées
 * (décision du 6 décembre 2026). Pas de prix ni de note : la plateforme
 * n'en gère pas.
 */

import { useEffect, useMemo, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { Icone } from "@/components/icons";
import { Rail } from "@/components/mobile";

type Mode = "En ligne" | "En salle" | "Hybride";
type Parcours = {
  titre: string;
  domaine: string;
  image: number;
  alt: string;
  duree: string;
  lecons: number;
  mode: Mode;
};

const PARCOURS: Parcours[] = [
  {
    titre: "Manager une équipe de proximité : objectifs, retours et conflits",
    domaine: "Management",
    image: 15,
    alt: "Une cadre souriante dans son bureau",
    duree: "6 h",
    lecons: 12,
    mode: "Hybride",
  },
  {
    titre: "Accueil du patient : la relation de soin au quotidien",
    domaine: "Santé",
    image: 1,
    alt: "Une médecin en blouse blanche, stéthoscope autour du cou",
    duree: "5 h",
    lecons: 10,
    mode: "Hybride",
  },
  {
    titre: "Gérer sa boutique : stock, caisse et fidélité des clients",
    domaine: "Commerce",
    image: 4,
    alt: "Un commerçant dans sa boutique",
    duree: "6 h",
    lecons: 12,
    mode: "En ligne",
  },
  {
    titre: "Cuisine professionnelle : hygiène et organisation du poste",
    domaine: "Restauration",
    image: 7,
    alt: "Une cuisinière aux fourneaux",
    duree: "6 h",
    lecons: 11,
    mode: "En salle",
  },
  {
    titre: "Accueil et réception en hôtel : arrivées, réclamations, fidélisation",
    domaine: "Hôtellerie",
    image: 2,
    alt: "Une réceptionniste d'hôtel renseigne un client à son comptoir",
    duree: "7 h",
    lecons: 14,
    mode: "Hybride",
  },
  {
    titre: "Relation client en agence bancaire : conseil et conformité",
    domaine: "Banque",
    image: 11,
    alt: "Une employée de bureau à son ordinateur",
    duree: "7 h",
    lecons: 13,
    mode: "En ligne",
  },
  {
    titre: "Hygiène et prévention des infections en service de soins",
    domaine: "Santé",
    image: 5,
    alt: "Une infirmière en tenue de soin",
    duree: "4 h",
    lecons: 8,
    mode: "En salle",
  },
  {
    titre: "Lancer son activité : offre, prix et premiers clients",
    domaine: "Entrepreneuriat",
    image: 3,
    alt: "Une entrepreneuse, tablette à la main",
    duree: "5 h",
    lecons: 10,
    mode: "En ligne",
  },
  {
    titre: "Comptabilité courante : saisie, rapprochement et clôture",
    domaine: "Gestion",
    image: 8,
    alt: "Un comptable vérifie des factures à son bureau",
    duree: "8 h",
    lecons: 15,
    mode: "Hybride",
  },
  {
    titre: "Conseil en boutique de mode : de l'accueil à la vente",
    domaine: "Commerce",
    image: 13,
    alt: "Des vendeuses dans une boutique de mode",
    duree: "4 h 30",
    lecons: 9,
    mode: "En salle",
  },
  {
    titre: "Travailler à plusieurs sur des outils numériques partagés",
    domaine: "Numérique",
    image: 6,
    alt: "Deux collègues devant un écran d'ordinateur",
    duree: "3 h",
    lecons: 7,
    mode: "En ligne",
  },
  {
    titre: "Centre de relation client : traiter un appel de bout en bout",
    domaine: "Relation client",
    image: 10,
    alt: "Une conseillère clientèle au casque prend des notes pendant un appel",
    duree: "6 h",
    lecons: 12,
    mode: "En salle",
  },
  {
    titre: "Prendre la parole et convaincre en réunion",
    domaine: "Management",
    image: 9,
    alt: "Une entrepreneuse en veste orange",
    duree: "3 h",
    lecons: 6,
    mode: "En ligne",
  },
  {
    titre: "Recruter et intégrer les nouveaux collaborateurs",
    domaine: "Ressources humaines",
    image: 12,
    alt: "Une responsable des ressources humaines mène un entretien d'embauche",
    duree: "5 h",
    lecons: 9,
    mode: "En salle",
  },
  {
    titre: "Assistanat de direction : agenda, courrier et réunions",
    domaine: "Administration",
    image: 14,
    alt: "Un assistant de direction organise un agenda, téléphone à l'oreille",
    duree: "8 h",
    lecons: 16,
    mode: "En salle",
  },
];

const TOUS = "Tous les domaines";
const DOMAINES = [TOUS, ...Array.from(new Set(PARCOURS.map((p) => p.domaine)))];
const PREMIERS = 6;

/* « é » et « e » se valent dans la recherche. */
const plat = (t: string) =>
  t
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();

export function CatalogueVitrine() {
  const [domaine, setDomaine] = useState(TOUS);
  const [recherche, setRecherche] = useState("");
  const [tout, setTout] = useState(false);
  const [ouvert, setOuvert] = useState(false);
  const [survol, setSurvol] = useState<{ x: number; y: number; l: number; h: number; v: boolean } | null>(null);
  const boutonFiltre = useRef<HTMLButtonElement>(null);
  const carteFiltre = useRef<HTMLDivElement>(null);

  // La carte des domaines se ferme à Échap ou au clic en dehors.
  useEffect(() => {
    if (!ouvert) return;
    const dehors = (e: PointerEvent) => {
      const cible = e.target as Node;
      if (
        !boutonFiltre.current?.contains(cible) &&
        !carteFiltre.current?.contains(cible)
      )
        setOuvert(false);
    };
    const echap = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOuvert(false);
        boutonFiltre.current?.focus();
      }
    };
    document.addEventListener("pointerdown", dehors);
    document.addEventListener("keydown", echap);
    return () => {
      document.removeEventListener("pointerdown", dehors);
      document.removeEventListener("keydown", echap);
    };
  }, [ouvert]);

  const resultats = useMemo(() => {
    const q = plat(recherche.trim());
    return PARCOURS.filter(
      (p) =>
        (domaine === TOUS || p.domaine === domaine) &&
        (!q || plat(`${p.titre} ${p.domaine}`).includes(q)),
    );
  }, [domaine, recherche]);

  const filtre = domaine !== TOUS || recherche.trim() !== "";
  const visibles = tout || filtre ? resultats : resultats.slice(0, PREMIERS);

  return (
    <div>
      {/* Titre et recherche */}
      <div className="relative">
        <div className="flex flex-col gap-6 md:flex-row md:items-end md:justify-between">
          <div>
            <h2 id="titre-parcours" className="titre-section">
              <span data-a="balaye" className="block">
                Tous les métiers
              </span>
            </h2>
          </div>
          <div className="flex w-full items-center gap-2 md:max-w-md">
            {/* Le filtre des domaines, juste avant la recherche : une carte
              s'ouvre au clic, se ferme au choix, à Échap ou en cliquant ailleurs. */}
            <div className="shrink-0">
              <button
                ref={boutonFiltre}
                type="button"
                onClick={() => setOuvert((o) => !o)}
                aria-expanded={ouvert}
                aria-controls="carte-domaines"
                aria-label={
                  domaine === TOUS
                    ? "Filtrer par domaine"
                    : `Filtrer par domaine (actuellement : ${domaine})`
                }
                className={`flex size-12 items-center justify-center rounded-full ring-1 transition-colors ${
                  domaine !== TOUS || ouvert
                    ? "bg-(--orange-bouton) text-white ring-(--orange-bouton)"
                    : "bg-white text-(--encre) ring-(--trait) hover:text-(--orange-fonce)"
                }`}
              >
                <Icone nom="filtre" className="size-[22px]" epaisseur={2.2} />
              </button>
            </div>

            <form
              role="search"
              onSubmit={(e) => e.preventDefault()}
              className="min-w-0 flex-1"
            >
              <label htmlFor="recherche-parcours" className="sr-only">
                Rechercher un parcours
              </label>
              <div className="flex h-12 items-center gap-2 rounded-full bg-white pl-5 pr-1.5 ring-1 ring-(--trait) transition-shadow focus-within:ring-2 focus-within:ring-(--orange)">
                <input
                  id="recherche-parcours"
                  type="search"
                  value={recherche}
                  onChange={(e) => setRecherche(e.target.value)}
                  placeholder="Rechercher un parcours, un métier…"
                  className="h-full min-w-0 flex-1 bg-transparent text-[15px] text-(--encre) outline-none placeholder:text-(--gris)/70"
                />
                <span
                  aria-hidden
                  className="flex size-9 shrink-0 items-center justify-center rounded-full bg-(--orange-50) text-(--orange-fonce)"
                >
                  <Icone nom="loupe" className="size-4" />
                </span>
              </div>
            </form>
          </div>
        </div>

        {/* La carte des domaines : toute la largeur, sous la rangée titre et recherche. */}
        {ouvert ? (
          <div
            id="carte-domaines"
            role="dialog"
            aria-label="Domaines"
            ref={carteFiltre}
            className="absolute inset-x-0 top-full z-30 mt-3 rounded-2xl bg-white/45 p-5 shadow-[0_24px_48px_-20px_rgb(13_11_10/0.35)] ring-1 ring-white/70 backdrop-blur-xl backdrop-saturate-150 sm:p-6"
          >
            <p className="text-[15px] font-medium text-(--encre)">Domaines</p>
            {/* Au survol, un seul fond se déplace d'un domaine à l'autre en 0,3 s. */}
            <ul
              className="relative mt-4 flex flex-wrap gap-2 sm:gap-3"
              onPointerLeave={() => setSurvol((s) => (s ? { ...s, v: false } : s))}
            >
              <span
                aria-hidden
                className="pointer-events-none absolute left-0 top-0 rounded-xl bg-white shadow-[0_8px_20px_-10px_rgb(13_11_10/0.35)] transition-[transform,width,height,opacity] duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] motion-reduce:transition-none"
                style={{
                  width: survol?.l ?? 0,
                  height: survol?.h ?? 0,
                  transform: `translate(${survol?.x ?? 0}px, ${survol?.y ?? 0}px)`,
                  opacity: survol?.v ? 1 : 0,
                }}
              />
              {DOMAINES.map((d) => {
                const actif = d === domaine;
                return (
                  <li key={d}>
                    <button
                      type="button"
                      aria-pressed={actif}
                      onPointerEnter={(e) => {
                        const b = e.currentTarget;
                        setSurvol({ x: b.offsetLeft, y: b.offsetTop, l: b.offsetWidth, h: b.offsetHeight, v: true });
                      }}
                      onClick={() => {
                        setDomaine(d);
                        setTout(false);
                        setOuvert(false);
                      }}
                      className={`relative min-h-10 whitespace-nowrap rounded-xl px-4 text-[14px] font-medium transition-colors duration-300 ${
                        actif
                          ? "text-(--orange-fonce) ring-1 ring-(--orange)"
                          : "bg-white/35 text-(--encre) ring-1 ring-white/60 hover:text-(--orange-fonce)"
                      }`}
                    >
                      {d}
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        ) : null}
      </div>

      {/* Le domaine choisi, rappelé sous la recherche, pour l'annuler d'un clic. */}
      {domaine !== TOUS ? (
        <button
          type="button"
          onClick={() => setDomaine(TOUS)}
          className="mt-5 inline-flex min-h-10 items-center gap-2 rounded-xl bg-(--orange-50) px-4 text-[14px] font-medium text-(--orange-fonce) ring-1 ring-(--orange-100)"
        >
          {domaine}
          <Icone nom="croix" className="size-3.5" />
          <span className="sr-only">: retirer ce filtre</span>
        </button>
      ) : null}

      {/* Résultats */}
      <p className="sr-only" aria-live="polite">
        {resultats.length} parcours
      </p>
      {visibles.length > 0 ? (
        <>
          {/* Téléphone : tous les parcours trouvés défilent de côté, sans
              bouton « voir plus » ni longue colonne de cartes. */}
          <Rail
            key={`${domaine}|${recherche}`}
            libelle="Parcours"
            className="mt-6 md:hidden"
            largeur="w-[86%]"
            ecart="gap-4"
            debord="-mx-5 px-5 scroll-px-5 sm:-mx-8 sm:px-8 sm:scroll-px-8"
          >
            {resultats.map((p) => (
              <CarteParcours key={p.titre} p={p} />
            ))}
          </Rail>
          <ul className="mt-8 hidden gap-5 md:grid md:grid-cols-2 lg:grid-cols-3 lg:gap-6">
            {visibles.map((p) => (
              <li key={p.titre}>
                <CarteParcours p={p} />
              </li>
            ))}
          </ul>
        </>
      ) : (
        <div className="mt-8 rounded-2xl bg-(--perle) px-6 py-14 text-center">
          <p className="font-medium text-(--encre)">
            Aucun parcours ne correspond à « {recherche} ».
          </p>
          <p className="mt-2 text-[15px] text-(--gris)">
            Elite Academy forme à tous les métiers : votre organisation peut
            créer le sien.
          </p>
          <button
            type="button"
            onClick={() => {
              setRecherche("");
              setDomaine(TOUS);
            }}
            className="bouton contour mt-6"
          >
            Voir tous les parcours
          </button>
        </div>
      )}

      {!tout && !filtre && resultats.length > PREMIERS ? (
        <div className="mt-10 hidden text-center md:block">
          <button
            type="button"
            onClick={() => setTout(true)}
            className="bouton contour"
          >
            Voir d&apos;autres parcours
            <span className="text-(--gris)">
              ({resultats.length - PREMIERS})
            </span>
          </button>
        </div>
      ) : null}
    </div>
  );
}

/**
 * Carte de parcours : la photo remplit toute la carte, dans un fin cadre
 * blanc. Au survol (ou au clavier), un voile flouté monte du bas et le
 * texte apparaît : titre, domaine, durée, leçons, et le bouton. Sur un
 * écran tactile, sans survol, le texte reste affiché.
 */
function CarteParcours({ p }: { p: Parcours }) {
  const revele =
    "opacity-0 transition duration-300 ease-out group-hover:opacity-100 group-focus-within:opacity-100 [@media(hover:none)]:opacity-100 motion-reduce:transition-none";
  return (
    <article className="group relative h-full rounded-[1.6rem] bg-white p-2 shadow-[0_18px_40px_-26px_rgb(13_11_10/0.4)] ring-1 ring-(--trait) transition-[box-shadow,transform] duration-300 hover:-translate-y-0.5 hover:shadow-[0_28px_56px_-28px_rgb(13_11_10/0.45)] has-[a:focus-visible]:ring-2 has-[a:focus-visible]:ring-(--orange-fonce)">
      <div className="relative aspect-[3/4] overflow-hidden rounded-[1.15rem] bg-(--perle)">
        <Image
          src={`/landing/metiers/metier-${String(p.image).padStart(2, "0")}.webp`}
          alt={p.alt}
          fill
          sizes="(min-width: 1280px) 24rem, (min-width: 768px) 45vw, 84vw"
          className="object-cover object-[50%_22%] transition-transform duration-700 group-hover:scale-[1.04] motion-reduce:transition-none"
        />
        <span className="absolute left-3 top-3 rounded-full bg-white/90 px-3 py-1 text-[12px] font-medium text-(--encre) backdrop-blur-sm">
          {p.mode}
        </span>

        {/* Voile : flou et assombri vers le bas, fondu vers le haut. */}
        <div
          aria-hidden
          className={`absolute inset-x-0 bottom-0 h-[62%] bg-[linear-gradient(to_top,rgb(13_11_10/0.78),rgb(13_11_10/0.35)_55%,transparent)] backdrop-blur-md [mask-image:linear-gradient(to_top,black_55%,transparent)] ${revele}`}
        />

        <div
          className={`absolute inset-x-0 bottom-0 flex flex-col p-4 text-white translate-y-3 group-hover:translate-y-0 group-focus-within:translate-y-0 [@media(hover:none)]:translate-y-0 ${revele}`}
        >
          <h3 className="line-clamp-3 font-sans! text-[17px] leading-snug sm:text-[19px] text-white [--approche:-0.01em] [--graisse:600]">
            {/* Toute la carte est cliquable, le lien porte le titre. */}
            <Link
              href="/inscription"
              className="after:absolute after:inset-0 after:rounded-[1.6rem] focus-visible:outline-none"
            >
              {p.titre}
            </Link>
          </h3>
          <p className="mt-1 text-[13px] text-white/70">
            {p.domaine} · Elite Experience
          </p>

          <div className="mt-3 flex items-center gap-4 whitespace-nowrap text-[13px] text-white/90 sm:gap-5">
            <span className="flex items-center gap-1.5">
              <Icone nom="horloge" className="size-4 text-white/70" />
              {p.duree}
            </span>
            <span className="flex items-center gap-1.5">
              <Icone nom="livre" className="size-4 text-white/70" />
              {p.lecons} leçons
            </span>
            <span className="hidden items-center gap-1.5 sm:flex">
              <Icone nom="bouclier" className="size-4 text-white/70" />
              Certificat
            </span>
          </div>

          <span
            aria-hidden
            className="mt-4 flex h-11 items-center justify-center gap-1.5 rounded-full bg-white text-[14px] font-medium text-(--encre) shadow-[0_8px_20px_-10px_rgb(13_11_10/0.5)]"
          >
            S&apos;inscrire
            <Icone nom="flecheDroite" className="size-4" />
          </span>
        </div>
      </div>
    </article>
  );
}
