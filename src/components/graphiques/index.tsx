"use client";

/**
 * Graphiques animés des tableaux de bord.
 *
 * D'après « Corbel — Sales Analytics Dashboard » (Code and Chill, 21st.dev,
 * Modal.txt) : on en garde les graphiques et le vocabulaire de mouvement
 * — « ça arrive vite et ça se pose longtemps », sans rebond — et on les
 * habille de la charte Elite Experience (blanc dominant, orange en accent,
 * noir chaud par touches). Données réelles, passées par les pages serveur.
 *
 * - Compteur : un nombre qui défile jusqu'à sa valeur.
 * - Apparition : une carte qui se pose dans l'ordre de lecture.
 * - JaugeArc : un arc, ses graduations et son curseur, menés par une seule valeur.
 * - BarresLoupe : des barres hachurées et une loupe orange qui glisse de l'une à l'autre.
 * - Anneau : une répartition en anneau, segment par segment.
 * - CarteChaleur : une grille jours × moments, qui s'allume du centre.
 *
 * Avec « réduire les animations », tout s'affiche directement à sa valeur.
 */

import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import {
  AnimatePresence,
  animate,
  motion,
  useInView,
  useMotionValue,
  useMotionValueEvent,
  useReducedMotion,
  useTransform,
} from "motion/react";

/* ── vocabulaire de mouvement (Corbel) ─────────────────────────────────── */
const EXPO: [number, number, number, number] = [0.16, 1, 0.3, 1];
const IN_OUT: [number, number, number, number] = [0.65, 0, 0.35, 1];
const POSE: [number, number, number, number] = [0.22, 1, 0.36, 1];

const nombre = (n: number) => Math.round(n).toLocaleString("fr-FR");
const remplissage = (v: number, max: number) => (1 - Math.min(1, max > 0 ? v / max : 0)) * 100;

/* ── Compteur ───────────────────────────────────────────────────────────── */

export function Compteur({
  valeur,
  suffixe = "",
  format: formatDonne,
  duree = 1.2,
  delai = 0,
  className,
}: {
  valeur: number;
  /** Ajouté après le nombre (« % »…) : utilisable depuis une page serveur. */
  suffixe?: string;
  /** Mise en forme libre ; seulement depuis un composant client (une fonction ne traverse pas la frontière serveur). */
  format?: (n: number) => string;
  duree?: number;
  delai?: number;
  className?: string;
}) {
  const format = formatDonne ?? ((n: number) => nombre(n) + suffixe);
  const reduit = useReducedMotion();
  const mv = useMotionValue(0);
  const texte = useTransform(mv, (v) => format(v));
  const ref = useRef<HTMLSpanElement>(null);
  const visible = useInView(ref, { once: true, margin: "0px 0px -10% 0px" });
  useEffect(() => {
    if (!visible) return;
    if (reduit) { mv.set(valeur); return; }
    const c = animate(mv, valeur, { duration: duree, delay: delai, ease: [0.33, 1, 0.68, 1] });
    return () => c.stop();
  }, [valeur, duree, delai, reduit, mv, visible]);
  return (
    <>
      <motion.span ref={ref} className={className} aria-hidden="true">{texte}</motion.span>
      <span className="sr-only">{format(valeur)}</span>
    </>
  );
}

/* ── Apparition ─────────────────────────────────────────────────────────── */

/** Une carte qui se pose dans l'ordre de lecture : elle monte, un rien d'échelle, et se pose. */
export function Apparition({
  rang = 0,
  className = "",
  children,
}: {
  rang?: number;
  className?: string;
  children: ReactNode;
}) {
  const reduit = useReducedMotion();
  return (
    <motion.div
      className={className}
      initial={reduit ? false : { opacity: 0, y: 26, scale: 0.985 }}
      whileInView={{ opacity: 1, y: 0, scale: 1 }}
      viewport={{ once: true, margin: "0px 0px -8% 0px" }}
      transition={{ duration: 0.9, ease: EXPO, delay: 0.05 + rang * 0.07 }}
    >
      {children}
    </motion.div>
  );
}

