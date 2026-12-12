"use client";

/**
 * Bouton d'envoi d'une réponse : la copie part chez le formateur.
 *
 * D'après « Depot — Animated Order Button » (Code and Chill, 21st.dev,
 * Modal.txt), adapté à la charte Elite Experience et branché sur un vrai
 * envoi de formulaire.
 *
 * À l'envoi, le libellé s'efface et l'intérieur de la pilule devient une
 * rue : une enveloppe scellée d'orange est posée sur la chaussée, la
 * navette arrive, pique du nez au freinage, lève son volet, prend
 * l'enveloppe, baisse le volet, s'accroupit sur l'essieu arrière et repart.
 * La pilule se referme sur une coche.
 *
 * Le bouton suit l'envoi réel (`enCours`, `erreur`) :
 * - le serveur répond avant la fin de la scène : la scène se termine, puis
 *   la coche ;
 * - il répond après : la navette partie, la pilule affiche « Envoi en
 *   cours… » jusqu'à la réponse ;
 * - il renvoie une erreur : la scène s'arrête net et le bouton revient au
 *   repos (le formulaire affiche l'erreur).
 *
 * Un seul canal par nombre qui bouge ; toutes les pièces qui doivent
 * s'accorder lisent le même nombre (position de la navette, volet,
 * tangage, ressorts, enveloppe). Avec « réduire les animations », pas de
 * rue : un simple fondu vers la coche.
 */

import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type RefObject } from "react";

type Phase = "repos" | "scene" | "attente" | "fait";

export interface BoutonEnvoiProps {
  libelle: string;
  /** Libellé pendant l'attente du serveur, une fois la navette partie. */
  libelleAttente?: string;
  /** Libellé qui arrive avec la coche. */
  libelleFait?: string;
  /** Ce que lit la région annoncée aux lecteurs d'écran une fois l'envoi fait. */
  messageFait?: string;
  /** L'envoi est en cours côté serveur (useActionState / useFormStatus). */
  enCours: boolean;
  /** Le dernier envoi a renvoyé une erreur. */
  erreur?: boolean;
  className?: string;
}

/* ---- les repères, en unités du viewBox (la scène d'origine fait 332 de large) */
const SCENE_W = 332;
const SCENE_H = 62;
const PARKED = 50; // le volet latéral s'arrête sur l'enveloppe
const BAY_X = PARKED + 46;
const ROAD_X = 89; // entre les essieux, dégagé de la roue arrière
const ROAD_Y = 36.5;
const FLOOR_Y = 24.5;
const START_Y = -12; // au-dessus du cadre : l'enveloppe tombe DANS l'image
const WHEEL_DEG = 7.639; // 360 / (2π · 7,5) : les roues ne patinent jamais
const PITCH_OX = 77.5;
const PITCH_OY = 34.5;
const SHUTTER_TOP = 8;
const BAY_H = 24;

/* ---- courbes ------------------------------------------------------------ */
type Ease = (t: number) => number;

/** cubic-bezier() CSS, résolue en x puis échantillonnée en y. */
function bezier(x1: number, y1: number, x2: number, y2: number): Ease {
  const cx = 3 * x1, bx = 3 * (x2 - x1) - cx, ax = 1 - cx - bx;
  const cy = 3 * y1, by = 3 * (y2 - y1) - cy, ay = 1 - cy - by;
  const sx = (t: number) => ((ax * t + bx) * t + cx) * t;
  const sy = (t: number) => ((ay * t + by) * t + cy) * t;
  const dx = (t: number) => (3 * ax * t + 2 * bx) * t + cx;
  return (x) => {
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    let t = x;
    for (let i = 0; i < 6; i++) {
      const e = sx(t) - x;
      if (Math.abs(e) < 1e-5) return sy(t);
      const d = dx(t);
      if (Math.abs(d) < 1e-6) break;
      t -= e / d;
    }
    let lo = 0, hi = 1;
    t = x;
    for (let i = 0; i < 24; i++) {
      const v = sx(t);
      if (Math.abs(v - x) < 1e-5) break;
      if (v < x) lo = t; else hi = t;
      t = (lo + hi) / 2;
    }
    return sy(t);
  };
}

