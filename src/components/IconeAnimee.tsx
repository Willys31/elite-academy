"use client";

import dynamic from "next/dynamic";
import { useEffect, useMemo, useRef, useState } from "react";
import type { LottieSvgProps } from "lottie-react";
import { Icone, type NomIcone } from "@/components/icons";
import { chargerIconeAnimee, estIconeAnimee } from "@/lib/icones/animees";
import { TEINTE_CHARTE, teinterLottie, type Teinte } from "@/lib/icones/teinter";

/*
 * Le lecteur Lottie touche au DOM dès son chargement : il ne doit jamais
 * être évalué côté serveur. Il n'est téléchargé qu'à la première icône
 * animée affichée. Version « svg » du lecteur : la plus légère qui garde
 * les expressions After Effects, présentes dans certains fichiers du
 * commerce.
 */
const LottieSvg = dynamic(
  () =>
    import("lottie-react").then(
      (m) => m.LottieSvg as React.ComponentType<LottieSvgProps<"span">>
    ),
  { ssr: false }
);

/**
 * Quand l'icône s'anime :
 * - `survol` : au survol ou à la mise au point clavier du lien, bouton ou
 *   libellé qui la contient (sinon d'elle-même) — usage par défaut, pour
 *   les icônes de navigation et d'action ;
 * - `apparition` : une fois, quand elle entre à l'écran — pour saluer un
 *   état atteint (leçon terminée, badge gagné) ;
 * - `une-fois` : une fois, dès l'affichage ;
 * - `boucle` : en continu — à réserver à un état d'attente.
 */
export type LectureIcone = "survol" | "apparition" | "une-fois" | "boucle";

/**
 * Icône animée (Lottie), recolorée aux couleurs de la charte.
 *
 * Tant que l'animation n'est pas chargée — ou si `nom` n'est pas au
 * registre (`src/lib/icones/animees.ts`) —, l'icône fixe `repli` est
 * affichée à la place : on peut donc poser ce composant partout dès
 * maintenant et ajouter les animations au fil de l'eau.
 *
 * Mouvement réduit : si la personne l'a demandé à son système, c'est
 * l'icône fixe qui s'affiche (ou, sans repli, l'animation immobile).
 *
 * Pilotage déclaratif : chaque lecture remonte le lecteur en lecture
 * automatique (clé incrémentée). Pour une icône de quelques kilo-octets,
 * c'est négligeable, et cela évite les commandes impératives qui se
 * perdent quand React monte deux fois un composant en développement.
 *
 * Toujours décorative (`aria-hidden`) : le sens est porté par le texte.
 */
export function IconeAnimee({
  nom,
  repli,
  lecture = "survol",
  teinte = TEINTE_CHARTE,
  className = "size-5",
  epaisseurRepli,
}: {
  /** Nom de l'animation au registre des icônes animées. */
  nom: string;
  /** Icône fixe affichée pendant le chargement ou à défaut d'animation. */
  repli?: NomIcone;
  lecture?: LectureIcone;
  teinte?: Teinte;
  /** Taille et placement : la même classe que pour `Icone` (`size-5`…). */
  className?: string;
  epaisseurRepli?: number;
}) {
  const conteneur = useRef<HTMLSpanElement>(null);
  const [brute, setBrute] = useState<unknown>(null);
  const [mouvementReduit, setMouvementReduit] = useState(false);
  /** Nombre de lectures demandées (survol, apparition) : sert de clé. */
  const [lectures, setLectures] = useState(0);
  const disponible = estIconeAnimee(nom);

  useEffect(() => {
    if (!disponible) return;
    let actif = true;
    chargerIconeAnimee(nom)
      .then((donnees) => {
        if (actif) setBrute(donnees);
      })
      .catch(() => {
        /* Fichier introuvable ou illisible : l'icône fixe reste affichée. */
      });
    return () => {
      actif = false;
    };
  }, [nom, disponible]);

  useEffect(() => {
    const requete = window.matchMedia("(prefers-reduced-motion: reduce)");
    setMouvementReduit(requete.matches);
    const suivre = () => setMouvementReduit(requete.matches);
    requete.addEventListener("change", suivre);
    return () => requete.removeEventListener("change", suivre);
  }, []);

  const animation = useMemo(
    () => (brute ? teinterLottie(brute, teinte) : null),
    // La teinte est comparée par valeur : un objet recréé à chaque rendu
    // ne doit pas relancer la recoloration.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [brute, teinte.trait, teinte.accent]
  );

  const actif = animation !== null && !mouvementReduit;

  // Survol / mise au point de l'élément interactif qui contient l'icône.
  useEffect(() => {
    if (!actif || lecture !== "survol") return;
    const cible =
      conteneur.current?.closest<HTMLElement>("a, button, label, [data-anime]") ??
      conteneur.current;
    if (!cible) return;
    const jouer = () => setLectures((n) => n + 1);
    cible.addEventListener("mouseenter", jouer);
    cible.addEventListener("focusin", jouer);
    return () => {
      cible.removeEventListener("mouseenter", jouer);
      cible.removeEventListener("focusin", jouer);
    };
  }, [actif, lecture]);

  // Entrée à l'écran : une seule lecture.
  useEffect(() => {
    if (!actif || lecture !== "apparition") return;
    const element = conteneur.current;
    if (!element) return;
    const observateur = new IntersectionObserver(
      (entrees) => {
        if (entrees.some((e) => e.isIntersecting)) {
          setLectures((n) => (n === 0 ? 1 : n));
          observateur.disconnect();
        }
      },
      { threshold: 0.6 }
    );
    observateur.observe(element);
    return () => observateur.disconnect();
  }, [actif, lecture]);

  const iconeFixe = repli ? (
    <Icone nom={repli} className={className} epaisseur={epaisseurRepli} />
  ) : (
    <span aria-hidden className={`inline-block ${className}`} />
  );

  if (!animation || (mouvementReduit && repli)) return iconeFixe;

  /*
   * Avant toute lecture, une icône « survol » montre sa première image
   * (le pictogramme au repos, dans les icônes du commerce). Une icône
   * « apparition » montre son repli tant qu'elle n'a pas été vue : sa
   * première image est souvent vide (tracé qui se dessine).
   */
  if (lecture === "apparition" && lectures === 0 && repli) {
    return (
      <span ref={conteneur} aria-hidden className={`inline-block shrink-0 ${className}`}>
        <Icone nom={repli} className="size-full" epaisseur={epaisseurRepli} />
      </span>
    );
  }

  const lectureAuto =
    !mouvementReduit &&
    (lecture === "boucle" ||
      lecture === "une-fois" ||
      ((lecture === "survol" || lecture === "apparition") && lectures > 0));

  return (
    <span ref={conteneur} aria-hidden className={`inline-block shrink-0 ${className}`}>
      <LottieSvg
        key={lectures}
        as="span"
        src={animation}
        autoplay={lectureAuto}
        loop={!mouvementReduit && lecture === "boucle"}
        rendererSettings={{ preserveAspectRatio: "xMidYMid meet" }}
        style={{ display: "block", width: "100%", height: "100%" }}
      />
    </span>
  );
}
