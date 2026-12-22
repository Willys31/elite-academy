# Elite AI — moteur de génération pédagogique

Moteur Python qui génère des formations professionnelles complètes (cours denses, exercices
corrigés, QCM, études de cas) pour la plateforme **Elite Academy**. Développé par Yakin (Le Lab).

> ⚠️ Le contenu généré est marqué « à relire et valider par un spécialiste avant publication ».
> L'apprenant ne voit jamais les corrigés : chaque formation sort en deux versions
> (`formation_complete.md` pour le formateur/admin, `formation_apprenant.md` sans corrigés).

## Les deux modes

**Mode A — Formulaire professeur → formation complète** (`formation.py`)
Le professeur décrit son besoin (domaine, public, secteur, durée, notions obligatoires…).
Le moteur conçoit le plan (modules → leçons), puis génère pour chaque leçon un cours dense
et ses travaux (2 exercices corrigés, QCM 6 questions, étude de cas corrigée), avec
vérifications automatiques et régénération des parties incomplètes. Reprise sur panne :
relancer la même commande reprend où ça s'est arrêté.

```
python formation.py "Accueillir et conseiller les clients" --domaine banque --secteur bancaire
```

**Mode B — Import PDF → formation complète** (`formation_pdf.py`)
Le formateur importe un PDF (le sien, ou un PDF exporté du Mode A). Le moteur extrait le texte
page par page, conçoit un plan fidèle au document (chaque leçon reliée à ses pages), puis rédige
les leçons avec citations [PAGE n] vérifiées — toute citation vers une page inexistante fait
régénérer la leçon. Tout apport hors document est marqué « Complément du modèle (à vérifier) ».

```
python formation_pdf.py chemin/document.pdf --domaine banque
```

**Export PDF** (`exporter_pdf.py`) : toute formation sort en PDF (version formateur ou
apprenant). Le texte reste extractible → un export du Mode A peut être réimporté par le Mode B :
le contenu généré est réutilisable en boucle.

```
python exporter_pdf.py data/banque/formations/<id>/formation_apprenant.md
```

## API HTTP (`api.py`)

```
python -m uvicorn api:app --host 127.0.0.1 --port 8000   # doc interactive : /docs
```

| Endpoint | Rôle |
|---|---|
| `POST /generate-formation` | Mode A (tâche de fond, suivi ci-dessous) |
| `POST /import-pdf` | Mode B : upload PDF + domaine (tâche de fond) |
| `GET /formation/{domaine}/{id}` | Suivi/statut ; `?contenu=true&version=formateur\|apprenant` |
| `GET /formation/{domaine}/{id}/pdf` | Export PDF ; `?version=formateur\|apprenant` |
| `POST /formation/{domaine}/{id}/reprendre` | Relance une génération interrompue là où elle s'était arrêtée |
| `GET /formation/{domaine}/{id}/export` | Formation terminée, découpée par leçon (énoncés séparés des corrigés) pour Elite Academy |
| `POST /ask`, `POST /generate` | Question/cours unitaires (RAG si corpus, sinon modèle seul averti) |
| `GET /domains`, `GET /health` | Domaines couverts, état |

## Architecture

```
formulaire ──► Mode A (formation.py) ─┐
                                      ├─► data/<domaine>/formations/<id>/
PDF ─────────► Mode B (formation_pdf.py)   ├ plan.json, statut.json, formation.json
                                           ├ lecons/*_cours.md, *_travaux.md, *_qcm.json
                                           ├ formation_complete.md   (formateur : corrigés)
                                           └ formation_apprenant.md  (sans corrigés)
                        │
                        ├─► exporter_pdf.py ─► PDF (réimportable par le Mode B)
                        └─► importer_supabase.py ─► Elite Academy (Supabase)
```

- **Génération** : Gemini (`google-genai`), consignes strictes + vérifications (QCM JSON valide,
  corrigés séparables, citations contrôlées) et régénération jusqu'à 3 essais.
