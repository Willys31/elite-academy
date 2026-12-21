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