const LINEAR: Ease = (t) => t;
const EASE_OUT = bezier(0, 0, 0.58, 1);
/* Un freinage ne dépasse jamais : une navette qui recule deux images à l'arrivée, l'œil ne voit que ça. */
const BRAKE = bezier(0.24, 0.62, 0.3, 1);
const LAUNCH = bezier(0.5, 0, 0.74, 0.52);
const SETTLE = bezier(0.22, 1, 0.36, 1);
const DROP = bezier(0.42, 0, 0.72, 1);
const SHUTTER_UP = bezier(0.3, 0.85, 0.35, 1);
const SHUTTER_DOWN = bezier(0.45, 0, 0.4, 1);
const HOP_RISE = bezier(0.2, 0.72, 0.4, 1);
const HOP_FALL = bezier(0.5, 0, 0.85, 0.6);

/** Un nombre animable. Il retient son départ quand on appelle `to()`. */
class Channel {
  v: number; a: number; b: number; t = 1; d = 0; e: Ease = LINEAR;
  constructor(v: number) { this.v = this.a = this.b = v; }
  to(b: number, d: number, e: Ease) {
    this.a = this.v; this.b = b; this.d = d; this.e = e; this.t = d > 0 ? 0 : 1;
    if (this.t === 1) this.v = b;
  }
  set(v: number) { this.v = this.a = this.b = v; this.t = 1; }
  tick(dt: number) {
    if (this.t >= 1) return false;
    this.t = Math.min(1, this.t + dt / this.d);
    this.v = this.a + (this.b - this.a) * this.e(this.t);
    return true;
  }
}

const reducedQuery = () =>
  typeof window !== "undefined" ? window.matchMedia("(prefers-reduced-motion: reduce)") : null;

/** Fin de la scène (la navette est sortie), en ms depuis l'envoi. */
const FIN_SCENE = 3700;
/** Durée d'affichage de la coche avant le retour au repos. */
const DUREE_FAIT = 3600;

