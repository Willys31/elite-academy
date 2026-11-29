/**
 * Corrigé d'une activité rédigée, pour l'apprenant : seulement une fois
 * sa copie corrigée.
 *
 * Depuis la migration 0025, le résultat attendu et les critères vivent
 * dans `questions.expected_answer`, colonne illisible par les rôles
 * applicatifs (0019). Ce module est le seul chemin par lequel ils
 * atteignent l'écran de l'apprenant : lecture par le client
 * d'administration, conditionnée à une tentative corrigée. Avant la
 * correction, l'apprenant ne voit que la consigne (décision du
 * 29/11/2026, qui remplace l'hypothèse H4 du lot 26).
 */

import { createAdminClient } from "@/lib/supabase/admin";
import {
  corrigeVisible,
  lireCorrigeActiviteRedigee,
  type CorrigeActiviteRedigee,
  type TentativePourCorrige,
} from "@/lib/courses/activites-redigees";

export async function corrigeApresCorrection(
  activityId: string,
  tentative: TentativePourCorrige | null | undefined
): Promise<CorrigeActiviteRedigee | null> {
  if (!corrigeVisible(tentative)) return null;
  const { data } = await createAdminClient()
    .from("questions")
    .select("expected_answer")
    .eq("activity_id", activityId)
    .eq("type", "open")
    .order("position")
    .limit(1)
    .maybeSingle();
  if (!data) return null;
  const corrige = lireCorrigeActiviteRedigee(data.expected_answer);
  return corrige.expected_outcome || corrige.evaluation ? corrige : null;
}
