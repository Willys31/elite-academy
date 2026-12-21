"""
ELITE ACADEMY — Collecteur Google Scholar multi-domaines
Un seul collecteur, configurable par domaine.

Exemples :
    python collecteur_scholar.py --list-domains
    python collecteur_scholar.py --domain entrepreneuriat --test
    python collecteur_scholar.py --domain marketing --num 10 --pages 1
    python collecteur_scholar.py --domain all --num 5 --pages 1

Fournisseur d'extraction : Apify Actor Google Scholar Scraper.
Google Scholar ne fournit pas d'API officielle publique. Ce connecteur tiers
peut évoluer : vérifier la configuration de l'Actor dans Apify si nécessaire.

Les résultats sont des métadonnées brutes à vérifier, pas des connaissances
validées. Aucun PDF n'est téléchargé par ce script.
"""

from __future__ import annotations

import argparse
import csv
import json
import os
import re
import sys
import time
import unicodedata
from datetime import datetime, timezone
from pathlib import Path
from typing import Any
from difflib import SequenceMatcher

import requests

try:
    from dotenv import load_dotenv
    load_dotenv()
except ImportError:
    pass


ROOT = Path(__file__).resolve().parent
DATA_ROOT = ROOT / "data"
ACTOR_ID = "scrape.badger~google-scholar-scraper"
API_URL = f"https://api.apify.com/v2/acts/{ACTOR_ID}/run-sync-get-dataset-items"

# Profils de recherche initiaux. Ils sont modifiables sans toucher au moteur.
# Les requêtes sont volontairement en anglais pour élargir la couverture scientifique.
DOMAIN_PROFILES: dict[str, dict[str, Any]] = {
    "entrepreneuriat": {
        "label": "Entrepreneuriat",
        "queries": [
            '"entrepreneurial opportunity recognition"',
            '"customer discovery" entrepreneurship startup',
            '"business model innovation" entrepreneurship',
            '"effectuation" entrepreneurial decision making',
            '"lean startup" experimentation validated learning',
            '"entrepreneurial finance" startup financial modeling',
            '"small business growth strategy"',
            '"entrepreneurship Africa" innovation',
        ],
    },
    "sante": {
        "label": "Santé",
        "queries": [
            '"public health" health systems',
            '"health promotion" disease prevention',
            '"healthcare management" quality of care',
            '"digital health" implementation',
            '"health policy" health systems strengthening',
        ],
    },
    "marketing": {
        "label": "Marketing",
        "queries": [
            '"digital marketing strategy" research',
            '"consumer behaviour" marketing',
            '"brand management" brand equity',
            '"social media marketing" effectiveness',
            '"customer experience" marketing strategy',
        ],
    },
    "administration_publique": {
        "label": "Administration publique",
        "queries": [
            '"public administration" governance',
            '"public policy" implementation evaluation',
            '"public sector innovation" digital government',
            '"public financial management" accountability',
            '"e-government" public service delivery',
        ],
    },
    "hotellerie": {
        "label": "Hôtellerie",
        "queries": [
            '"hotel management" service quality',
            '"hospitality management" customer experience',
            '"hotel revenue management" pricing',
            '"hotel sustainability" performance',
            '"hospitality workforce" management',
        ],
    },
    "restauration": {
        "label": "Restauration",
        "queries": [
            '"restaurant management" operational performance',
            '"food service management" customer satisfaction',
            '"restaurant marketing" consumer behaviour',
            '"food safety management" restaurants',
            '"restaurant entrepreneurship" business model',
        ],
    },
    "vente": {
        "label": "Vente",
        "queries": [
            '"sales management" sales performance',
            '"consultative selling" customer relationships',
            '"sales strategy" business-to-business',
            '"sales force effectiveness" management',
            '"customer relationship management" sales',
        ],
    },
    "banque": {
        "label": "Banque",
        "queries": [
            '"banking risk management" credit risk',
            '"financial inclusion" digital banking',
            '"bank performance" corporate governance',
            '"banking regulation" financial stability',
            '"mobile banking" adoption emerging markets',
        ],
    },
    "telecommunications": {
        "label": "Télécommunications",
        "queries": [
            '"telecommunications management" strategy',
            '"mobile network" quality of service',
            '"telecommunication regulation" competition',
            '"digital connectivity" emerging economies',
            '"telecom customer churn" service quality',
        ],
    },
    "education": {
        "label": "Éducation",
        "queries": [
            '"educational technology" learning outcomes',
            '"higher education" quality assurance',
            '"instructional design" digital learning',
            '"education policy" implementation',
            '"artificial intelligence in education" systematic review',
        ],
    },
    "luxe": {
        "label": "Luxe",
        "queries": [
            '"luxury brand management" consumer behaviour',
            '"luxury marketing" brand experience',
            '"luxury consumption" emerging markets',
            '"luxury hospitality" customer experience',
            '"digital transformation" luxury brands',
        ],
    },
}