const STYLES = `
.be-root{
  --be-orange:#e85a2b; --be-orange-1:#b8441c; --be-orange-2:#a83d17;
  --be-creme:#fbf8f4; --be-lampe:#ffd6b8;
  --be-asphalte-1:#2a2421; --be-asphalte-2:#0d0b0a;
  --be-coque:#f5efe8; --be-coque-lit:#fffdf9; --be-vitre:#2a2622; --be-pneu:#17140f;
  --be-lame-a:#d8cfc4; --be-lame-b:#b3a796;
  --be-vert-1:#0f5b45; --be-vert-2:#083d2e; --be-coche:#7ee2b8;
  --be-ease:cubic-bezier(.22,1,.36,1);
  position:relative; width:100%;
  font-family:var(--police-texte),ui-sans-serif,system-ui,sans-serif;
}
.be-cta{
  position:relative; display:grid; place-items:center;
  width:100%; height:56px; padding:0; border:0; border-radius:999px;
  overflow:hidden; isolation:isolate;
  font:inherit; color:var(--be-creme); cursor:pointer;
  -webkit-tap-highlight-color:transparent;
  transition:transform 220ms var(--be-ease), box-shadow 220ms var(--be-ease);
  box-shadow:0 12px 26px -14px rgb(184 68 28 / .75);
}
.be-cta::before,.be-cta::after,.be-repos{ content:""; position:absolute; inset:0; z-index:0; border-radius:inherit; }
.be-cta::before{
  background:linear-gradient(180deg,rgb(255 255 255 / .08),rgb(255 255 255 / 0) 42%),
    linear-gradient(180deg,var(--be-asphalte-1),var(--be-asphalte-2));
}
.be-repos{
  background:linear-gradient(180deg,rgb(255 255 255 / .12),rgb(255 255 255 / 0) 46%),
    linear-gradient(180deg,var(--be-orange-1),var(--be-orange-2));
  transition:opacity 260ms linear;
}
.be-cta::after{
  background:linear-gradient(180deg,rgb(255 255 255 / .1),rgb(255 255 255 / 0) 44%),
    linear-gradient(180deg,var(--be-vert-1),var(--be-vert-2));
  opacity:0; transition:opacity 320ms var(--be-ease);
}
@media (hover:hover){ .be-root[data-phase="repos"] .be-cta:hover{ transform:translateY(-1px); } }
.be-root[data-phase="repos"] .be-cta:active{ transform:translateY(0) scale(.99); }
.be-cta:focus-visible{ outline:2px solid var(--be-orange-1); outline-offset:3px; }
/* Occupé = aria-disabled et non disabled : le bouton garde le focus pendant la scène. */
.be-cta[aria-disabled="true"]{ cursor:default; box-shadow:none; }

.be-libelles{ position:relative; z-index:3; display:grid; grid-template-areas:"l"; place-items:center; }
.be-libelle{
  grid-area:l; display:flex; align-items:center; gap:9px;
  font-size:15px; font-weight:550; letter-spacing:-.005em; white-space:nowrap;
  opacity:0; visibility:hidden; transform:translateY(9px);
  transition:opacity 180ms linear, transform 320ms var(--be-ease), visibility 180ms linear;
}
.be-root[data-phase="repos"] .be-libelle--go,
.be-root[data-phase="attente"] .be-libelle--attente,
.be-root[data-phase="fait"] .be-libelle--fait{ opacity:1; visibility:visible; transform:none; }
.be-root[data-phase="scene"] .be-libelle--go{ transform:translateY(-9px); }
.be-coche{
  width:19px; height:19px; flex:none; fill:none; stroke:var(--be-coche);
  stroke-width:2.6; stroke-linecap:round; stroke-linejoin:round;
  stroke-dasharray:1; stroke-dashoffset:1;
  transition:stroke-dashoffset 420ms var(--be-ease);
}
.be-root[data-phase="fait"] .be-coche{ stroke-dashoffset:0; transition-delay:120ms; }
.be-roue-attente{
  width:15px; height:15px; border-radius:999px; border:2px solid rgb(255 255 255 / .3); border-top-color:var(--be-orange);
  animation:be-tour 800ms linear infinite;
}
@keyframes be-tour{ to{ transform:rotate(360deg); } }

.be-scene{ position:absolute; inset:0; z-index:1; opacity:0; transition:opacity 240ms linear; }
.be-scene svg{ display:block; width:100%; height:100%; }
.be-root[data-phase="scene"] .be-scene{ opacity:1; }
.be-root:not([data-phase="repos"]) .be-repos{ opacity:0; }
.be-root[data-phase="fait"] .be-cta::after{ opacity:1; }

.be-bord{ stroke:rgb(255 255 255 / .16); stroke-width:1; }
.be-tirets{ stroke:rgb(255 255 255 / .1); stroke-width:1.6; stroke-linecap:round; }
.be-flaque-pres{ stop-color:var(--be-lampe); stop-opacity:.15; }
.be-flaque-loin{ stop-color:var(--be-lampe); stop-opacity:0; }

.be-pneu{ fill:var(--be-pneu); }
.be-jante{ fill:var(--be-coque); }
.be-rayons{ stroke:var(--be-pneu); stroke-width:1.1; stroke-linecap:round; fill:none; }
.be-coque{ fill:var(--be-coque); }
.be-toit{ fill:var(--be-coque-lit); }
.be-bande{ fill:var(--be-orange); }
.be-ombre{ fill:rgb(23 20 15 / .12); }
.be-vitre{ fill:var(--be-vitre); }
.be-joint{ stroke:rgb(23 20 15 / .22); stroke-width:.8; }
.be-poignee{ stroke:rgb(23 20 15 / .35); stroke-width:1.1; stroke-linecap:round; }
.be-retro{ stroke:var(--be-vitre); stroke-width:1.4; stroke-linecap:round; }
.be-marque{ fill:#3a332c; font-family:var(--police-titre),Georgia,serif; font-size:6.4px; font-weight:600; letter-spacing:1.1px; }
.be-soute{ fill:#100d0b; }
.be-plancher{ fill:#4a4038; }
.be-cadre{ fill:none; stroke:rgb(23 20 15 / .3); stroke-width:1; }
.be-lame{ fill:var(--be-lame-a); }
.be-lame-trait,.be-rail{ fill:var(--be-lame-b); }

.be-feu{ fill:var(--be-lampe); opacity:.34; transition:opacity 160ms linear; }
.be-feu--avant{ opacity:.5; }
.be-faisceau{ opacity:0; transition:opacity 260ms linear; }
.be-faisceau-pres{ stop-color:var(--be-lampe); stop-opacity:.5; }
.be-faisceau-loin{ stop-color:var(--be-lampe); stop-opacity:0; }
.be-navette.roule .be-faisceau,.be-navette.roule .be-feu--avant{ opacity:1; }
.be-navette.freine .be-feu--arriere{ opacity:1; fill:#ff7a4d; }

.be-vitesse{ stroke:var(--be-creme); stroke-width:1.4; stroke-linecap:round; opacity:0; transition:opacity 140ms linear; }
.be-navette.demarre .be-vitesse{ opacity:.5; transition-delay:90ms; }
.be-poussiere{ fill:var(--be-creme); opacity:0; }
.be-navette.demarre .be-poussiere{ animation:be-poussiere 620ms var(--be-ease) 40ms 1; }
@keyframes be-poussiere{
  0%{ opacity:0; transform:translate(0,0) scale(.4); }
  22%{ opacity:.2; transform:translate(-3px,-1px) scale(.85); }
  100%{ opacity:0; transform:translate(-18px,-5px) scale(1.6); }
}

.be-enveloppe{ fill:#fffdf9; }
.be-rabat{ fill:none; stroke:#cbbfb1; stroke-width:.9; stroke-linejoin:round; }
.be-cachet{ fill:var(--be-orange); }

.be-sr{ position:absolute; width:1px; height:1px; padding:0; margin:-1px; overflow:hidden; clip-path:inset(50%); white-space:nowrap; border:0; }

@media (max-width:420px){ .be-cta{ height:54px; } .be-libelle{ font-size:14px; } }
@media (forced-colors:active){ .be-cta{ border:1px solid ButtonText; } }
@media (prefers-reduced-motion:reduce){
  .be-scene{ display:none; }
  .be-cta,.be-cta:hover,.be-cta:active{ transform:none; transition:none; }
  .be-libelle,.be-root[data-phase] .be-libelle{ transform:none; transition:opacity 300ms linear, visibility 300ms linear; }
  .be-coche{ stroke-dashoffset:0; transition:none; }
  .be-roue-attente{ animation-duration:2s; }
}
`;

