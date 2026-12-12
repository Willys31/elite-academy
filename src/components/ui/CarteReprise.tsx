"use client";

import * as React from "react";
import Link from "next/link";

/**
 * Carte « Reprendre » : une formation, deux faces.
 *
 * D'après « Reading Morph Card » (21st.dev, Modal.txt), adaptée à la charte
 * Elite Experience : Inter pour le texte, Cormorant pour le titre, accent
 * orange, textes en français, bouton qui mène à la formation.
 *
 * Au repos, la carte est une photo pleine page : titre et sous-titre en
 * haut à gauche, pastille givrée « Continuer » en haut à droite, quatre
 * chiffres en bas. Au survol (ou au clavier, ou au toucher), la même carte
 * s'éclaircit : la photo rentre dans un cadre arrondi qui devient un
 * carrousel, le titre descend sous le cadre en grandissant, le bouton
 * passe en bas à droite en orange plein, les chiffres se replacent à côté
 * et le résumé apparaît en dernier.
 *
 * Fonctionnement : les deux faces sont mises en page pour de vrai, cachées
 * (« fantômes »), et mesurées. Chaque calque visible est conduit entre ses
 * deux boîtes par un seul ressort critique : rien n'est agrandi par
 * transformation, le cadre change de taille et le titre de corps, donc tout
 * reste net. Chaque texte porte deux encres de même géométrie, claire et
 * sombre, découpées au bord bas du cadre : rien ne devient gris en vol.
 * Avec « réduire les animations », la carte change de face sans transition.
 */

export interface ChiffreReprise {
  valeur: string;
  libelle: string;
  /** Visible seulement sur la face sombre (la face claire garde trois chiffres à côté du bouton). */
  reposSeulement?: boolean;
}

export interface SceneReprise {
  src: string;
  alt: string;
}

export interface CarteRepriseProps {
  titre: string;
  sousTitre: string;
  resume: string;
  chiffres: ChiffreReprise[];
  /** La première scène est la photo de couverture ; les autres la rejoignent dans le carrousel. */
  scenes: SceneReprise[];
  href: string;
  libelleBouton?: string;
  /** Forcer une face : true = claire, false = sombre. Sinon survol, focus ou toucher. */
  ouvert?: boolean;
  /** Largeur de la carte ; elle ne dépasse jamais son conteneur. */
  largeur?: string;
  /** Hauteur de la carte : une longueur définie. */
  hauteur?: string;
  className?: string;
}

// #region mouvement
const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
/** Avancée de x dans [a, b], adoucie aux deux bouts. */
function seg(x: number, a: number, b: number) {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
}
/** Un pas exact d'un ressort critique : pas de dépassement, réversible en vol. */
function springStep(x: number, v: number, target: number, omega: number, dt: number) {
  const d = x - target;
  const c = v + omega * d;
  const e = Math.exp(-omega * dt);
  return [target + (d + c * dt) * e, (c - omega * (d + c * dt)) * e];
}
/** Décalage, en largeurs de diapositive, de la diapositive j depuis la position s sur un anneau de n. */
function ringOffset(j: number, s: number, n: number) {
  const k = j + n * Math.round((s - j) / n);
  return k - s;
}
/** Courbe en avance : atteint sa fin avant p. */
const lead = (p: number, k: number) => 1 - Math.pow(1 - clamp01(p), k);
/** Découpe d'une boîte (haut y, hauteur h) au bord du cadre fb : [retrait bas encre claire, retrait haut encre sombre]. */
function inkCut(y: number, h: number, fb: number) {
  const cut = Math.min(Math.max(fb - y, 0), h);
  return [h - cut, cut];
}
// #endregion mouvement

type Box = { x: number; y: number; w: number; h: number };
type Geo = {
  frame: [Box, Box];
  title: [Box, Box];
  author: [Box, Box];
  btn: [Box, Box];
  stats: [Box, Box][];
  dividers: Box[];
  synopsis: Box;
};

