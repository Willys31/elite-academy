"use client";

/**
 * « Former et prouver » : la vitrine de la plateforme.
 *
 * Composition reprise du modèle fourni par l'utilisateur (mode.txt), aux
 * couleurs de la charte : fond blanc de la page, lumière orange.
 * - Sur grand écran, tout est placé en pixels sur une toile fixe de
 *   1172 × 692, mise à l'échelle d'un seul `scale` selon la largeur du bloc.
 *   Le centre optique de chaque élément centré est donc x = 586.
 * - Derrière : un anneau 3D de 37 photos de métiers. Devant, en bas : un
 *   navigateur qui montre le tableau de bord d'un apprenant (données
 *   d'exemple). Le navigateur passe DEVANT l'anneau et en couvre le bas.
 * - Sous 1024 px, la toile redevient une vraie colonne (texte lisible).
 */

import "./vitrine.css";
import Link from "next/link";
import { useEffect, useRef, type CSSProperties } from "react";
import { Icone } from "@/components/icons";

/* L'anneau : la caméra est au centre du cylindre (perspective = rayon), donc
   chaque carte, tangente au cylindre, fait face à la caméra. Les bords
   verticaux et le haut incliné viennent de la perspective, pas d'une
   rotation. Pas angulaire 360/37 ≈ 9,73° ; les cartes au-delà de 42° (moitié
   arrière) sont masquées. */
const NB_CARTES = 37;
const RAYON = 891;
const PAS = 360 / NB_CARTES;
const LIMITE = 42;
/** Vitesse de rotation, en degrés par seconde. */
const VITESSE = 1.9;
const NB_PHOTOS = 15;
/** Largeur de la toile de conception, en pixels. */
const LARGEUR_TOILE = 1172;

const d = (ms: number) => ({ "--d": `${ms}ms` }) as CSSProperties;

const FORMATIONS = [
  { photo: "concevoir", titre: "Concevoir un parcours", progres: 100 },
  { photo: "animer", titre: "Animer une session en salle", progres: 62 },
  { photo: "certifier", titre: "Préparer la certification", progres: 35 },
  { photo: "apprenant", titre: "Prendre la parole en public", progres: 0 },
] as const;

export function VitrinePlateforme() {
  const sceneRef = useRef<HTMLDivElement>(null);
  const anneauRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const scene = sceneRef.current;
    const anneau = anneauRef.current;
    if (!scene || !anneau) return;
    const cartes = Array.from(anneau.children) as HTMLElement[];
    const reduit = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    let phase = -2;
    let dernier = 0;
    let demande = 0;
    let visible = false;

    function placer() {
      cartes.forEach((carte, i) => {
        // Angle signé de la carte, entre -180 et 180.
        const a = ((((i * PAS + phase) % 360) + 540) % 360) - 180;
        if (Math.abs(a) > LIMITE) {
          carte.style.visibility = "hidden";
          return;
        }
        carte.style.visibility = "visible";
        const r = (a * Math.PI) / 180;
        const c = Math.cos(r);
        carte.style.transform = `translate3d(${RAYON * Math.sin(r)}px,0,${RAYON * (1 - c)}px) rotateY(${-a}deg)`;
        // Les bords s'assombrissent, le devant reste clair.
        carte.style.filter = `brightness(${0.94 + 0.3 * (1 / c - 1)})`;
      });
    }

    function tourner(t: number) {
      if (!dernier) dernier = t;
      const dt = Math.min((t - dernier) / 1000, 0.1);
      dernier = t;
      phase -= VITESSE * dt;
      placer();
      demande = visible ? requestAnimationFrame(tourner) : 0;
    }

    function lancer() {
      if (reduit || demande) return;
      dernier = 0;
      demande = requestAnimationFrame(tourner);
    }

    // Une seule échelle pour toute la toile : k = largeur du bloc / 1172.
    const echelle = () => scene.style.setProperty("--k", String(scene.clientWidth / LARGEUR_TOILE));
    const redim = new ResizeObserver(echelle);
    redim.observe(scene);
    echelle();
    placer();

    // L'entrée ne se joue qu'une fois, quand le bloc arrive à l'écran.
    if (!reduit) scene.classList.add("pret");
    const observateur = new IntersectionObserver(
      ([entree]) => {
        visible = entree.isIntersecting;
        if (visible) {
          requestAnimationFrame(() => scene.classList.add("vu"));
          lancer();
        }
      },
      { threshold: 0.12 },
    );
    observateur.observe(scene);

    // Un onglet en arrière-plan ne doit pas faire sauter l'anneau au retour.
    const auRetour = () => {
      if (!document.hidden) dernier = 0;
    };
    document.addEventListener("visibilitychange", auRetour);

    return () => {
      redim.disconnect();
      observateur.disconnect();
      document.removeEventListener("visibilitychange", auRetour);
      cancelAnimationFrame(demande);
    };
  }, []);

  return (
    <div ref={sceneRef} className="vitrine">
      <div className="v-toile">
        <h2 id="titre-fonctionnalites" className="v-titre">
          <span className="v-l2 v-entre v-balaye" style={d(110)}>
            <em>Former</em> et prouver
          </span>
        </h2>

        <p className="v-chapeau v-entre" style={d(380)}>
          <span>Une seule plateforme : parcours, tuteur à toute heure,</span>{" "}
          <span>sessions en salle, révision ciblée et certificats.</span>
        </p>

        <Link href="/inscription" className="v-bouton v-entre" style={d(500)}>
          <span>Créer mon compte</span>
        </Link>

        <div className="v-vitrine">
          <div ref={anneauRef} className="v-anneau v-entre" style={d(420)} aria-hidden>
            {Array.from({ length: NB_CARTES }, (_, i) => (
              <div key={i} className="v-carte">
                {/* eslint-disable-next-line @next/next/no-img-element -- WebP déjà à la bonne taille */}
                <img
                  src={`/landing/metiers/metier-${String((i % NB_PHOTOS) + 1).padStart(2, "0")}.webp`}
                  alt=""
                  width={480}
                  height={640}
                  loading="lazy"
                  decoding="async"
                  draggable={false}
                  onError={(e) => e.currentTarget.parentElement?.classList.add("casse")}
                />
              </div>
            ))}
          </div>

          <Navigateur />
        </div>
      </div>
    </div>
  );
}