OUTPUT_FIELDS = [
    "domain", "domain_label", "title", "authors", "publication",
    "year", "cited_by", "doi", "link", "snippet", "cluster_id",
    "author_id", "search_query", "source", "collected_at",
    "review_status",
]

def clean(value: Any) -> str:
    if value is None:
        return ""
    if isinstance(value, list):
        return "; ".join(str(v) for v in value if v is not None)
    return re.sub(r"\s+", " ", str(value)).strip()


def title_key(value: str) -> str:
    value = unicodedata.normalize("NFKD", value.casefold())
    value = "".join(c for c in value if not unicodedata.combining(c))
    return re.sub(r"[^a-z0-9]+", "", value)


def output_dir(domain: str) -> Path:
    return DATA_ROOT / "domains" / domain / "scholar"


def load_seen(path: Path) -> set[str]:
    seen: set[str] = set()
    if not path.exists():
        return seen
    with path.open("r", encoding="utf-8") as stream:
        for line in stream:
            try:
                row = json.loads(line)
                cluster = clean(row.get("cluster_id"))
                title = title_key(clean(row.get("title")))
                if cluster:
                    seen.add("id:" + cluster)
                elif title:
                    seen.add("title:" + title)
            except json.JSONDecodeError:
                continue
    return seen


def call_actor(
    token: str,
    query: str,
    year_from: int | None,
    year_to: int | None,
    num: int,
    pages: int,
    language: str,
) -> list[dict[str, Any]]:
    payload: dict[str, Any] = {
        "mode": "Search Papers",
        "q": query,
        "num": num,
        "max_pages": pages,
        "hl": language,
        "as_sdt": "0",
    }
    if year_from is not None:
        payload["as_ylo"] = year_from
    if year_to is not None:
        payload["as_yhi"] = year_to

    response = requests.post(
        API_URL,
        params={"token": token},
        json=payload,
        timeout=(20, 300),
    )
    if response.status_code == 401:
        raise RuntimeError("Jeton Apify invalide ou non autorisé (HTTP 401).")
    if response.status_code == 402:
        raise RuntimeError("Crédit ou paiement Apify requis (HTTP 402).")
    if response.status_code == 429:
        raise RuntimeError("Limite de requêtes atteinte (HTTP 429).")
    response.raise_for_status()

    result = response.json()
    if not isinstance(result, list):
        raise RuntimeError(
            "Format de réponse inattendu. Vérifie l'Actor et son schéma d'entrée "
            f"dans Apify. Réponse : {str(result)[:400]}"
        )
    return [item for item in result if isinstance(item, dict)]