- **Corpus RAG** (`corpus.py`, `ingestion_elite_ai_v2.py`, collecteurs) : sources sous licence
  ouverte uniquement (CC BY / CC BY-SA / domaine public — voir `sources_autorisees.csv`) ;
  citations [S#] avec attributions. Sans source vérifiée pour un domaine : mode `--modele-seul`,
  contenu explicitement marqué à vérifier.
- **Import plateforme** (`importer_supabase.py`) : insère formations/modules/leçons/QCM dans la
  base Supabase d'Elite Academy via l'API PostgREST (nécessite les variables SUPABASE_*).

## Installation

```
python -m venv venv && venv\Scripts\activate      # Windows
pip install -r requirements.txt
copy .env.example .env                            # puis remplir .env avec ses propres clés
```

`.env` n'est jamais versionné (voir `.gitignore`). Python ≥ 3.10.

## Branchement sur Elite Academy

Le site (Next.js, Vercel) ne peut pas faire tourner ce moteur : une génération dure 10 à
40 minutes. Le moteur est donc hébergé à part et le site l'appelle **côté serveur uniquement**.

```
Catalogue ► « Elite AI »
  ├ Générer depuis un besoin ─► POST /generate-formation ┐
  └ Importer un PDF ──────────► POST /import-pdf         ├─► tâche de fond sur le moteur
                                                         ┘
  Page de suivi ──────────────► GET  /formation/{domaine}/{id}        (avancement, toutes les 15 s)
     « Reprendre » ───────────► POST /formation/{domaine}/{id}/reprendre
     « Enregistrer » ─────────► GET  /formation/{domaine}/{id}/export
                                 puis écriture Supabase en BROUILLON, avec la session de l'utilisateur
```

Côté site : `src/lib/elite-ai/` (appels et conversion), `src/app/(app)/catalogue/elite-ai/` (écrans
et actions serveur), `tests/elite-ai.test.ts`. Chaque demande est tracée dans `ai_generations`.
Les énoncés vont dans la consigne des activités ; les corrigés vont dans
`questions.expected_answer`, que l'apprenant ne peut pas lire.

Deux variables relient les deux côtés :

| Variable | Côté moteur (`.env`) | Côté site (Vercel, `.env.local`) |
|---|---|---|
| `ELITE_AI_API_TOKEN` | jeton exigé sur toutes les routes sauf `/health` | la **même** valeur |
| `ELITE_AI_URL` | — | adresse publique du moteur, ex. `https://elite-ai.exemple.com` |

Sans `ELITE_AI_URL`, les écrans « Elite AI » s'affichent mais indiquent que le moteur n'est pas
branché. Sans `ELITE_AI_API_TOKEN` côté moteur, l'API est ouverte : à réserver au poste local.

## Hébergement (Docker)

```
cp .env.example .env          # remplir GEMINI_API_KEY et ELITE_AI_API_TOKEN
# adapter docker-compose.yml : nom de domaine, réseau et certresolver de votre Traefik
docker compose up -d --build
curl https://<votre-domaine>/health        # {"status":"ok"}
```

- **Un seul processus** (`--workers 1`) : le suivi des générations en cours est en mémoire.
- **`./data` est un volume** : formations générées et corpus y vivent. Pour garder les sources
  vérifiées de l'entrepreneuriat, copier sur le serveur `data/processed/` et
  `data/entrepreneuriat/` ; sans elles, tous les domaines sont rédigés en « modèle seul »
  (contenu marqué à vérifier).
- **Redémarrage** : une génération en cours est interrompue, pas perdue. Sur la page de suivi du
  site, « Reprendre » la relance où elle s'était arrêtée.
- **Clé Gemini gratuite** : une génération à la fois est raisonnable ; au-delà, les quotas par
  minute ralentissent tout. Prévoir une clé payante avant d'ouvrir à plusieurs formateurs.
- Vérifier le branchement depuis le dépôt du site, une fois les deux variables connues :
  `npx vite-node -c vitest.config.ts tools/elite-ai-essai.ts` (moteur joignable, jeton accepté) ;
  ajouter `-- <domaine> <formation_id>` pour contrôler une formation terminée.

L'image Docker n'a pas été construite sur le poste de développement (pas de Docker) : le premier
`docker compose up --build` sur le serveur fait office d'essai.