/* ── JaugeArc ───────────────────────────────────────────────────────────── */

const GRADUATIONS = 31;
const ARC = "M30 125 A90 90 0 0 1 210 125";
const LONGUEUR_ARC = Math.PI * 90;
const TRAITS = Array.from({ length: GRADUATIONS }, (_, i) => {
  const a = Math.PI - (i / (GRADUATIONS - 1)) * Math.PI;
  const r1 = 104, r2 = i % 5 === 0 ? 113 : 109;
  /* Arrondi : serveur et navigateur ne calculent pas les cosinus au même dernier chiffre (écart d'hydratation). */
  const r = (x: number) => Math.round(x * 100) / 100;
  return { x1: r(120 + r1 * Math.cos(a)), y1: r(125 - r1 * Math.sin(a)), x2: r(120 + r2 * Math.cos(a)), y2: r(125 - r2 * Math.sin(a)) };
});

/** Une seule valeur animée mène l'arc, le curseur, les graduations et le chiffre. */
export function JaugeArc({
  pourcent,
  libelle,
  sousTexte = "sur 100 %",
}: {
  pourcent: number;
  libelle: string;
  sousTexte?: string;
}) {
  const id = useId().replace(/:/g, "");
  const reduit = useReducedMotion();
  const v = useMotionValue(0);
  const ref = useRef<HTMLDivElement>(null);
  const visible = useInView(ref, { once: true });
  const cible = Math.max(0, Math.min(100, pourcent));
  useEffect(() => {
    if (!visible) return;
    if (reduit) { v.set(cible); return; }
    const c = animate(v, cible, { duration: 1.7, delay: 0.3, ease: IN_OUT });
    return () => c.stop();
  }, [cible, reduit, v, visible]);
  /* Tiret tracé à la main (et non pathLength) : un tiret de longueur nulle laissait un point au bout de l'arc. */
  const tiret = useTransform(v, (x) => `${((x / 100) * LONGUEUR_ARC).toFixed(2)} ${LONGUEUR_ARC + 20}`);
  const opaciteArc = useTransform(v, (x) => (x > 0.3 ? 1 : 0));
  const kx = useTransform(v, (x) => 120 + 90 * Math.cos(Math.PI - (x / 100) * Math.PI));
  const ky = useTransform(v, (x) => 125 - 90 * Math.sin(Math.PI - (x / 100) * Math.PI));
  const texte = useTransform(v, (x) => `${Math.round(x)}`);
  const [allumees, setAllumees] = useState(-1);
  useMotionValueEvent(v, "change", (x) => {
    const n = x > 0.5 ? Math.round((x / 100) * (GRADUATIONS - 1)) : -1;
    setAllumees((p) => (p === n ? p : n));
  });
  return (
    <div ref={ref} className="relative mx-auto w-full max-w-[290px]">
      <svg viewBox="0 0 240 136" className="block h-auto w-full overflow-visible" role="img" aria-label={`${libelle} : ${Math.round(cible)} %`}>
        <defs>
          <linearGradient id={`${id}g`} x1="0" x2="1" y1="0" y2="0">
            <stop offset="0" stopColor="#ffcdb8" />
            <stop offset=".55" stopColor="#e85a2b" />
            <stop offset="1" stopColor="#a83d17" />
          </linearGradient>
        </defs>
        <g>
          {TRAITS.map((t, i) => (
            <line key={i} {...t} stroke="#b8441c" strokeWidth={2} strokeLinecap="round" style={{ opacity: i <= allumees ? 0.85 : 0.14, transition: "opacity .25s" }} />
          ))}
        </g>
        <path d={ARC} fill="none" stroke="#f3f1ee" strokeWidth={16} strokeLinecap="round" />
        <motion.path d={ARC} fill="none" stroke={`url(#${id}g)`} strokeWidth={16} strokeLinecap="round" style={{ strokeDasharray: tiret, opacity: opaciteArc }} />
        <motion.circle r={10} cx={kx} cy={ky} fill="#fff" stroke="#b8441c" strokeWidth={3} />
        <motion.circle r={4} cx={kx} cy={ky} fill="#b8441c" />
      </svg>
      <div className="absolute inset-x-0 bottom-0 grid justify-items-center gap-0.5" aria-hidden="true">
        <p className="flex items-baseline gap-1">
          <motion.b className="text-[34px] font-semibold leading-none tracking-[-0.035em] tabular-nums text-ink-950">{texte}</motion.b>
          <span className="text-lg font-medium text-ink-900">%</span>
        </p>
        <small className="text-xs text-slate-500">{sousTexte}</small>
      </div>
    </div>
  );
}

