"use client";

import { useActionState } from "react";
import { marquerLeconTerminee } from "@/app/(app)/formations/actions";
import type { ActionState } from "@/app/(app)/catalogue/actions";
import { Alert } from "@/components/ui";
import { GoldButton } from "@/components/public";
import { MomentReussite } from "@/components/gamification/MomentReussite";

/**
 * « Marquer comme terminée » et le moment de réussite qui suit.
 *
 * Le composant reste monté que la leçon soit terminée ou non : après
 * l'action, la page se recharge côté serveur avec `terminee = true`.
 * Un formulaire retiré à ce moment emportait avec lui son état — et
 * donc la récompense, jamais vue. Ici, seul le bouton disparaît.
 */
export function TerminerLecon({
  courseId,
  lessonId,
  terminee,
}: {
  courseId: string;
  lessonId: string;
  terminee: boolean;
}) {
  const [etat, action, enCours] = useActionState<ActionState, FormData>(marquerLeconTerminee, {});

  return (
    <>
      {etat.recompense ? <MomentReussite key={etat.recompense.id} recompense={etat.recompense} /> : null}
      {terminee ? null : (
        <form action={action} className="flex flex-col items-center gap-2">
          <input type="hidden" name="course_id" value={courseId} />
          <input type="hidden" name="lesson_id" value={lessonId} />
          {etat.error ? <Alert kind="error">{etat.error}</Alert> : null}
          <GoldButton type="submit" disabled={enCours}>
            {enCours ? (
              <>
                <span aria-hidden className="inline-block size-3.5 animate-spin rounded-full border-2 border-white/35 border-t-white" />
                Enregistrement…
              </>
            ) : (
              "Marquer comme terminée"
            )}
          </GoldButton>
        </form>
      )}
    </>
  );
}
