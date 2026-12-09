"use client";

/**
 * L'ouverture de la page d'accueil : un seul plan-séquence, piloté par le
 * défilement. La caméra arrive devant l'immeuble Elite Academy, entre dans le
 * hall où la réceptionniste accueille deux visiteurs, puis monte étage par
 * étage, en longeant la façade : hôtellerie, relation client, commerce et
 * vente, banque et gestion, ressources humaines et management. Sur le toit, on
 * fête un certificat ; la caméra recule jusqu'à l'immeuble entier.
 *
 * Le film (rendu dans Blender, 3d/immeuble-metiers.blend) ne se lit jamais :
 * le défilement choisit une image de la source à 24 images par seconde, et le
 * décodeur ne la reçoit qu'une fois par nouvelle image. Les titres sortent du
 * flou comme des titres de cinéma ; la grande phrase monte de derrière les
 * toits. À la fin, le cadre lâche les bords de l'écran et devient une image
 * de la page. Sous animation réduite : deux images fixes.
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

const FPS = 24;
/* Une image avant la fin : se poser sur la toute dernière déclenche `ended`
   dans certains navigateurs, qui reviennent alors à l'image 0. */
const DERNIERE = 910;
const TENUE = (DERNIERE + 0.5) / FPS;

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

/* Défilement (0..1) → secondes du film. Courbe monotone : la vitesse change
   en douceur, et le film ne recule jamais quand la page avance. Chaque étage
   reçoit à peu près la même longueur de défilement par seconde de film. */
const PILOTE: ReadonlyArray<readonly [number, number]> = [
  [0.0, 0.0],
  [0.03, 0.4],
  [0.1, 2.8],
  [0.14, 4.2],
  [0.24, 8.2],
  [0.29, 10.25],
  [0.39, 14.4],
  [0.43, 16.0],
  [0.5, 19.1],
  [0.54, 20.75],
  [0.61, 23.7],
  [0.65, 25.3],
  [0.73, 29.2],
  [0.76, 30.7],
  [0.81, 33.4],
  [0.835, 34.6],
  [0.87, 35.9],
  [1.0, TENUE],
];

