"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { MemberRole, NavItem } from "@/lib/auth/roles";
import { ROLE_LABELS, cheminDans, entreeActive } from "@/lib/auth/roles";
import { useSuiviNavigation } from "@/lib/nav/historique";
import type { NotificationResume } from "@/lib/notifications/notifications";
import { Icone, iconePourLien } from "@/components/icons";
import { Marque } from "@/components/Marque";
import { IconeAnimee } from "@/components/IconeAnimee";
import { COULEURS_CHARTE } from "@/lib/icones/teinter";
import { ClocheNotifications } from "@/components/layout/ClocheNotifications";
import { BoutonInstaller } from "@/components/pwa/Pwa";

/** « Awa Koné » → « AK » ; une adresse e-mail donne sa première lettre. */
function initiales(nom: string): string {
  const mots = nom.includes("@") ? [nom] : nom.trim().split(/\s+/);
  return mots
    .slice(0, 2)
    .map((m) => m.charAt(0).toUpperCase())
    .join("");
}

/**
 * Shell applicatif responsive.
 *
 * Points de rupture documentés (vue adaptée à chaque écran, d'après la
 * maquette mobile fournie par l'utilisateur le 7 décembre 2026) :
 * - < 768 px (téléphone) : bandeau orange collant (menu, titre de la
 *   rubrique, cloche, avatar) ; barre d'onglets orange en bas avec, au
 *   centre, un bouton rond en relief pour l'accueil ; tiroir pour le reste ;
 * - 768 à 1023 px (tablette) : même bandeau, sans arrondi, et une colonne
 *   d'icônes à gauche à la place de la barre du bas ;
 * - >= 1024 px (ordinateur) : barre latérale fixe de 256 px, défilante si
 *   la navigation dépasse la hauteur d'écran.
 * Cibles tactiles d'au moins 44 px partout.
 *
 * Le tiroir est préféré au menu déroulant : il ne pousse pas le contenu
 * vers le bas, garde la page en place et reste utilisable quand la
 * navigation compte beaucoup d'entrées.
 *
 * Habillage : barre latérale dans la couleur du fond, à
 * filet ; entrée active en pastille blanche, icône orange. Le
 * contenu reste la seule surface qui attire l'œil.
 *
 * Ce composant ne contient aucune logique métier : il reçoit la
 * navigation déjà calculée selon le rôle (src/lib/auth/roles.ts).
 */
