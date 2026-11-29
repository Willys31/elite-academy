# Elite Academy

Plateforme éducative intelligente multi-domaines d'Elite Experience.
Conçue pour créer, diffuser, personnaliser, réviser, pratiquer, évaluer et
certifier des formations professionnelles en ligne, en présentiel ou en hybride.

## Stack technique

- **Next.js 15** (App Router) + **React 19** + **TypeScript**
- **Tailwind CSS 4** (interface responsive ordinateur / tablette / téléphone)
- **Supabase** : PostgreSQL, Auth, Row Level Security (Storage, Realtime et
  recherche documentaire arriveront dans les lots suivants)
- **Vitest** pour les tests unitaires

## Démarrage

### 1. Prérequis

- Node.js 20 ou plus récent
- Un projet Supabase (gratuit) : <https://supabase.com>

### 2. Configuration

```bash
npm install
cp .env.example .env.local
```

Renseigner dans `.env.local` :

- `NEXT_PUBLIC_SUPABASE_URL` : URL du projet (Supabase → Settings → API)
- `NEXT_PUBLIC_SUPABASE_ANON_KEY` : clé publique `anon`
- `SUPABASE_SERVICE_ROLE_KEY` : clé `service_role` (serveur uniquement,
  ne jamais l'exposer ni la committer)

### 3. Base de données

Dans l'éditeur SQL de Supabase, exécuter dans l'ordre :

1. `supabase/migrations/0001_socle_identite_organisations.sql`
2. `supabase/migrations/0002_competences_formations.sql`
3. `supabase/migrations/0003_correctif_rls_creation_formation.sql`
4. `supabase/migrations/0004_generation_ia.sql`
5. `supabase/migrations/0005_parcours_apprenant.sql`
6. `supabase/migrations/0006_sessions_presentielles.sql`
7. `supabase/migrations/0007_certificats.sql`
8. `supabase/migrations/0008_supports_import.sql`
9. `supabase/migrations/0009_suppressions.sql`
10. `supabase/migrations/0010_affectation_formateurs.sql`
11. `supabase/migrations/0011_cycle_statuts_en_base.sql`
12. `supabase/migrations/0012_socle_notifications_visibilite.sql`
13. `supabase/migrations/0013_gamification.sql`
14. `supabase/migrations/0014_entraide.sql`
15. `supabase/migrations/0015_situations_travail.sql`
16. `supabase/migrations/0016_sessions_hybrides.sql`
17. `supabase/migrations/0017_tutorat_ia.sql`
18. `supabase/migrations/0018_stockage_gros_fichiers.sql` — puis, dans
    le Dashboard Supabase, Project Settings → Storage → **Global file
    size limit : 5 GB** (plan Pro requis pour dépasser 50 Mo). Le lot 21
    (import PowerPoint, extraits par leçon) n'ajoute aucune migration.
19. `supabase/migrations/0019_verrouillage_preuves.sql` — **à appliquer
    sans attendre** : corrigés des QCM, tentatives, maîtrise et complétion
    d'inscription ne sont plus accessibles en écriture ou en lecture à
    l'apprenant par appel direct à l'API (lot 22).
20. `supabase/migrations/0020_types_de_questions.sql` — vrai/faux,
    réponse courte et question ouverte corrigée par un formateur (statut
    de tentative `pending_review`, lot 23). Sans elle, une copie
    comportant une question ouverte ne peut pas être enregistrée.
21. `supabase/migrations/0021_activites_redigees.sql` — activités
    rédigées (exercice, étude de cas, simulation) et correction
    automatique des réponses (lots 26 et 27).
22. `supabase/migrations/0022_explication_passage.sql` — « Expliquer ce
    passage » : explication d'un mot de la leçon par le tuteur IA (lot 28).
23. `supabase/migrations/0023_visio_google_meet.sql` — visio Google Meet
    et mode hybride des sessions (lot 19 ; numérotée 0018 à l'origine,
    renumérotée à l'intégration). Facultatif : renseigner les trois
    variables `GOOGLE_MEET_*` de `.env.example` pour que la plateforme
    crée les salles et reprenne la présence à distance.
24. `supabase/migrations/0024_import_formateur.sql` — le formateur
    téléverse et importe ses documents de cours (politiques `sources`,
    bucket `supports`, traces IA, compétences identifiées à l'import).
25. `supabase/migrations/0025_corrige_hors_de_portee.sql` — le corrigé des
    exercices, études de cas et simulations (résultat attendu, critères)
    quitte `activities.content` pour `questions.expected_answer`, illisible
    par l'apprenant ; il ne lui est montré qu'après la correction.
26. Créer votre compte via l'écran d'inscription de l'application
27. `supabase/seed/bootstrap_admin.sql` (après avoir remplacé l'e-mail)
    pour devenir administrateur Elite Experience

### 4. Lancer

```bash
npm run dev      # développement (http://localhost:3000)
npm run build    # compilation de production
npm run test     # tests unitaires
```

## Structure du projet

```
src/
  app/
    (auth)/         Écrans publics : connexion, inscription,
                    mot de passe oublié, réinitialisation
    (app)/          Écrans protégés : accueil, organisations…
    auth/callback/  Échange du code de confirmation / réinitialisation
  components/
    ui/             Composants d'interface réutilisables
    layout/         Shell applicatif responsive (navigation par rôle)
  lib/
    auth/           Rôles, permissions (logique pure testée), profil courant
    supabase/       Clients navigateur / serveur / admin / middleware
supabase/
  migrations/       Migrations SQL versionnées (RLS incluse)
  seed/             Script d'amorçage du premier administrateur
tests/              Tests unitaires Vitest
docs/               Documentation des lots livrés
```

## Règles de sécurité appliquées

- Toutes les tables sont protégées par **Row Level Security** ;
  l'interface n'est qu'une première barrière de confort.
- La clé `service_role` n'est utilisée que dans `src/lib/supabase/admin.ts`,
  protégé par `server-only` (la compilation échoue s'il est importé côté client).
- Les actions serveur vérifient identité, rôle et organisation **avant**
  toute lecture ou écriture privilégiée.
- Aucun secret dans le frontend, les logs ou le dépôt.

## Documentation des lots

- [Lot 1 – Socle : authentification, rôles, organisations](docs/lot-01-socle.md)
- [Lot 2 – Compétences, formations et catalogue](docs/lot-02-formations.md)
- [Lot 3 – Génération IA : assistant de création et validation](docs/lot-03-generation-ia.md)
- [Lot 4 – Parcours apprenant : inscription, lecteur, QCM, progression](docs/lot-04-parcours-apprenant.md)
- [Lot 5 – Sessions présentielles et temps réel](docs/lot-05-sessions.md)
- [Lot 6 – Certificats vérifiables](docs/lot-06-certificats.md)
- [Lot 7 – Page d'accueil publique et système visuel](docs/lot-07-accueil-design.md)
- [Lot 8 – Supports de cours et import automatique de documents](docs/lot-08-import-supports.md)
- [Lot 9 – Import structuré par IA et fournisseurs IA gratuits](docs/lot-09-import-ia.md)
- [Lot 10 – Responsivité et confort tactile](docs/lot-10-responsivite.md)
- [Lot 11 – Suppression d'éléments](docs/lot-11-suppressions.md)
- [Lot 12 – Désinscription d'un apprenant](docs/lot-12-desinscription.md)
- [Lot 13 – Socle : niveaux de partage et notifications](docs/lot-13-socle-notifications.md)
- [Lot 14 – Gamification](docs/lot-14-gamification.md)
- [Lot 15 – Entraide & communauté](docs/lot-15-entraide.md)
- [Lot 16 – Situations de travail](docs/lot-16-situations-travail.md)
- [Lot 17 – Sessions hybrides et tl;dv](docs/lot-17-sessions-hybrides.md)
- [Lot 18 – Tutorat IA adaptatif](docs/lot-18-tutorat-ia.md)
- [Lot 19 – Visio Google Meet et mode hybride](docs/lot-19-visio-google-meet.md)
- [Lot 20 – Stockage de gros fichiers (jusqu'à 5 Go)](docs/lot-20-stockage-gros-fichiers.md)
- [Lot 21 – Import PowerPoint, extraits par leçon et retouche du découpage](docs/lot-21-import-powerpoint-extraits.md)
- [Lot 22 – Audit contre le dossier fonctionnel : failles, bugs, test de positionnement](docs/lot-22-audit-dossier-fonctionnel.md)
- [Lot 23 – Types de questions : vrai/faux, réponse courte, question ouverte corrigée par un formateur](docs/lot-23-types-de-questions.md)
- [Lot 24 – DeepSeek et tout fournisseur compatible OpenAI derrière l'IA](docs/lot-24-ia-deepseek-compatible-openai.md)
- [Lot 25 – DeepSeek, moteur IA : modèles V4, un modèle par tâche, prompt v2, contrôles pédagogiques, banc d'essai](docs/lot-25-moteur-ia-deepseek.md)
- [Lot 26 – Activités rédigées : exercices, études de cas, simulations, pré-correction IA validée par le formateur](docs/lot-26-activites-redigees.md)
- [Lot 27 – Correction automatique des réponses rédigées, relecture et révision par le formateur](docs/lot-27-correction-automatique.md)
- [Lot 27 bis – Correction entièrement automatique, sans formateur : plus de seuil, relance d'elle-même](docs/lot-27bis-correction-sans-formateur.md)
- [Lot 28 – « Expliquer ce passage » : le tuteur IA explique un mot ou une expression de la leçon](docs/lot-28-expliquer-passage.md)
- [Lot 29 – Cours et entraînement générés depuis un document : QCM, exercices d'application et cas pratiques proposés par l'IA](docs/lot-29-entrainement-depuis-document.md)
