"use client";

/**
 * Outils de mise en page pour le téléphone : moins de défilement vers le
 * bas, plus de choses à découvrir d'un geste.
 *
 * Règles communes (voir la mémoire du projet, « Mobile sans long
 * défilement ») :
 *  - une série de cartes défile de côté (`Rail`) au lieu de s'empiler ;
 *    la carte suivante dépasse au bord pour inviter au geste ;
 *  - un écran à plusieurs rubriques passe en onglets (`Onglets`) ;
 *  - une longue liste se range par groupes repliables (`Repli`) ;
 *  - un long texte d'introduction se replie sur deux lignes
 *    (`TexteRepliable`).
 * Sur grand écran, chacun redevient la mise en page habituelle : grille,
 * rubriques les unes sous les autres, texte entier.
 */

import {
  Children,
  isValidElement,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type ReactNode,
} from "react";

/* ------------------------------------------------------------------
   Rail : défilement horizontal aimanté (téléphone), grille (au-delà)
   ------------------------------------------------------------------ */

export function Rail({
  children,
  libelle,
  grille = "md:grid-cols-2 xl:grid-cols-3",
  largeur = "w-[84%]",
  debord = "-mx-4 px-4 scroll-px-4 sm:-mx-6 sm:px-6 sm:scroll-px-6",
  ecart = "gap-3",
  className = "",
}: {
  children: ReactNode;
  /** Nom de la liste pour les lecteurs d'écran. */
  libelle: string;
  /** Colonnes de la grille à partir de 768 px, écrites en entier (md:…) : Tailwind lit les classes dans le code. */
  grille?: string;
  /** Largeur d'une carte sur téléphone : moins de 100 % pour voir la suivante. */
  largeur?: string;
  /** Marges négatives et marge d'aimantation : le rail va jusqu'aux bords de l'écran. */
  debord?: string;
  ecart?: string;
  className?: string;
}) {
  const elements = Children.toArray(children).filter(isValidElement);
  const piste = useRef<HTMLUListElement>(null);
  const [actif, setActif] = useState(0);
  const [progres, setProgres] = useState(0);

  const mesurer = useCallback(() => {
    const el = piste.current;
    if (!el) return;
    const max = el.scrollWidth - el.clientWidth;
    setProgres(max > 0 ? el.scrollLeft / max : 0);
    const premier = el.firstElementChild as HTMLElement | null;
    if (!premier) return;
    const pas = premier.offsetWidth + parseFloat(getComputedStyle(el).columnGap || "0");
    setActif(Math.min(elements.length - 1, Math.round(el.scrollLeft / Math.max(1, pas))));
  }, [elements.length]);

  useEffect(() => {
    const el = piste.current;
    if (!el) return;
    mesurer();
    el.addEventListener("scroll", mesurer, { passive: true });
    window.addEventListener("resize", mesurer);
    return () => {
      el.removeEventListener("scroll", mesurer);
      window.removeEventListener("resize", mesurer);
    };
  }, [mesurer]);

  /* À la souris (fenêtre étroite sur ordinateur), la piste n'a pas de
     barre de défilement visible : on la fait glisser en la tirant. Le
     doigt a son propre traitement, plus bas. Un vrai glissé annule le clic
     qui suit, pour ne pas ouvrir une carte par erreur. */
  useEffect(() => {
    const el = piste.current;
    if (!el) return;
    let depart: { x: number; gauche: number; id: number } | null = null;
    let tire = false;
    const presser = (e: PointerEvent) => {
      if (e.pointerType !== "mouse" || e.button !== 0) return;
      if (el.scrollWidth <= el.clientWidth) return;
      depart = { x: e.clientX, gauche: el.scrollLeft, id: e.pointerId };
      tire = false;
    };
    const bouger = (e: PointerEvent) => {
      if (!depart || e.pointerId !== depart.id) return;
      const dx = e.clientX - depart.x;
      if (!tire && Math.abs(dx) > 5) {
        tire = true;
        el.setPointerCapture(e.pointerId);
        el.style.scrollSnapType = "none";
        el.style.scrollBehavior = "auto";
        el.style.cursor = "grabbing";
      }
      if (tire) el.scrollLeft = depart.gauche - dx;
    };
    const lacher = () => {
      if (!depart) return;
      depart = null;
      el.style.scrollSnapType = "";
      el.style.scrollBehavior = "";
      el.style.cursor = "";
    };
    const clic = (e: MouseEvent) => {
      if (tire) {
        e.preventDefault();
        e.stopPropagation();
        tire = false;
      }
    };
    const glisserImage = (e: DragEvent) => e.preventDefault();

    /* Au doigt : Chrome choisit le sens du geste dès les premiers pixels, et
       un pouce qui part un peu vers le haut fait défiler toute la page. Ici,
       un geste plutôt horizontal (moins de 40° de pente) est pris par la
       piste, qui suit le doigt puis s'aimante à la carte voisine. */
    let doigt: { x: number; y: number; gauche: number; t: number; v: number; sens: "h" | "v" | null } | null = null;
    const toucher = (e: TouchEvent) => {
      if (e.touches.length !== 1 || el.scrollWidth <= el.clientWidth) {
        doigt = null;
        return;
      }
      const t = e.touches[0];
      doigt = { x: t.clientX, y: t.clientY, gauche: el.scrollLeft, t: e.timeStamp, v: 0, sens: null };
    };
    const deplacer = (e: TouchEvent) => {
      if (!doigt || e.touches.length !== 1) return;
      const t = e.touches[0];
      const dx = t.clientX - doigt.x;
      const dy = t.clientY - doigt.y;
      if (doigt.sens === null) {
        if (Math.hypot(dx, dy) < 6) return;
        doigt.sens = Math.abs(dy) < Math.abs(dx) * 0.84 ? "h" : "v";
        if (doigt.sens === "h") {
          el.style.scrollSnapType = "none";
          el.style.scrollBehavior = "auto";
        }
      }
      if (doigt.sens !== "h") return;
      if (e.cancelable) e.preventDefault();
      const avant = el.scrollLeft;
      el.scrollLeft = doigt.gauche - dx;
      const dt = Math.max(1, e.timeStamp - doigt.t);
      doigt.v = doigt.v * 0.5 + ((el.scrollLeft - avant) / dt) * 0.5;
      doigt.t = e.timeStamp;
    };
    const relacher = () => {
      if (!doigt) return;
      const { sens, v } = doigt;
      doigt = null;
      if (sens !== "h") return;
      // La carte la plus proche, ou la suivante si le geste était vif.
      const enfants = Array.from(el.children) as HTMLElement[];
      const base = enfants[0]?.offsetLeft ?? 0;
      let proche = 0;
      enfants.forEach((c, i) => {
        if (Math.abs(c.offsetLeft - base - el.scrollLeft) < Math.abs(enfants[proche].offsetLeft - base - el.scrollLeft)) proche = i;
      });
      if (Math.abs(v) > 0.3) {
        const courante = enfants[proche].offsetLeft - base;
        if (v > 0 && courante < el.scrollLeft) proche++;
        if (v < 0 && courante > el.scrollLeft) proche--;
      }
      proche = Math.max(0, Math.min(enfants.length - 1, proche));
      el.style.scrollSnapType = "";
      el.style.scrollBehavior = "";
      el.scrollTo({ left: enfants[proche].offsetLeft - base, behavior: "smooth" });
    };
    el.addEventListener("touchstart", toucher, { passive: true });
    el.addEventListener("touchmove", deplacer, { passive: false });
    el.addEventListener("touchend", relacher);
    el.addEventListener("touchcancel", relacher);
    el.addEventListener("pointerdown", presser);
    el.addEventListener("pointermove", bouger);
    el.addEventListener("pointerup", lacher);
    el.addEventListener("pointercancel", lacher);
    el.addEventListener("click", clic, true);
    el.addEventListener("dragstart", glisserImage);
    return () => {
      el.removeEventListener("touchstart", toucher);
      el.removeEventListener("touchmove", deplacer);
      el.removeEventListener("touchend", relacher);
      el.removeEventListener("touchcancel", relacher);
      el.removeEventListener("pointerdown", presser);
      el.removeEventListener("pointermove", bouger);
      el.removeEventListener("pointerup", lacher);
      el.removeEventListener("pointercancel", lacher);
      el.removeEventListener("click", clic, true);
      el.removeEventListener("dragstart", glisserImage);
    };
  }, []);

  const decaler = (sens: 1 | -1) => aller(Math.max(0, Math.min(elements.length - 1, actif + sens)));

  const aller = (i: number) => {
    const el = piste.current;
    const cible = el?.children[i] as HTMLElement | undefined;
    if (!el || !cible) return;
    el.scrollTo({ left: cible.offsetLeft - el.offsetLeft - parseFloat(getComputedStyle(el).paddingLeft), behavior: "smooth" });
  };

  const peu = elements.length <= 8;

  // `min-w-0` : dans une grille ou une colonne flexible, la piste ne doit
  // pas élargir son parent jusqu'à la somme de ses cartes.
  return (
    <div className={`min-w-0 ${className}`}>
      <ul
        ref={piste}
        aria-label={libelle}
        className={`flex snap-x snap-mandatory overflow-x-auto overscroll-x-contain scroll-smooth pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden md:mx-0 md:grid md:overflow-visible md:px-0 md:pb-0 ${debord} ${ecart} ${grille}`}
      >
        {elements.map((enfant, i) => (
          <li
            key={enfant.key ?? i}
            className={`flex shrink-0 snap-start md:w-auto ${largeur} *:w-full`}
          >
            {enfant}
          </li>
        ))}
      </ul>

      {elements.length > 1 ? (
        <div className="mt-3 flex items-center justify-center gap-3 md:hidden">
          {/* Flèches pour la souris ; au doigt, le geste suffit. */}
          <button
            type="button"
            onClick={() => decaler(-1)}
            disabled={actif === 0}
            aria-label="Carte précédente"
            className="hidden size-9 items-center justify-center rounded-full bg-white text-ink-900 shadow-sm ring-1 ring-sand-200 transition-opacity disabled:opacity-35 [@media(hover:hover)]:flex"
          >
            <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="m15 18-6-6 6-6" /></svg>
          </button>
          <div aria-hidden>
          {peu ? (
            <div className="flex items-center gap-1.5">
              {elements.map((_, i) => (
                <button
                  key={i}
                  type="button"
                  tabIndex={-1}
                  onClick={() => aller(i)}
                  className={`h-1.5 rounded-full transition-all duration-300 ${
                    i === actif ? "w-5 bg-brand-600" : "w-1.5 bg-sand-300"
                  }`}
                />
              ))}
            </div>
          ) : (
            <div className="flex w-full max-w-40 items-center gap-2">
              <div className="h-1 flex-1 overflow-hidden rounded-full bg-sand-200">
                <div
                  className="h-full rounded-full bg-brand-600 transition-[width] duration-150"
                  style={{ width: `${Math.max(8, Math.round(progres * 100))}%` }}
                />
              </div>
              <span className="text-[11px] tabular-nums text-slate-500">
                {actif + 1}/{elements.length}
              </span>
            </div>
          )}
          </div>
          <button
            type="button"
            onClick={() => decaler(1)}
            disabled={actif >= elements.length - 1}
            aria-label="Carte suivante"
            className="hidden size-9 items-center justify-center rounded-full bg-white text-ink-900 shadow-sm ring-1 ring-sand-200 transition-opacity disabled:opacity-35 [@media(hover:hover)]:flex"
          >
            <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="m9 18 6-6-6-6" /></svg>
          </button>
        </div>
      ) : null}
    </div>
  );
}

