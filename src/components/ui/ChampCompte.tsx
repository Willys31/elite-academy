"use client";

import { useId, useState } from "react";
import { ZoneFlottante } from "@/components/public/ChampFlottant";

/**
 * Zone de texte avec compteur de caractères et bornes visibles
 * (addendum Situations de travail §10.2). Le compteur passe en rouge
 * hors bornes ; la validation réelle reste côté serveur.
 */
export function ChampCompte({
  name,
  label,
  aide,
  min,
  max,
  rows = 4,
  defaultValue = "",
  required = true,
}: {
  name: string;
  label: string;
  aide?: string;
  min: number;
  max: number;
  rows?: number;
  defaultValue?: string;
  required?: boolean;
}) {
  const id = useId();
  const [longueur, setLongueur] = useState(defaultValue.length);
  const horsBornes = longueur > 0 && (longueur < min || longueur > max);

  return (
    <ZoneFlottante
      id={id}
      name={name}
      label={label}
      icone="fichierTexte"
      rows={rows}
      required={required}
      minLength={min}
      maxLength={max}
      defaultValue={defaultValue}
      onChange={(e) => setLongueur(e.target.value.length)}
      aide={
        <span className="flex items-baseline justify-between gap-3">
          <span className="leading-relaxed">{aide}</span>
          <span
            className={`shrink-0 tabular-nums ${horsBornes ? "font-medium text-red-700" : ""}`}
            aria-live="polite"
          >
            {longueur}/{max} · min {min}
          </span>
        </span>
      }
    />
  );
}
