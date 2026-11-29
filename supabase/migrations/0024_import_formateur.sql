-- ============================================================
-- Elite Academy – Migration 0024
-- Import de documents par le formateur.
--
-- Depuis la migration 0010, le formateur crée des formations : assistant
-- IA, import d'un document, création manuelle. L'import, lui, échouait
-- en base sur trois refus réservés à l'admin et au concepteur :
--   - sources_insert : la ligne qui décrit le document ;
--   - supports_storage_insert / _update : le fichier dans le bucket ;
--   - ai_gen_insert pour course_plan et document_structuring : la trace
--     de génération de l'assistant et de l'import.
-- L'écran « Importer un document » renvoyait donc le formateur vers
-- « sans accès », et l'assistant IA aurait buté sur la trace.
--
-- Le formateur rejoint ces politiques. Il modifie et supprime SES
-- documents (propriétaire) et SES fichiers, et peut créer les
-- compétences que l'import identifie dans son organisation. La gestion
-- de toute la bibliothèque (documents des autres) reste à l'admin et au
-- concepteur : rien ne change pour eux.
-- Dépend de 0002 (compétences), 0008 (sources, bucket), 0017
-- (ai_gen_insert), 0018 (update du bucket).
-- ============================================================

-- ------------------------------------------------------------
-- 1. sources : insertion ouverte au formateur ; modification et
--    suppression de ses propres documents.
-- ------------------------------------------------------------

drop policy if exists sources_insert on public.sources;
create policy sources_insert on public.sources
  for insert with check (
    owner_id = auth.uid()
    and (
      public.is_elite_admin()
      or public.has_org_role(
           organization_id,
           array['admin','designer','trainer']::public.member_role[]
         )
    )
  );

drop policy if exists sources_update on public.sources;
create policy sources_update on public.sources
  for update using (
    public.is_elite_admin()
    or public.has_org_role(organization_id, array['admin','designer']::public.member_role[])
    or owner_id = auth.uid()
  );

drop policy if exists sources_delete on public.sources;
create policy sources_delete on public.sources
  for delete using (
    public.is_elite_admin()
    or public.has_org_role(organization_id, array['admin','designer']::public.member_role[])
    or owner_id = auth.uid()
  );

-- ------------------------------------------------------------
-- 2. Bucket « supports » : le formateur dépose et reprend (TUS) ses
--    fichiers dans son organisation ; il ne supprime que les siens
--    (`owner` / `owner_id` sont posés par Storage à l'envoi).
-- ------------------------------------------------------------

drop policy if exists supports_storage_insert on storage.objects;
create policy supports_storage_insert on storage.objects
  for insert with check (
    bucket_id = 'supports'
    and (
      public.is_elite_admin()
      or public.has_org_role(
           public.storage_org_id(name),
           array['admin','designer','trainer']::public.member_role[]
         )
    )
  );

drop policy if exists supports_storage_update on storage.objects;
create policy supports_storage_update on storage.objects
  for update using (
    bucket_id = 'supports'
    and (
      public.is_elite_admin()
      or public.has_org_role(
           public.storage_org_id(name),
           array['admin','designer','trainer']::public.member_role[]
         )
    )
  )
  with check (
    bucket_id = 'supports'
    and (
      public.is_elite_admin()
      or public.has_org_role(
           public.storage_org_id(name),
           array['admin','designer','trainer']::public.member_role[]
         )
    )
  );

drop policy if exists supports_storage_delete on storage.objects;
create policy supports_storage_delete on storage.objects
  for delete using (
    bucket_id = 'supports'
    and (
      public.is_elite_admin()
      or public.has_org_role(
           public.storage_org_id(name),
           array['admin','designer']::public.member_role[]
         )
      or (
        (owner = auth.uid() or owner_id = auth.uid()::text)
        and public.is_org_member(public.storage_org_id(name))
      )
    )
  );

-- ------------------------------------------------------------
-- 3. Traces de génération IA : le formateur demande un plan de
--    formation (assistant) et une structuration de document (import),
--    comme il crée des formations. Le reste de la politique (0017) est
--    repris tel quel.
-- ------------------------------------------------------------

drop policy if exists ai_gen_insert on public.ai_generations;
create policy ai_gen_insert on public.ai_generations
  for insert with check (
    requested_by = auth.uid()
    and (
      public.is_elite_admin()
      or (
        generation_type in ('course_plan', 'document_structuring')
        and public.has_org_role(organization_id, array['admin','designer','trainer']::public.member_role[])
      )
      or (
        generation_type = 'session_analysis'
        and public.has_org_role(organization_id, array['admin','designer','trainer','manager']::public.member_role[])
      )
      or (
        generation_type in ('tutor_help', 'tutor_exercises')
        and public.is_org_member(organization_id)
      )
    )
  );

-- ------------------------------------------------------------
-- 4. Compétences d'organisation : l'import réutilise celles qui
--    existent et crée les autres. Sans ce droit, les formations
--    importées par un formateur n'auraient aucune compétence rattachée.
--    Modification et suppression du référentiel ne bougent pas.
-- ------------------------------------------------------------

drop policy if exists competencies_insert on public.competencies;
create policy competencies_insert on public.competencies
  for insert with check (
    (organization_id is null and public.is_elite_admin())
    or public.is_elite_admin()
    or public.has_org_role(
         organization_id,
         array['admin','designer','trainer']::public.member_role[]
       )
  );
