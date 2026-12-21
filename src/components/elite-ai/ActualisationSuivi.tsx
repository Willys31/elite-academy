"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

/**
 * Relit la page de suivi à intervalle régulier tant qu'une génération
 * est en cours : l'avancement se met à jour sans que l'utilisateur
 * recharge. Rien n'est relu quand l'onglet est en arrière-plan.
 */
export function ActualisationSuivi({ secondes = 15 }: { secondes?: number }) {
  const router = useRouter();
  useEffect(() => {
    const minuterie = window.setInterval(() => {
      if (document.visibilityState === "visible") router.refresh();
    }, secondes * 1000);
    return () => window.clearInterval(minuterie);
  }, [router, secondes]);
  return null;
}
