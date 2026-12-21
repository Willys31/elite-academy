"use client";

import { useState } from "react";
import { CLASSES_CHAMP, Label } from "@/components/ui";

/**
 * Choix du PDF à importer. La taille est contrôlée dès le choix du
 * fichier : au-delà de la limite, le formulaire ne part pas (sinon
 * l'envoi échouerait après une longue attente, sans message clair).
 * Le serveur refait le contrôle : celui-ci n'est qu'un confort.
 */
export function ChampPdf({ tailleMax, libelleTaille }: { tailleMax: number; libelleTaille: string }) {
  const [erreur, setErreur] = useState<string | null>(null);
  const [choisi, setChoisi] = useState<string | null>(null);

  return (
    <div>
      <Label htmlFor="fichier">Document PDF</Label>
      <input
        id="fichier"
        name="fichier"
        type="file"
        accept="application/pdf,.pdf"
        required
        aria-describedby="fichier-aide"
        className={`${CLASSES_CHAMP} file:mr-3 file:rounded-md file:border-0 file:bg-sand-100 file:px-3 file:py-1.5 file:text-sm file:font-medium file:text-ink-900`}
        onChange={(e) => {
          const champ = e.currentTarget;
          const fichier = champ.files?.[0];
          if (!fichier) {
            setErreur(null);
            setChoisi(null);
            champ.setCustomValidity("");
            return;
          }
          if (fichier.size > tailleMax) {
            const message = `Ce fichier dépasse ${libelleTaille}. Allégez-le ou découpez-le en plusieurs parties.`;
            setErreur(message);
            setChoisi(null);
            champ.setCustomValidity(message);
            return;
          }
          setErreur(null);
          setChoisi(`${fichier.name} — ${(fichier.size / (1024 * 1024)).toFixed(1).replace(".", ",")} Mo`);
          champ.setCustomValidity("");
        }}
      />
      <p id="fichier-aide" className={`mt-1.5 text-xs ${erreur ? "text-red-700" : "text-slate-500"}`} role={erreur ? "alert" : undefined}>
        {erreur ?? choisi ?? `PDF avec du texte sélectionnable (pas un scan), ${libelleTaille} au maximum.`}
      </p>
    </div>
  );
}