/* Un étage, une étiquette, le temps que la caméra y reste. */
const ETAGES = [
  { id: "rdc", texte: "Rez-de-chaussée · Accueil", entree: [0.14, 0.16], sortie: [0.22, 0.25] },
  { id: "e1", texte: "1er étage · Hôtellerie", entree: [0.29, 0.31], sortie: [0.37, 0.4] },
  { id: "e2", texte: "2e étage · Relation client", entree: [0.43, 0.45], sortie: [0.49, 0.52] },
  { id: "e3", texte: "3e étage · Commerce et vente", entree: [0.54, 0.56], sortie: [0.6, 0.63] },
  { id: "e4", texte: "4e étage · Banque et gestion", entree: [0.65, 0.67], sortie: [0.72, 0.75] },
  { id: "e5", texte: "5e étage · Ressources humaines", entree: [0.76, 0.78], sortie: [0.79, 0.81] },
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

const TEMPS: Record<IdTemps, Temps> = {
  // À l'écran dès l'arrivée ; part quand la caméra approche de l'entrée.
  ouverture: { entree: [-1, 0], sortie: [0.03, 0.075] },
  ...(Object.fromEntries(ETAGES.map((e) => [e.id, { entree: e.entree, sortie: e.sortie }])) as Record<
    (typeof ETAGES)[number]["id"],
    Temps
  >),
  // Sur le toit, la grande phrase monte de derrière le parapet.
  metier: { entree: [0.835, 0.86], monte: true, apres: [0.85, 0.87], sortie: [0.88, 0.9] },
  // Du recul jusqu'à la fin.
  final: { entree: [0.9, 0.925] },
};

const DECALAGE_MOT = 0.0055;
const DECALAGE_LETTRE = 0.0011;
const DECALAGE_LIGNE = 0.0085;
const MONTEE = { decalage: 0.012 };
const RESSERRE = 0.018;
const PLAGE_RESSERRE: readonly [number, number] = [0.89, 1.0];
const TAU = 0.12;

const borne = (v: number, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
const sortieCubique = (u: number) => 1 - Math.pow(1 - u, 3);
const sortieQuartique = (u: number) => 1 - Math.pow(1 - u, 4);
const doux = (u: number) => u * u * (3 - 2 * u);

/* Interpolation de Hermite monotone (Fritsch–Carlson). */
function courbeMonotone(points: ReadonlyArray<readonly [number, number]>, finPlate = false) {
  const n = points.length;
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  const d: number[] = [];
  for (let i = 0; i < n - 1; i++) d.push((ys[i + 1] - ys[i]) / (xs[i + 1] - xs[i]));
  const m: number[] = new Array(n);
  m[0] = d[0];
  m[n - 1] = finPlate ? 0 : d[n - 2];
  for (let i = 1; i < n - 1; i++) m[i] = d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2;
  for (let i = 0; i < n - 1; i++) {
    if (d[i] === 0) {
      m[i] = 0;
      m[i + 1] = 0;
      continue;
    }
    const a = m[i] / d[i];
    const b = m[i + 1] / d[i];
    const s = a * a + b * b;
    if (s > 9) {
      const t = 3 / Math.sqrt(s);
      m[i] = t * a * d[i];
      m[i + 1] = t * b * d[i];
    }
  }
  return (x: number) => {
    if (x <= xs[0]) return ys[0];
    if (x >= xs[n - 1]) return ys[n - 1];
    let i = 0;
    while (i < n - 2 && x > xs[i + 1]) i++;
    const h = xs[i + 1] - xs[i];
    const t = (x - xs[i]) / h;
    const t2 = t * t;
    const t3 = t2 * t;
    return (
      (2 * t3 - 3 * t2 + 1) * ys[i] +
      (t3 - 2 * t2 + t) * h * m[i] +
      (-2 * t3 + 3 * t2) * ys[i + 1] +
      (t3 - t2) * h * m[i + 1]
    );
  };
}

const tempsDuFilm = courbeMonotone(PILOTE, true);

/* Lissage dans le temps : la même sensation à 60 Hz et à 120 Hz. */
function suivre(actuel: number, cible: number, dt: number, tau: number) {
  const suivant = actuel + (cible - actuel) * (1 - Math.exp(-dt / tau));
  return Math.abs(cible - suivant) < 2e-5 ? cible : suivant;
}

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
type Geometrie = { w: number; h: number; fw: number; fh: number };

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
  const indice = useRef<HTMLParagraphElement>(null);
  const fin = useRef<HTMLDivElement>(null);
  const passer = useRef<HTMLAnchorElement>(null);
  const portrait = useMedia(PORTRAIT.requete);
  const geometrie = useGeometrie(scene);

  useEffect(() => {
    const run = course.current;
    const st = scene.current;
    const v = video.current;
    const gr = grain.current;
    const ind = indice.current;
    const finEl = fin.current;
    const pas = passer.current;
    if (portrait === null) return;
    if (!run || !st || !v || !gr || !ind || !finEl || !pas) return;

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
    let cur = 0;
    let sortie = 0;
    let premier = true;
    let demande = -1;
    const debut = performance.now();
    let rect = run.getBoundingClientRect();
    let finPx = 1;
    let raf = 0;
    let dernier = 0;
    let actif = false;

    let reveille = false;
    const reveiller = () => {
      if (reveille) return;
      const essai = v.play();
      if (!essai) return;
      essai
        .then(() => {
          v.pause();
          if (fini) return;
          reveille = true;
          demande = -1;
          relancer();
        })
        .catch(() => v.pause());
    };
    const enLecture = () => {
      if (reveille) v.pause();
    };

    const ecrire = (maintenant: number, dt: number) => {
      rect = run.getBoundingClientRect();
      finPx = Math.max(1, finEl.offsetHeight);
      const g = geometrie;
      const etendue = Math.max(1, rect.height - g.h - finPx);
      const cible = borne(-rect.top / etendue);
      const cibleSortie = borne((-rect.top - etendue) / finPx);
      if (premier) {
        cur = cible;
        sortie = cibleSortie;
        premier = false;
      }
      cur = suivre(cur, cible, dt, TAU);
      sortie = suivre(sortie, cibleSortie, dt, 0.08);
      const p = cur;
      const t = tempsDuFilm(p);
      const o = doux(sortie);

      // ——— chercher l'image, une fois par nouvelle image ———
      if (reveille && !v.paused) v.pause();
      const idx = Math.min(DERNIERE, Math.max(0, Math.floor(t * FPS)));
      if (v.readyState >= 1 && !v.seeking && idx !== demande) {
        v.currentTime = (idx + 0.5) / FPS;
        demande = idx;
      }

      // ——— l'image se resserre d'un cheveu sur la fin, puis recule dans son cadre ———
      const resserre = doux(borne((p - PLAGE_RESSERRE[0]) / (PLAGE_RESSERRE[1] - PLAGE_RESSERRE[0])));
      const echelle = (1 + RESSERRE * (1 - resserre)) * (1 - 0.035 * o);
      poser(v, "transform", `scale(${echelle.toFixed(4)})`);

      // ——— sortie : le cadre lâche les bords de l'écran ———
      const etroit = g.w <= 640 || g.w / Math.max(1, g.h) < 0.8;
      const cote = (etroit ? 16 : Math.min(56, Math.max(24, g.w * 0.033))) * o;
      const haut = (etroit ? 72 : 88) * o;
      const bas = g.h * (etroit ? 0.12 : 0.1) * o;
      poser(st, "clip-path", o < 0.001 ? "none" : `inset(${haut.toFixed(1)}px ${cote.toFixed(1)}px ${bas.toFixed(1)}px round ${(24 * o).toFixed(1)}px)`);

      // ——— les titres ———
      const depuis = maintenant - debut;
      let introEnCours = false;
      for (const b of blocs) {
        const tps = TEMPS[b.id];
        let visible = 0;
        for (const ligne of b.lignes) {
          if (ligne.monte >= 0 && tps.monte) {
            // La ligne monte dans sa propre fenêtre (overflow caché) :
            // elle sort de derrière le bord, comme de derrière les toits.
            const [a, z] = tps.entree;
            const u = borne((p - a - ligne.monte * MONTEE.decalage) / (z - a - 2 * MONTEE.decalage));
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
              e = sortieQuartique(borne((p - a - debutLigne - m.k * pas) / (z - a)));
            }
            visible = Math.max(visible, e);
            cine(m, e);
          }
        }
        // Sortie : hors de mise au point — s'efface, s'adoucit, s'élève à peine.
        const x =
          b.id === "final"
            ? doux(borne(sortie / 0.42))
            : tps.sortie
              ? doux(borne((p - tps.sortie[0]) / (tps.sortie[1] - tps.sortie[0])))
              : 0;
        const op = 1 - x;
        poser(b.el, "opacity", op.toFixed(3));
        poser(b.el, "transform", x < 0.001 ? "none" : `translate3d(0, ${(-x * 10).toFixed(2)}px, 0) scale(${(1 + 0.015 * x).toFixed(4)})`);
        poser(b.el, "filter", x < 0.02 || op < 0.01 ? "none" : `blur(${(x * 7).toFixed(2)}px)`);
        poser(b.el, "visibility", op < 0.003 || visible < 0.003 ? "hidden" : "visible");
      }
      const indEntre = sortieCubique(borne((depuis - 2200) / 1400));
      if (indEntre < 1) introEnCours = true;
      const indSort = doux(borne((p - 0.004) / 0.022));
      poser(ind, "opacity", (indEntre * (1 - indSort)).toFixed(3));
      const pasSort = doux(borne(sortie / 0.3));
      poser(pas, "opacity", (1 - pasSort).toFixed(3));
      poser(pas, "visibility", pasSort > 0.99 ? "hidden" : "visible");

      const attente = v.readyState >= 1 && idx !== demande && !v.seeking;
      return cur !== cible || sortie !== cibleSortie || attente || introEnCours;
    };

    const tic = (maintenant: number) => {
      raf = 0;
      const dt = dernier ? Math.min(0.1, (maintenant - dernier) / 1000) : 1 / 60;
      dernier = maintenant;
      if (ecrire(maintenant, dt)) raf = requestAnimationFrame(tic);
      else dernier = 0;
    };
    function relancer() {
      if (!raf && actif) raf = requestAnimationFrame(tic);
    }

    // Le film ne travaille que lorsqu'il est près de l'écran.
    const io = new IntersectionObserver(
      ([e]) => {
        actif = !!e?.isIntersecting;
        if (actif) relancer();
      },
      { rootMargin: "50% 0px" },
    );
    io.observe(run);
    const surVisibilite = () => {
      if (!document.hidden) relancer();
    };
    const surMeta = () => {
      demande = -1;
      relancer();
    };
    v.addEventListener("seeked", relancer);
    v.addEventListener("playing", enLecture);
    v.addEventListener("loadedmetadata", surMeta);
    v.addEventListener("loadeddata", surMeta);
    window.addEventListener("scroll", relancer, { passive: true });
    window.addEventListener("resize", relancer);
    window.addEventListener("touchend", reveiller, { passive: true });
    window.addEventListener("pointerup", reveiller, { passive: true });
    document.addEventListener("visibilitychange", surVisibilite);
    geometrie.surChange = relancer;
    reveiller();
    relancer();

    return () => {
      fini = true;
      io.disconnect();
      if (raf) cancelAnimationFrame(raf);
      v.removeEventListener("seeked", relancer);
      v.removeEventListener("playing", enLecture);
      v.removeEventListener("loadedmetadata", surMeta);
      v.removeEventListener("loadeddata", surMeta);
      window.removeEventListener("scroll", relancer);
      window.removeEventListener("resize", relancer);
      window.removeEventListener("touchend", reveiller);
      window.removeEventListener("pointerup", reveiller);
      document.removeEventListener("visibilitychange", surVisibilite);
      geometrie.surChange = undefined;
    };
  }, [geometrie, portrait]);

  return (
    <section className="film-course" ref={course} aria-label="Elite Academy, présentation" data-chapitre="Ouverture">
      <div className="film-fin" ref={fin} aria-hidden="true" />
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

          <p className="film-indice" ref={indice} aria-hidden="true">
            <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.5">
              <path d="M12 5v14M6 13l6 6 6-6" />
            </svg>
            Faites défiler
          </p>
        </div>

        <a ref={passer} href="#apres-film" className="film-passer">
          Passer l&apos;introduction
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
            {c === " " ? " " : c}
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
  const g = useRef<Geometrie & { surChange?: () => void }>({ w: 1, h: 1, fw: 1, fh: 1 });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ecrire = () => {
      const w = el.clientWidth;
      const h = el.clientHeight;
      const fw = Math.max(w, (h * 16) / 9);
      const fh = Math.max(h, (w * 9) / 16);
      Object.assign(g.current, { w, h, fw, fh });
      el.style.setProperty("--fw", `${fw}px`);
      el.style.setProperty("--fh", `${fh}px`);
      el.style.setProperty("--fl", `${(w - fw) / 2}px`);
      el.style.setProperty("--ft", `${(h - fh) / 2}px`);
      g.current.surChange?.();
    };
    ecrire();
    const ro = new ResizeObserver(ecrire);
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref]);
  // L'objet est stable : le passer en dépendance ne relance pas l'effet.
  return g.current;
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
