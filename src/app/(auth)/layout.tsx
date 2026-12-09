import Link from "next/link";
import type { ReactNode } from "react";
import { Icone } from "@/components/icons";
import { Marque } from "@/components/Marque";
import { FondMobile, PanneauAuth } from "@/components/auth/PanneauAuth";
import { LeverVoile } from "@/components/auth/Transition";

/**
 * Pages de compte (connexion, inscription, mot de passe).
 *
 * Grand écran : une photo couvre toute la page, avec un grand titre à
 * gauche ; le formulaire flotte à droite dans une carte crème arrondie.
 *
 * Téléphone : le choix entre connexion et inscription se fait d'abord sur
 * l'écran /bienvenue (référence mobile validée) ; ici, seulement un retour
 * vers ce choix, la marque, et le formulaire, qui arrive en un coup d'œil.
 *
 * On y arrive le plus souvent derrière le voile orange de transition
 * (src/components/auth/Transition.tsx) : `LeverVoile` le fait remonter.
 */
export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="relative min-h-dvh bg-ink-950 lg:flex lg:bg-white lg:items-center lg:justify-end lg:px-10 lg:py-6 xl:px-20">
      <LeverVoile />
      <PanneauAuth />
      <FondMobile />

      <div className="auth-photo relative flex min-h-dvh flex-col px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-[max(1rem,env(safe-area-inset-top))] sm:px-8 lg:max-h-[calc(100dvh-3rem)] lg:min-h-0 lg:w-[24rem] lg:overflow-y-auto lg:rounded-[1.75rem] lg:bg-white/65 lg:px-8 lg:pb-6 lg:pt-4 lg:shadow-[0_30px_70px_-35px_rgb(13_11_10/0.55)] lg:ring-1 lg:ring-white/70 lg:backdrop-blur-xl xl:w-[25.5rem]">
        <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-3">
          {/* Téléphone : retour à l'écran de choix ; grand écran : à l'accueil. */}
          {/* Même pastille fléchée. Sans survol sur un téléphone, le
              libellé se déroule seul à l'arrivée, reste un instant, puis se
              replie (animation `revele-retour` dans globals.css). */}
          <Link
            href="/bienvenue"
            aria-label="Retour"
            className="group inline-flex h-11 w-max items-center rounded-full bg-sand-100 text-ink-900 transition-colors duration-200 hover:bg-sand-200 active:bg-sand-200 lg:hidden"
          >
            <span className="flex size-11 shrink-0 items-center justify-center">
              <Icone nom="flecheGauche" className="size-4" />
            </span>
            <span className="revele-retour grid grid-cols-[0fr] transition-[grid-template-columns] duration-300 ease-out group-hover:grid-cols-[1fr] group-focus-visible:grid-cols-[1fr] motion-reduce:transition-none">
              <span className="min-w-0 overflow-hidden">
                <span className="block whitespace-nowrap pr-4 text-sm font-medium opacity-0 transition-opacity duration-200 group-hover:opacity-100 group-focus-visible:opacity-100 motion-reduce:transition-none">
                  Retour
                </span>
              </span>
            </span>
          </Link>
          {/* Une pastille fléchée ; au survol (ou au clavier) elle s'allonge
              et révèle son libellé. La colonne passe de 0fr à 1fr : le
              texte se déroule au lieu d'apparaître d'un coup. */}
          <Link
            href="/"
            aria-label="Retour à l'accueil"
            className="group hidden h-11 w-max items-center rounded-full bg-sand-100 text-ink-900 transition-colors duration-200 hover:bg-sand-200 lg:inline-flex"
          >
            <span className="flex size-11 shrink-0 items-center justify-center">
              <Icone
                nom="flecheGauche"
                className="size-4 transition-transform duration-300 group-hover:-translate-x-0.5 motion-reduce:transition-none"
              />
            </span>
            <span className="grid grid-cols-[0fr] transition-[grid-template-columns] duration-300 ease-out group-hover:grid-cols-[1fr] group-focus-visible:grid-cols-[1fr] motion-reduce:transition-none">
              <span className="min-w-0 overflow-hidden">
                <span className="block whitespace-nowrap pr-4 text-sm font-medium opacity-0 transition-opacity duration-200 group-hover:opacity-100 group-hover:delay-100 group-focus-visible:opacity-100 motion-reduce:transition-none">
                  Retour à l&apos;accueil
                </span>
              </span>
            </span>
          </Link>
          {/* Téléphone : le logo passe à droite, dans une pastille de verre,
              pour ne pas tomber sur le visage de la photo. */}
          <Link
            href="/"
            aria-label="Elite Academy, accueil"
            className="col-start-3 flex size-11 items-center justify-center justify-self-end rounded-full bg-white/16 backdrop-blur-md lg:invisible lg:col-start-auto lg:size-auto lg:justify-self-auto lg:rounded-lg lg:bg-transparent lg:backdrop-blur-none"
          >
            <Marque texte={false} className="[&_img]:size-7 lg:[&_img]:size-9" />
          </Link>
          <span className="hidden lg:block" />
        </div>

        <main className="flex flex-1 items-end justify-center pb-4 pt-6 ecran-bas:py-3 lg:items-center lg:py-1 lg:[&_h1]:text-center">
          <div className="w-full max-w-[25rem] animate-[apparition_0.6s_ease-out_both] motion-reduce:animate-none">{children}</div>
        </main>

        <p className="text-center text-[12px] text-white/55 ecran-bas:hidden lg:hidden">Elite Experience · Abidjan, Côte d&apos;Ivoire</p>
      </div>
    </div>
  );
}
