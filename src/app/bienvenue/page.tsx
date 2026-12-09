import type { Metadata, Viewport } from "next";
import Image from "next/image";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/profile";
import { Marque } from "@/components/Marque";
import { LeverVoile, LienTransition } from "@/components/auth/Transition";

/**
 * Écran d'ouverture de l'application installée (voir src/app/manifest.ts,
 * `start_url`). Pensé d'abord pour le téléphone : une grande photo dont le
 * bas s'arrondit, la marque en médaillon, puis deux choix nets, se
 * connecter ou créer un compte.
 *
 * Quelqu'un de déjà connecté n'a rien à faire ici : il va directement à
 * son tableau de bord. Sur grand écran, la photo passe à gauche.
 *
 * Téléphone : tout tient sur un seul écran, sans défilement. Les choix
 * gardent leur taille ; la photo prend la hauteur qui reste au-dessus.
 * Sur les écrans bas (moins de 720 px), les espacements se resserrent.
 */
export const metadata: Metadata = {
  title: "Bienvenue",
  description: "Connectez-vous à Elite Academy ou créez votre compte.",
};

export const viewport: Viewport = { themeColor: "#ffffff" };

export default async function PageBienvenue() {
  const user = await getCurrentUser();
  if (user) redirect("/accueil");

  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-white lg:grid lg:h-auto lg:min-h-dvh lg:overflow-visible lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
      <LeverVoile />
      {/* Photo, arrondie en bas sur téléphone */}
      <div className="relative min-h-0 flex-1 overflow-hidden lg:h-auto lg:min-h-dvh">
        <Image
          src="/landing/photos/apprenant-1400.webp"
          alt="Une apprenante sourit devant son ordinateur portable, dans une salle de formation."
          fill
          priority
          sizes="(min-width: 1024px) 55vw, 100vw"
          className="object-cover object-[62%_28%]"
        />
        {/* Voile doux sous la marque, pour que le blanc reste lisible. */}
        <div
          aria-hidden
          className="absolute inset-0 bg-[linear-gradient(to_top,rgb(13_11_10/0.6),rgb(13_11_10/0.15)_40%,transparent_60%)] lg:bg-[linear-gradient(to_top,rgb(13_11_10/0.6),rgb(13_11_10/0.2)_30%,transparent_50%)]"
        />

        {/* Légende centrée, petite et sobre, comme sur les pages de
            compte : la photo parle d'abord. */}
        <div className="absolute inset-x-0 bottom-[max(3.75rem,12%)] flex flex-col items-center px-8 text-center [text-shadow:0_1px_10px_rgb(13_11_10/0.45)] lg:bottom-[8%]">
          <span className="flex size-11 items-center justify-center rounded-full bg-white/95 shadow-[0_10px_24px_-12px_rgb(13_11_10/0.5)] [&_img]:size-6">
            <Marque texte={false} />
          </span>
          <p className="mt-3 text-[12px] font-medium tracking-[0.04em] text-brand-100">Formation professionnelle</p>
          <p className="mt-1 text-[1.5rem] font-light leading-tight tracking-[-0.01em] text-sand-50">Elite Academy</p>
        </div>

        {/* La courbe : le blanc remonte au centre, comme une page qui se soulève. */}
        <svg
          aria-hidden
          viewBox="0 0 100 20"
          preserveAspectRatio="none"
          className="absolute inset-x-0 -bottom-0.5 h-14 w-full text-white sm:h-20 lg:hidden"
        >
          <path d="M0 20 Q50 -4 100 20 Z" fill="currentColor" />
        </svg>
      </div>

      {/* Choix */}
      <main className="relative -mt-px flex shrink-0 flex-col items-center justify-center bg-white px-6 pb-[max(1rem,env(safe-area-inset-bottom))] pt-1 text-center [@media(min-height:720px)]:pt-3 lg:mt-0 lg:flex-1 lg:px-16 lg:pb-8">
        <div className="w-full max-w-sm">
          <h1 className="text-[2.4rem] leading-none text-ink-900 [@media(min-height:720px)]:text-[2.75rem]">Bienvenue</h1>
          <p className="mx-auto mt-3 max-w-[19rem] text-[15px] leading-relaxed text-slate-500 [@media(min-height:720px)]:mt-4">
            Vos formations, votre tuteur et vos certificats, au même endroit.
          </p>

          <div className="mt-6 flex flex-col gap-3 [@media(min-height:720px)]:mt-8">
            <LienTransition
              href="/connexion"
              className="inline-flex min-h-[3.25rem] items-center justify-center rounded-full bg-ink-900 px-6 text-[15px] font-medium text-white transition-colors duration-150 hover:bg-ink-950 active:scale-[0.99]"
            >
              Se connecter
            </LienTransition>
            <LienTransition
              href="/inscription"
              className="inline-flex min-h-[3.25rem] items-center justify-center rounded-full bg-white px-6 text-[15px] font-medium text-ink-900 ring-1 ring-sand-300 transition-colors duration-150 hover:bg-sand-50 active:scale-[0.99]"
            >
              Créer un compte
            </LienTransition>
          </div>

          <Link
            href="/"
            className="mt-2 inline-flex min-h-11 [@media(min-height:720px)]:mt-4 items-center text-[13px] font-medium text-gold-600 underline decoration-brand-200 decoration-2 underline-offset-4 hover:decoration-brand-500"
          >
            Découvrir la plateforme
          </Link>
        </div>
      </main>
    </div>
  );
}
