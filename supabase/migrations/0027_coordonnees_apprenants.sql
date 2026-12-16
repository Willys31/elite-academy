-- ============================================================
-- Elite Academy – Migration 0027
-- Coordonnées des apprenants : le téléphone, lisible par leurs
-- formateurs seulement.
--
-- Besoin (16/12/2026) : depuis l'écran « Mes apprenants », un
-- formateur ouvre la fiche d'un apprenant, voit sa progression et
-- l'appelle pour comprendre ce qui coince.
--
-- Pourquoi une table à part plutôt que `profiles.phone` : la politique
-- `profiles_select` laisse lire le profil de toute personne d'une
-- organisation commune, apprenants compris. Un numéro de téléphone y
-- serait donc lisible par tous les camarades de l'apprenant. Ici, il
-- ne l'est que par l'apprenant lui-même et par ceux qui l'encadrent.
-- `profiles.phone` n'est pas utilisée et reste vide.
--
-- Aucune donnée existante n'est modifiée. Rejouable sans erreur.
-- ============================================================

-- ------------------------------------------------------------
-- 1. Qui encadre cet apprenant ?
--    Le formateur qui a conçu, anime ou est affecté à une formation
--    où il est inscrit ; celui qui a animé une séance qu'il a
--    rejointe ; l'administrateur ou le responsable de son
--    organisation ; un administrateur Elite Experience.
-- ------------------------------------------------------------

create or replace function public.encadre_apprenant(uid uuid)
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select
    public.is_elite_admin()
    or exists (
      select 1
        from public.enrollments e
        join public.courses c on c.id = e.course_id
       where e.user_id = uid
         and (
           c.owner_id = auth.uid()
           or exists (
             select 1 from public.course_trainers t
              where t.course_id = c.id and t.user_id = auth.uid()
           )
           or exists (
             select 1 from public.live_sessions s
              where s.course_id = c.id and s.trainer_id = auth.uid()
           )
           or public.has_org_role(
                e.organization_id,
                array['admin','manager']::public.member_role[]
              )
         )
    )
    or exists (
      select 1
        from public.session_participants p
        join public.live_sessions s on s.id = p.session_id
       where p.user_id = uid
         and (
           s.trainer_id = auth.uid()
           or public.has_org_role(
                s.organization_id,
                array['admin','manager']::public.member_role[]
              )
         )
    );
$$;

revoke all on function public.encadre_apprenant(uuid) from public, anon;
grant execute on function public.encadre_apprenant(uuid) to authenticated, service_role;

-- ------------------------------------------------------------
-- 2. profile_contacts – le téléphone de chacun
-- ------------------------------------------------------------

create table if not exists public.profile_contacts (
  user_id    uuid primary key references public.profiles (id) on delete cascade,
  -- Format international (E.164), normalisé par l'application.
  phone      text check (phone is null or phone ~ '^\+[1-9][0-9]{6,14}$'),
  updated_at timestamptz not null default now()
);

alter table public.profile_contacts enable row level security;

drop policy if exists profile_contacts_select on public.profile_contacts;
create policy profile_contacts_select on public.profile_contacts
  for select using (
    user_id = auth.uid()
    or public.encadre_apprenant(user_id)
  );

-- Écriture : uniquement ses propres coordonnées.
drop policy if exists profile_contacts_insert on public.profile_contacts;
create policy profile_contacts_insert on public.profile_contacts
  for insert with check (user_id = auth.uid());

drop policy if exists profile_contacts_update on public.profile_contacts;
create policy profile_contacts_update on public.profile_contacts
  for update using (user_id = auth.uid())
  with check (user_id = auth.uid());

drop policy if exists profile_contacts_delete on public.profile_contacts;
create policy profile_contacts_delete on public.profile_contacts
  for delete using (user_id = auth.uid());
