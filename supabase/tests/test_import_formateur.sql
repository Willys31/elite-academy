\pset tuples_only on
\pset border 0

-- Migration 0024 : import de documents par le formateur.
-- Pré-requis : shim_local.sql, migrations 0001 → 0024, jeu_essai.sql,
-- fonctions_essai_generique.sql.
--
-- Avant la migration, les sondes 1, 7, 12 et 14 répondaient « refusé » :
-- c'est ce qui renvoyait le formateur vers « sans accès » à l'import, et
-- ce qui aurait fait échouer la trace IA de l'assistant. Les sondes
-- « refusé » vérifient que l'ouverture n'a pas débordé : ni l'apprenant,
-- ni un formateur étranger à l'organisation, ni les documents des autres.

-- L'organisation du jeu d'essai est lue hors RLS : un étranger ne la
-- voit pas dans organization_members, la sonde 3 doit donc la recevoir
-- toute faite.
reset role;
select organization_id as org_essai from public.organization_members
 where user_id = '22222222-2222-2222-2222-222222222222' limit 1 \gset

set role authenticated;

-- ---------------------------------------------------------------- sources

-- 1. Le formateur dépose un document dans son organisation : autorisé.
select public.essai(
  '33333333-3333-3333-3333-333333333333',
  $$insert into public.sources (organization_id, owner_id, title, file_path, mime_type, size_bytes, upload_status)
    select organization_id, '33333333-3333-3333-3333-333333333333', 'cours-formateur.pdf',
           'org/' || organization_id || '/imports/uuid-f1-cours.pdf', 'application/pdf', 1024, 'pending'
      from public.organization_members where user_id = '33333333-3333-3333-3333-333333333333' limit 1$$,
  'formateur dépose un document dans son organisation'
);

-- 2. L'apprenant dépose un document : refusé (42501).
select public.essai(
  '55555555-5555-5555-5555-555555555555',
  $$insert into public.sources (organization_id, owner_id, title, file_path, mime_type, size_bytes, upload_status)
    select organization_id, '55555555-5555-5555-5555-555555555555', 'cours-apprenant.pdf',
           'org/' || organization_id || '/imports/uuid-a1-cours.pdf', 'application/pdf', 1024, 'pending'
      from public.organization_members where user_id = '55555555-5555-5555-5555-555555555555' limit 1$$,
  'apprenant dépose un document (attendu : refusé 42501)'
);

-- 3. Le formateur d'une autre organisation dépose chez le concepteur : refusé (42501).
select public.essai(
  '66666666-6666-6666-6666-666666666666',
  $$insert into public.sources (organization_id, owner_id, title, file_path, mime_type, size_bytes, upload_status)
    values ('$$ || :'org_essai' || $$', '66666666-6666-6666-6666-666666666666', 'cours-etranger.pdf',
            'org/$$ || :'org_essai' || $$/imports/uuid-e1-cours.pdf', 'application/pdf', 1024, 'pending')$$,
  'formateur étranger dépose dans une autre organisation (attendu : refusé 42501)'
);

-- 4. Le formateur marque SON document comme prêt : autorisé (1 ligne).
select public.essai(
  '33333333-3333-3333-3333-333333333333',
  $$update public.sources set upload_status = 'ready'
     where owner_id = '33333333-3333-3333-3333-333333333333' and title = 'cours-formateur.pdf'$$,
  'formateur marque son document comme prêt'
);

-- Jeu : un document du concepteur, posé hors RLS.
reset role;
insert into public.sources (organization_id, owner_id, title, file_path, mime_type, size_bytes, upload_status)
select organization_id, '22222222-2222-2222-2222-222222222222', 'cours-concepteur.pdf',
       'org/' || organization_id || '/imports/uuid-c1-cours.pdf', 'application/pdf', 1024, 'ready'
  from public.organization_members where user_id = '22222222-2222-2222-2222-222222222222' limit 1;
set role authenticated;

-- 5. Le formateur supprime le document du concepteur : refusé (0 ligne).
select public.essai(
  '33333333-3333-3333-3333-333333333333',
  $$delete from public.sources where title = 'cours-concepteur.pdf'$$,
  'formateur supprime le document du concepteur (attendu : refusé 0 ligne)'
);

-- 6. Le formateur supprime SON document : autorisé (1 ligne).
select public.essai(
  '33333333-3333-3333-3333-333333333333',
  $$delete from public.sources where title = 'cours-formateur.pdf'$$,
  'formateur supprime son propre document'
);

-- ---------------------------------------------------------------- bucket « supports »

