"use client";

/**
 * L'ouverture de la page d'accueil : un seul plan-séquence, qui se lit tout
 * seul. La caméra arrive devant l'immeuble Elite Academy, entre dans le hall
 * où la réceptionniste accueille deux visiteurs, puis monte étage par étage,
 * en longeant la façade : hôtellerie, relation client, commerce et vente,
 * banque et gestion, ressources humaines et management. Sur le toit, on fête
 * un certificat ; la caméra recule jusqu'à l'immeuble entier.
 *
 * Le film (rendu dans Blender, 3d/immeuble-metiers.blend) se lit en continu,
 * sans le son, une fois. Le titre d'ouverture se pose d'abord sur l'image
 * fixe, puis la caméra avance. Les titres suivent le temps du film et sortent
 * du flou comme des titres de cinéma ; la grande phrase monte de derrière les
 * toits. Sur la dernière image, la carte de fin reste. Un bouton met en pause,
 * reprend ou relance le film. Sous animation réduite : deux images fixes.
 *
 * Inspiré du composant « cabin-to-sky film hero » fourni en exemple
 * (exemple_acceuil.txt), réécrit pour ce film, sans le son.
 */

import { Fragment, useEffect, useRef, useState, type RefObject } from "react";
import Link from "next/link";

const BASE = "/landing/film";
const VIDEO = `${BASE}/film.mp4`;
const IMAGE_DEBUT = `${BASE}/film-debut.webp`;
const IMAGE_FIN = `${BASE}/film-fin.webp`;

/* Écrans en portrait : leur propre fichier, la bande centrale de l'image,
   plus léger à décoder. Même cadence, même montage. */
const PORTRAIT = {
  src: `${BASE}/film-portrait.mp4`,
  poster: `${BASE}/film-debut-portrait.webp`,
  requete: "(max-aspect-ratio: 3/4)",
};

/* Ce que contient le film (vérifié image par image) :
     0,0 –  2,8  la façade, l'enseigne sur le toit, on approche
     4,2 –  8,2  le hall : la réceptionniste parle, puis montre le salon
    10,3 – 14,4  1er étage, hôtellerie : réception, chambre, service
    16,0 – 19,1  2e étage, relation client : le plateau, les casques
    20,8 – 23,7  3e étage, commerce et vente : la boutique, la caisse
    25,3 – 29,2  4e étage, banque et gestion : guichet, comptabilité
    30,7 – 33,4  5e étage, ressources humaines et management
    34,6 – 35,9  le toit : un certificat, on applaudit
    35,9 – 38,0  le recul : l'immeuble entier
   Entre deux étages, la caméra ressort et monte le long des vitres.        */

/* Le titre d'ouverture se lit sur l'image fixe avant que la caméra n'avance. */
const DEPART_MS = 3400;
/* Durée du film si le navigateur ne la donne pas encore. */
const DUREE_FILM = 37.96;

/* Un étage, une étiquette, le temps (en secondes de film) que la caméra y reste. */
const ETAGES = [
  { id: "rdc", texte: "Rez-de-chaussée · Accueil", entree: [4.2, 4.9], sortie: [7.4, 8.2] },
  { id: "e1", texte: "1er étage · Hôtellerie", entree: [10.3, 11.0], sortie: [13.6, 14.4] },
  { id: "e2", texte: "2e étage · Relation client", entree: [16.0, 16.7], sortie: [18.4, 19.1] },
  { id: "e3", texte: "3e étage · Commerce et vente", entree: [20.8, 21.5], sortie: [23.0, 23.7] },
  { id: "e4", texte: "4e étage · Banque et gestion", entree: [25.3, 26.0], sortie: [28.4, 29.2] },
  { id: "e5", texte: "5e étage · Ressources humaines", entree: [30.7, 31.4], sortie: [32.7, 33.4] },
] as const;

type IdTemps = "ouverture" | (typeof ETAGES)[number]["id"] | "metier" | "final";
type Temps = {
  entree: readonly [number, number];
  sortie?: readonly [number, number];
  /** Les lignes marquées data-monte montent de derrière les toits. */
  monte?: boolean;
  /** Pour un temps qui monte : quand ses autres lignes (l'étiquette) entrent. */
  apres?: readonly [number, number];
};

/* En secondes de film. Après la dernière image, le temps continue de courir :
   la grande phrase finit de se lire, puis la carte de fin vient. */
