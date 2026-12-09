"use client";

import { ChampFlottant, ListeFlottante } from "@/components/public/ChampFlottant";
import { useActionState, useState } from "react";
import type { ActionState } from "@/app/(app)/catalogue/actions";
import { importerDocument } from "@/app/(app)/catalogue/importer/actions";
import { TeleverseurFichier, type FichierTermine } from "@/components/stockage/TeleverseurFichier";
import { JaugeStockage } from "@/components/stockage/JaugeStockage";
import { ACCEPT_IMPORT, formaterTaille, TAILLE_MAX_EXTRACTION } from "@/lib/stockage/limites";
import { Alert } from "@/components/ui";
import { GoldButton } from "@/components/public";

export interface OrganisationImport {
  id: string;
  name: string;
  usage: number;
  quota: number;
}

/**
 * Formulaire d'import d'un document de cours (lot 20).
 *
 * Deux temps : le document part d'abord directement vers Storage
 * (`TeleverseurFichier`), puis le formulaire envoie à l'action serveur
 * l'identifiant de la source, l'organisation, la méthode de découpage
 * et le titre. L'organisation se verrouille dès que l'envoi commence :
 * le chemin du fichier en dépend.
 */
/* Lot 29 : le cours, l'entraînement, ou les deux. Libellés sans jargon :
   le formateur choisit un résultat, pas un réglage technique. */
const PRODUCTIONS: Array<{ valeur: string; titre: string; aide: string }> = [
  {
    valeur: "cours_et_entrainement",
    titre: "Le cours et son entraînement (recommandé)",
    aide:
      "Les leçons reprennent le document ; chaque leçon reçoit un QCM, des exercices d'application et un cas pratique, avec corrigés.",
  },
  {
    valeur: "cours",
    titre: "Le cours seulement",
    aide: "Des leçons fidèles au document. Un QCM seulement si le document en contient déjà.",
  },
  {
    valeur: "entrainement",
    titre: "L'entraînement seulement",
    aide:
      "Pour une fiche produit, un catalogue ou une procédure : une fiche synthétique par produit ou thème, suivie de son QCM, de ses exercices et de son cas pratique. Pas de cours à lire.",
  },
];

export function FormulaireImport({ organisations }: { organisations: OrganisationImport[] }) {
  const [state, formAction, pending] = useActionState<ActionState, FormData>(
    importerDocument,
    {}
  );
  const [orgId, setOrgId] = useState(organisations[0]?.id ?? "");
  const [verrouille, setVerrouille] = useState(false);
  const [source, setSource] = useState<FichierTermine | null>(null);

  const org = organisations.find((o) => o.id === orgId) ?? organisations[0];

  return (
    <form action={formAction} className="space-y-4">
      {state.error ? <Alert kind="error">{state.error}</Alert> : null}
      {state.success ? <Alert kind="success">{state.success}</Alert> : null}

      <div>
        <ListeFlottante label="Organisation" icone="organisation"
          id="organization_id"
          name="organization_id"
          required
          value={orgId}
          disabled={verrouille}
          onChange={(e) => setOrgId(e.target.value)}
        >
          {organisations.map((o) => (
            <option key={o.id} value={o.id}>
              {o.name}
            </option>
          ))}
        </ListeFlottante>
        {/* Un <select> désactivé n'est pas soumis : le champ caché porte la valeur. */}
        {verrouille ? <input type="hidden" name="organization_id" value={orgId} /> : null}
        {org ? (
          <div className="mt-2">
            <JaugeStockage usage={org.usage} quota={org.quota} compact />
          </div>
        ) : null}
      </div>

      <TeleverseurFichier
        key={orgId}
        organizationId={orgId}
        destination={{ type: "import" }}
        accept={ACCEPT_IMPORT}
        libelle={`Document de cours (.docx, .pdf ou .pptx, ${formaterTaille(TAILLE_MAX_EXTRACTION)} max pour l'analyse automatique)`}
        usageOctets={org?.usage}
        quotaOctets={org?.quota}
        surDebut={() => setVerrouille(true)}
        surTermine={(f) => setSource(f)}
        surReinitialisation={() => {
          setSource(null);
          setVerrouille(false);
        }}
      />
      <input type="hidden" name="source_id" value={source?.sourceId ?? ""} />

      <fieldset>
        <legend className="mb-2 block text-sm font-medium text-slate-700">
          Ce que l&apos;IA doit produire
        </legend>
        <div className="space-y-2">
          {PRODUCTIONS.map((p) => (
            <label
              key={p.valeur}
              className="flex cursor-pointer items-start gap-3 rounded-xl border border-sand-200 px-3.5 py-3 text-sm transition duration-200 hover:border-sand-300 hover:bg-sand-50"
            >
              <input
                type="radio"
                name="production"
                value={p.valeur}
                defaultChecked={p.valeur === "cours_et_entrainement"}
                className="mt-0.5 h-4 w-4 accent-brand-700"
              />
              <span>
                <span className="font-medium">{p.titre}</span>
                <span className="block text-xs text-slate-500">{p.aide}</span>
              </span>
            </label>
          ))}
        </div>
        <p className="mt-2 text-xs text-slate-500">
          Les activités sont proposées par l&apos;IA avec leurs corrigés ; la
          formation reste un brouillon jusqu&apos;à la validation de
          l&apos;administrateur.
        </p>
      </fieldset>

      <fieldset>
        <legend className="mb-2 block text-sm font-medium text-slate-700">
          Méthode de découpage
        </legend>
        <div className="space-y-2">
          <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-sand-200 px-3.5 py-3 text-sm transition duration-200 hover:border-sand-300 hover:bg-sand-50">
            <input
              type="radio"
              name="mode"
              value="ia"
              defaultChecked
              className="mt-0.5 h-4 w-4 accent-brand-700"
            />
            <span>
              <span className="font-medium">Découpage par IA (recommandé)</span>
              <span className="block text-xs text-slate-500">
                L&apos;IA réorganise le contenu en modules et leçons
                cohérents, en préservant la matière du document, et
                produit l&apos;entraînement demandé ci-dessus.
              </span>
            </span>
          </label>
          <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-sand-200 px-3.5 py-3 text-sm transition duration-200 hover:border-sand-300 hover:bg-sand-50">
            <input
              type="radio"
              name="mode"
              value="titres"
              className="mt-0.5 h-4 w-4 accent-brand-700"
            />
            <span>
              <span className="font-medium">Découpage simple par titres</span>
              <span className="block text-xs text-slate-500">
                Sans IA : Titre 1 → module, Titre 2 → leçon. Fiable
                uniquement si le document utilise bien les styles de
                titres Word. Ne produit pas d&apos;entraînement.
              </span>
            </span>
          </label>
        </div>
      </fieldset>

      <div>
        <ChampFlottant label="Titre de la formation (facultatif)" aide="Par défaut : le nom du fichier" icone="crayon" id="title" name="title" />
      </div>

      <GoldButton type="submit" disabled={pending || !source} className="w-full">
        {pending ? (
          <>
            <span
              aria-hidden
              className="inline-block size-3.5 animate-spin rounded-full border-2 border-white/35 border-t-white"
            />
            Analyse du document en cours…
          </>
        ) : source ? (
          "Importer et créer le brouillon"
        ) : (
          "Téléversez d'abord le document"
        )}
      </GoldButton>
    </form>
  );
}
