-- ============================================================
-- Elite Academy – Migration 0025
-- Corrigé des activités rédigées hors de portée de l'apprenant.
--
-- Le lot 26 rangeait le résultat attendu et les critères d'évaluation
-- d'un exercice, d'une étude de cas ou d'une simulation dans
-- `activities.content`, lisible par l'apprenant, et les affichait avant
-- sa réponse (hypothèse H4). Constaté le 29/11/2026 par Yakin : un
-- apprenant voyait le corrigé complet avant de répondre. Décision : il
-- ne voit que la consigne ; le corrigé lui est montré après la
-- correction de sa copie.
--
-- Le corrigé rejoint donc `questions.expected_answer` de la question
-- ouverte de l'activité — colonne que la migration 0019 a retirée de la
-- lecture des rôles applicatifs — sous la forme
--   { "rubric": "…", "expected_outcome": "…", "evaluation": "…" }
-- et disparaît de `activities.content`. Les écrans du concepteur et du
-- correcteur, et la correction automatique, le lisent par le client
-- d'administration ; l'apprenant le reçoit par le même chemin, une fois
-- sa tentative corrigée.
-- Dépend de 0019 (colonnes de questions), 0021 (activités rédigées).
-- ============================================================

-- ------------------------------------------------------------
-- 1. Le corrigé rejoint la question ouverte, sans écraser une grille
--    déjà présente ni un corrigé déjà déplacé.
-- ------------------------------------------------------------

update public.questions q
   set expected_answer = coalesce(q.expected_answer, '{}'::jsonb)
       || jsonb_build_object(
            'expected_outcome', coalesce(a.content->>'expected_outcome', ''),
            'evaluation',       coalesce(a.content->>'evaluation', '')
          )
  from public.activities a
 where q.activity_id = a.id
   and q.type = 'open'
   and a.type in ('exercise', 'case_study', 'simulation')
   and (a.content ? 'expected_outcome' or a.content ? 'evaluation')
   and not (coalesce(q.expected_answer, '{}'::jsonb) ? 'evaluation');

-- ------------------------------------------------------------
-- 2. Retrait du corrigé de `activities.content`, uniquement quand une
--    question ouverte le porte désormais (rien n'est perdu).
-- ------------------------------------------------------------

update public.activities a
   set content = a.content - 'expected_outcome' - 'evaluation'
 where a.type in ('exercise', 'case_study', 'simulation')
   and (a.content ? 'expected_outcome' or a.content ? 'evaluation')
   and exists (
     select 1 from public.questions q
      where q.activity_id = a.id and q.type = 'open'
        and coalesce(q.expected_answer, '{}'::jsonb) ? 'evaluation'
   );

comment on column public.activities.content is
  'JSON libre selon le type. quiz : { placement? } ; file : { source_id, file_path… } ; exercise / case_study / simulation (lot 26) : { situation_type, competency_refs, media_brief, generated_by_ai, prompt_version } — le corrigé (expected_outcome, evaluation, rubric) est dans questions.expected_answer depuis la migration 0025, hors de portée de l''apprenant.';