const TEMPS: Record<IdTemps, Temps> = {
  // À l'écran dès l'arrivée ; part quand la caméra approche de l'entrée.
  ouverture: { entree: [-1, 0], sortie: [0.4, 1.6] },
  ...(Object.fromEntries(ETAGES.map((e) => [e.id, { entree: e.entree, sortie: e.sortie }])) as Record<
    (typeof ETAGES)[number]["id"],
    Temps
  >),
  // Sur le toit, la grande phrase monte de derrière le parapet.
  metier: { entree: [34.4, 35.5], monte: true, apres: [35.0, 35.8], sortie: [37.6, 38.3] },
  // Sur l'immeuble entier, et elle reste.
  final: { entree: [38.2, 39.2] },
};

const DECALAGE_MOT = 0.16;
const DECALAGE_LETTRE = 0.035;
const DECALAGE_LIGNE = 0.28;
const MONTEE = { decalage: 0.18 };
const RESSERRE = 0.018;
const PLAGE_RESSERRE: readonly [number, number] = [36.0, 38.0];
/* Au-delà, plus rien ne bouge : la boucle d'images s'arrête. */
const TOUT_POSE = 41;

const borne = (v: number, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
const sortieCubique = (u: number) => 1 - Math.pow(1 - u, 3);
const sortieQuartique = (u: number) => 1 - Math.pow(1 - u, 4);
const doux = (u: number) => u * u * (3 - 2 * u);

/* Écriture de style seulement quand la valeur change. */
const memo = new WeakMap<HTMLElement, Record<string, string>>();
function poser(el: HTMLElement, prop: string, valeur: string) {
  let c = memo.get(el);
  if (!c) memo.set(el, (c = {}));
  if (c[prop] === valeur) return;
  c[prop] = valeur;
  el.style.setProperty(prop, valeur);
}

/* Grain de pellicule fixe, généré une fois, jamais animé. */
function tuileGrain(taille = 128, force = 7): string {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = taille;
  const ctx = canvas.getContext("2d");
  if (!ctx) return "";
  const img = ctx.createImageData(taille, taille);
  const d = img.data;
  for (let i = 0; i < taille * taille; i++) {
    const v = Math.random() < 0.5 ? 0 : 255;
    d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = v;
    d[i * 4 + 3] = Math.random() * force;
  }
  ctx.putImageData(img, 0, 0);
  return canvas.toDataURL("image/png");
}

type Mot = { el: HTMLElement; k: number; n: number; lettre: boolean; t0: number; duree: number };
type Ligne = { el: HTMLElement; j: number; retard: number; monte: number; mots: Mot[] };
type Etat = "lecture" | "pause" | "fin";

/** Un mot sort du flou : de doux, pâle et un peu écarté à net et posé. */
function cine(m: Mot, e: number) {
  const inv = 1 - e;
  const milieu = (m.n - 1) / 2;
  const dx = (m.k - milieu) * (m.lettre ? 0.14 : 0.18) * inv;
  const dy = m.lettre ? 0 : 0.28 * inv;
  poser(m.el, "opacity", Math.pow(e, 1.25).toFixed(3));
  poser(m.el, "transform", inv < 0.001 ? "none" : `translate3d(${dx.toFixed(3)}em, ${dy.toFixed(3)}em, 0)`);
  const flou = inv * (m.lettre ? 4 : 11);
  poser(m.el, "filter", flou < 0.05 ? "none" : `blur(${flou.toFixed(2)}px)`);
}

function Film() {
  const course = useRef<HTMLElement>(null);
  const scene = useRef<HTMLDivElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const grain = useRef<HTMLDivElement>(null);
  const commande = useRef<(() => void) | null>(null);
  const [etat, setEtat] = useState<Etat>("lecture");
  const portrait = useMedia(PORTRAIT.requete);
  useGeometrie(scene);

  useEffect(() => {
    const run = course.current;
    const st = scene.current;
    const v = video.current;
    const gr = grain.current;
    if (portrait === null) return;
    if (!run || !st || !v || !gr) return;

    const dpr = Math.min(3, window.devicePixelRatio || 1);
    gr.style.backgroundImage = `url(${tuileGrain(128)})`;
    gr.style.backgroundSize = `${128 / dpr}px ${128 / dpr}px`;

    // iOS vérifie l'attribut, pas seulement la propriété.
    v.muted = true;
    v.defaultMuted = true;
    v.setAttribute("muted", "");
    v.setAttribute("playsinline", "");
    v.setAttribute("webkit-playsinline", "");

    /* Blocs → lignes → mots (ou lettres). L'ouverture suit l'horloge : les
       lettres de l'étiquette d'abord, puis le titre mot à mot. */
    const blocs = [...st.querySelectorAll<HTMLElement>("[data-temps]")].map((el) => {
      let monte = 0;
      let horloge = 250;
      const lignes: Ligne[] = [...el.querySelectorAll<HTMLElement>("[data-l]")].map((ligne, j) => {
        const spans = [...ligne.querySelectorAll<HTMLElement>("[data-m]")];
        const mots = spans.map((s, k) => {
          const lettre = s.classList.contains("film-c");
          const mot = { el: s, k, n: spans.length, lettre, t0: horloge, duree: lettre ? 1100 : 1900 };
          horloge += lettre ? 45 : 170;
          return mot;
        });
        horloge += 260;
        return {
          el: ligne,
          j,
          retard: ligne.dataset.retard ? Number(ligne.dataset.retard) : j,
          monte: ligne.hasAttribute("data-monte") ? monte++ : -1,
          mots,
        };
      });
      return { el, id: el.dataset.temps as IdTemps, lignes };
    });

    let fini = false;
    let debut = performance.now();
    let lance = false; // la caméra a commencé d'avancer
    let pauseVoulue = false; // le visiteur a mis en pause
    let bloque = false; // le navigateur a refusé la lecture sans geste
    let finA = 0; // instant de la dernière image
    let raf = 0;
    let actif = false;

    const duree = () => (Number.isFinite(v.duration) && v.duration > 0 ? v.duration : DUREE_FILM);
    /* Le temps du film ; après la dernière image, il continue de courir. */
    const temps = (maintenant: number) => (finA ? duree() + (maintenant - finA) / 1000 : v.currentTime);

    /* play() charge aussi le fichier : iOS et l'économie de données ignorent
       preload, et ne téléchargent rien avant cet appel. */
    const jouer = () => {
      const essai = v.play();
      if (!essai) return;
      essai.catch((err: unknown) => {
        if (fini || !v.paused) return;
        if (err instanceof DOMException && err.name === "NotAllowedError") {
          // Lecture refusée sans geste (économie d'énergie, réglage du
          // navigateur) : le bouton propose de lancer, un toucher aussi.
          bloque = true;
          setEtat("pause");
          return;
        }
        // Chargement interrompu : on réessaie dès que le film peut se lire.
        v.addEventListener(
          "canplay",
          () => {
            if (!fini && !pauseVoulue && !bloque && !finA && v.paused) jouer();
          },
          { once: true },
        );
      });
    };

    const ecrire = (maintenant: number) => {
      const depuis = maintenant - debut;
      if (!lance && !pauseVoulue && !bloque && depuis >= DEPART_MS) {
        lance = true;
        jouer();
      }
      const t = temps(maintenant);

      // ——— l'image se resserre d'un cheveu, puis recule pendant le dernier plan ———
      const resserre = doux(borne((t - PLAGE_RESSERRE[0]) / (PLAGE_RESSERRE[1] - PLAGE_RESSERRE[0])));
      poser(v, "transform", `scale(${(1 + RESSERRE * (1 - resserre)).toFixed(4)})`);

      // ——— les titres ———
      let introEnCours = false;
      for (const b of blocs) {
        const tps = TEMPS[b.id];
        let visible = 0;
        for (const ligne of b.lignes) {
          if (ligne.monte >= 0 && tps.monte) {
            // La ligne monte dans sa propre fenêtre (overflow caché) :
            // elle sort de derrière le bord, comme de derrière les toits.
            const [a, z] = tps.entree;
            const u = borne((t - a - ligne.monte * MONTEE.decalage) / (z - a - 2 * MONTEE.decalage));
            const e = sortieCubique(u);
            visible = Math.max(visible, e);
            const interieur = ligne.el.firstElementChild as HTMLElement | null;
            if (interieur) poser(interieur, "transform", `translate3d(0, ${((1 - e) * 110).toFixed(2)}%, 0)`);
            poser(ligne.el, "opacity", Math.min(1, e * 6).toFixed(3));
            continue;
          }
          for (const m of ligne.mots) {
            let e: number;
            if (b.id === "ouverture") {
              e = sortieQuartique(borne((depuis - m.t0) / m.duree));
              if (e < 1) introEnCours = true;
            } else {
              const [a, z] = tps.monte && tps.apres ? tps.apres : tps.entree;
              const debutLigne = tps.monte ? 0 : ligne.retard * DECALAGE_LIGNE;
              const pas = m.lettre ? DECALAGE_LETTRE : DECALAGE_MOT;
              e = sortieQuartique(borne((t - a - debutLigne - m.k * pas) / (z - a)));
            }
            visible = Math.max(visible, e);
            cine(m, e);
          }
        }
        // Sortie : hors de mise au point — s'efface, s'adoucit, s'élève à peine.
        const x = tps.sortie ? doux(borne((t - tps.sortie[0]) / (tps.sortie[1] - tps.sortie[0]))) : 0;
        const op = 1 - x;
        poser(b.el, "opacity", op.toFixed(3));
        poser(b.el, "transform", x < 0.001 ? "none" : `translate3d(0, ${(-x * 10).toFixed(2)}px, 0) scale(${(1 + 0.015 * x).toFixed(4)})`);
        poser(b.el, "filter", x < 0.02 || op < 0.01 ? "none" : `blur(${(x * 7).toFixed(2)}px)`);
        poser(b.el, "visibility", op < 0.003 || visible < 0.003 ? "hidden" : "visible");
      }

      // Continuer tant que quelque chose bouge.
      if (introEnCours || !v.paused) return true;
      if (finA) return t < TOUT_POSE;
      return !lance && !pauseVoulue && !bloque;
    };

    const tic = (maintenant: number) => {
      raf = 0;
      if (ecrire(maintenant) && actif) raf = requestAnimationFrame(tic);
    };
    function relancer() {
      if (!raf && actif) raf = requestAnimationFrame(tic);
    }

    /* Le bouton : pause, reprise, ou le film depuis le début. */
    commande.current = () => {
      if (finA) {
        finA = 0;
        lance = false;
        pauseVoulue = false;
        debut = performance.now();
        v.currentTime = 0;
        setEtat("lecture");
      } else if (pauseVoulue || bloque) {
        pauseVoulue = false;
        bloque = false;
        if (lance) jouer();
        setEtat("lecture");
      } else {
        pauseVoulue = true;
        if (lance) v.pause();
        setEtat("pause");
      }
      relancer();
    };

    // Le film ne tourne que lorsqu'il est à l'écran.
    const io = new IntersectionObserver(
      ([e]) => {
        actif = !!e?.isIntersecting;
        if (actif) {
          if (lance && !pauseVoulue && !bloque && !finA && v.paused) jouer();
          relancer();
        } else if (!v.paused) {
          v.pause();
        }
      },
      { threshold: 0.15 },
    );
    io.observe(run);
    const surVisibilite = () => {
      if (document.hidden || !actif) return;
      if (lance && !pauseVoulue && !bloque && !finA && v.paused) jouer();
      relancer();
    };
    const surFin = () => {
      finA = performance.now();
      setEtat("fin");
      relancer();
    };
    /* Lecture refusée sans geste : le premier toucher ailleurs la débloque
       (un toucher sur le bouton passe par sa commande). */
    const reveiller = (e: Event) => {
      if (!bloque || pauseVoulue || finA) return;
      if (e.target instanceof Element && e.target.closest(".film-commande")) return;
      bloque = false;
      setEtat("lecture");
      jouer();
    };
    v.addEventListener("ended", surFin);
    v.addEventListener("play", relancer);
    v.addEventListener("seeked", relancer);
    v.addEventListener("loadeddata", relancer);
    window.addEventListener("touchend", reveiller, { passive: true });
    window.addEventListener("pointerup", reveiller, { passive: true });
    document.addEventListener("visibilitychange", surVisibilite);
    setEtat("lecture");

    return () => {
      fini = true;
      commande.current = null;
      io.disconnect();
      if (raf) cancelAnimationFrame(raf);
      v.pause();
      v.removeEventListener("ended", surFin);
      v.removeEventListener("play", relancer);
      v.removeEventListener("seeked", relancer);
      v.removeEventListener("loadeddata", relancer);
      window.removeEventListener("touchend", reveiller);
      window.removeEventListener("pointerup", reveiller);
      document.removeEventListener("visibilitychange", surVisibilite);
    };
  }, [portrait]);

  const libelle = etat === "fin" ? "Revoir le film" : etat === "pause" ? "Lire le film" : "Mettre le film en pause";

  return (
    <section className="film-course" ref={course} aria-label="Elite Academy, présentation" data-chapitre="Ouverture">
      <div className="film-scene" ref={scene}>
        <video
          ref={video}
          className="film-video"
          src={portrait === null ? undefined : portrait ? PORTRAIT.src : VIDEO}
          poster={portrait === null ? undefined : portrait ? PORTRAIT.poster : IMAGE_DEBUT}
          muted
          playsInline
          disablePictureInPicture
          disableRemotePlayback
          preload="auto"
          tabIndex={-1}
          aria-hidden="true"
        />
        <div className="film-grain" ref={grain} aria-hidden="true" />
        <noscript>
          <style>{`.accueil .film-scene .film-ouverture{visibility:visible;opacity:1}`}</style>
        </noscript>

        <div className="film-texte">
          <div className="film-temps film-ouverture" data-temps="ouverture">
            <Etiquette texte="Elite Academy" />
            <h1 className="film-titre film-titre--ouverture">
              <span data-l>
                <Mots texte="Un immeuble," />
              </span>
              <span data-l>
                <Mots texte="un étage par *métier.*" />
              </span>
            </h1>
          </div>

          {ETAGES.map((e) => (
            <div key={e.id} className="film-temps film-parcours" data-temps={e.id}>
              <Etiquette texte={e.texte} />
            </div>
          ))}

          <div className="film-temps film-metier" data-temps="metier">
            <Etiquette texte="Compétences métier et transversales" />
            <p className="film-titre film-titre--grand" aria-label="Tout ce qui fait un métier.">
              <span data-l data-monte className="film-fenetre" aria-hidden="true">
                <span>Tout ce qui</span>
              </span>
              <span data-l data-monte className="film-fenetre" aria-hidden="true">
                <span>fait un</span>
              </span>
              <span data-l data-monte className="film-fenetre" aria-hidden="true">
                <span className="accent">métier.</span>
              </span>
            </p>
          </div>

          <div className="film-temps film-final" data-temps="final">
            <Etiquette texte="Formation professionnelle" />
            <h2 className="film-titre film-titre--grand">
              <span data-l data-retard="1">
                <Mots texte="Former, mesurer," />
              </span>
              <span data-l data-retard="2">
                <Mots texte="*certifier.*" />
              </span>
            </h2>
            <p className="film-note" data-l data-retard="3">
              <Mots texte="En ligne comme en salle, pour les métiers du tertiaire." />
            </p>
            <div className="film-actions" data-l data-retard="4">
              <span data-m>
                <Link href="/inscription" className="film-bouton">
                  Créer un compte
                </Link>
              </span>
              <span data-m>
                <Link href="/connexion" className="film-lien">
                  Se connecter
                </Link>
              </span>
            </div>
          </div>
        </div>

        <button
          type="button"
          className="film-commande"
          onClick={() => commande.current?.()}
          aria-label={libelle}
          title={libelle}
        >
          {etat === "fin" ? (
            <svg aria-hidden viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.6">
              <path d="M4 12a8 8 0 1 0 2.4-5.7M4 4v4.5h4.5" />
            </svg>
          ) : etat === "pause" ? (
            <svg aria-hidden viewBox="0 0 24 24" width="16" height="16" fill="currentColor">
              <path d="M8 5.5v13l10.5-6.5z" />
            </svg>
          ) : (
            <svg aria-hidden viewBox="0 0 24 24" width="16" height="16" fill="currentColor">
              <rect x="6.5" y="5.5" width="3.5" height="13" rx="1" />
              <rect x="14" y="5.5" width="3.5" height="13" rx="1" />
            </svg>
          )}
          <span className="film-commande-texte">{etat === "fin" ? "Revoir" : etat === "pause" ? "Lecture" : "Pause"}</span>
        </button>

        <a href="#apres-film" className="film-passer">
          {etat === "fin" ? "Découvrir la suite" : "Passer l’introduction"}
          <svg aria-hidden viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.5">
            <path d="M12 5v14M6 13l6 6 6-6" />
          </svg>
        </a>
      </div>
    </section>
  );
}

/* Les mots en spans séparés (les espaces restent du vrai texte). Un mot
   entre *astérisques* prend l'accent : Cormorant italique, orange. */
function Mots({ texte }: { texte: string }) {
  const mots = texte.split(" ");
  return (
    <>
      {mots.map((m, i) => {
        const accent = m.length > 2 && m.startsWith("*") && m.endsWith("*");
        return (
          <Fragment key={i}>
            <span className={`film-m${accent ? " accent" : ""}`} data-m>
              {accent ? m.slice(1, -1) : m}
            </span>
            {i < mots.length - 1 ? " " : null}
          </Fragment>
        );
      })}
    </>
  );
}

/* Une étiquette dont les lettres se resserrent ; le lecteur d'écran lit le texte. */
function Etiquette({ texte }: { texte: string }) {
  return (
    <p className="film-etiquette" data-l>
      <span className="sr-only">{texte}</span>
      <span aria-hidden="true">
        {[...texte].map((c, i) => (
          <span key={i} className="film-c" data-m>
            {c === " " ? "\u00a0" : c}
          </span>
        ))}
      </span>
    </p>
  );
}

/** Animation réduite : deux images fixes, et leurs titres. */
function FilmFixe() {
  return (
    <>
      <section className="film-fixe" aria-label="Elite Academy, présentation" data-chapitre="Ouverture">
        <img className="film-fixe-img" src={IMAGE_DEBUT} alt="La façade blanche de l’immeuble Elite Academy, l’enseigne orange sur le toit." />
        <div className="film-texte">
          <div className="film-temps film-ouverture">
            <p className="film-etiquette">Elite Academy</p>
            <h1 className="film-titre film-titre--ouverture">
              <span>Un immeuble,</span>
              <span>
                un étage par <span className="accent">métier.</span>
              </span>
            </h1>
          </div>
        </div>
      </section>
      <section className="film-fixe">
        <img
          className="film-fixe-img"
          src={IMAGE_FIN}
          alt="L’immeuble vu d’en haut : ses étages ouverts sur les métiers, la terrasse et l’enseigne Elite Academy."
          loading="lazy"
        />
        <div className="film-texte">
          <div className="film-temps film-final">
            <p className="film-etiquette">Formation professionnelle</p>
            <h2 className="film-titre film-titre--grand">
              <span>Former, mesurer,</span>
              <span className="accent">certifier.</span>
            </h2>
            <p className="film-note">En ligne comme en salle, pour les métiers du tertiaire.</p>
            <div className="film-actions">
              <Link href="/inscription" className="film-bouton">
                Créer un compte
              </Link>
              <Link href="/connexion" className="film-lien">
                Se connecter
              </Link>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}

/* Le cadre propre du film (16:9, couvrant l'élément), publié en variables CSS :
   le texte se place dans les coordonnées de l'image. */
function useGeometrie(ref: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ecrire = () => {
      const w = el.clientWidth;
      const h = el.clientHeight;
      const fw = Math.max(w, (h * 16) / 9);
      const fh = Math.max(h, (w * 9) / 16);
      el.style.setProperty("--fw", `${fw}px`);
      el.style.setProperty("--fh", `${fh}px`);
      el.style.setProperty("--fl", `${(w - fw) / 2}px`);
      el.style.setProperty("--ft", `${(h - fh) / 2}px`);
    };
    ecrire();
    const ro = new ResizeObserver(ecrire);
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref]);
}

/* null tant que la page n'est pas dans un navigateur. */
function useMedia(requete: string) {
  const [oui, setOui] = useState<boolean | null>(null);
  useEffect(() => {
    const mq = window.matchMedia(requete);
    const changer = () => setOui(mq.matches);
    changer();
    mq.addEventListener("change", changer);
    return () => mq.removeEventListener("change", changer);
  }, [requete]);
  return oui;
}

function useFixe() {
  const [fixe, setFixe] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const changer = () => setFixe(mq.matches);
    changer();
    mq.addEventListener("change", changer);
    return () => mq.removeEventListener("change", changer);
  }, []);
  return fixe;
}

export function FilmAccueil() {
  const fixe = useFixe();
  return (
    <>
      {fixe ? <FilmFixe /> : <Film />}
      <span id="apres-film" className="block scroll-mt-20" />
    </>
  );
}
