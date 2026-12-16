"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

/**
 * Abonnement temps réel d'une session. À chaque changement, la page
 * (rendue côté serveur, donc filtrée par RLS) est rafraîchie.
 *
 * Tenue en charge : une salle de 30 personnes qui répondent ensemble à
 * un QCM produit 30 événements en quelques secondes. Si chaque écran se
 * rafraîchissait à chaque événement, le serveur rendrait 30 × 30 pages.
 * D'où trois règles :
 * - le participant n'écoute que sa propre présence et la session
 *   elle-même (lancement d'activité, mode, clôture modifient
 *   `live_sessions`) : les réponses des autres ne le concernent pas ;
 * - les événements rapprochés sont regroupés en un seul rafraîchissement ;
 * - côté participants, ce rafraîchissement part avec un léger décalage
 *   aléatoire, pour que toute la salle ne frappe pas le serveur à la
 *   même milliseconde quand le formateur lance une activité.
 * Un onglet masqué ne se rafraîchit pas : il le fait en redevenant visible.
 *
 * En cas de coupure réseau, Supabase Realtime retente la connexion ;
 * un rafraîchissement est aussi déclenché à la reconnexion pour
 * rattraper les événements manqués.
 */

/** Fenêtre de regroupement des événements, en millisecondes. */
const REGROUPEMENT_MS = { animation: 700, participant: 300 } as const;
/** Décalage aléatoire maximal ajouté côté participant. */
const DECALAGE_MAX_MS = 1200;

export function SessionRealtimeRefresh({
  sessionId,
  vue,
}: {
  sessionId: string;
  /** `animation` : écran du formateur ; `participant` : écran d'un apprenant. */
  vue: "animation" | "participant";
}) {
  const router = useRouter();

  useEffect(() => {
    const supabase = createClient();
    let minuterie: number | null = null;
    let enRetard = false;

    const planifier = () => {
      if (document.visibilityState === "hidden") {
        enRetard = true;
        return;
      }
      if (minuterie !== null) return;
      const delai =
        REGROUPEMENT_MS[vue] + (vue === "participant" ? Math.random() * DECALAGE_MAX_MS : 0);
      minuterie = window.setTimeout(() => {
        minuterie = null;
        router.refresh();
      }, delai);
    };

    const surVisibilite = () => {
      if (document.visibilityState === "visible" && enRetard) {
        enRetard = false;
        planifier();
      }
    };

    let canal = supabase
      .channel(`session-${sessionId}-${vue}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "session_participants",
          filter: `session_id=eq.${sessionId}`,
        },
        planifier
      )
      .on(
        "postgres_changes",
        {
          event: "UPDATE",
          schema: "public",
          table: "live_sessions",
          filter: `id=eq.${sessionId}`,
        },
        planifier
      );

    // Les réponses arrivent par `live_events` : seul l'écran
    // d'animation les affiche.
    if (vue === "animation") {
      canal = canal.on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "live_events",
          filter: `session_id=eq.${sessionId}`,
        },
        planifier
      );
    }
    canal.subscribe();

    window.addEventListener("online", planifier);
    document.addEventListener("visibilitychange", surVisibilite);

    return () => {
      if (minuterie !== null) window.clearTimeout(minuterie);
      window.removeEventListener("online", planifier);
      document.removeEventListener("visibilitychange", surVisibilite);
      supabase.removeChannel(canal);
    };
  }, [sessionId, vue, router]);

  return null;
}
