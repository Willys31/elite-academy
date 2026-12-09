"use client";

import { useId, useState, type ReactNode } from "react";
import { Icone, type NomIcone } from "@/components/icons";

/**
 * Champs à libellé flottant : champ simple, zone de texte, liste déroulante.
 *
 * Au repos, une icône et le libellé sont posés dans le champ. Dès qu'il
 * y a du texte, seul le libellé glisse sur la bordure du haut, en orange
 * et sans fond : la bordure s'ouvre derrière lui (un <legend> invisible
 * de la même largeur creuse l'encoche). L'icône reste à sa place.
 * Au clic, le fond se remplit d'orange clair et la bordure s'efface.
 * Les mots de passe ont un œil pour afficher ou masquer la saisie.
 * Une liste déroulante affiche toujours une valeur : son libellé reste
 * donc sur la bordure.
 * Le style vit dans `globals.css` (`.champ-flottant`).
 */

type Commun = {
  id?: string;
  label: string;
  /** Indication sous le champ (« 8 caractères minimum »). */
  aide?: ReactNode;
  /** Icône de début ; une icône par défaut est choisie sinon. */
  icone?: NomIcone;
};

/** Bordure creusée, libellé, icône de début et indication : communs aux trois. */
function Habillage({
  id,
  label,
  aide,
  idAide,
  icone,
  classe,
  controle,
  fin,
}: {
  id: string;
  label: string;
  aide?: ReactNode;
  idAide?: string;
  icone: NomIcone;
  classe: string;
  controle: ReactNode;
  fin?: ReactNode;
}) {
  return (
    <div>
      <div className={`champ-flottant avec-icone ${classe}`}>
        {controle}
        <fieldset aria-hidden>
          <legend>
            <span>{label}</span>
          </legend>
        </fieldset>
        <label htmlFor={id}>{label}</label>
        <span className="champ-icone" aria-hidden>
          <Icone nom={icone} className="size-[1.125rem]" />
        </span>
        {fin}
      </div>
      {aide ? (
        <div id={idAide} className="mt-1.5 pl-4 text-xs text-slate-500">
          {aide}
        </div>
      ) : null}
    </div>
  );
}

export function ChampFlottant({
  id: idDonne,
  label,
  aide,
  icone,
  type = "text",
  className = "",
  ...props
}: Omit<React.InputHTMLAttributes<HTMLInputElement>, "placeholder"> & Commun) {
  const idAuto = useId();
  const id = idDonne ?? idAuto;
  const [visible, setVisible] = useState(false);
  const motDePasse = type === "password";
  const idAide = aide ? `${id}-aide` : undefined;
  const nomIcone: NomIcone =
    icone ?? (motDePasse ? "cadenas" : type === "email" ? "courriel" : type === "search" ? "loupe" : "crayon");

  return (
    <Habillage
      id={id}
      label={label}
      aide={aide}
      idAide={idAide}
      icone={nomIcone}
      classe={motDePasse ? "avec-oeil" : ""}
      controle={
        /* L'espace en guise d'indication sert au sélecteur
           :placeholder-shown, qui dit si le champ est vide. */
        <input
          id={id}
          type={motDePasse && visible ? "text" : type}
          placeholder=" "
          aria-describedby={idAide}
          className={`champ-saisie ${className}`}
          {...props}
        />
      }
      fin={
        motDePasse ? (
          <button
            type="button"
            className="champ-oeil"
            onClick={() => setVisible((v) => !v)}
            aria-label={visible ? "Masquer le mot de passe" : "Afficher le mot de passe"}
            aria-pressed={visible}
            aria-controls={id}
          >
            <Icone nom={visible ? "oeilBarre" : "oeil"} className="size-[1.125rem]" />
          </button>
        ) : null
      }
    />
  );
}

/** Zone de texte sur plusieurs lignes, même comportement que le champ. */
export function ZoneFlottante({
  id: idDonne,
  label,
  aide,
  icone = "fichierTexte",
  className = "",
  rows = 4,
  ...props
}: Omit<React.TextareaHTMLAttributes<HTMLTextAreaElement>, "placeholder"> & Commun) {
  const idAuto = useId();
  const id = idDonne ?? idAuto;
  const idAide = aide ? `${id}-aide` : undefined;
  return (
    <Habillage
      id={id}
      label={label}
      aide={aide}
      idAide={idAide}
      icone={icone}
      classe="zone"
      controle={
        <textarea
          id={id}
          rows={rows}
          placeholder=" "
          aria-describedby={idAide}
          className={`champ-saisie ${className}`}
          {...props}
        />
      }
    />
  );
}

/** Liste déroulante : le libellé reste sur la bordure, un chevron à droite. */
export function ListeFlottante({
  id: idDonne,
  label,
  aide,
  icone = "reglages",
  className = "",
  children,
  ...props
}: React.SelectHTMLAttributes<HTMLSelectElement> & Commun) {
  const idAuto = useId();
  const id = idDonne ?? idAuto;
  const idAide = aide ? `${id}-aide` : undefined;
  return (
    <Habillage
      id={id}
      label={label}
      aide={aide}
      idAide={idAide}
      icone={icone}
      classe="liste"
      controle={
        <select id={id} aria-describedby={idAide} className={`champ-saisie ${className}`} {...props}>
          {children}
        </select>
      }
      fin={
        <span className="champ-chevron" aria-hidden>
          <Icone nom="chevronBas" className="size-4" />
        </span>
      }
    />
  );
}
