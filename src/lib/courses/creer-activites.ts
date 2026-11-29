/**
 * Création en base des activités d'une leçon générée par l'IA.
 *
 * Code partagé entre l'assistant de création (lot 25/26) et l'import de
 * document (lot 29) : un quiz devient une activité corrigée
 * automatiquement avec ses questions ; un exercice, une étude de cas ou
 * une simulation devient une activité rédigée (question ouverte dont la
 * grille sert à la correction automatique et au formateur). Chaque
 * activité est liée aux compétences qu'elle cite, sinon à celles de la
 * leçon.
 */

import type { SupabaseClient } from "@supabase/supabase-js";
import type { ActiviteGeneree } from "@/lib/ai/schema";
import { activiteDepuisPlan } from "@/lib/courses/activites-redigees";

export interface CompetenceResolue {
  id: string;
  target_level: string;
}

export interface ParametresCreationActivites {
  lessonId: string;
  activities: ActiviteGeneree[];
  /** Compétences de la leçon, reprises quand l'activité n'en cite aucune. */
  competencyRefsLecon: string[];
  promptVersion: string;
  /** Noms de compétences → identifiants (résolus par l'appelant). */
  idsDe: (noms: string[]) => CompetenceResolue[];
  /** Position de la première activité créée (1 par défaut). */
  positionDepart?: number;
}

/** Lie une activité à ses compétences (niveau cible de la formation). */
async function lierCompetences(
  supabase: SupabaseClient,
  activityId: string,
  competences: CompetenceResolue[]
): Promise<void> {
  if (competences.length === 0) return;
  await supabase.from("activity_competencies").upsert(
    competences.map((c) => ({ activity_id: activityId, competency_id: c.id, level: c.target_level, weight: 1 })),
    { onConflict: "activity_id,competency_id" }
  );
}

/** Crée les activités d'une leçon, dans l'ordre du plan. Renvoie le nombre créé. */
export async function creerActivitesDeLecon(
  supabase: SupabaseClient,
  p: ParametresCreationActivites
): Promise<number> {
  let position = (p.positionDepart ?? 1) - 1;
  let creees = 0;

  for (const a of p.activities) {
    const refs = a.competency_refs.length > 0 ? a.competency_refs : p.competencyRefsLecon;
    const competences = p.idsDe(refs);

    if (a.type === "quiz") {
      if (a.questions.length === 0) continue;
      position += 1;
      const { data: activite } = await supabase
        .from("activities")
        .insert({
          lesson_id: p.lessonId,
          type: "quiz",
          title: a.title,
          instructions: a.instructions || null,
          content: {
            generated_by_ai: true,
            prompt_version: p.promptVersion,
            situation_type: a.situation_type,
            expected_outcome: a.expected_outcome,
            evaluation: a.evaluation,
            competency_refs: a.competency_refs,
            media_brief: a.media_brief,
          },
          difficulty: a.difficulty,
          position,
          generated_by_ai: true,
          status: "draft",
        })
        .select("id")
        .single();
      if (!activite) continue;
      await supabase.from("questions").insert(
        a.questions.map((q, n) => ({
          activity_id: activite.id,
          type: "qcm",
          prompt: q.prompt,
          options: q.options,
          expected_answer: { index: q.correct_index },
          explanation: q.explanation,
          difficulty: a.difficulty,
          competency_id: competences[0]?.id ?? null,
          position: n + 1,
        }))
      );
      await lierCompetences(supabase, activite.id, competences);
      creees += 1;
      continue;
    }

    const redigee = activiteDepuisPlan(a, { prompt_version: p.promptVersion });
    if (!redigee) continue;
    position += 1;
    const { data: activite } = await supabase
      .from("activities")
      .insert({
        lesson_id: p.lessonId,
        type: redigee.activite.type,
        title: redigee.activite.title,
        instructions: redigee.activite.instructions,
        content: redigee.activite.content,
        difficulty: redigee.activite.difficulty,
        position,
        generated_by_ai: true,
        status: "draft",
      })
      .select("id")
      .single();
    if (!activite) continue;
    await supabase.from("questions").insert({
      activity_id: activite.id,
      type: "open",
      prompt: redigee.question.prompt,
      options: [],
      expected_answer: redigee.question.expected_answer,
      explanation: null,
      difficulty: redigee.question.difficulty,
      competency_id: competences[0]?.id ?? null,
      position: 1,
    });
    await lierCompetences(supabase, activite.id, competences);
    creees += 1;
  }
  return creees;
}
