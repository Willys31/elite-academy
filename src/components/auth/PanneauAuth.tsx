"use client";

/**
 * Grand écran, pages de compte : une photo couvre toute la page, derrière
 * la carte du formulaire. À gauche, la marque et un grand titre propre à
 * chaque page (se connecter, créer un compte, mot de passe).
 * Masqué sous 1024 px : sur téléphone, le choix s'est déjà fait sur
 * l'écran /bienvenue.
 */

import Image from "next/image";
import { usePathname } from "next/navigation";
import { Marque } from "@/components/Marque";
import { LienTransition } from "./Transition";

type Contenu = {
  titre: string;
  sous: string;
};

/* Une seule image pour les trois pages : une nature morte (tasse orange,
   jeune pousse, carnet) posée en bas à gauche, et un grand mur calme pour
   le titre et la carte du formulaire. Générée avec Canva. */
const PHOTO = "/landing/photos/compte-1920.webp";
const PHOTO_ALT = "Une tasse orange, une jeune pousse en pot et un carnet ouvert sur une table en bois.";

const CONNEXION: Contenu = {
  titre: "Reprenez votre élan.",
  sous: "Connectez-vous et continuez à progresser.",
};

const INSCRIPTION: Contenu = {
  titre: "Chaque compétence commence petit.",
  sous: "Créez votre compte en quelques secondes.",
};

const MOT_DE_PASSE: Contenu = {
  titre: "Un oubli, ça arrive.",
  sous: "Un lien par e-mail, et vous voilà de retour.",
};

function contenuPour(chemin: string): Contenu {
  if (chemin.startsWith("/inscription")) return INSCRIPTION;
  if (chemin.startsWith("/connexion")) return CONNEXION;
  return MOT_DE_PASSE;
}

/* Téléphone et tablette : une photo verticale par page, sujet en haut, bas
   calme pour recevoir le formulaire. Générées avec Higgsfield (métiers du
   tertiaire, bureaux d'Abidjan). Mot de passe oublié reprend la connexion. */
const PHOTO_MOBILE = {
  connexion: {
    src: "/landing/photos/connexion-mobile.webp",
    alt: "Une jeune femme arrive à son bureau, un café à la main, dans un open space lumineux.",
  },
  inscription: {
    src: "/landing/photos/inscription-mobile.webp",
    alt: "Un jeune homme sourit en travaillant sur son ordinateur dans un espace de travail partagé.",
  },
};

/**
 * Téléphone et tablette : la photo de la page, fixe derrière tout l'écran.
 * Un dégradé sombre monte du bas : le formulaire, écrit en blanc et fin,
 * se lit dessus sans carte opaque.
 */
export function FondMobile() {
  const chemin = usePathname();
  const p = chemin.startsWith("/inscription") ? PHOTO_MOBILE.inscription : PHOTO_MOBILE.connexion;
  return (
    <div aria-hidden className="fixed inset-0 overflow-hidden bg-ink-950 lg:hidden">
      <Image src={p.src} alt="" fill priority sizes="100vw" className="object-cover object-top" />
      <div className="absolute inset-0 bg-[linear-gradient(to_bottom,rgb(13_11_10/0.28),transparent_14%,transparent_30%,rgb(13_11_10/0.55)_50%,rgb(13_11_10/0.82)_72%,rgb(13_11_10/0.9))]" />
    </div>
  );
}

/**
 * Grand écran : la photo couvre toute la page, derrière la carte du
 * formulaire (posée à droite par le layout). À gauche, la marque en haut
 * et un grand titre avec sa phrase, en blanc sur le mur.
 */
export function PanneauAuth() {
  const c = contenuPour(usePathname());
  return (
    <aside className="absolute inset-0 hidden overflow-hidden bg-sand-200 lg:block">
      <Image
        src={PHOTO}
        alt={PHOTO_ALT}
        fill
        priority
        sizes="100vw"
        className="object-cover object-[30%_bottom]"
      />
      {/* Voile très léger sur la gauche : le blanc du titre se lit sur le mur. */}
      <div
        aria-hidden
        className="absolute inset-0 bg-[linear-gradient(100deg,rgb(13_11_10/0.32),rgb(13_11_10/0.08)_45%,transparent_65%)]"
      />

      <LienTransition
        href="/"
        className="absolute left-12 top-10 flex items-center gap-3 rounded-full text-white transition-opacity hover:opacity-85 xl:left-16"
      >
        <span className="flex size-10 items-center justify-center rounded-full bg-white [&_img]:size-6">
          <Marque texte={false} />
        </span>
        <span className="font-display text-[1.5rem] leading-none tracking-[0.02em]">Elite Academy</span>
      </LienTransition>

      <div className="absolute left-12 top-[17%] max-w-[min(36rem,42vw)] text-white [text-shadow:0_2px_18px_rgb(13_11_10/0.25)] xl:left-16">
        <h2 className="font-sans! text-[clamp(2.75rem,4.4vw,4.5rem)] leading-[1.02] text-white [--approche:-0.03em] [--graisse:650] tracking-[-0.03em] font-semibold">
          {c.titre}
        </h2>
        <p className="mt-5 text-[18px] text-white/90">{c.sous}</p>
      </div>
    </aside>
  );
}
