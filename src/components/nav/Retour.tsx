"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import type { MouseEvent } from "react";
import { retourResteDansLApp } from "@/lib/nav/historique";
import { Icone } from "@/components/icons";

/**
 * Bouton « Retour » commun à tous les écrans.
 *
 * C'est un vrai lien, pas un bouton : il expose `href`, le clic milieu
 * et « ouvrir dans un nouvel onglet » fonctionnent, et il reste utile
 * sans JavaScript. Au clic simple, quand l'onglet a déjà une page de
 * l'application derrière lui, on lui préfère `history.back()` : le
 * retour ramène là d'où l'on vient, y compris quand la même fiche est
 * accessible depuis plusieurs écrans.
 *
 * L'intitulé reste « Retour » — générique à dessein. Nommer la cible
 * (« Catalogue ») serait un mensonge dès que le retour arrière ramène
 * ailleurs. `href` désigne donc le parent hiérarchique, qui sert de
 * porte de sortie au premier chargement.
 *
 * Forme : une pastille ronde avec une flèche. Au survol ou au clavier,
 * elle s'allonge et déroule son libellé (la colonne passe de 0fr à
 * 1fr). Sur un écran tactile, sans survol, le libellé se déroule seul à
 * l'arrivée puis se replie (`revele-retour` dans globals.css). Le texte
 * reste dans l'arbre d'accessibilité même replié : il nomme le lien.
 *
 * `historique={false}` garde la cible exacte au lieu du retour arrière,
 * pour les liens qui nomment leur destination (« Éditeur de … »).
 *
 * `ton` est conservé pour compatibilité : les deux chartes ont
 * fusionné, les deux valeurs rendent désormais le même lien.
 */
export function Retour({
  href,
  children = "Retour",
  className = "",
  historique = true,
}: {
  href: string;
  children?: React.ReactNode;
  ton?: "or" | "sobre";
  className?: string;
  historique?: boolean;
}) {
  const router = useRouter();

  const auClic = (e: MouseEvent<HTMLAnchorElement>) => {
    // On ne détourne que le clic simple : les raccourcis d'ouverture
    // dans un onglet ou une fenêtre doivent garder leur sens.
    if (e.defaultPrevented) return;
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    if (!retourResteDansLApp()) return;

    e.preventDefault();
    router.back();
  };

  return (
    <Link
      href={href}
      onClick={historique ? auClic : undefined}
      className={`group mb-3 inline-flex h-11 max-w-full items-center rounded-full bg-sand-100 text-ink-900 transition-colors duration-200 hover:bg-sand-200 active:bg-sand-200 ${className}`}
    >
      <span className="flex size-11 shrink-0 items-center justify-center">
        <Icone
          nom="flecheGauche"
          className="size-4 transition-transform duration-300 group-hover:-translate-x-0.5 motion-reduce:transition-none"
        />
      </span>
      <span className="revele-retour grid min-w-0 grid-cols-[0fr] transition-[grid-template-columns] duration-300 ease-out group-hover:grid-cols-[1fr] group-focus-visible:grid-cols-[1fr] motion-reduce:transition-none">
        <span className="min-w-0 overflow-hidden">
          <span className="block max-w-[18rem] truncate pr-4 text-sm font-medium opacity-0 transition-opacity duration-200 group-hover:opacity-100 group-hover:delay-100 group-focus-visible:opacity-100 motion-reduce:transition-none">
            {children}
          </span>
        </span>
      </span>
    </Link>
  );
}