const BODY = "M4 34 L4 9 Q4 4 9 4 L80 4 L80 12 L97 12 L107 22 L112 22 Q117 22 117 28 L117 34 Z";

function Roue({ x, roueRef }: { x: number; roueRef: RefObject<SVGGElement | null> }) {
  return (
    <g transform={`translate(${x} 36.5)`}>
      <g ref={roueRef}>
        <circle className="be-pneu" r="7.5" />
        <circle className="be-jante" r="4.2" />
        <path className="be-rayons" d="M0 -4.2 L0 4.2 M-3.64 -2.1 L3.64 2.1 M-3.64 2.1 L3.64 -2.1" />
        <circle className="be-pneu" r="1.5" />
      </g>
    </g>
  );
}

export default function BoutonEnvoi({
  libelle,
  libelleAttente = "Envoi en cours…",
  libelleFait = "Réponse envoyée",
  messageFait = "Votre réponse est envoyée.",
  enCours,
  erreur = false,
  className = "",
}: BoutonEnvoiProps) {
  const [phase, setPhase] = useState<Phase>("repos");
  const [annonce, setAnnonce] = useState("");
  /* Largeur du viewBox : la rue s'étend sur toute la pilule, la scène reste au centre. */
  const [largeurVue, setLargeurVue] = useState(SCENE_W);

  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const id = (s: string) => `be${uid}-${s}`;

  const ctaRef = useRef<HTMLButtonElement>(null);
  const navetteRef = useRef<SVGGElement>(null);
  const ressortRef = useRef<SVGGElement>(null);
  const tangageRef = useRef<SVGGElement>(null);
  const voletRef = useRef<SVGRectElement>(null);
  const railRef = useRef<SVGRectElement>(null);
  const roueARef = useRef<SVGGElement>(null);
  const roueBRef = useRef<SVGGElement>(null);
  const enveloppeRef = useRef<SVGGElement>(null);
  const coupeRef = useRef<SVGRectElement>(null);

  const vueX = (SCENE_W - largeurVue) / 2;
  /* Entrée et sortie juste hors de la pilule, quelle que soit sa largeur. */
  const bornes = useRef({ gauche: -130, droite: 350 });
  bornes.current = { gauche: Math.min(-130, vueX - 126), droite: Math.max(350, vueX + largeurVue + 6) };

  const textes = useRef({ messageFait });
  textes.current = { messageFait };

  const api = useRef<{ lancer: () => void; finir: (ok: boolean) => void; repos: () => void } | null>(null);
  const etat = useRef<{ phase: Phase; sceneFinie: boolean; reponse: null | boolean }>({
    phase: "repos",
    sceneFinie: false,
    reponse: null,
  });

  useLayoutEffect(() => {
    const el = ctaRef.current;
    if (!el) return;
    const mesurer = () => {
      const r = el.getBoundingClientRect();
      if (r.height > 0) setLargeurVue(Math.max(SCENE_W, (r.width / r.height) * SCENE_H));
    };
    mesurer();
    const ro = new ResizeObserver(mesurer);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const vx = new Channel(bornes.current.gauche);
    const volet = new Channel(1);
    const tangage = new Channel(0);
    const ressort = new Channel(0);
    const ex = new Channel(ROAD_X);
    const ey = new Channel(START_Y);
    const tous = [vx, volet, tangage, ressort, ex, ey];

    let aBord = false;
    let raf = 0, last = 0, vivant = true;
    let minuteurs: number[] = [];

    const dessiner = () => {
      const x = vx.v;
      navetteRef.current?.setAttribute("transform", `translate(${x.toFixed(2)} 3.5)`);
      const tour = `rotate(${(x * WHEEL_DEG).toFixed(2)})`;
      roueARef.current?.setAttribute("transform", tour);
      roueBRef.current?.setAttribute("transform", tour);
      ressortRef.current?.setAttribute("transform", `translate(0 ${ressort.v.toFixed(3)})`);
      tangageRef.current?.setAttribute("transform", `rotate(${tangage.v.toFixed(3)} ${PITCH_OX} ${PITCH_OY})`);
      const s = volet.v;
      voletRef.current?.setAttribute(
        "transform",
        `translate(0 ${SHUTTER_TOP}) scale(1 ${s.toFixed(4)}) translate(0 ${-SHUTTER_TOP})`,
      );
      railRef.current?.setAttribute("transform", `translate(0 ${((s - 1) * BAY_H).toFixed(3)})`);
      enveloppeRef.current?.setAttribute("transform", `translate(${(ex.v - x).toFixed(2)} ${ey.v.toFixed(2)})`);
      /* Le volet cache l'enveloppe d'autant qu'il la recouvre : volet baissé, elle a disparu. */
      const cache = aBord ? Math.max(0, s * BAY_H - 9) : -40;
      coupeRef.current?.setAttribute("y", (-7.5 + cache).toFixed(3));
    };

    const boucle = (t: number) => {
      const dt = last ? Math.min(64, t - last) : 16.7;
      last = t;
      let bouge = false;
      for (const c of tous) bouge = c.tick(dt) || bouge;
      dessiner();
      if (bouge) raf = requestAnimationFrame(boucle);
      else { raf = 0; last = 0; }
    };
    const relancer = () => {
      if (!raf && vivant) { last = 0; raf = requestAnimationFrame(boucle); }
    };

    const navette = (ajout: string[], retrait: string[] = []) => {
      const el = navetteRef.current;
      if (!el) return;
      el.classList.remove(...retrait);
      el.classList.add(...ajout);
    };

    const aller = (p: Phase) => { etat.current.phase = p; setPhase(p); };
    const vider = () => { minuteurs.forEach(clearTimeout); minuteurs = []; };

    const remettre = () => {
      navette([], ["roule", "freine", "demarre"]);
      aBord = false;
      vx.set(bornes.current.gauche); volet.set(1); tangage.set(0); ressort.set(0);
      ex.set(ROAD_X); ey.set(START_Y);
      dessiner();
    };

    const fait = () => {
      vider();
      navette([], ["roule", "freine", "demarre"]);
      aller("fait");
      setAnnonce(textes.current.messageFait);
      minuteurs.push(window.setTimeout(() => { if (vivant) { remettre(); aller("repos"); setAnnonce(""); } }, DUREE_FAIT));
    };

    /* La partition : des ms absolues depuis l'envoi, un temps en retard ne décale pas les suivants. */
    const partition = (): [number, () => void][] => [
      [80, () => ey.to(ROAD_Y, 300, DROP)], // l'enveloppe est posée sur la chaussée
      [260, () => { navette(["roule"]); vx.to(PARKED, 880, BRAKE); }], // la navette arrive et freine
      [940, () => navette(["freine"])],
      [1140, () => tangage.to(1.8, 150, EASE_OUT)], // elle pique du nez
      [1300, () => { navette([], ["roule", "freine"]); tangage.to(0, 360, SETTLE); }],
      [1380, () => volet.to(0, 300, SHUTTER_UP)], // le volet se lève
      [1810, () => { ex.to(93, 210, LINEAR); ey.to(17.5, 210, HOP_RISE); }], // l'enveloppe saute à bord
      [2020, () => { ex.to(BAY_X, 160, LINEAR); ey.to(FLOOR_Y, 160, HOP_FALL); }],
      [2180, () => { aBord = true; ressort.to(1.5, 90, EASE_OUT); }], // les ressorts prennent le poids
      [2270, () => ressort.to(0, 320, SETTLE)],
      [2420, () => volet.to(1, 280, SHUTTER_DOWN)], // le volet redescend
      [2760, () => tangage.to(-2, 160, EASE_OUT)], // accroupie sur l'essieu arrière…
      [2920, () => {
        navette(["roule", "demarre"]);
        vx.to(bornes.current.droite, 760, LAUNCH); // … et elle part
        tangage.to(0.5, 340, SETTLE);
      }],
      [3260, () => tangage.to(0, 300, EASE_OUT)],
      [FIN_SCENE, () => {
        etat.current.sceneFinie = true;
        if (etat.current.reponse === true) fait();
        else { navette([], ["roule", "demarre"]); aller("attente"); }
      }],
    ];

    const lancer = () => {
      vider();
      remettre();
      etat.current.sceneFinie = false;
      etat.current.reponse = null;
      setAnnonce("Envoi de votre réponse…");
      if (reducedQuery()?.matches) {
        etat.current.sceneFinie = true;
        aller("attente");
        return;
      }
      aller("scene");
      minuteurs = partition().map(([a, temps]) =>
        window.setTimeout(() => { if (vivant) { temps(); relancer(); } }, a),
      );
    };

    /* Réponse du serveur. Erreur : arrêt net. Succès : la coche, dès que la navette est sortie. */
    const finir = (ok: boolean) => {
      if (etat.current.phase === "repos" || etat.current.phase === "fait") return;
      if (!ok) { vider(); remettre(); aller("repos"); setAnnonce(""); return; }
      etat.current.reponse = true;
      if (etat.current.sceneFinie) fait();
    };

    const repos = () => { vider(); remettre(); aller("repos"); setAnnonce(""); };

    /* Qui coupe les animations en pleine scène obtient l'issue, pas une navette figée. */
    const mq = reducedQuery();
    const surMouvement = (e: MediaQueryListEvent) => {
      if (e.matches && etat.current.phase === "scene") {
        vider(); remettre(); etat.current.sceneFinie = true;
        if (etat.current.reponse) fait(); else aller("attente");
      }
    };
    mq?.addEventListener("change", surMouvement);

    api.current = { lancer, finir, repos };
    remettre();

    return () => {
      vivant = false;
      vider();
      cancelAnimationFrame(raf);
      mq?.removeEventListener("change", surMouvement);
      api.current = null;
    };
  }, []);

  /* Suit l'envoi réel : début → scène ; fin → coche ou retour au repos. */
  const precedent = useRef(enCours);
  useEffect(() => {
    if (enCours && !precedent.current) api.current?.lancer();
    if (!enCours && precedent.current) api.current?.finir(!erreur);
    precedent.current = enCours;
  }, [enCours, erreur]);

  const occupe = phase === "scene" || phase === "attente";
  const nom = phase === "scene" ? libelleAttente : undefined;
  const tirets: number[] = [];
  for (let x = Math.floor((vueX - 20) / 40) * 40 + 6; x < vueX + largeurVue + 20; x += 40) tirets.push(x);

  return (
    <div className={`be-root ${className}`} data-phase={phase}>
      <style>{STYLES}</style>
      <button
        ref={ctaRef}
        type="submit"
        className="be-cta"
        aria-label={nom}
        aria-disabled={occupe || undefined}
        aria-busy={occupe || undefined}
        onClick={(e) => {
          /* Pas de double envoi pendant que la navette roule ou que le serveur répond. */
          if (occupe) e.preventDefault();
          else if (phase === "fait") api.current?.repos();
        }}
      >
        <span className="be-repos" aria-hidden="true" />
        {/* La rue vit dans la découpe de la pilule : la navette entre et sort par ses bouts arrondis. */}
        <span className="be-scene" aria-hidden="true">
          <svg viewBox={`${vueX} 0 ${largeurVue} ${SCENE_H}`} preserveAspectRatio="xMidYMid slice" focusable="false">
            <defs>
              <clipPath id={id("coque")} clipPathUnits="userSpaceOnUse">
                <path d={BODY} />
              </clipPath>
              <pattern id={id("lames")} width="4" height="3.4" patternUnits="userSpaceOnUse">
                <rect className="be-lame" width="4" height="3.4" />
                <rect className="be-lame-trait" width="4" height="1.1" y="2.3" />
              </pattern>
              <linearGradient id={id("faisceau")} x1="0" y1="0" x2="1" y2="0">
                <stop className="be-faisceau-pres" offset="0" />
                <stop className="be-faisceau-loin" offset="1" />
              </linearGradient>
              <radialGradient id={id("flaque")} cx=".5" cy="1" r=".72">
                <stop className="be-flaque-pres" offset="0" />
                <stop className="be-flaque-loin" offset="1" />
              </radialGradient>
              <clipPath id={id("coupe")} clipPathUnits="userSpaceOnUse">
                <rect ref={coupeRef} x="-20" y="-47.5" width="40" height="60" />
              </clipPath>
            </defs>

            {/* la rue */}
            <g>
              <ellipse cx="128" cy="47.5" rx="86" ry="15" fill={`url(#${id("flaque")})`} />
              <line className="be-bord" x1={vueX - 20} y1="47.5" x2={vueX + largeurVue + 20} y2="47.5" />
              <g className="be-tirets">
                {tirets.map((x) => (
                  <line key={x} x1={x} y1="53" x2={x + 18} y2="53" />
                ))}
              </g>
            </g>

            {/* la navette : tout ce qui suit lit son unique position */}
            <g ref={navetteRef} className="be-navette" transform={`translate(${bornes.current.gauche} 3.5)`}>
              <g className="be-vitesse">
                <line x1="-24" y1="12" x2="-6" y2="12" />
                <line x1="-30" y1="21" x2="-8" y2="21" />
                <line x1="-22" y1="30" x2="-5" y2="30" />
              </g>
              <g className="be-poussiere">
                <circle cx="10" cy="41" r="3.4" />
                <circle cx="1" cy="38" r="2.6" />
                <circle cx="-6" cy="42" r="2" />
              </g>

              <g ref={ressortRef}>
                <g ref={tangageRef}>
                  <path className="be-coque" d={BODY} />
                  <g clipPath={`url(#${id("coque")})`}>
                    <rect className="be-bande" x="0" y="26.5" width="122" height="4" />
                    <rect className="be-ombre" x="0" y="30.5" width="122" height="4" />
                    <rect className="be-toit" x="0" y="4" width="82" height="2.6" />
                  </g>

                  {/* la soute, et le volet roulant qui la ferme */}
                  <rect className="be-soute" x="30" y="8" width="32" height="24" rx="1.2" />
                  <rect className="be-plancher" x="30" y="30.6" width="32" height="1.4" />
                  <rect ref={voletRef} x="30" y="8" width="32" height="24" fill={`url(#${id("lames")})`} />
                  <rect ref={railRef} className="be-rail" x="29.4" y="30" width="33.2" height="2.2" rx="1.1" />
                  <rect className="be-cadre" x="29.4" y="7.4" width="33.2" height="25.2" rx="1.6" />

                  {/* cabine */}
                  <path className="be-vitre" d="M82.5 14 L89.4 14 L89.4 21 L82.5 21 Z" />
                  <path className="be-vitre" d="M91 14 L96 14 L103.6 21 L91 21 Z" />
                  <line className="be-joint" x1="80.8" y1="12.4" x2="80.8" y2="33" />
                  <line className="be-poignee" x1="83.6" y1="24.4" x2="87.4" y2="24.4" />
                  <path className="be-retro" d="M96.6 12.6 L100.4 10.4" />

                  <text className="be-marque" x="7.6" y="20">ÉLITE</text>

                  <rect className="be-feu be-feu--arriere" x="4.4" y="24" width="2.6" height="4.4" rx="1.2" />
                  <rect className="be-feu be-feu--avant" x="113.6" y="23.8" width="3.4" height="3.6" rx="1.4" />
                  <path className="be-faisceau" d="M116 24 L155 16 L155 34 L116 29 Z" fill={`url(#${id("faisceau")})`} />
                </g>
              </g>

              <Roue x={22} roueRef={roueARef} />
              <Roue x={99} roueRef={roueBRef} />

              {/* L'enveloppe est enfant de la navette mais annule son déplacement :
                  elle reste immobile sur la chaussée pendant que la navette vient à elle. */}
              <g ref={enveloppeRef} transform={`translate(${ROAD_X - bornes.current.gauche} ${START_Y})`}>
                <g clipPath={`url(#${id("coupe")})`}>
                  <rect className="be-enveloppe" x="-7.5" y="-3.5" width="15" height="11" rx="1.1" />
                  <path className="be-rabat" d="M-7 -3 L0 2.6 L7 -3" />
                  <circle className="be-cachet" cx="0" cy="2.4" r="1.9" />
                </g>
              </g>
            </g>
          </svg>
        </span>

        {/* Les trois libellés partagent une case : la pilule garde la même taille dans toutes les phases. */}
        <span className="be-libelles">
          <span className="be-libelle be-libelle--go">{libelle}</span>
          <span className="be-libelle be-libelle--attente" aria-hidden={phase !== "attente"}>
            <span className="be-roue-attente" aria-hidden="true" />
            {libelleAttente}
          </span>
          <span className="be-libelle be-libelle--fait">
            <svg className="be-coche" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
              <path d="M4.6 12.7 L9.6 17.6 L19.4 7.2" pathLength={1} />
            </svg>
            {libelleFait}
          </span>
        </span>
      </button>
      <p className="be-sr" role="status" aria-live="polite">{annonce}</p>
    </div>
  );
}