def normalize(raw: dict[str, Any], domain: str, query: str) -> dict[str, Any]:
    profile = DOMAIN_PROFILES[domain]

    # Les informations détaillées sont parfois dans raw_record
    details = raw.get("raw_record", raw)
    if not isinstance(details, dict):
        details = raw

    # Auteurs : récupérer uniquement les noms
    authors_raw = details.get("authors", raw.get("authors", []))
    if isinstance(authors_raw, list):
        authors = [
            clean(a.get("name")) if isinstance(a, dict) else clean(a)
            for a in authors_raw
        ]
        authors = [a for a in authors if a]
    else:
        authors = [clean(authors_raw)] if clean(authors_raw) else []

    # Informations de publication
    publication_info = clean(
        details.get("publication_info")
        or raw.get("publication_info")
        or raw.get("publication")
    )

    # Année
    year_raw = details.get("year") or raw.get("year")
    if not year_raw:
        match = re.search(r"\b(19\d{2}|20\d{2})\b", publication_info)
        year_raw = int(match.group(1)) if match else None

    try:
        year = int(year_raw) if year_raw else None
        if year and not (1800 <= year <= datetime.now(timezone.utc).year + 1):
            year = None
    except (ValueError, TypeError):
        year = None

    # Revue ou support de publication
    publication = clean(
        details.get("publication")
        or raw.get("publication")
    )

    if not publication and publication_info:
        publication = re.sub(
            r",?\s*(19\d{2}|20\d{2})\s*[-–].*$",
            "",
            publication_info
        ).strip(" ,.-")

    # Nombre de citations
    cited_by = (
        details.get("cited_by_count")
        or details.get("cited_by")
        or raw.get("cited_by_count")
        or raw.get("cited_by")
    )

    try:
        cited_by = int(cited_by) if cited_by is not None else None
    except (ValueError, TypeError):
        cited_by = None

    # DOI extrait des liens disponibles
    links = [
        clean(details.get("link")),
        clean(details.get("title_link")),
        clean(raw.get("link")),
    ]

    doi = None
    for url in links:
        match = re.search(
            r"10\.\d{4,9}/[-._;()/:A-Z0-9]+",
            url,
            re.IGNORECASE
        )
        if match:
            doi = match.group(0).rstrip(".,;)")
            break

    return {
        "domain": domain,
        "domain_label": profile["label"],
        "title": clean(details.get("title") or raw.get("title")),
        "authors": authors,
        "publication": publication,
        "year": year,
        "cited_by": cited_by,
        "doi": doi,
        "link": clean(
            details.get("link")
            or details.get("title_link")
            or raw.get("link")
        ),
        "snippet": clean(details.get("snippet") or raw.get("snippet")),
        "cluster_id": clean(
            details.get("inline_links", {}).get("versions", {}).get("cluster_id")
            if isinstance(details.get("inline_links"), dict)
            else details.get("cluster_id") or raw.get("cluster_id")
        ),
        "author_id": clean(raw.get("author_id")),
        "search_query": query,
        "source": "Google Scholar via Apify / ScrapeBadger",
        "collected_at": datetime.now(timezone.utc).isoformat(),
        "review_status": "A_VERIFIER",
        "raw_record": details,
    }



def save_results(domain: str, records: list[dict[str, Any]]) -> tuple[Path, Path]:
    folder = output_dir(domain)
    folder.mkdir(parents=True, exist_ok=True)

    jsonl_path = folder / "publications_brutes.jsonl"
    csv_path = folder / "publications_brutes.csv"

    # Enregistrer les nouvelles publications en JSONL
    if records:
        with jsonl_path.open("a", encoding="utf-8") as stream:
            for record in records:
                stream.write(
                    json.dumps(record, ensure_ascii=False) + "\n"
                )

    # Reconstruire le fichier CSV à partir du JSONL
    rows: list[dict[str, Any]] = []

    if jsonl_path.exists():
        with jsonl_path.open("r", encoding="utf-8") as stream:
            for line in stream:
                try:
                    item = json.loads(line)

                    row = {
                        field: item.get(field, "")
                        for field in OUTPUT_FIELDS
                    }

                    # Convertir la liste des auteurs en texte pour le CSV
                    if isinstance(row.get("authors"), list):
                        row["authors"] = "; ".join(row["authors"])

                    rows.append(row)

                except json.JSONDecodeError:
                    continue

    # Écrire le CSV en UTF-8 avec BOM pour Excel
    with csv_path.open(
        "w",
        encoding="utf-8-sig",
        newline=""
    ) as stream:
        writer = csv.DictWriter(
            stream,
            fieldnames=OUTPUT_FIELDS,
            delimiter=";"
        )
        writer.writeheader()
        writer.writerows(rows)

    return jsonl_path, csv_path