/* ── BarresLoupe ────────────────────────────────────────────────────────── */

export interface Barre {
  /** Nom complet, lu par la bulle et les lecteurs d'écran. */
  libelle: string;
  /** Étiquette courte sous la barre. */
  court: string;
  valeur: number;
  /** Lignes supplémentaires de la bulle : [intitulé, valeur]. */
  details?: [string, string][];
}

export function BarresLoupe({
  barres,
  max: maxDonne,
  format = (n: number) => `${Math.round(n)} %`,
  moyenne,
  libelleGroupe,
  hauteur = 238,
}: {
  barres: Barre[];
  max?: number;
  format?: (n: number) => string;
  /** Trace la ligne pointillée de la moyenne. */
  moyenne?: number | null;
  libelleGroupe: string;
  hauteur?: number;
}) {
  const n = barres.length;
  const max = maxDonne ?? Math.max(1, ...barres.map((b) => b.valeur));
  const premier = barres.reduce((b, x, i) => (x.valeur < (barres[b]?.valeur ?? Infinity) ? i : b), 0);
  const [fixe, setFixe] = useState(premier);
  const [vue, setVue] = useState(premier);
  const [entree, setEntree] = useState(false);
  const colonnes = useRef<HTMLDivElement>(null);
  const boutons = useRef<(HTMLButtonElement | null)[]>([]);
  const reduit = useReducedMotion();
  const visible = useInView(colonnes, { once: true });
  useEffect(() => {
    if (!visible) return;
    const t = window.setTimeout(() => setEntree(true), reduit ? 0 : 1500);
    return () => window.clearTimeout(t);
  }, [reduit, visible]);
  if (n === 0) return null;

  const b = barres[vue] ?? barres[0];
  const haut = (hauteur * remplissage(b.valeur, max)) / 100;
  const bulleY = Math.max(-10, haut - 30 - 22 * (1 + (b.details?.length ?? 0)) - 14);
  const proche = (x: number) => {
    const box = colonnes.current?.getBoundingClientRect();
    if (!box || !box.width) return vue;
    return Math.max(0, Math.min(n - 1, Math.floor(((x - box.left) / box.width) * n)));
  };
  const auClavier = (i: number) => (e: KeyboardEvent<HTMLButtonElement>) => {
    const k = e.key === "ArrowRight" ? i + 1 : e.key === "ArrowLeft" ? i - 1 : e.key === "Home" ? 0 : e.key === "End" ? n - 1 : -1;
    if (k < 0 || k > n - 1) return;
    e.preventDefault();
    setFixe(k); setVue(k);
    boutons.current[k]?.focus();
  };
  const glisse = entree ? { duration: 0.55, ease: EXPO } : { duration: 0.7, ease: EXPO, delay: 1.5 };
  const pas = 100 / n;
  const anime = visible || reduit;

  return (
    <div className="relative pb-7">
      <div className="relative" style={{ height: hauteur }}>
        {/* Cinq lignes pointillées ; les libellés défilent jusqu'à l'échelle. */}
        <div className="absolute inset-0 flex flex-col justify-between" aria-hidden="true">
          {Array.from({ length: 5 }, (_, i) => (
            <div key={i} className="relative h-0 pl-11">
              <motion.i
                className="block origin-left border-t border-dashed border-sand-300"
                initial={{ scaleX: 0 }}
                animate={anime ? { scaleX: 1 } : undefined}
                transition={{ duration: 1.1, ease: EXPO, delay: 0.55 + i * 0.06 }}
              />
              <span className="absolute -top-2 left-0 w-9 text-right text-[11px] tabular-nums text-slate-500">
                {format(max * (1 - i / 4))}
              </span>
            </div>
          ))}
        </div>
        {/* La moyenne, en pointillé orange. */}
        {moyenne !== null && moyenne !== undefined ? (
          <motion.div
            className="pointer-events-none absolute left-11 right-0 top-0 z-[2] h-0 border-t-[1.5px] border-dashed border-brand-500"
            initial={{ opacity: 0, y: hauteur }}
            animate={anime ? { opacity: 1, y: hauteur * (1 - Math.min(1, moyenne / max)) } : undefined}
            transition={{ duration: 1, ease: EXPO, delay: entree ? 0.15 : 1.3 }}
            aria-hidden="true"
          >
            <span className="absolute -top-[21px] right-0 rounded-md bg-brand-50 px-[7px] py-px text-[11px] font-semibold text-brand-800">
              moy. {format(moyenne)}
            </span>
          </motion.div>
        ) : null}
        <div
          ref={colonnes}
          role="group"
          aria-label={`${libelleGroupe}. Flèches gauche et droite pour lire chaque barre.`}
          className="absolute inset-y-0 left-11 right-0 grid"
          style={{ gridTemplateColumns: `repeat(${n}, minmax(0, 1fr))` }}
          onPointerMove={(e) => { if (e.pointerType === "mouse") { const i = proche(e.clientX); if (i !== vue) setVue(i); } }}
          onPointerLeave={(e) => { if (e.pointerType === "mouse") setVue(fixe); }}
          onClick={(e) => { const i = proche(e.clientX); setFixe(i); setVue(i); }}
        >
          {/* La loupe : une barre orange qui glisse d'une colonne à l'autre. */}
          <motion.div
            className="pointer-events-none absolute inset-y-0 left-0 z-[1] flex justify-center"
            style={{ width: `${pas}%` }}
            initial={{ x: "0%", opacity: 0 }}
            animate={anime ? { x: `${vue * 100}%`, opacity: 1 } : undefined}
            transition={{ x: glisse, opacity: { duration: 0.3, delay: entree ? 0 : 1.4 } }}
            aria-hidden="true"
          >
            <span className="relative h-full w-[min(30px,66%)] overflow-hidden rounded-full">
              <motion.span
                className="absolute inset-0 rounded-full bg-[linear-gradient(180deg,#f47d55,#b8441c_40%,#873213)] shadow-[inset_0_1px_0_rgba(255,255,255,.35)]"
                initial={{ y: "100%" }}
                animate={anime ? { y: `${remplissage(b.valeur, max)}%` } : undefined}
                transition={entree ? { duration: 0.6, ease: EXPO } : { duration: 0.8, ease: EXPO, delay: 1.5 }}
              >
                <span className="absolute left-1/2 top-[7px] -ml-[5px] size-2.5 rounded-full bg-white shadow-[0_0_0_4px_rgba(255,255,255,.3)]" />
              </motion.span>
            </span>
          </motion.div>
          {barres.map((x, i) => (
            <button
              key={i}
              ref={(el) => { boutons.current[i] = el; }}
              type="button"
              tabIndex={i === fixe ? 0 : -1}
              aria-label={`${x.libelle} : ${format(x.valeur)}${(x.details ?? []).map(([k, v]) => `, ${k} ${v}`).join("")}`}
              onFocus={() => setVue(i)}
              onBlur={() => setVue(fixe)}
              onKeyDown={auClavier(i)}
              className="relative flex h-full justify-center rounded-[10px] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-600"
            >
              <span className="relative h-full w-[min(30px,66%)] overflow-hidden rounded-full">
                <motion.span
                  className="absolute inset-0 rounded-full"
                  style={{ background: "repeating-linear-gradient(-45deg,rgba(200,74,28,.24) 0 2px,transparent 2px 7px),rgba(200,74,28,.06)" }}
                  initial={{ y: "100%" }}
                  animate={anime ? { y: `${remplissage(x.valeur, max)}%` } : undefined}
                  transition={{ duration: entree ? 0.77 : 1.1, ease: EXPO, delay: (entree ? 0.05 : 0.55) + i * (entree ? 0.03 : 0.045) }}
                />
              </span>
              <span className={`absolute -bottom-[25px] max-w-full truncate px-0.5 text-[11px] transition-colors ${i === vue ? "font-semibold text-ink-900" : "text-slate-500"}`}>
                {x.court}
              </span>
            </button>
          ))}
          {/* La bulle accompagne la loupe. */}
          <motion.div
            className="pointer-events-none absolute left-0 top-0 z-[3]"
            style={{ width: `${pas}%` }}
            initial={{ x: "0%", y: bulleY, opacity: 0, scale: 0.9 }}
            animate={anime ? { x: `${vue * 100}%`, y: bulleY, opacity: 1, scale: 1 } : undefined}
            transition={{ x: glisse, y: glisse, opacity: { duration: 0.4, delay: entree ? 0 : 1.95 }, scale: { duration: 0.5, ease: POSE, delay: entree ? 0 : 1.95 } }}
            aria-hidden="true"
          >
            <motion.div
              className="absolute left-1/2 top-0 min-w-[170px] max-w-[240px] rounded-xl bg-ink-950 px-3 py-2.5 text-xs text-white shadow-[0_24px_60px_-18px_rgba(13,11,10,.5)]"
              initial={false}
              animate={{ x: `-${10 + (n > 1 ? vue / (n - 1) : 0.5) * 80}%` }}
              transition={glisse}
            >
              <p className="mb-[7px] line-clamp-2 font-semibold">{b.libelle}</p>
              <dl className="m-0 grid gap-1">
                <div className="flex justify-between gap-[18px]">
                  <dt className="opacity-70">Valeur</dt>
                  <dd className="m-0 font-semibold tabular-nums">{format(b.valeur)}</dd>
                </div>
                {(b.details ?? []).map(([k, v]) => (
                  <div key={k} className="flex justify-between gap-[18px]">
                    <dt className="opacity-70">{k}</dt>
                    <dd className="m-0 font-semibold tabular-nums">{v}</dd>
                  </div>
                ))}
              </dl>
            </motion.div>
          </motion.div>
        </div>
      </div>
      <p className="sr-only" aria-live="polite">{b.libelle} : {format(b.valeur)}.</p>
    </div>
  );
}

