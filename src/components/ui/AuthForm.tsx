"use client";

import { useActionState } from "react";
import type { AuthState } from "@/app/(auth)/actions";
import { Alert, BASE_BOUTON, BOUTON_SOBRE } from "@/components/ui";
import { GoldButton } from "@/components/public";
import BoutonEnvoi from "@/components/ui/BoutonEnvoi";
import { MomentReussite } from "@/components/gamification/MomentReussite";

/**
 * Enveloppe générique d'un formulaire adossé à une action serveur :
 * gère l'état (erreur / succès / envoi en cours) sans dupliquer la
 * logique dans chaque page.
 *
 * Deux tons de bouton. `or` est l'action principale d'un écran — s'y
 * inscrire, se connecter, affecter. `sobre` est pour tout le reste :
 * une rangée de boutons pleins pour « Retirer » ferait passer le retrait
 * pour le geste attendu, alors que c'est l'exception.
 */
export function AuthForm({
  action,
  submitLabel,
  pendingLabel,
  ton = "or",
  compact = false,
  confort = false,
  titre,
  envoiAnime = false,
  libelleFait,
  children,
}: {
  action: (prev: AuthState, formData: FormData) => Promise<AuthState>;
  submitLabel: string;
  pendingLabel: string;
  ton?: "or" | "sobre";
  /**
   * Bouton en ligne, petit, sans message de succès : pour les gestes
   * de réorganisation (monter, descendre, fusionner) dont le résultat
   * se voit immédiatement dans la liste. Les erreurs restent affichées.
   */
  compact?: boolean;
  /**
   * Avec `compact` : bouton en ligne à la taille du doigt (40 px), plein
   * si `ton="or"`. Pour une liste où chaque ligne porte son geste
   * (lancer une activité en séance).
   */
  confort?: boolean;
  /** Infobulle du bouton (utile quand le libellé est un pictogramme). */
  titre?: string;
  /**
   * Bouton principal animé (une navette emporte la copie) : pour l'envoi
   * d'une réponse d'apprenant. Il suit l'envoi réel ; voir BoutonEnvoi.
   */
  envoiAnime?: boolean;
  /** Libellé affiché avec la coche du bouton animé. */
  libelleFait?: string;
  children: React.ReactNode;
}) {
  const [state, formAction, pending] = useActionState<AuthState, FormData>(
    action,
    {}
  );

  if (compact) {
    const classes = confort
      ? `inline-flex min-h-10 min-w-20 items-center justify-center gap-1.5 rounded-lg px-3.5 text-sm font-semibold transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-55 ${
          ton === "or"
            ? "bg-brand-600 text-white shadow-[0_1px_2px_rgb(28_20_40/0.2)] hover:bg-brand-700"
            : "border border-sand-300 bg-white text-ink-900 hover:border-slate-300 hover:bg-sand-50"
        }`
      : "inline-flex min-h-8 min-w-8 items-center justify-center rounded-md border border-sand-300 bg-white px-2 text-xs font-medium text-ink-900 shadow-[0_1px_2px_rgba(28,20,40,0.05)] transition duration-150 hover:border-slate-300 hover:bg-sand-50 disabled:cursor-not-allowed disabled:opacity-55";
    return (
      <form action={formAction} className={`inline-flex flex-col gap-1 ${confort ? "items-end" : "items-start"}`}>
        {children}
        <button
          type="submit"
          disabled={pending}
          title={titre}
          aria-label={titre}
          className={classes}
        >
          {pending ? pendingLabel : submitLabel}
        </button>
        {state.error ? <span className="text-xs text-red-700">{state.error}</span> : null}
      </form>
    );
  }

  /* Le disque tournant remplace le texte figé : sans lui, un réseau
     lent donne l'impression que le clic n'a rien fait. */
  const contenu = pending ? (
    <>
      <span
        aria-hidden
        className={`inline-block size-3.5 animate-spin rounded-full border-2 ${
          ton === "or" ? "border-white/35 border-t-white" : "border-slate-300 border-t-slate-600"
        }`}
      />
      {pendingLabel}
    </>
  ) : (
    submitLabel
  );

  return (
    <form action={formAction} className="space-y-4 ecran-bas:space-y-3 lg:space-y-3">
      {state.error ? <Alert kind="error">{state.error}</Alert> : null}
      {state.success ? <Alert kind="success">{state.success}</Alert> : null}
      {/* Ce que le geste a rapporté (XP, niveau, badges) : moment de réussite. */}
      {state.recompense ? <MomentReussite key={state.recompense.id} recompense={state.recompense} /> : null}
      {children}
      {envoiAnime && ton === "or" ? (
        <BoutonEnvoi
          libelle={submitLabel}
          libelleAttente={pendingLabel}
          libelleFait={libelleFait}
          enCours={pending}
          erreur={Boolean(state.error)}
        />
      ) : ton === "or" ? (
        <GoldButton type="submit" disabled={pending} className="w-full">
          {contenu}
        </GoldButton>
      ) : (
        <button
          type="submit"
          disabled={pending}
          className={`${BASE_BOUTON} ${BOUTON_SOBRE} w-full`}
        >
          {contenu}
        </button>
      )}
    </form>
  );
}