/* ------------------------------------------------------------------
   Onglets : une rubrique à la fois sur téléphone
   ------------------------------------------------------------------ */

export type Onglet = {
  id: string;
  libelle: string;
  compte?: number;
  contenu: ReactNode;
  /** Avec `colonnes` : colonne de la rubrique sur grand écran (0, 1…). */
  colonne?: number;
};

export function Onglets({
  onglets,
  libelle,
  partout = false,
  colonnes,
  espaceColonne = "lg:space-y-6",
  className = "",
}: {
  onglets: Onglet[];
  libelle: string;
  /** Onglets aussi sur grand écran (sinon : rubriques empilées dès lg). */
  partout?: boolean;
  /**
   * Grand écran en colonnes (classes de grille littérales, ex.
   * « lg:grid lg:grid-cols-[1.35fr_1fr] lg:gap-6 ») : chaque rubrique va
   * dans la colonne `colonne`, empilée avec `espaceColonne`. La mise en
   * page de bureau d'un écran existant reste ainsi inchangée.
   */
  colonnes?: string;
  espaceColonne?: string;
  className?: string;
}) {
  const base = useId();
  const [actif, setActif] = useState(onglets[0]?.id ?? "");
  const barre = useRef<HTMLDivElement>(null);

  // Lien direct vers une rubrique : /profil#securite ouvre le bon onglet.
  useEffect(() => {
    const ancre = window.location.hash.slice(1);
    if (onglets.some((o) => o.id === ancre)) setActif(ancre);
  }, [onglets]);

  const choisir = (id: string) => {
    setActif(id);
    history.replaceState(null, "", `#${id}`);
    // L'onglet choisi reste visible dans la barre, et la rubrique démarre en haut.
    const bouton = barre.current?.querySelector<HTMLElement>(`[data-onglet="${id}"]`);
    bouton?.scrollIntoView({ inline: "center", block: "nearest", behavior: "smooth" });
    const haut = barre.current?.getBoundingClientRect().top ?? 0;
    if (haut < 0) barre.current?.scrollIntoView({ block: "start", behavior: "smooth" });
  };

  const clavier = (e: React.KeyboardEvent, i: number) => {
    const n = onglets.length;
    const suivant = e.key === "ArrowRight" ? (i + 1) % n : e.key === "ArrowLeft" ? (i - 1 + n) % n : -1;
    if (suivant < 0) return;
    e.preventDefault();
    choisir(onglets[suivant].id);
    barre.current?.querySelector<HTMLElement>(`[data-onglet="${onglets[suivant].id}"]`)?.focus();
  };

  const masquerDes = partout ? "" : "lg:hidden";

  return (
    <div className={className}>
      <div
        ref={barre}
        className={`sticky top-16 z-20 -mx-4 mb-5 scroll-mt-16 bg-sand-50/90 px-4 py-2 backdrop-blur-md sm:-mx-6 sm:px-6 ${masquerDes}`}
      >
        <div
          role="tablist"
          aria-label={libelle}
          className="flex gap-1 overflow-x-auto rounded-full bg-white p-1 ring-1 ring-sand-200 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          {onglets.map((o, i) => {
            const choisi = o.id === actif;
            return (
              <button
                key={o.id}
                type="button"
                role="tab"
                id={`${base}-${o.id}-onglet`}
                aria-selected={choisi}
                aria-controls={`${base}-${o.id}`}
                tabIndex={choisi ? 0 : -1}
                data-onglet={o.id}
                onClick={() => choisir(o.id)}
                onKeyDown={(e) => clavier(e, i)}
                className={`flex min-h-10 flex-1 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-full px-3 text-[14px] sm:px-4 font-medium transition-colors duration-150 ${
                  choisi ? "bg-ink-900 text-white" : "text-slate-600 hover:text-ink-900"
                }`}
              >
                {o.libelle}
                {o.compte !== undefined ? (
                  <span
                    className={`rounded-full px-1.5 text-[11px] tabular-nums ${
                      choisi ? "bg-white/20 text-white" : "bg-sand-100 text-slate-600"
                    }`}
                  >
                    {o.compte}
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>
      </div>

      {colonnes && !partout ? (
        <div className={colonnes}>
          {[...new Set(onglets.map((o) => o.colonne ?? 0))].sort().map((c) => (
            <div key={c} className={`min-w-0 ${espaceColonne}`}>
              {onglets.filter((o) => (o.colonne ?? 0) === c).map(panneau)}
            </div>
          ))}
        </div>
      ) : (
        <div className={partout ? "" : "lg:space-y-10"}>{onglets.map(panneau)}</div>
      )}
    </div>
  );

  function panneau(o: Onglet) {
    return (
      <div
        key={o.id}
        id={`${base}-${o.id}`}
        role="tabpanel"
        aria-labelledby={`${base}-${o.id}-onglet`}
        className={
          o.id === actif
            ? "animate-[apparition_0.35s_ease-out_both] motion-reduce:animate-none"
            : partout
              ? "hidden"
              : "hidden lg:block"
        }
      >
        {o.contenu}
      </div>
    );
  }
}

/* ------------------------------------------------------------------
   Repli : un groupe repliable d'une longue liste
   ------------------------------------------------------------------ */

export function Repli({
  titre,
  compte,
  ouvert = false,
  children,
}: {
  titre: ReactNode;
  compte?: number;
  ouvert?: boolean;
  children: ReactNode;
}) {
  return (
    <details open={ouvert} className="group rounded-xl border border-sand-200 bg-white shadow-surface">
      <summary className="flex min-h-13 cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 [&::-webkit-details-marker]:hidden">
        <span className="flex min-w-0 items-center gap-2 font-medium text-ink-900">
          <span className="line-clamp-2">{titre}</span>
          {compte !== undefined ? (
            <span className="rounded-md bg-sand-100 px-1.5 py-0.5 text-xs tabular-nums text-slate-600">{compte}</span>
          ) : null}
        </span>
        <svg
          aria-hidden
          viewBox="0 0 20 20"
          className="size-4 shrink-0 text-slate-500 transition-transform duration-200 group-open:rotate-180"
        >
          <path d="M5 8l5 5 5-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </summary>
      <div className="border-t border-sand-100 px-4 py-3">{children}</div>
    </details>
  );
}

/* ------------------------------------------------------------------
   TexteRepliable : intro ramenée à deux lignes sur téléphone
   ------------------------------------------------------------------ */

export function TexteRepliable({ children, className = "" }: { children: ReactNode; className?: string }) {
  const [ouvert, setOuvert] = useState(false);
  const [coupe, setCoupe] = useState(false);
  const texte = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    const el = texte.current;
    if (!el) return;
    const verifier = () => setCoupe(el.scrollHeight > el.clientHeight + 2);
    verifier();
    window.addEventListener("resize", verifier);
    return () => window.removeEventListener("resize", verifier);
  }, []);

  return (
    <div className={className}>
      <p ref={texte} className={`text-[15px] leading-relaxed text-slate-600 ${ouvert ? "" : "max-sm:line-clamp-2"}`}>
        {children}
      </p>
      {coupe || ouvert ? (
        <button
          type="button"
          onClick={() => setOuvert((o) => !o)}
          aria-expanded={ouvert}
          className="mt-1 text-[13px] font-medium text-gold-600 underline decoration-brand-200 underline-offset-4 sm:hidden"
        >
          {ouvert ? "Réduire" : "Lire la suite"}
        </button>
      ) : null}
    </div>
  );
}

/* ------------------------------------------------------------------
   VoletMobile : replié derrière un bouton sur téléphone, ouvert dès lg
   ------------------------------------------------------------------ */

/**
 * Pour un formulaire secondaire (créer, filtrer) : sur téléphone, il ne
 * repousse plus le contenu principal sous plusieurs écrans. Un seul
 * exemplaire dans la page : pas d'identifiants de champs en double.
 */
export function VoletMobile({
  libelle,
  children,
  className = "",
}: {
  libelle: string;
  children: ReactNode;
  className?: string;
}) {
  const [ouvert, setOuvert] = useState(false);
  const id = useId();
  return (
    <div className={className}>
      <button
        type="button"
        aria-expanded={ouvert}
        aria-controls={id}
        onClick={() => setOuvert((o) => !o)}
        className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl border border-dashed border-sand-300 bg-white text-sm font-medium text-ink-900 transition-colors hover:bg-sand-50 lg:hidden"
      >
        <span aria-hidden className={`text-lg leading-none text-brand-600 transition-transform duration-200 ${ouvert ? "rotate-45" : ""}`}>
          +
        </span>
        {libelle}
      </button>
      <div id={id} className={ouvert ? "mt-3 lg:mt-0" : "hidden lg:block"}>
        {children}
      </div>
    </div>
  );
}