/* ── Anneau ─────────────────────────────────────────────────────────────── */

const COULEURS_ANNEAU = ["#b8441c", "#f47d55", "#0d0b0a", "#ffcdb8", "#b3a796"];
const ECART = 1.4;

export function Anneau({
  parts,
  libelle,
}: {
  parts: { libelle: string; valeur: number }[];
  libelle: string;
}) {
  const [focus, setFocus] = useState(-1);
  const ref = useRef<HTMLDivElement>(null);
  const visible = useInView(ref, { once: true });
  const reduit = useReducedMotion();
  const total = parts.reduce((a, p) => a + p.valeur, 0);
  let cumul = 0;
  const segments = parts.map((p) => {
    const s = { debut: cumul, long: total ? (p.valeur / total) * 100 : 0 };
    cumul += s.long;
    return s;
  });
  const grand = parts.reduce((b, p, j) => (p.valeur > (parts[b]?.valeur ?? 0) ? j : b), 0);
  const k = focus < 0 ? grand : focus;
  const p = parts[k];
  const anime = visible || reduit;
  return (
    <div ref={ref} className="grid grid-cols-[minmax(0,1fr)_168px] items-center gap-[18px] max-sm:grid-cols-1">
      <div className="min-w-0">
        <p className="text-[26px] font-semibold leading-[1.1] tracking-[-0.025em] text-ink-950">
          <Compteur valeur={total} duree={1.3} delai={0.6} />
        </p>
        <p className="mt-1 text-[12.5px] text-slate-500">{libelle}</p>
        <ul className="m-0 mt-3.5 grid list-none gap-0.5 p-0">
          {parts.map((part, i) => (
            <li key={part.libelle}>
              <button
                type="button"
                aria-pressed={focus === i}
                aria-label={`${part.libelle} : ${nombre(part.valeur)} (${total ? Math.round((part.valeur / total) * 100) : 0} %)`}
                onPointerEnter={() => setFocus(i)}
                onPointerLeave={() => setFocus(-1)}
                onFocus={() => setFocus(i)}
                onBlur={() => setFocus(-1)}
                onClick={() => setFocus((f) => (f === i ? -1 : i))}
                className={`-ml-2 flex w-full items-center gap-[9px] rounded-[9px] px-2 py-1.5 transition-[background-color,opacity] duration-200 hover:bg-sand-100 ${focus >= 0 && focus !== i ? "opacity-40" : ""}`}
              >
                <i className="size-2.5 flex-none rounded-[3px]" style={{ background: COULEURS_ANNEAU[i % COULEURS_ANNEAU.length] }} />
                <span className="flex-1 text-left text-[12.5px] text-slate-600">{part.libelle}</span>
                <b className="text-[12.5px] font-semibold tabular-nums text-ink-900">
                  <Compteur valeur={part.valeur} duree={1.1} delai={0.6} />
                </b>
              </button>
            </li>
          ))}
        </ul>
      </div>
      <div className="relative aspect-square w-[168px] max-sm:row-start-1 max-sm:w-40 max-sm:justify-self-center">
        <svg viewBox="0 0 160 160" className="block h-full w-full overflow-visible" role="img" aria-label={`${libelle}, répartition`}>
          <circle cx="80" cy="80" r="62" fill="none" stroke="#f3f1ee" strokeWidth={20} />
          {segments.map((s, i) => (
            <motion.circle
              key={i}
              cx="80" cy="80" r="62" fill="none" strokeWidth={20}
              stroke={COULEURS_ANNEAU[i % COULEURS_ANNEAU.length]}
              className="cursor-pointer"
              onPointerEnter={() => setFocus(i)}
              onPointerLeave={() => setFocus(-1)}
              initial={{ pathLength: 0, rotate: -90 }}
              animate={anime ? {
                pathLength: Math.max(0, s.long - (s.long > ECART ? ECART : 0)) / 100,
                rotate: -90 + (s.debut + ECART / 2) * 3.6,
                opacity: focus < 0 || focus === i ? 1 : 0.32,
                scale: focus === i ? 1.06 : 1,
              } : undefined}
              transition={{
                pathLength: { duration: 1.1, ease: IN_OUT, delay: 0.5 + i * 0.18 },
                rotate: { duration: 1.1, ease: IN_OUT, delay: 0.5 + i * 0.18 },
                default: { duration: 0.45, ease: POSE },
              }}
              style={{ originX: "50%", originY: "50%" }}
            />
          ))}
        </svg>
        <div className="pointer-events-none absolute inset-0 grid place-content-center text-center">
          <b className="text-[26px] font-semibold leading-[1.1] tracking-[-0.03em] tabular-nums text-ink-950">
            {total && p ? Math.round((p.valeur / total) * 100) : 0} %
          </b>
          <small className="max-w-[96px] truncate text-xs text-slate-500">{p?.libelle}</small>
        </div>
      </div>
    </div>
  );
}