/** Le navigateur au premier plan : le tableau de bord d'un apprenant. */
function Navigateur() {
  return (
    <div
      className="v-navigateur v-entre"
      style={d(620)}
      role="img"
      aria-label="Aperçu du tableau de bord d'un apprenant : la formation en cours, sa progression et ses autres formations."
    >
      <div className="v-barre" aria-hidden>
        <span className="v-points">
          <i />
          <i />
          <i />
        </span>
        <span className="v-adresse">
          <Icone nom="cadenas" className="size-2.5" epaisseur={2.4} />
          eliteacademy · Mon parcours
        </span>
      </div>

      <div className="v-page" aria-hidden>
        <div className="v-entete">
          <b>Elite Academy</b>
          <span className="v-onglets">
            <u>Mon parcours</u>
            <span>Catalogue</span>
            <span>Révision</span>
            <span>Certificats</span>
          </span>
          <i className="v-avatar">AK</i>
        </div>

        <div className="v-corps">
          <div className="v-reprendre">
            {/* eslint-disable-next-line @next/next/no-img-element -- WebP déjà à la bonne taille */}
            <img src="/landing/photos/formateur-760.webp" alt="" loading="lazy" decoding="async" />
            <span className="v-voile" />
            <span className="v-texte">
              <u>Reprendre</u>
              <em>Animer une session en salle</em>
              <span>Module 3 · Faire participer le groupe</span>
              <i>Continuer</i>
            </span>
          </div>
          <div className="v-progres">
            <u>Ma progression</u>
            <b>62 %</b>
            <span className="v-jauge">
              <span style={{ width: "62%" }} />
            </span>
            <span>4 compétences validées sur 7</span>
          </div>
        </div>

        <p className="v-rubrique">Mes formations</p>
        <div className="v-grille">
          {FORMATIONS.map((f) => (
            <div key={f.titre} className="v-formation">
              {/* eslint-disable-next-line @next/next/no-img-element -- WebP déjà à la bonne taille */}
              <img src={`/landing/photos/${f.photo}-760.webp`} alt="" loading="lazy" decoding="async" />
              <b>{f.titre}</b>
              <span className="v-jauge">
                <span style={{ width: `${f.progres}%` }} />
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
