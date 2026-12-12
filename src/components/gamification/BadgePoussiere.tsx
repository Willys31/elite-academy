"use client";

/**
 * Nouveau badge : un ticket qui se dissout en poussière orange et rejoint
 * la jauge de niveau.
 *
 * D'après l'effet de « Coupon Dust Checkout » (21st.dev, Modal.txt), sans
 * le passage en caisse : le ticket s'efface derrière un bord irrégulier ;
 * chaque grain se détache quand le bord le dépasse, flotte un instant, puis
 * suit une courbe de Bézier commune (élargie au milieu du vol) jusqu'à la
 * cible, qui s'illumine à mesure que les grains arrivent.
 *
 * Le ticket ne s'affiche qu'une fois par badge et par appareil : la clé
 * « rangée » est retenue dans le stockage local. Avec « réduire les
 * animations », le ticket s'efface simplement et la jauge s'illumine.
 */

import { useEffect, useRef, useState } from "react";

const STOCKAGE = "elite.badges-ranges";

/** Partition en secondes depuis le geste (d'après la référence, allongée pour un vol plus long). */
const T = {
  effaceA: 0.12,
  efface: 0.5,
  depart: 0.55,
  ecartDepart: 0.45,
  vol: 0.8,
  fin: 2.4,
};

type Arret = [number, string];
const TEINTE: Arret[] = [
  [0, "#ffa98a"],
  [0.35, "#e85a2b"],
  [0.7, "#b8441c"],
  [1, "#f47d55"],
];