-- 7. Le formateur dépose un fichier dans son organisation : autorisé.
select public.essai(
  '33333333-3333-3333-3333-333333333333',
  $$insert into storage.objects (bucket_id, name, owner, owner_id, metadata)
    select 'supports', 'org/' || organization_id || '/imports/uuid-f2-cours.pdf',
           '33333333-3333-3333-3333-333333333333', '33333333-3333-3333-3333-333333333333', '{}'::jsonb
      from public.organization_members where user_id = '33333333-3333-3333-3333-333333333333' limit 1$$,
  'formateur dépose un fichier dans le bucket de son organisation'
);

-- 8. L'apprenant dépose un fichier : refusé (42501).
select public.essai(
  '55555555-5555-5555-5555-555555555555',
  $$insert into storage.objects (bucket_id, name, owner, owner_id, metadata)
    select 'supports', 'org/' || organization_id || '/imports/uuid-a2-cours.pdf',
           '55555555-5555-5555-5555-555555555555', '55555555-5555-5555-5555-555555555555', '{}'::jsonb
      from public.organization_members where user_id = '55555555-5555-5555-5555-555555555555' limit 1$$,
  'apprenant dépose un fichier (attendu : refusé 42501)'
);

-- 9. Le formateur reprend (TUS) son envoi : autorisé (1 ligne).
select public.essai(
  '33333333-3333-3333-3333-333333333333',
  $$update storage.objects set metadata = '{"reprise":1}'::jsonb where name like 'org/%/imports/uuid-f2-cours.pdf'$$,
  'formateur reprend le téléversement de son fichier'
);

-- Jeu : un fichier du concepteur, posé hors RLS.
reset role;
insert into storage.objects (bucket_id, name, owner, owner_id, metadata)
select 'supports', 'org/' || organization_id || '/imports/uuid-c2-cours.pdf',
       '22222222-2222-2222-2222-222222222222', '22222222-2222-2222-2222-222222222222', '{}'::jsonb
  from public.organization_members where user_id = '22222222-2222-2222-2222-222222222222' limit 1;
set role authenticated;

-- 10. Le formateur supprime le fichier du concepteur : refusé (0 ligne).
select public.essai(
  '33333333-3333-3333-3333-333333333333',
  $$delete from storage.objects where name like 'org/%/imports/uuid-c2-cours.pdf'$$,
  'formateur supprime le fichier du concepteur (attendu : refusé 0 ligne)'
);

-- 11. Le formateur supprime SON fichier : autorisé (1 ligne).
select public.essai(
  '33333333-3333-3333-3333-333333333333',
  $$delete from storage.objects where name like 'org/%/imports/uuid-f2-cours.pdf'$$,
  'formateur supprime son propre fichier'
);

-- ---------------------------------------------------------------- traces IA

-- 12. Le formateur demande la structuration d'un document : autorisé.
select public.essai(
  '33333333-3333-3333-3333-333333333333',
  $$insert into public.ai_generations (organization_id, requested_by, generation_type, prompt_version, model_name)
    select organization_id, '33333333-3333-3333-3333-333333333333', 'document_structuring', 'essai', 'essai'
      from public.organization_members where user_id = '33333333-3333-3333-3333-333333333333' limit 1$$,
  'formateur demande la structuration d''un document'
);

-- 13. L'apprenant demande un plan de formation : refusé (42501).
select public.essai(
  '55555555-5555-5555-5555-555555555555',
  $$insert into public.ai_generations (organization_id, requested_by, generation_type, prompt_version, model_name)
    select organization_id, '55555555-5555-5555-5555-555555555555', 'course_plan', 'essai', 'essai'
      from public.organization_members where user_id = '55555555-5555-5555-5555-555555555555' limit 1$$,
  'apprenant demande un plan de formation (attendu : refusé 42501)'
);

-- ---------------------------------------------------------------- compétences

-- 14. Le formateur crée une compétence dans son organisation : autorisé.
select public.essai(
  '33333333-3333-3333-3333-333333333333',
  $$insert into public.competencies (organization_id, name, domain)
    select organization_id, 'Compétence importée (essai)', 'essai'
      from public.organization_members where user_id = '33333333-3333-3333-3333-333333333333' limit 1$$,
  'formateur crée une compétence dans son organisation'
);

-- 15. Le formateur crée une compétence globale : refusé (42501).
select public.essai(
  '33333333-3333-3333-3333-333333333333',
  $$insert into public.competencies (organization_id, name, domain) values (null, 'Globale (essai)', 'essai')$$,
  'formateur crée une compétence globale (attendu : refusé 42501)'
);

-- 16. L'apprenant crée une compétence : refusé (42501).
select public.essai(
  '55555555-5555-5555-5555-555555555555',
  $$insert into public.competencies (organization_id, name, domain)
    select organization_id, 'Compétence apprenant (essai)', 'essai'
      from public.organization_members where user_id = '55555555-5555-5555-5555-555555555555' limit 1$$,
  'apprenant crée une compétence (attendu : refusé 42501)'
);

reset role;