const R_OUT = 28;
const INSET = 7;
const R_IN = R_OUT - INSET;
const OMEGA = 6;
/** Corps du titre sur la face sombre, puis sur la face claire. */
const TITRE_REPOS = 26;
const TITRE_OUVERT = 31;

const css =
  ".rmc-card{position:relative;flex:none;max-width:100%;overflow:hidden;border-radius:28px;contain:layout paint;isolation:isolate;background:#fff;font-family:var(--police-texte),ui-sans-serif,system-ui,sans-serif;-webkit-tap-highlight-color:transparent;outline:none;box-shadow:0 28px 60px -28px rgba(13,11,10,.45),0 0 0 1px rgba(13,11,10,.06)}" +
  ".rmc-card *,.rmc-card *::before,.rmc-card *::after{box-sizing:border-box}" +
  ".rmc-card img{max-width:none}" +
  ".rmc-card:focus-visible{box-shadow:0 28px 60px -28px rgba(13,11,10,.45),0 0 0 2px #b8441c}" +
  ".rmc-ghost{position:absolute;inset:0;visibility:hidden;pointer-events:none;display:flex;flex-direction:column}" +
  ".rmc-ghost-a{padding:24px 26px 24px;container-type:inline-size}" +
  ".rmc-ghost-a .rmc-head{display:flex;align-items:flex-start;gap:14px}" +
  ".rmc-ghost-a .rmc-headtxt{flex:1;min-width:0}" +
  ".rmc-ghost-a .rmc-gstats{margin-top:auto;display:grid;grid-template-columns:repeat(4,minmax(0,1fr))}" +
  ".rmc-ghost-a .rmc-gstat{padding:0 10px 0 14px}" +
  ".rmc-ghost-a .rmc-gstat:first-child{padding-left:0}" +
  ".rmc-ghost-b{padding:7px;container-type:inline-size}" +
  ".rmc-ghost-b .rmc-gframe{flex:1 1 auto;min-height:96px}" +
  ".rmc-ghost-b .rmc-body{flex:none;padding:16px 14px 12px 14px}" +
  ".rmc-ghost-b .rmc-foot{display:flex;flex-wrap:wrap;align-items:center;gap:12px 18px;margin-top:16px}" +
  ".rmc-ghost-b .rmc-gstats{display:flex;gap:20px}" +
  ".rmc-ghost-b .rmc-gbtn{margin-left:auto}" +
  // Titre sur deux lignes au plus : les intitulés de formation sont souvent longs.
  ".rmc-t{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;white-space:normal;overflow:hidden;font-family:var(--police-titre),ui-serif,Georgia,serif;font-weight:500;font-size-adjust:.5;letter-spacing:-.01em;line-height:1.18}" +
  ".rmc-a{display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-size:13px;line-height:1.3;margin-top:4px;font-weight:400}" +
  ".rmc-syn{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:3;overflow:hidden;font-size:13px;line-height:1.55;margin:12px 0 0;color:#5c5c5c;font-weight:300}" +
  ".rmc-gs{display:inline-block;vertical-align:top}" +
  ".rmc-sv{display:block;font-size:17px;line-height:1.2;letter-spacing:-.01em;white-space:nowrap;font-weight:400;font-variant-numeric:tabular-nums}" +
  ".rmc-sl{display:block;font-size:12px;line-height:1.3;margin-top:3px;white-space:nowrap;font-weight:300}" +
  ".rmc-gbtn{flex:none;display:inline-flex;align-items:center;justify-content:center;border-radius:999px;font-size:13px;line-height:1;white-space:nowrap;font-weight:500}" +
  ".rmc-ghost-a .rmc-gbtn{height:40px;padding:0 20px}" +
  ".rmc-ghost-b .rmc-gbtn{height:44px;padding:0 24px}" +
  ".rmc-live{position:absolute;left:0;top:0;will-change:transform}" +
  ".rmc-ink>span{display:block}" +
  ".rmc-ink>.rmc-inkd{position:absolute;left:0;top:0;width:100%}" +
  ".rmc-inkl .rmc-t,.rmc-inkl .rmc-sv{color:#fbf8f4}.rmc-inkd .rmc-t,.rmc-inkd .rmc-sv{color:#111}" +
  ".rmc-inkl .rmc-a{color:rgba(251,248,244,.72)}.rmc-inkd .rmc-a{color:#b8441c}" +
  ".rmc-inkl .rmc-sl{color:rgba(251,248,244,.66)}.rmc-inkd .rmc-sl{color:#6a6a6a}" +
  ".rmc-div{background:rgba(255,255,255,.3)}" +
  ".rmc-frame{position:absolute;left:0;top:0;overflow:hidden;background:#0d0b0a;z-index:0}" +
  ".rmc-slide{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;object-position:50% 40%;display:block;user-select:none;-webkit-user-drag:none}" +
  ".rmc-scrim{position:absolute;inset:0;pointer-events:none;background:linear-gradient(180deg,rgba(13,11,10,.62) 0%,rgba(13,11,10,0) 34%,rgba(13,11,10,0) 52%,rgba(13,11,10,.78) 100%)}" +
  ".rmc-ctl{position:absolute;inset:0;pointer-events:none}" +
  ".rmc-arrow{position:absolute;top:50%;width:32px;height:32px;margin-top:-16px;border-radius:999px;border:1px solid rgba(255,255,255,.36);background:rgba(13,11,10,.28);-webkit-backdrop-filter:blur(8px);backdrop-filter:blur(8px);color:#fff;display:grid;place-items:center;cursor:pointer;padding:0;transition:background-color .2s}" +
  ".rmc-arrow:hover{background:rgba(13,11,10,.5)}" +
  ".rmc-arrow svg{width:14px;height:14px;display:block}" +
  ".rmc-dots{position:absolute;left:50%;bottom:10px;transform:translateX(-50%);display:flex;gap:2px}" +
  ".rmc-dot{width:16px;height:16px;padding:0;border:0;background:none;cursor:pointer;display:grid;place-items:center}" +
  ".rmc-dot::before{content:'';width:6px;height:6px;border-radius:999px;background:rgba(255,255,255,.45);transition:background-color .3s,width .3s}" +
  ".rmc-dot[aria-current=true]::before{background:#e85a2b;width:14px}" +
  ".rmc-btn{position:absolute;left:0;top:0;border:0;padding:0;border-radius:999px;cursor:pointer;font:inherit;font-size:13px;font-weight:500;line-height:1;white-space:nowrap;display:grid;place-items:center;overflow:hidden;background:none;z-index:3;text-decoration:none}" +
  ".rmc-btn>.rmc-glass{position:absolute;inset:0;border-radius:inherit;background:rgba(255,255,255,.14);box-shadow:inset 0 0 0 1px rgba(255,255,255,.36),inset 0 1px 0 rgba(255,255,255,.3);-webkit-backdrop-filter:blur(12px) saturate(1.2);backdrop-filter:blur(12px) saturate(1.2)}" +
  ".rmc-btn>.rmc-solid{position:absolute;inset:0;border-radius:inherit;background:#b8441c;box-shadow:inset 0 1px 0 rgba(255,255,255,.22);transition:background-color .2s}" +
  ".rmc-btn:hover>.rmc-solid{background:#a83d17}" +
  ".rmc-btn>.rmc-bl{position:absolute;inset:0;display:grid;place-items:center}.rmc-btn>.rmc-bl-l{color:#fbf8f4}.rmc-btn>.rmc-bl-d{color:#fff}" +
  ".rmc-btn:focus-visible,.rmc-arrow:focus-visible,.rmc-dot:focus-visible{outline:2px solid #e85a2b;outline-offset:2px}" +
  ".rmc-btnshadow{position:absolute;left:0;top:0;border-radius:999px;pointer-events:none;box-shadow:0 12px 24px -10px rgba(184,68,28,.7);z-index:2}" +
  // Cartes étroites : les chiffres prennent la largeur de leur contenu, et la face claire passe le bouton sur sa propre ligne.
  "@container (max-width:340px){.rmc-ghost-a .rmc-gstats{grid-template-columns:repeat(4,auto);justify-content:space-between}.rmc-ghost-a .rmc-gstat{padding:0 0 0 10px}}" +
  "@container (max-width:380px){.rmc-ghost-b .rmc-gbtn{flex:1 1 100%;margin-left:0}}";