/* ── CarteChaleur ───────────────────────────────────────────────────────── */

const NIVEAUX = ["#f3f1ee", "#ffe7dc", "#ffcdb8", "#f47d55", "#b8441c"];

export function CarteChaleur({
  lignes,
  lignesCourtes,
  colonnes,
  valeurs,
  unite,
  libelle,
}: {
  lignes: string[];
  lignesCourtes?: string[];
  colonnes: string[];
  /** valeurs[ligne][colonne] */
  valeurs: number[][];
  /** [singulier, pluriel] */
  unite: [string, string];
  libelle: string;
}) {
  const max = Math.max(1, ...valeurs.flat());
  const niveau = (v: number) => (v <= 0 ? 0 : Math.max(1, Math.ceil((v / max) * 4)));
  const [chaud, setChaud] = useState<{ l: number; c: number; x: number; y: number } | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const visible = useInView(ref, { once: true });
  const reduit = useReducedMotion();
  const anime = visible || reduit;
  const pic = valeurs.flatMap((row, l) => row.map((v, c) => ({ v, l, c }))).sort((a, b) => b.v - a.v)[0];
  const montrer = (l: number, c: number, el: HTMLElement) => {
    const box = ref.current?.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    if (!box) return;
    setChaud({ l, c, x: r.left - box.left + r.width / 2, y: r.top - box.top });
  };
  const u = (v: number) => (v > 1 ? unite[1] : unite[0]);
  const centreL = (lignes.length - 1) / 2;
  const centreC = (colonnes.length - 1) / 2;
  return (
    <div ref={ref} className="relative">
      <div className="mb-3 flex items-center justify-end gap-1 text-[11px] text-slate-500" aria-hidden="true">
        <span className="mx-[3px]">0</span>
        {NIVEAUX.map((c, l) => <i key={l} className="size-3.5 rounded" style={{ background: c }} />)}
        <span className="mx-[3px]">{max}</span>
      </div>
      <div
        className="grid items-center gap-[7px] max-md:gap-[5px]"
        style={{ gridTemplateColumns: `minmax(44px,auto) repeat(${colonnes.length}, minmax(0,1fr))` }}
        role="img"
        aria-label={pic && pic.v > 0 ? `${libelle}. Pic : ${colonnes[pic.c]}, ${lignes[pic.l]}, ${pic.v} ${u(pic.v)}.` : `${libelle} : aucune donnée.`}
        onPointerLeave={() => setChaud(null)}
      >
        <span />
        {colonnes.map((d) => <span key={d} className="text-center text-[11px] text-slate-500">{d}</span>)}
        {valeurs.map((row, l) => (
          <div key={l} className="contents">
            <span className="whitespace-nowrap pr-1 text-[11px] text-slate-500">
              <span className={lignesCourtes ? "max-md:hidden" : ""}>{lignes[l]}</span>
              {lignesCourtes ? <span className="md:hidden">{lignesCourtes[l]}</span> : null}
            </span>
            {row.map((v, c) => {
              const dist = Math.hypot(l - centreL, c - centreC);
              const actif = chaud && chaud.l === l && chaud.c === c;
              return (
                <span key={c} className="h-8 max-md:h-[26px]" onPointerEnter={(e) => montrer(l, c, e.currentTarget)}>
                  <motion.i
                    className="block h-full rounded-[10px] max-md:rounded-[7px]"
                    style={{
                      background: NIVEAUX[niveau(v)],
                      boxShadow: actif ? "0 0 0 2px #fff, 0 0 0 3.5px #b8441c" : undefined,
                      transition: "box-shadow .2s",
                    }}
                    initial={{ scale: 0.3, opacity: 0 }}
                    animate={anime ? { scale: 1, opacity: 1 } : undefined}
                    transition={{ duration: 0.7, ease: POSE, delay: 0.3 + dist * 0.08 }}
                  />
                </span>
              );
            })}
          </div>
        ))}
      </div>
      <AnimatePresence>
        {chaud ? (
          <motion.div
            className="pointer-events-none absolute left-0 top-0 z-[3] grid gap-px whitespace-nowrap rounded-[10px] bg-ink-950 px-[11px] py-[7px] text-xs text-white shadow-[0_24px_60px_-18px_rgba(13,11,10,.5)]"
            initial={{ opacity: 0, scale: 0.94, x: chaud.x, y: chaud.y - 52 }}
            animate={{ opacity: 1, scale: 1, x: chaud.x, y: chaud.y - 52 }}
            exit={{ opacity: 0, scale: 0.94 }}
            transition={{ x: { duration: 0.35, ease: POSE }, y: { duration: 0.35, ease: POSE }, default: { duration: 0.25, ease: POSE } }}
            style={{ translateX: "-50%" }}
            aria-hidden="true"
          >
            <b className="font-semibold">
              {valeurs[chaud.l]?.[chaud.c] ?? 0} {u(valeurs[chaud.l]?.[chaud.c] ?? 0)}
            </b>
            <span className="opacity-70">{colonnes[chaud.c]}, {lignes[chaud.l]}</span>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}