const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
const douce = (x: number) => { x = clamp01(x); return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2; };
const bezier = (a: number, b: number, c: number, d: number, s: number) => {
  const m = 1 - s;
  return m * m * m * a + 3 * m * m * s * b + 3 * m * s * s * c + s * s * s * d;
};
function hasard(graine: number) {
  let a = graine >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function rgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function echantillon(arrets: Arret[], x: number): [number, number, number] {
  x = clamp01(x);
  for (let i = 1; i < arrets.length; i++) {
    if (x <= arrets[i][0]) {
      const [p0, c0] = arrets[i - 1];
      const [p1, c1] = arrets[i];
      const k = p1 === p0 ? 0 : (x - p0) / (p1 - p0);
      const a = rgb(c0), b = rgb(c1);
      return [0, 1, 2].map((j) => Math.round(a[j] + (b[j] - a[j]) * k)) as [number, number, number];
    }
  }
  return rgb(arrets[arrets.length - 1][1]);
}

/** Le bord de dissolution, en px depuis la gauche du ticket, à la hauteur v (0..1). */
const bord = (v: number, p: number, t: number, w: number) =>
  p * (w + 30) - 15 + 7 * Math.sin(v * 8.5 + t * 17) + 4 * Math.sin(v * 21 - t * 11);

function lireRanges(): string[] {
  try { return JSON.parse(localStorage.getItem(STOCKAGE) ?? "[]") as string[]; } catch { return []; }
}
function ranger(cle: string) {
  try { localStorage.setItem(STOCKAGE, JSON.stringify([...lireRanges().filter((c) => c !== cle), cle].slice(-60))); } catch { /* stockage indisponible */ }
}

export default function BadgePoussiere({
  cle,
  nom,
  description,
  palier,
  cibleId,
}: {
  /** Identifiant unique de l'obtention (badge, contexte, date). */
  cle: string;
  nom: string;
  description: string;
  palier?: string | null;
  /** id de l'élément que rejoint la poussière (la jauge de niveau). */
  cibleId: string;
}) {
  /* null tant que le stockage n'est pas lu : rien au rendu serveur, pas d'écart d'hydratation. */
  const [etat, setEtat] = useState<null | "visible" | "vol" | "range">(null);
  const ticketRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const raf = useRef(0);

  useEffect(() => {
    setEtat(lireRanges().includes(cle) ? "range" : "visible");
    return () => cancelAnimationFrame(raf.current);
  }, [cle]);

  const illuminer = (cible: HTMLElement | null) => {
    cible?.animate(
      [
        { boxShadow: "0 0 0 0 rgba(232,90,43,0)" },
        { boxShadow: "0 0 0 6px rgba(232,90,43,.28)", offset: 0.35 },
        { boxShadow: "0 0 0 0 rgba(232,90,43,0)" },
      ],
      { duration: 1100, easing: "cubic-bezier(.22,1,.36,1)" },
    );
  };

  const lancer = () => {
    const ticket = ticketRef.current;
    const canvas = canvasRef.current;
    const cible = document.getElementById(cibleId);
    if (!ticket || !canvas || etat !== "visible") return;
    ranger(cle);

    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches || !cible) {
      illuminer(cible);
      setEtat("range");
      return;
    }
    setEtat("vol");

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const W = window.innerWidth, H = window.innerHeight;
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const s0 = ticket.getBoundingClientRect();
    const c0 = cible.getBoundingClientRect();
    const tw = s0.width, th = s0.height;

    /* Les grains : un par ~6 px² du ticket, plafonnés pour les petits téléphones. */
    const rnd = hasard(cle.length * 7919 + 13);
    const n = Math.min(2600, Math.round((tw * th) / 6));
    const g = {
      u: new Float32Array(n), v: new Float32Array(n), rel: new Float32Array(n).fill(-1),
      dep: new Float32Array(n), dur: new Float32Array(n), vx: new Float32Array(n), vy: new Float32Array(n),
      j1x: new Float32Array(n), j1y: new Float32Array(n), j2x: new Float32Array(n), j2y: new Float32Array(n),
      lat: new Float32Array(n), taille: new Float32Array(n), sc: new Float32Array(n), col: [] as string[],
    };
    for (let k = 0; k < n; k++) {
      const u = rnd(), v = rnd();
      g.u[k] = u; g.v[k] = v;
      g.dep[k] = T.depart + u * T.ecartDepart + rnd() * 0.05;
      g.dur[k] = T.vol * (0.92 + rnd() * 0.16);
      g.vx[k] = -22 + rnd() * 42;
      g.vy[k] = (v - 0.5) * 44 + (rnd() - 0.6) * 28;
      g.j1x[k] = (rnd() - 0.5) * 60; g.j1y[k] = (rnd() - 0.5) * 50;
      g.j2x[k] = (rnd() - 0.5) * 50; g.j2y[k] = (rnd() - 0.5) * 36;
      g.lat[k] = (rnd() - 0.5) * 2;
      const etincelle = rnd() < 0.08;
      g.taille[k] = etincelle ? 2.4 : 1.2 + rnd() * 0.8;
      g.sc[k] = rnd() * 6.283;
      const base = echantillon(TEINTE, u * 0.75 + v * 0.25);
      /* Sur fond clair, les grains restent saturés ; les étincelles tirent vers le noir chaud. */
      const c = etincelle ? base.map((x) => Math.round(x * 0.62)) : base.map((x) => Math.round(x + (255 - x) * rnd() * 0.3));
      g.col.push(`rgb(${c[0]},${c[1]},${c[2]})`);
    }

    const t0 = performance.now();
    let illumine = false;
    const image = (now: number) => {
      const t = (now - t0) / 1000;
      /* Le défilement pendant le vol déplace ticket et cible : on suit les deux. */
      const s = ticket.getBoundingClientRect();
      const c = cible.getBoundingClientRect();
      const sdx = s.left - s0.left, sdy = s.top - s0.top;
      const tx0 = c.left, ty0 = c.top + c.height / 2 - 4, tlarg = c.width, thaut = 8;

      // 1. le ticket se dissout derrière un bord irrégulier
      const p = clamp01((t - T.effaceA) / T.efface);
      if (t >= T.effaceA) {
        if (p >= 1) ticket.style.clipPath = "inset(0 0 0 100%)";
        else {
          const pts: string[] = [];
          for (let k = 0; k <= 12; k++) {
            const v = k / 12;
            pts.push(`${bord(v, p, t, tw).toFixed(1)}px ${(v * th).toFixed(1)}px`);
          }
          pts.push(`${tw + 2}px ${th}px`, `${tw + 2}px 0px`);
          ticket.style.clipPath = `polygon(${pts.join(",")})`;
        }
      }

      // 2. la poussière
      const p1x = Math.min(W - 30, Math.max(s.left + tw * 0.5, tx0 + tlarg * 0.5) + 80);
      const p1y = Math.min(s.top, c.top) - 90;
      const p2x = tx0 + tlarg * 0.7;
      const p2y = ty0 - 70;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, W, H);
      let poses = 0;
      for (let k = 0; k < n; k++) {
        if (g.rel[k] < 0) {
          if (t >= T.effaceA && bord(g.v[k], p, t, tw) >= g.u[k] * tw) {
            g.rel[k] = t;
            if (g.dep[k] < t + 0.12) g.dep[k] = t + 0.12;
          } else continue;
        }
        const rel = g.rel[k], dep = g.dep[k], arr = dep + g.dur[k];
        const ex = tx0 + g.u[k] * tlarg, ey = ty0 + g.v[k] * thaut;
        let x: number, y: number, a = 1;
        if (t < arr) {
          const dt = Math.min(t, dep) - rel;
          const fr = (1 - Math.exp(-dt * 2.6)) / 2.6;
          const oscille = Math.sin(t * 5 + g.sc[k]) * 1.2;
          const bx = s0.left + sdx + g.u[k] * tw + g.vx[k] * fr + oscille;
          const by = s0.top + sdy + g.v[k] * th + g.vy[k] * fr + oscille * 0.6;
          if (t < dep) {
            x = bx; y = by; a = Math.min(1, (t - rel) * 14);
          } else {
            const q = douce((t - dep) / g.dur[k]);
            const c1x = p1x + g.j1x[k], c1y = p1y + g.j1y[k], c2x = p2x + g.j2x[k], c2y = p2y + g.j2y[k];
            x = bezier(bx, c1x, c2x, ex, q);
            y = bezier(by, c1y, c2y, ey, q);
            // le nuage s'élargit au milieu du vol
            const dx = bezier(bx, c1x, c2x, ex, Math.min(1, q + 0.01)) - x;
            const dy = bezier(by, c1y, c2y, ey, Math.min(1, q + 0.01)) - y;
            const ln = Math.hypot(dx, dy) || 1;
            const ecart = g.lat[k] * Math.sin(Math.PI * q) * 14;
            x += (-dy / ln) * ecart;
            y += (dx / ln) * ecart;
          }
        } else {
          poses++;
          a = 1 - (t - arr) / 0.16;
          if (a <= 0) continue;
          x = ex; y = ey;
        }
        ctx.globalAlpha = a * (0.68 + 0.32 * Math.sin(t * 19 + g.sc[k] * 3));
        ctx.fillStyle = g.col[k];
        const sz = g.taille[k];
        ctx.fillRect(x - sz / 2, y - sz / 2, sz, sz);
      }
      ctx.globalAlpha = 1;

      // 3. la jauge s'illumine quand la moitié des grains est arrivée
      if (!illumine && poses > n / 2) { illumine = true; illuminer(cible); }

      if (t < T.fin || poses < n) raf.current = requestAnimationFrame(image);
      else {
        ctx.clearRect(0, 0, W, H);
        /* La place vide du ticket se replie, au lieu de disparaître d'un coup sous les yeux. */
        const pli = ticket.animate(
          [
            { height: `${ticket.offsetHeight}px`, marginTop: getComputedStyle(ticket).marginTop, paddingTop: "16px", paddingBottom: "16px" },
            { height: "0px", marginTop: "0px", paddingTop: "0px", paddingBottom: "0px" },
          ],
          { duration: 420, easing: "cubic-bezier(.22,1,.36,1)", fill: "forwards" },
        );
        pli.onfinish = () => setEtat("range");
      }
    };
    raf.current = requestAnimationFrame(image);
  };

  if (etat === null || etat === "range") return null;

  return (
    <>
      <div
        ref={ticketRef}
        className="relative isolate mt-6 flex flex-wrap items-center gap-4 overflow-hidden rounded-2xl bg-[linear-gradient(110deg,#fff5f0,#ffe7dc_45%,#ffcdb8)] px-5 py-4 ring-1 ring-brand-200 sm:flex-nowrap"
        role="status"
      >
        {/* Perforation du ticket. */}
        <span aria-hidden className="absolute inset-y-3 left-[4.25rem] border-l-2 border-dashed border-brand-300/70" />
        <span aria-hidden className="flex size-12 shrink-0 items-center justify-center rounded-full bg-white text-brand-700 shadow-[0_6px_16px_-8px_rgba(184,68,28,.6)]">
          <svg viewBox="0 0 24 24" className="size-6" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="12" cy="9" r="5.5" />
            <path d="M8.6 13.4 7 21l5-2.6L17 21l-1.6-7.6" />
          </svg>
        </span>
        <div className="min-w-0 flex-1 pl-3">
          <p className="text-xs font-medium uppercase tracking-[0.14em] text-brand-800">
            Nouveau badge{palier ? ` · ${palier}` : ""}
          </p>
          <p className="font-display text-2xl leading-tight text-ink-950">{nom}</p>
          <p className="text-xs text-slate-600">{description}</p>
        </div>
        <button
          type="button"
          onClick={lancer}
          disabled={etat !== "visible"}
          className="inline-flex min-h-11 w-full items-center justify-center rounded-full bg-brand-700 px-5 text-sm font-semibold text-white transition-colors hover:bg-brand-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-700 sm:w-auto"
        >
          Ajouter à mon niveau
        </button>
      </div>
      <canvas ref={canvasRef} aria-hidden="true" className="pointer-events-none fixed inset-0 z-[60] h-full w-full" />
    </>
  );
}