type Live = {
  frame: HTMLDivElement | null;
  scrim: HTMLDivElement | null;
  ctl: HTMLDivElement | null;
  title: HTMLDivElement | null;
  author: HTMLDivElement | null;
  btn: HTMLAnchorElement | null;
  btnShadow: HTMLDivElement | null;
  glass: HTMLSpanElement | null;
  solid: HTMLSpanElement | null;
  labelL: HTMLSpanElement | null;
  labelD: HTMLSpanElement | null;
  syn: HTMLParagraphElement | null;
  slides: (HTMLImageElement | null)[];
  stats: (HTMLDivElement | null)[];
  dividers: (HTMLDivElement | null)[];
};

export default function CarteReprise({
  titre,
  sousTitre,
  resume,
  chiffres,
  scenes,
  href,
  libelleBouton = "Continuer",
  ouvert,
  largeur = "100%",
  hauteur = "30rem",
  className,
}: CarteRepriseProps) {
  const cardRef = React.useRef<HTMLDivElement>(null);
  const ghostA = React.useRef<HTMLDivElement>(null);
  const ghostB = React.useRef<HTMLDivElement>(null);
  const live = React.useRef<Live>({
    frame: null, scrim: null, ctl: null, title: null, author: null, btn: null, btnShadow: null,
    glass: null, solid: null, labelL: null, labelD: null, syn: null, slides: [], stats: [], dividers: [],
  });
  const geo = React.useRef<Geo | null>(null);
  const anim = React.useRef({ m: 0, mv: 0, s: 0, sv: 0, raf: 0, last: 0, reduced: false });
  const target = React.useRef({ m: 0, s: 0 });

  const [hovered, setHovered] = React.useState(false);
  const [focusOpen, setFocusOpen] = React.useState(false);
  const [tapped, setTapped] = React.useState(false);
  const [index, setIndex] = React.useState(0);
  const isOpen = ouvert ?? (hovered || focusOpen || tapped);
  const n = Math.max(scenes.length, 1);
  const shownStats = chiffres.filter((s) => !s.reposSeulement);

  // ---- dessine une image depuis les valeurs courantes du ressort ----------
  const draw = React.useCallback(() => {
    const g = geo.current;
    const L = live.current;
    const card = cardRef.current;
    if (!g || !card) return;
    const { s } = anim.current;
    // Le cadre part un peu en avance, le texte davantage et le bouton le plus :
    // tout a quitté le bord du cadre avant que le résumé et les commandes arrivent.
    const m = seg(anim.current.m, 0, 1);
    const mf = lead(m, 1.5);
    const mt = lead(m, 2.4);
    const mb = lead(m, 3);
    const at = (p: [Box, Box], k: number) => ({
      x: lerp(p[0].x, p[1].x, k), y: lerp(p[0].y, p[1].y, k),
      w: lerp(p[0].w, p[1].w, k), h: lerp(p[0].h, p[1].h, k),
    });
    const place = (el: HTMLElement, b: Box) => { el.style.transform = "translate3d(" + b.x + "px," + b.y + "px,0)"; };
    const ink = (el: HTMLElement, b: Box, fb: number) => {
      const c = inkCut(b.y, b.h, fb);
      const l = el.children[0] as HTMLElement;
      const d = el.children[1] as HTMLElement;
      if (l) l.style.clipPath = "inset(0 -40px " + c[0] + "px -40px)";
      if (d) d.style.clipPath = "inset(" + c[1] + "px -40px 0 -40px)";
    };

    const f = at(g.frame, mf);
    const fb = f.y + f.h;
    if (L.frame) {
      place(L.frame, f);
      L.frame.style.width = f.w + "px";
      L.frame.style.height = f.h + "px";
      L.frame.style.borderRadius = lerp(R_OUT + 1, R_IN, mf) + "px";
    }
    if (L.scrim) L.scrim.style.opacity = String(1 - seg(m, 0, 0.5));
    const ctl = seg(m, 0.9, 1);
    if (L.ctl) {
      L.ctl.style.opacity = String(ctl);
      L.ctl.style.pointerEvents = ctl > 0.6 ? "auto" : "none";
    }
    L.slides.forEach((img, j) => {
      if (!img) return;
      const o = ringOffset(j, s, n);
      const near = Math.abs(o) < 0.999;
      img.style.transform = "translate3d(" + (near ? o * f.w : 2 * f.w) + "px,0,0)";
      img.style.visibility = near ? "visible" : "hidden";
    });

    const t = at(g.title, mt);
    if (L.title) {
      place(L.title, t);
      L.title.style.width = t.w + 1 + "px";
      L.title.style.fontSize = lerp(TITRE_REPOS, TITRE_OUVERT, mt) + "px";
      ink(L.title, t, fb);
    }
    const a = at(g.author, mt);
    if (L.author) {
      place(L.author, a);
      L.author.style.width = a.w + 1 + "px";
      ink(L.author, a, fb);
    }
    const b = at(g.btn, mb);
    const cut = inkCut(b.y, b.h, fb);
    if (L.btn) {
      place(L.btn, b);
      L.btn.style.width = b.w + "px";
      L.btn.style.height = b.h + "px";
    }
    if (L.btnShadow) {
      place(L.btnShadow, b);
      L.btnShadow.style.width = b.w + "px";
      L.btnShadow.style.height = b.h + "px";
      L.btnShadow.style.opacity = String(cut[1] / Math.max(b.h, 1));
    }
    const top = "inset(0 0 " + cut[0] + "px 0)";
    const bottom = "inset(" + cut[1] + "px 0 0 0)";
    if (L.glass) L.glass.style.clipPath = top;
    if (L.labelL) L.labelL.style.clipPath = top;
    if (L.solid) L.solid.style.clipPath = bottom;
    if (L.labelD) L.labelD.style.clipPath = bottom;

    g.stats.forEach((p, i) => {
      const el = L.stats[i];
      if (!el) return;
      const r = at(p, m);
      place(el, r);
      el.style.opacity = String(chiffres[i] && chiffres[i].reposSeulement ? 1 - seg(m, 0, 0.25) : 1);
      ink(el, r, fb);
    });
    g.dividers.forEach((d, i) => {
      const el = L.dividers[i];
      if (!el) return;
      place(el, d);
      el.style.height = d.h + "px";
      el.style.opacity = String(1 - seg(m, 0, 0.2));
    });
    const syn = seg(m, 0.84, 1);
    if (L.syn) {
      L.syn.style.transform = "translate3d(" + g.synopsis.x + "px," + (g.synopsis.y + (1 - syn) * 8) + "px,0)";
      L.syn.style.width = g.synopsis.w + "px";
      L.syn.style.opacity = String(syn);
    }
  }, [n, chiffres]);

  // ---- mesure les deux faces fantômes ---------------------------------------
  const measure = React.useCallback(() => {
    const card = cardRef.current;
    const A = ghostA.current;
    const B = ghostB.current;
    if (!card || !A || !B) return;
    const cr = card.getBoundingClientRect();
    const r = (el: Element | null): Box => {
      if (!el) return { x: 0, y: 0, w: 0, h: 0 };
      const q = el.getBoundingClientRect();
      return { x: q.left - cr.left, y: q.top - cr.top, w: q.width, h: q.height };
    };
    const q = (root: HTMLElement, sel: string) => root.querySelector(sel);
    const qa = (root: HTMLElement, sel: string) => Array.prototype.slice.call(root.querySelectorAll(sel)) as Element[];
    const statsA = qa(A, ".rmc-gs").map(r);
    const statsBEls = qa(B, ".rmc-gs").map(r);
    let bi = 0;
    const pairs: [Box, Box][] = statsA.map((sa, i) => {
      if (chiffres[i] && chiffres[i].reposSeulement) {
        const prev = statsBEls[Math.max(bi - 1, 0)] || sa;
        const prevA = statsA[Math.max(i - 1, 0)];
        return [sa, { x: prev.x + (sa.x - prevA.x), y: prev.y, w: sa.w, h: sa.h }];
      }
      const sb = statsBEls[bi++] || sa;
      return [sa, sb];
    });
    const dividers = qa(A, ".rmc-gdiv").map(r);
    geo.current = {
      // Au repos, le cadre déborde d'1 px : aucune couleur de carte ne se voit à son bord arrondi.
      frame: [{ x: -1, y: -1, w: cr.width + 2, h: cr.height + 2 }, r(q(B, ".rmc-gframe"))],
      title: [r(q(A, ".rmc-t")), r(q(B, ".rmc-t"))],
      author: [r(q(A, ".rmc-a")), r(q(B, ".rmc-a"))],
      btn: [r(q(A, ".rmc-gbtn")), r(q(B, ".rmc-gbtn"))],
      stats: pairs,
      dividers,
      synopsis: r(q(B, ".rmc-syn")),
    };
    draw();
  }, [draw, chiffres]);

  // ---- boucle du ressort ------------------------------------------------------
  const kick = React.useCallback(() => {
    const st = anim.current;
    if (st.raf) return;
    st.last = 0;
    const step = (now: number) => {
      const dt = st.last ? Math.min((now - st.last) / 1000, 1 / 30) : 1 / 60;
      st.last = now;
      const tg = target.current;
      if (st.reduced) {
        st.m = tg.m; st.mv = 0; st.s = tg.s; st.sv = 0;
      } else {
        const mm = springStep(st.m, st.mv, tg.m, OMEGA, dt);
        st.m = mm[0]; st.mv = mm[1];
        const ss = springStep(st.s, st.sv, tg.s, 7.5, dt);
        st.s = ss[0]; st.sv = ss[1];
      }
      const settled =
        Math.abs(st.m - tg.m) < 5e-4 && Math.abs(st.mv) < 5e-3 && Math.abs(st.s - tg.s) < 5e-4 && Math.abs(st.sv) < 5e-3;
      if (settled) {
        st.m = tg.m; st.mv = 0; st.s = tg.s; st.sv = 0;
      }
      draw();
      st.raf = settled ? 0 : requestAnimationFrame(step);
    };
    st.raf = requestAnimationFrame(step);
  }, [draw]);

  React.useEffect(() => {
    target.current.m = isOpen ? 1 : 0;
    kick();
  }, [isOpen, kick]);

  React.useEffect(() => {
    target.current.s = index;
    kick();
  }, [index, kick]);

  React.useLayoutEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const onMq = () => { anim.current.reduced = mq.matches; };
    onMq();
    mq.addEventListener("change", onMq);
    // Une face déjà ouverte au départ y commence, sans transition.
    if (ouvert) { anim.current.m = 1; target.current.m = 1; }
    measure();
    // Nouvelle mesure dès que la carte ou une boîte fantôme change de taille (redimensionnement, police arrivée).
    const ro = new ResizeObserver(() => measure());
    if (cardRef.current) ro.observe(cardRef.current);
    for (const gh of [ghostA.current, ghostB.current]) {
      if (gh) gh.querySelectorAll(".rmc-t,.rmc-a,.rmc-gbtn,.rmc-gs,.rmc-syn,.rmc-gframe").forEach((el) => ro.observe(el));
    }
    let alive = true;
    const onFonts = () => { if (alive) measure(); };
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(onFonts);
    if (document.fonts) document.fonts.addEventListener("loadingdone", onFonts);
    const st = anim.current;
    return () => {
      alive = false;
      ro.disconnect();
      if (document.fonts) document.fonts.removeEventListener("loadingdone", onFonts);
      mq.removeEventListener("change", onMq);
      if (st.raf) cancelAnimationFrame(st.raf);
      st.raf = 0;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [measure]);

  // Un toucher hors de la carte referme une carte ouverte au toucher.
  React.useEffect(() => {
    if (!tapped) return;
    const onDown = (e: PointerEvent) => {
      if (cardRef.current && !cardRef.current.contains(e.target as Node)) setTapped(false);
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [tapped]);

  const go = (d: number) => setIndex((i) => i + d);
  const goTo = (j: number) =>
    setIndex((i) => {
      const cur = ((i % n) + n) % n;
      let d = j - cur;
      if (d > n / 2) d -= n;
      if (d < -n / 2) d += n;
      return i + d;
    });
  const current = ((index % n) + n) % n;

  const stop = (e: React.SyntheticEvent) => e.stopPropagation();

  const L = live.current;
  const statBlock = (s: ChiffreReprise) => (
    <>
      <span className="rmc-sv">{s.valeur}</span>
      <span className="rmc-sl">{s.libelle}</span>
    </>
  );

  return (
    <div
      ref={cardRef}
      className={"rmc-card" + (className ? " " + className : "")}
      style={{ width: largeur, height: hauteur }}
      tabIndex={0}
      role="group"
      aria-roledescription="carte de formation"
      aria-label={titre + ", " + sousTitre}
      data-open={isOpen ? "true" : "false"}
      onPointerEnter={(e) => { if (e.pointerType === "mouse") setHovered(true); }}
      onPointerLeave={(e) => { if (e.pointerType === "mouse") setHovered(false); }}
      onPointerUp={(e) => {
        if (e.pointerType === "mouse") return;
        if ((e.target as Element).closest("button,a")) return;
        setTapped((v) => !v);
      }}
      onFocus={(e) => {
        let visible = false;
        try { visible = (e.target as Element).matches(":focus-visible"); } catch { visible = true; }
        if (visible) setFocusOpen(true);
      }}
      onBlur={(e) => {
        if (!cardRef.current || !cardRef.current.contains(e.relatedTarget as Node)) setFocusOpen(false);
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape") { setFocusOpen(false); setTapped(false); return; }
        if (!isOpen) return;
        if (e.key === "ArrowRight") { e.preventDefault(); go(1); }
        if (e.key === "ArrowLeft") { e.preventDefault(); go(-1); }
      }}
    >
      <style>{css}</style>

      {/* Faces fantômes : mises en page pour de vrai, jamais montrées, mesurées pour la transformation. */}
      <div ref={ghostA} className="rmc-ghost rmc-ghost-a" aria-hidden="true">
        <div className="rmc-head">
          <div className="rmc-headtxt">
            <span className="rmc-t" style={{ fontSize: TITRE_REPOS }}>{titre}</span>
            <span className="rmc-a">{sousTitre}</span>
          </div>
          <span className="rmc-gbtn">{libelleBouton}</span>
        </div>
        <div className="rmc-gstats">
          {chiffres.map((s, i) => (
            <div key={i} style={{ position: "relative" }}>
              {i > 0 ? <span className="rmc-gdiv" style={{ position: "absolute", left: 0, top: 2, bottom: 2, width: 1 }} /> : null}
              <div className="rmc-gstat"><span className="rmc-gs">{statBlock(s)}</span></div>
            </div>
          ))}
        </div>
      </div>
      <div ref={ghostB} className="rmc-ghost rmc-ghost-b" aria-hidden="true">
        <div className="rmc-gframe" />
        <div className="rmc-body">
          <span className="rmc-t" style={{ fontSize: TITRE_OUVERT }}>{titre}</span>
          <span className="rmc-a">{sousTitre}</span>
          <p className="rmc-syn">{resume}</p>
          <div className="rmc-foot">
            <div className="rmc-gstats">
              {shownStats.map((s, i) => (
                <div key={i} className="rmc-gstat"><span className="rmc-gs">{statBlock(s)}</span></div>
              ))}
            </div>
            <span className="rmc-gbtn">{libelleBouton}</span>
          </div>
        </div>
      </div>

      {/* Calques visibles. */}
      <div className="rmc-frame" ref={(el) => { L.frame = el; }}>
        {scenes.map((sc, j) => (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            key={sc.src + j}
            ref={(el) => { L.slides[j] = el; }}
            className="rmc-slide"
            src={sc.src}
            alt={j === current ? sc.alt : ""}
            aria-hidden={j === current ? undefined : true}
            width={1400}
            height={933}
            loading={j === 0 ? "eager" : "lazy"}
            decoding="async"
            draggable={false}
            style={{ maxWidth: "none", width: "100%", height: "100%" }}
          />
        ))}
        <div className="rmc-scrim" ref={(el) => { L.scrim = el; }} />
        <div className="rmc-ctl" ref={(el) => { L.ctl = el; }} style={{ opacity: 0 }}>
          <button type="button" className="rmc-arrow" style={{ left: 10 }} aria-label="Photo précédente" onClick={() => go(-1)} onPointerUp={stop}>
            <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d="M10 3.5 5.5 8l4.5 4.5" /></svg>
          </button>
          <button type="button" className="rmc-arrow" style={{ right: 10 }} aria-label="Photo suivante" onClick={() => go(1)} onPointerUp={stop}>
            <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d="M6 3.5 10.5 8 6 12.5" /></svg>
          </button>
          <div className="rmc-dots">
            {scenes.map((_, j) => (
              <button
                key={j}
                type="button"
                className="rmc-dot"
                aria-label={"Afficher la photo " + (j + 1) + " sur " + n}
                aria-current={j === current ? "true" : "false"}
                onClick={() => goTo(j)}
                onPointerUp={stop}
              />
            ))}
          </div>
        </div>
      </div>

      <div className="rmc-live rmc-ink" ref={(el) => { L.title = el; }} style={{ zIndex: 2 }}>
        <span className="rmc-inkl"><span className="rmc-t" style={{ fontSize: "inherit" }}>{titre}</span></span>
        <span className="rmc-inkd" aria-hidden="true"><span className="rmc-t" style={{ fontSize: "inherit" }}>{titre}</span></span>
      </div>
      <div className="rmc-live rmc-ink" ref={(el) => { L.author = el; }} style={{ zIndex: 2 }}>
        <span className="rmc-inkl"><span className="rmc-a" style={{ marginTop: 0 }}>{sousTitre}</span></span>
        <span className="rmc-inkd" aria-hidden="true"><span className="rmc-a" style={{ marginTop: 0 }}>{sousTitre}</span></span>
      </div>
      <p className="rmc-live rmc-syn" ref={(el) => { L.syn = el; }} style={{ margin: 0, opacity: 0, zIndex: 1 }}>{resume}</p>
      {chiffres.map((s, i) => (
        <div key={i} className="rmc-live rmc-ink" ref={(el) => { L.stats[i] = el; }} style={{ zIndex: 2 }}>
          <span className="rmc-inkl">{statBlock(s)}</span>
          <span className="rmc-inkd" aria-hidden="true">{statBlock(s)}</span>
        </div>
      ))}
      {chiffres.slice(1).map((_, i) => (
        <div key={i} className="rmc-live rmc-div" ref={(el) => { L.dividers[i] = el; }} style={{ width: 1, zIndex: 2 }} aria-hidden="true" />
      ))}
      <div className="rmc-btnshadow" ref={(el) => { L.btnShadow = el; }} aria-hidden="true" />
      <Link
        href={href}
        className="rmc-btn"
        ref={(el) => { L.btn = el; }}
        onPointerUp={stop}
        aria-label={libelleBouton + " : " + titre}
      >
        <span className="rmc-glass" ref={(el) => { L.glass = el; }} />
        <span className="rmc-solid" ref={(el) => { L.solid = el; }} />
        <span className="rmc-bl rmc-bl-l" ref={(el) => { L.labelL = el; }}>{libelleBouton}</span>
        <span className="rmc-bl rmc-bl-d" ref={(el) => { L.labelD = el; }} aria-hidden="true">{libelleBouton}</span>
      </Link>
    </div>
  );
}
