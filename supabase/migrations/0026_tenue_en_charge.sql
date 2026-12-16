-- ============================================================
-- Elite Academy – Migration 0026
-- Tenue en charge : beaucoup d'utilisateurs en même temps.
--
-- Constat du 16/12/2026 (audit des requêtes) : plusieurs lectures
-- fréquentes filtrent sur des colonnes sans index, et le total d'XP
-- était recalculé en relisant tout le journal de l'utilisateur, ligne
-- par ligne, à chaque attribution (2 à 4 fois par QCM envoyé).
--
-- Cette migration n'ajoute que des index et deux fonctions de calcul :
-- aucune donnée n'est modifiée ni supprimée. Le code garde un repli
-- tant qu'elle n'est pas appliquée : il fonctionne avant comme après.
-- Tout est écrit pour pouvoir être relancé sans erreur.
-- ============================================================

-- ------------------------------------------------------------
-- 1. Index
-- ------------------------------------------------------------

-- Tentatives d'une séance (écran d'animation, bilan, clôture).
create index if not exists idx_attempts_session_user
  on public.attempts (session_id, user_id)
  where session_id is not null;

-- Copies à corriger (écrans du correcteur et des résultats).
create index if not exists idx_attempts_a_corriger
  on public.attempts (submitted_at)
  where status = 'pending_review';

-- Dernière tentative d'un apprenant sur une activité (tri par date).
create index if not exists idx_attempts_user_activity_date
  on public.attempts (user_id, activity_id, submitted_at desc);

-- Classement : tentatives d'un apprenant sur une période.
create index if not exists idx_attempts_user_date
  on public.attempts (user_id, submitted_at);

-- Liens activité ↔ compétence lus depuis la compétence (maîtrise,
-- tutorat) : la clé primaire commence par activity_id.
create index if not exists idx_activity_competencies_competency
  on public.activity_competencies (competency_id);

-- Progression d'une formation vue par le formateur.
create index if not exists idx_progress_course
  on public.progress_records (course_id);

-- Sessions rattachées à une formation.
create index if not exists idx_sessions_course
  on public.live_sessions (course_id);

-- Quota du jour du tuteur, lu à chaque ouverture de leçon ou d'activité.
create index if not exists idx_ai_gen_user_date
  on public.ai_generations (requested_by, created_at desc);

-- Aides du tuteur d'un apprenant sur une activité, puis sur une leçon.
create index if not exists idx_the_user_activity
  on public.tutor_help_events (user_id, activity_id, created_at desc);
create index if not exists idx_the_user_lesson
  on public.tutor_help_events (user_id, lesson_id, created_at desc);

-- ------------------------------------------------------------
-- 2. Total d'XP calculé par la base
--    Une somme côté base au lieu de renvoyer toutes les lignes au
--    serveur. `security invoker` : la RLS de xp_events s'applique, un
--    apprenant n'additionne que ce qu'il a le droit de lire.
-- ------------------------------------------------------------

create or replace function public.total_xp(uid uuid)
returns bigint
language sql
stable
security invoker
set search_path = public
as $$
  select coalesce(sum(xp_amount), 0)::bigint
    from public.xp_events
   where user_id = uid;
$$;

revoke all on function public.total_xp(uuid) from public, anon;
grant execute on function public.total_xp(uuid) to authenticated, service_role;

-- ------------------------------------------------------------
-- 3. Jours d'activité distincts (série de jours)
--    Les n derniers jours UTC où l'utilisateur a gagné des XP, au lieu
--    de 2000 lignes renvoyées pour en déduire les dates.
-- ------------------------------------------------------------

create or replace function public.jours_actifs_xp(uid uuid, n integer default 400)
returns table (jour date)
language sql
stable
security invoker
set search_path = public
as $$
  select distinct (created_at at time zone 'UTC')::date as jour
    from public.xp_events
   where user_id = uid
   order by jour desc
   limit greatest(n, 1);
$$;

revoke all on function public.jours_actifs_xp(uuid, integer) from public, anon;
grant execute on function public.jours_actifs_xp(uuid, integer) to authenticated, service_role;