def collect_domain(
    token: str,
    domain: str,
    queries: list[str],
    args: argparse.Namespace,
) -> dict[str, Any]:
    folder = output_dir(domain)
    folder.mkdir(parents=True, exist_ok=True)
    seen = load_seen(folder / "publications_brutes.jsonl")
    new_records: list[dict[str, Any]] = []
    report: dict[str, Any] = {
        "domain": domain,
        "domain_label": DOMAIN_PROFILES[domain]["label"],
        "provider": "Google Scholar via Apify / ScrapeBadger",
        "started_at": datetime.now(timezone.utc).isoformat(),
        "queries": [],
        "new_records": 0,
        "duplicates_skipped": 0,
        "errors": [],
        "notice": (
            "Métadonnées de découverte uniquement. Vérifier les références, "
            "auteurs, citations, DOI, licences et contenus avant intégration."
        ),
    }

    print(f"\n===== {DOMAIN_PROFILES[domain]['label']} =====")
    for index, query in enumerate(queries, start=1):
        print(f"[{index}/{len(queries)}] {query}")
        try:
            raw_items = call_actor(
                token, query, args.year_from, args.year_to,
                args.num, args.pages, args.language,
            )
            added = 0
            for raw in raw_items:
                record = normalize(raw, domain, query)
                if not record["title"]:
                    continue
                cluster = record["cluster_id"]
                key = "id:" + cluster if cluster else "title:" + title_key(record["title"])
                if key in seen:
                    report["duplicates_skipped"] += 1
                    continue
                seen.add(key)
                new_records.append(record)
                added += 1

            report["queries"].append({
                "query": query,
                "records_returned": len(raw_items),
                "new_records": added,
                "status": "OK",
            })
            print(f"    {len(raw_items)} résultat(s), {added} nouveau(x).")
        except Exception as exc:
            report["errors"].append({"query": query, "error": str(exc)})
            print(f"    ERREUR : {exc}")

        if index < len(queries):
            time.sleep(max(0, args.pause))

    jsonl_path, csv_path = save_results(domain, new_records)
    report["new_records"] = len(new_records)
    report["finished_at"] = datetime.now(timezone.utc).isoformat()
    report["files"] = {
        "jsonl": str(jsonl_path),
        "csv": str(csv_path),
        "report": str(folder / "rapport_collecte.json"),
    }
    report_path = folder / "rapport_collecte.json"
    report_path.write_text(
        json.dumps(report, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )
    print(f"Bilan : {len(new_records)} nouveau(x), "
          f"{report['duplicates_skipped']} doublon(s), "
          f"{len(report['errors'])} erreur(s).")
    print(f"Résultats : {folder}")
    return report


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Collecteur Google Scholar multi-domaines pour Elite Academy."
    )
    parser.add_argument("--domain", help="Clé du domaine ou 'all'.")
    parser.add_argument("--query", action="append", help="Requête personnalisée, répétable.")
    parser.add_argument("--list-domains", action="store_true", help="Afficher les domaines.")
    parser.add_argument("--test", action="store_true", help="Une seule requête, 5 résultats.")
    parser.add_argument("--year-from", type=int)
    parser.add_argument("--year-to", type=int)
    parser.add_argument("--num", type=int, default=10)
    parser.add_argument("--pages", type=int, default=1)
    parser.add_argument("--language", default="en")
    parser.add_argument("--pause", type=float, default=2.0)
    args = parser.parse_args()

    if args.list_domains:
        print("\nDomaines configurés :")
        for key, profile in DOMAIN_PROFILES.items():
            print(f"  {key:25} {profile['label']} ({len(profile['queries'])} requêtes)")
        return 0

    if not args.domain:
        parser.error("Indique --domain <nom> ou --domain all.")

    if not 1 <= args.num <= 20:
        parser.error("--num doit être compris entre 1 et 20.")
    if not 1 <= args.pages <= 20:
        parser.error("--pages doit être compris entre 1 et 20.")
    if args.year_from and args.year_to and args.year_from > args.year_to:
        parser.error("--year-from ne peut pas dépasser --year-to.")

    token = os.getenv("APIFY_TOKEN", "").strip()
    if not token:
        print(
            "ERREUR : APIFY_TOKEN absent. Ajoute APIFY_TOKEN=... dans "
            "C:\\elite_ia\\.env. Ne partage pas ce jeton."
        )
        return 2

    if args.domain == "all":
        domains = list(DOMAIN_PROFILES)
    elif args.domain in DOMAIN_PROFILES:
        domains = [args.domain]
    else:
        parser.error(
            f"Domaine inconnu : {args.domain}. Utilise --list-domains."
        )

    if args.test and len(domains) != 1:
        parser.error("--test s'utilise avec un seul domaine.")

    reports = []
    for domain in domains:
        queries = args.query or DOMAIN_PROFILES[domain]["queries"]
        if args.test:
            queries = queries[:1]
            args.num = min(args.num, 5)
            args.pages = 1
        reports.append(collect_domain(token, domain, queries, args))

    total_new = sum(report["new_records"] for report in reports)
    total_errors = sum(len(report["errors"]) for report in reports)
    print("\n========== BILAN GLOBAL ==========")
    print(f"Domaines traités : {len(reports)}")
    print(f"Nouvelles publications : {total_new}")
    print(f"Erreurs : {total_errors}")
    return 0 if total_errors == 0 else 1


if __name__ == "__main__":
    raise SystemExit(main())