export function AppShell({
  nav,
  role,
  userId,
  userName,
  notifications,
  onSignOut,
  children,
}: {
  nav: NavItem[];
  role: MemberRole;
  userId: string;
  userName: string;
  notifications: { nonLues: number; recentes: NotificationResume[] };
  onSignOut: () => Promise<void>;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const [menuOuvert, setMenuOuvert] = useState(false);
  const tiroirRef = useRef<HTMLDivElement>(null);
  const boutonRef = useRef<HTMLButtonElement>(null);

  const fermer = useCallback(() => setMenuOuvert(false), []);

  // Compte les pages vues dans l'onglet : c'est ce qui permet au bouton
  // « Retour » de ramener là d'où l'on vient plutôt que vers un parent
  // théorique, sans risquer de faire sortir du site.
  useSuiviNavigation();

  // Le changement de page ferme le tiroir : le lien cliqué n'a pas à
  // s'en charger lui-même, et un retour navigateur ne le laisse pas ouvert.
  useEffect(() => {
    setMenuOuvert(false);
  }, [pathname]);

  // Tiroir ouvert : Échap ferme, le fond ne défile plus, le focus entre
  // dans le tiroir puis revient sur le bouton à la fermeture.
  useEffect(() => {
    if (!menuOuvert) return;

    const surTouche = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setMenuOuvert(false);
        boutonRef.current?.focus();
      }
    };
    document.addEventListener("keydown", surTouche);

    const overflowInitial = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    tiroirRef.current?.focus();

    return () => {
      document.removeEventListener("keydown", surTouche);
      document.body.style.overflow = overflowInitial;
    };
  }, [menuOuvert]);

  /* Une entrée qui regroupe plusieurs écrans (« Ma révision » de
     l'apprenant, « Espace formateur » et « Espace apprenant » de
     l'administrateur) affiche ses onglets en haut du contenu, sur chacun
     de ces écrans. */
  const groupe = nav.find((item) => item.onglets && entreeActive(item, pathname));
  const onglets = groupe?.onglets;

  const barreOnglets = onglets ? (
    <nav
      aria-label={`Rubriques : ${groupe?.label ?? ""}`}
      /* Le filet est porté par la liste, pas par le conteneur défilant :
         le soulignement de l'onglet actif le recouvre sans déborder,
         donc sans faire apparaître de barre de défilement verticale. */
      className="-mx-4 mb-6 overflow-x-auto overflow-y-hidden px-4 [scrollbar-width:none] sm:mx-0 sm:px-0 lg:mb-8 [&::-webkit-scrollbar]:hidden"
    >
      <ul className="flex w-max min-w-full gap-1 border-b border-sand-200">
        {onglets.map((o) => {
          const actif = cheminDans(o.href, pathname);
          return (
            <li key={o.href} className="shrink-0">
              <Link
                href={o.href}
                aria-current={actif ? "page" : undefined}
                className={`-mb-px inline-flex min-h-11 items-center gap-2 border-b-2 px-3 text-sm font-medium transition-colors duration-150 ${
                  actif
                    ? "border-brand-600 text-brand-800"
                    : "border-transparent text-slate-500 hover:border-sand-300 hover:text-ink-900"
                }`}
              >
                <Icone
                  nom={iconePourLien(o.href)}
                  className={`size-4 shrink-0 ${actif ? "text-brand-700" : "text-slate-400"}`}
                />
                {o.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  ) : null;

  const liens = (
    <ul className="space-y-0.5">
      {nav.map((item) => {
        const actif = entreeActive(item, pathname);
        return (
          <li key={item.href}>
            <Link
              href={item.href}
              onClick={fermer}
              aria-current={actif ? "page" : undefined}
              className={`group flex min-h-11 items-center gap-3 rounded-lg px-3 py-2 text-[15px] font-medium transition-colors duration-150 lg:min-h-10 lg:text-sm ${
                actif
                  ? "bg-white text-ink-950 shadow-surface ring-1 ring-sand-200"
                  : "text-slate-600 hover:bg-white/60 hover:text-ink-900"
              }`}
            >
              {/* Animée au survol dès que le registre des icônes animées
                  contient une animation du même nom ; icône fixe sinon. */}
              <IconeAnimee
                nom={iconePourLien(item.href)}
                repli={iconePourLien(item.href)}
                teinte={
                  actif
                    ? { trait: COULEURS_CHARTE.action, accent: COULEURS_CHARTE.action }
                    : { trait: COULEURS_CHARTE.gris, accent: COULEURS_CHARTE.action }
                }
                className={`size-[18px] shrink-0 transition-colors duration-150 ${
                  actif ? "text-brand-600" : "text-slate-400 group-hover:text-slate-600"
                }`}
              />
              <span className="truncate">{item.label}</span>
            </Link>
          </li>
        );
      })}
    </ul>
  );

  /* Titre du bandeau : la rubrique active, sinon le nom de la plateforme. */
  const rubrique = nav.find((item) => entreeActive(item, pathname))?.label ?? "Elite Academy";

  /* Libellés raccourcis (« Mes formations » → « Formations ») pour la
     colonne de la tablette. */
  const RACCOURCIS: Record<string, string> = {
    Progression: "Progrès",
    "Situations de travail": "Situations",
    "Espace formateur": "Formateur",
    "Espace apprenant": "Apprenant",
    "Parcours attribués": "Parcours",
    "Tableau de bord": "Accueil",
    "Vue générale": "Accueil",
  };
  const libelleCourt = (l: string) => {
    const court = l.replace(/^(Mes|Ma|Mon) /, "").replace(/^./, (c) => c.toUpperCase());
    return RACCOURCIS[court] ?? RACCOURCIS[l] ?? court;
  };

  /* Barre d'onglets du téléphone : deux rubriques de chaque côté, et
     l'accueil (première rubrique du rôle) au centre, en relief. Le reste
     de la navigation est dans le tiroir (bouton menu du bandeau). */
  const centre = nav[0];
  const cotes = nav.slice(1, 5);
  const ongletBas = (item: NavItem) => {
    const actif = entreeActive(item, pathname);
    return (
      <li key={item.href} className="min-w-0 flex-1">
        <Link
          href={item.href}
          aria-current={actif ? "page" : undefined}
          aria-label={item.label}
          title={item.label}
          className={`relative flex min-h-14 flex-col items-center justify-center transition-colors duration-150 ${
            actif ? "text-white" : "text-white/70 hover:text-white"
          }`}
        >
          <Icone nom={iconePourLien(item.href)} className="size-[22px]" epaisseur={actif ? 2.2 : 1.7} />
          <span
            aria-hidden
            className={`mt-1 size-1 rounded-full bg-white transition-opacity duration-200 ${actif ? "opacity-100" : "opacity-0"}`}
          />
        </Link>
      </li>
    );
  };
  const centreActif = centre ? entreeActive(centre, pathname) : false;
  const barreBas = (
    <nav
      aria-label="Navigation rapide"
      className="fixed inset-x-3 bottom-[max(0.75rem,env(safe-area-inset-bottom))] z-30 md:hidden print:hidden"
    >
      <ul className="mx-auto flex max-w-md items-center rounded-full bg-brand-600 px-2 shadow-[0_18px_40px_-18px_rgb(13_11_10/0.5)]">
        {cotes.slice(0, 2).map(ongletBas)}
        {centre ? (
          <li className="flex w-20 shrink-0 justify-center">
            <Link
              href={centre.href}
              aria-current={centreActif ? "page" : undefined}
              aria-label={centre.label}
              title={centre.label}
              className="-mt-7 flex size-16 items-center justify-center rounded-full bg-white text-brand-600 shadow-[0_10px_24px_-10px_rgb(13_11_10/0.5)] ring-[6px] ring-brand-600 transition-transform duration-150 active:scale-95"
            >
              <Icone nom={iconePourLien(centre.href)} className="size-7" epaisseur={centreActif ? 2.2 : 1.8} />
            </Link>
          </li>
        ) : null}
        {cotes.slice(2, 4).map(ongletBas)}
      </ul>
    </nav>
  );

  /* Colonne d'icônes de la tablette : toute la navigation, libellés courts. */
  const colonneTablette = (
    <aside className="hidden w-[5.5rem] shrink-0 border-r border-sand-200 bg-sand-50 md:sticky md:top-0 md:flex md:h-dvh md:flex-col md:items-center lg:hidden print:hidden">
      <Link href="/accueil" aria-label="Elite Academy, accueil" className="flex h-[4.25rem] items-center justify-center">
        <Marque texte={false} />
      </Link>
      <nav aria-label="Navigation principale" className="w-full flex-1 overflow-y-auto px-2 pb-4 [scrollbar-width:none]">
        <ul className="space-y-1">
          {nav.map((item) => {
            const actif = entreeActive(item, pathname);
            return (
              <li key={item.href}>
                <Link
                  href={item.href}
                  aria-current={actif ? "page" : undefined}
                  title={item.label}
                  className={`flex min-h-14 flex-col items-center justify-center gap-1 rounded-xl px-1 text-center text-[11px] font-medium leading-tight transition-colors duration-150 ${
                    actif ? "bg-brand-600 text-white" : "text-slate-500 hover:bg-white hover:text-ink-900"
                  }`}
                >
                  <Icone nom={iconePourLien(item.href)} className="size-5" epaisseur={actif ? 2 : 1.7} />
                  <span className="max-w-full truncate">{libelleCourt(item.label)}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
    </aside>
  );

  const cloche = (
    <ClocheNotifications
      userId={userId}
      nonLues={notifications.nonLues}
      recentes={notifications.recentes}
    />
  );

  const clocheRonde = (
    <ClocheNotifications
      userId={userId}
      nonLues={notifications.nonLues}
      recentes={notifications.recentes}
      rond
    />
  );

  const clocheClaire = (
    <ClocheNotifications
      userId={userId}
      nonLues={notifications.nonLues}
      recentes={notifications.recentes}
      clair
    />
  );

  const blocUtilisateur = (
    <div className="flex items-center gap-3 rounded-xl border border-sand-200 bg-white p-2 pl-2.5">
      <span
        aria-hidden
        className="flex size-9 shrink-0 items-center justify-center rounded-full bg-ink-900 text-[13px] font-semibold text-white"
      >
        {initiales(userName)}
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium text-ink-900">{userName}</p>
        <p className="truncate text-xs text-slate-500">{ROLE_LABELS[role]}</p>
      </div>
      <form action={onSignOut}>
        <button
          type="submit"
          aria-label="Se déconnecter"
          title="Se déconnecter"
          className="inline-flex size-11 items-center justify-center rounded-lg text-slate-500 transition-colors duration-150 hover:bg-sand-100 hover:text-ink-900 lg:size-9"
        >
          <Icone nom="deconnexion" className="size-[18px]" />
        </button>
      </form>
    </div>
  );

  return (
    <div className="min-h-dvh bg-sand-50 md:flex lg:bg-ink-950">
      {/* Barre latérale – ordinateur : colonne sombre de 104 px, icônes
          seules. Au survol (ou quand le clavier y entre), elle s'élargit
          par-dessus le contenu et affiche le nom de chaque rubrique. Repère
          orange au bord gauche de la rubrique active, déconnexion en bas. */}
      <aside className="relative z-40 hidden w-[6.5rem] shrink-0 lg:sticky lg:top-0 lg:block lg:h-dvh print:hidden">
        <div className="group/barre absolute inset-y-0 left-0 flex w-[6.5rem] flex-col overflow-hidden bg-ink-950 py-6 transition-[width,box-shadow] duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] hover:w-64 hover:shadow-[24px_0_60px_-20px_rgb(0_0_0/0.6)] focus-within:w-64 motion-reduce:transition-none">
          <Link
            href="/accueil"
            aria-label="Elite Academy, accueil"
            className="ml-5 flex h-16 shrink-0 items-center gap-4"
          >
            <span className="flex size-16 shrink-0 items-center justify-center rounded-2xl bg-[#f5efe8] transition-transform duration-150 hover:scale-[1.03]">
              <Marque texte={false} />
            </span>
            <span className="whitespace-nowrap font-display text-lg text-white opacity-0 transition-opacity duration-200 group-hover/barre:opacity-100 group-focus-within/barre:opacity-100">
              Elite Academy
            </span>
          </Link>
          <nav aria-label="Navigation principale" className="mt-8 flex-1 overflow-y-auto overflow-x-hidden [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            <ul className="flex flex-col gap-2 py-2">
              {nav.map((item) => {
                const actif = entreeActive(item, pathname);
                return (
                  <li key={item.href} className="relative">
                    <span
                      aria-hidden
                      className={`absolute left-0 top-1/2 h-8 w-[3px] -translate-y-1/2 rounded-r-full bg-brand-500 transition-opacity duration-200 ${
                        actif ? "opacity-100" : "opacity-0"
                      }`}
                    />
                    <Link
                      href={item.href}
                      aria-current={actif ? "page" : undefined}
                      className={`mx-[1.5625rem] flex h-12 items-center gap-4 rounded-xl pl-4 pr-3 transition-colors duration-150 ${
                        actif ? "text-white" : "text-white/45 hover:bg-white/10 hover:text-white"
                      }`}
                    >
                      <Icone nom={iconePourLien(item.href)} className="size-[22px] shrink-0" epaisseur={actif ? 2 : 1.7} />
                      <span className="whitespace-nowrap text-sm font-medium opacity-0 transition-opacity duration-200 group-hover/barre:opacity-100 group-focus-within/barre:opacity-100">
                        {item.label}
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </nav>
          <form action={onSignOut} className="mt-4">
            <button
              type="submit"
              className="mx-[1.5625rem] flex h-12 w-[calc(100%-3.125rem)] items-center gap-4 rounded-xl pl-4 pr-3 text-white/45 transition-colors duration-150 hover:bg-white/10 hover:text-white"
            >
              <Icone nom="deconnexion" className="size-[22px] shrink-0" epaisseur={1.7} />
              <span className="whitespace-nowrap text-sm font-medium opacity-0 transition-opacity duration-200 group-hover/barre:opacity-100 group-focus-within/barre:opacity-100">
                Se déconnecter
              </span>
            </button>
          </form>
        </div>
      </aside>

      {colonneTablette}

      {/* Colonne principale */}
      {/* `min-w-0` est indispensable : sans lui, un enfant large (tableau,
          bloc de code) élargit la colonne flex au lieu de défiler. */}
      <div className="flex min-w-0 flex-1 flex-col lg:my-4 lg:mr-4 lg:min-h-[calc(100dvh-2rem)] lg:rounded-[2.5rem] lg:bg-white">
        {/* Bandeau orange du téléphone et de la tablette : menu, rubrique,
            cloche, avatar. Arrondi en bas sur téléphone seulement. */}
        <header className="sticky top-0 z-30 flex items-center gap-2 rounded-b-[1.75rem] bg-brand-600 px-3 pb-3 pt-[max(0.75rem,env(safe-area-inset-top))] text-white shadow-[0_10px_30px_-18px_rgb(13_11_10/0.6)] md:rounded-none md:px-5 md:py-3 lg:hidden print:hidden">
          <button
            ref={boutonRef}
            type="button"
            onClick={() => setMenuOuvert((v) => !v)}
            aria-expanded={menuOuvert}
            aria-controls="menu-mobile"
            aria-label={menuOuvert ? "Fermer le menu" : "Ouvrir le menu"}
            className="inline-flex size-11 shrink-0 items-center justify-center rounded-full transition-colors duration-150 hover:bg-white/15"
          >
            <Icone nom="menu" className="size-6" epaisseur={2} />
          </button>
          <p className="min-w-0 flex-1 truncate text-lg font-semibold tracking-[-0.01em]">{rubrique}</p>
          {clocheClaire}
          <Link
            href="/profil"
            aria-label={`Profil de ${userName}`}
            className="ml-0.5 inline-flex size-11 shrink-0 items-center justify-center rounded-full bg-white text-[13px] font-semibold text-brand-700 ring-2 ring-white/40 transition-transform duration-150 active:scale-95"
          >
            {initiales(userName)}
          </Link>
        </header>

        {/* Voile de fond : ferme le tiroir au clic hors navigation. */}
        <div
          onClick={fermer}
          aria-hidden
          className={`fixed inset-0 z-40 bg-ink-950/40 transition-opacity duration-200 lg:hidden ${
            menuOuvert ? "opacity-100" : "pointer-events-none opacity-0"
          }`}
        />

        {/* Tiroir de navigation – glisse depuis la gauche */}
        <div
          ref={tiroirRef}
          id="menu-mobile"
          role="dialog"
          aria-modal="true"
          aria-label="Navigation principale"
          tabIndex={-1}
          inert={menuOuvert ? undefined : true}
          className={`fixed inset-y-0 left-0 z-50 flex w-[min(20rem,85vw)] flex-col bg-sand-50 shadow-2xl outline-none transition-transform duration-200 ease-out motion-reduce:transition-none lg:hidden ${
            menuOuvert ? "translate-x-0" : "-translate-x-full"
          }`}
        >
          <div className="flex items-center justify-between gap-2 border-b border-sand-200 px-4 py-2.5 pt-[max(0.625rem,env(safe-area-inset-top))]">
            <Marque />
            <button
              type="button"
              onClick={() => {
                fermer();
                boutonRef.current?.focus();
              }}
              className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg text-slate-500 transition-colors duration-150 hover:bg-sand-100 hover:text-ink-900"
              aria-label="Fermer le menu"
            >
              <Icone nom="fermer" className="size-5" />
            </button>
          </div>
          <nav
            aria-label="Navigation principale"
            className="flex-1 overflow-y-auto overscroll-contain px-3 py-3"
          >
            {liens}
          </nav>
          <div className="space-y-2 p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
            <BoutonInstaller />
            {blocUtilisateur}
          </div>
        </div>

        {/* Colonne de contenu : elle suit la largeur de l'écran jusqu'aux
            très grands moniteurs (1760 px), au lieu de rester bloquée à
            1152 px avec de grandes marges vides. Les écrans de lecture
            longue (leçons) gardent leur propre largeur de ligne. */}
        <main className="mx-auto w-full min-w-0 max-w-[110rem] flex-1 px-4 py-6 pb-[calc(7.5rem+env(safe-area-inset-bottom))] sm:px-6 md:pb-8 lg:px-12 lg:py-10 lg:pb-12 2xl:px-14">
          {/* En-tête de l'ordinateur : recherche, cloche, compte. Flottant à
              droite, il partage la première ligne avec le titre de l'écran
              (un bloc flex ou grid se range à côté d'un flottant). */}
          <div className="hidden lg:float-right lg:mb-4 lg:ml-8 lg:flex lg:items-center lg:gap-3">
            <Link
              href="/catalogue"
              aria-label="Rechercher une formation"
              title="Rechercher une formation"
              className="flex size-12 items-center justify-center rounded-full bg-sand-100 text-ink-900 transition-colors duration-150 hover:bg-sand-200"
            >
              <Icone nom="loupe" className="size-5" epaisseur={2} />
            </Link>
            {clocheRonde}
            <MenuCompte userName={userName} role={role} onSignOut={onSignOut} />
          </div>
          {barreOnglets}
          {children}
        </main>
        {barreBas}
      </div>
    </div>
  );
}

/**
 * Pilule du compte (en-tête de l'ordinateur) : initiales, prénom, chevron.
 * Ouvre un menu : profil, paramètres, installation, déconnexion. Se ferme
 * à Échap, au clic en dehors et au changement de page.
 */
function MenuCompte({
  userName,
  role,
  onSignOut,
}: {
  userName: string;
  role: MemberRole;
  onSignOut: () => Promise<void>;
}) {
  const [ouvert, setOuvert] = useState(false);
  const racine = useRef<HTMLDivElement>(null);
  const pathname = usePathname();
  const prenom = userName.includes("@") ? userName.split("@")[0] : userName.split(" ")[0];

  useEffect(() => setOuvert(false), [pathname]);
  useEffect(() => {
    if (!ouvert) return;
    const dehors = (e: PointerEvent) => {
      if (!racine.current?.contains(e.target as Node)) setOuvert(false);
    };
    const echap = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOuvert(false);
    };
    document.addEventListener("pointerdown", dehors);
    document.addEventListener("keydown", echap);
    return () => {
      document.removeEventListener("pointerdown", dehors);
      document.removeEventListener("keydown", echap);
    };
  }, [ouvert]);

  return (
    <div ref={racine} className="relative">
      <button
        type="button"
        onClick={() => setOuvert((o) => !o)}
        aria-expanded={ouvert}
        aria-haspopup="menu"
        className="flex h-12 items-center gap-2.5 rounded-full bg-sand-100 pl-1.5 pr-4 text-sm font-semibold text-ink-900 transition-colors duration-150 hover:bg-sand-200"
      >
        <span
          aria-hidden
          className="flex size-9 items-center justify-center rounded-full bg-brand-600 text-[13px] font-semibold text-white"
        >
          {initiales(userName)}
        </span>
        <span className="max-w-[9rem] truncate">{prenom}</span>
        <Icone nom="chevronBas" className={`size-4 transition-transform duration-200 ${ouvert ? "rotate-180" : ""}`} epaisseur={2.2} />
      </button>
      {ouvert ? (
        <div
          role="menu"
          className="absolute right-0 top-full z-50 mt-2 w-64 overflow-hidden rounded-2xl bg-white p-2 shadow-[0_18px_40px_-16px_rgb(13_11_10/0.35)] ring-1 ring-sand-200"
        >
          <div className="px-3 py-2">
            <p className="truncate text-sm font-semibold text-ink-900">{userName}</p>
            <p className="truncate text-xs text-slate-500">{ROLE_LABELS[role]}</p>
          </div>
          <div className="my-1 h-px bg-sand-200" />
          {[
            ["/profil", "Mon profil", "profil"],
            ["/parametres", "Paramètres", "reglages"],
          ].map(([href, libelle, icone]) => (
            <Link
              key={href}
              href={href}
              role="menuitem"
              className="flex min-h-11 items-center gap-3 rounded-xl px-3 text-sm font-medium text-ink-900 transition-colors duration-150 hover:bg-sand-100"
            >
              <Icone nom={icone as "profil" | "reglages"} className="size-[18px] text-slate-500" />
              {libelle}
            </Link>
          ))}
          <BoutonInstaller className="my-1" />
          <form action={onSignOut}>
            <button
              type="submit"
              role="menuitem"
              className="flex min-h-11 w-full items-center gap-3 rounded-xl px-3 text-sm font-medium text-ink-900 transition-colors duration-150 hover:bg-sand-100"
            >
              <Icone nom="deconnexion" className="size-[18px] text-slate-500" />
              Se déconnecter
            </button>
          </form>
        </div>
      ) : null}
    </div>
  );
}
