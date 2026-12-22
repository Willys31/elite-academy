# -*- coding: utf-8 -*-
"""
ELITE AI - Ingestion documentaire V2

Lit les PDF, DOCX, PPTX et TXT de data/sources et des dossiers documents/livres
par domaine, extrait le texte, conserve les métadonnées disponibles, découpe
le texte en chunks et écrit :
  data/processed/chunks.jsonl
  data/processed/rapport_ingestion.txt

Les ressources sans licence confirmée restent « to_verify » et ne sont pas
utilisées par la recherche par défaut. Ce script ne fait pas d'OCR ni d'envoi
vers Supabase.
"""

import hashlib
import csv
import json
import os
import re
from datetime import datetime
from pathlib import Path
import ftfy

BASE_DIR = Path(__file__).resolve().parent
SOURCES_DIR = BASE_DIR / "data" / "sources"
OUTPUT_DIR = BASE_DIR / "data" / "processed"
CHUNKS_FILE = OUTPUT_DIR / "chunks.jsonl"
REPORT_FILE = OUTPUT_DIR / "rapport_ingestion.txt"

EXTENSIONS = {".pdf", ".docx", ".pptx", ".txt"}
CHUNK_SIZE = 1200
CHUNK_OVERLAP = 180
DOMAIN_NAMES = {
    "administration_publique", "banque", "education", "entrepreneuriat",
    "hotellerie", "luxe", "marketing", "restauration", "sante",
    "telecommunications", "vente",
}

# Ces fichiers restent dans data/sources, mais ne sont pas inclus dans le corpus pilote.
EXCLUDED_FILES = {
    "Cours-Etude-de-Marche.pdf",
    "Developing a staged competency based approach to enterprise creation.pdf",
    "StagesOfEnterpriseCreation.pdf",
}

# Classement initial à confirmer. Les licences restent toutes à vérifier.
DOC_INFO = {
    "52d4ac3b1dea576cf3.pdf": ("entrepreneuriat_general", "Antigua-et-Barbuda", "manuel_pedagogique", "en"),
    "66a6115c2ff3c84e68b7.pdf": ("entrepreneuriat_general", "non_déterminé", "outil_pedagogique", "en"),
    "CommentEtudierCeCours_InitiationEntrepreneuriat.pdf": ("pedagogie_entrepreneuriale", "France", "cours", "fr"),
    "Corrigetype de l_1.pdf": ("entrepreneuriat_general", "non_déterminé", "corrige_examen", "fr"),
    "Cours entrepreneuriat.pdf": ("entrepreneuriat_general", "Algérie", "cours_universitaire", "fr"),
    "enterprise-and-entrpreneurship-education-2018.pdf": ("pedagogie_entrepreneuriale", "Royaume-Uni", "guide_enseignement", "en"),
    "f5e93806-en.pdf": ("entrepreneuriat_social", "République tchèque", "rapport", "en"),
    "ICEIRD-2017-Paper-Developing a Staged Competency Based Approach to Enterprise Creation - CAMERA READY.pdf": ("pedagogie_entrepreneuriale", "Royaume-Uni", "article_scientifique", "en"),
    "NEUR.pdf": ("entrepreneuriat_general", "non_déterminé", "cahier_exercices_business_plan", "fr"),
}

def fix_mojibake(text):
    if not text:
        return text
    return ftfy.fix_text(text)

def clean(text):
    text = fix_mojibake(text or "")
    text = text.replace("\x00", " ").replace("\r\n", "\n").replace("\r", "\n")
    text = re.sub(r"[ \t]+", " ", text)
    text = re.sub(r"\n[ \t]+", "\n", text)
    text = re.sub(r"\n{3,}", "\n\n", text)
    return text.strip()

def hash_text(text):
    return hashlib.sha256(text.encode("utf-8")).hexdigest()

def hash_file(path):
    digest = hashlib.sha256()
    with path.open("rb") as f:
        for block in iter(lambda: f.read(1024 * 1024), b""):
            digest.update(block)
    return digest.hexdigest()

def split_text(text):
    text = clean(text)
    chunks, start = [], 0
    while start < len(text):
        end = min(start + CHUNK_SIZE, len(text))
        if end < len(text):
            floor = start + int(CHUNK_SIZE * 0.65)
            positions = [
                text.rfind("\n\n", floor, end),
                text.rfind(". ", floor, end),
                text.rfind("? ", floor, end),
                text.rfind("! ", floor, end),
                text.rfind("; ", floor, end),
            ]
            boundary = max(positions)
            if boundary > start:
                end = boundary + 1
        part = text[start:end].strip()
        if part:
            chunks.append(part)
        if end >= len(text):
            break
        start = max(start + 1, end - CHUNK_OVERLAP)
    return chunks

def extract_pdf(path):
    from pypdf import PdfReader
    reader = PdfReader(str(path))
    result = []
    for number, page in enumerate(reader.pages, 1):
        try:
            value = clean(page.extract_text() or "")
        except Exception as exc:
            print(f"    Avertissement page {number}: {exc}")
            value = ""
        if value:
            result.append({"text": value, "location_type": "page", "location_number": number})
    return result

def extract_docx(path):
    from docx import Document
    doc = Document(str(path))
    parts = [clean(p.text) for p in doc.paragraphs if clean(p.text)]
    for table in doc.tables:
        for row in table.rows:
            cells = [clean(c.text) for c in row.cells if clean(c.text)]
            if cells:
                parts.append(" | ".join(cells))
    text = "\n".join(parts)
    return [{"text": text, "location_type": "document", "location_number": 1}] if text else []

def extract_pptx(path):
    from pptx import Presentation
    prs = Presentation(str(path))
    result = []
    for number, slide in enumerate(prs.slides, 1):
        parts = []
        for shape in slide.shapes:
            if getattr(shape, "has_text_frame", False) and clean(shape.text):
                parts.append(clean(shape.text))
            if getattr(shape, "has_table", False):
                for row in shape.table.rows:
                    cells = [clean(c.text) for c in row.cells if clean(c.text)]
                    if cells:
                        parts.append(" | ".join(cells))
        text = "\n".join(parts).strip()
        if text:
            result.append({"text": text, "location_type": "slide", "location_number": number})
    return result

def extract_txt(path):
    text = None
    for encoding in ("utf-8", "utf-8-sig", "cp1252", "latin-1"):
        try:
            text = path.read_text(encoding=encoding)
            break
        except UnicodeDecodeError:
            pass
    text = clean(text or "")
    return [{"text": text, "location_type": "document", "location_number": 1}] if text else []

def extract_file(path):
    ext = path.suffix.lower()
    if ext == ".pdf":
        return extract_pdf(path)
    if ext == ".docx":
        return extract_docx(path)
    if ext == ".pptx":
        return extract_pptx(path)
    if ext == ".txt":
        return extract_txt(path)
    raise ValueError(f"Format non pris en charge : {ext}")

def domain_for_path(path=None, filename=""):
    """Déduit le domaine du chemin ; un fichier sans classement reste non classé."""
    parts = [part.lower() for part in Path(path).parts] if path else []
    for marker in ("domains", "data"):
        if marker in parts:
            index = parts.index(marker)
            if index + 1 < len(parts) and parts[index + 1] in DOMAIN_NAMES:
                return parts[index + 1]
    return "entrepreneuriat" if filename in DOC_INFO else "non_classe"


def load_document_metadata():
    records = {}
    data_dir = BASE_DIR / "data"
    for domain in DOMAIN_NAMES:
        metadata_dir = data_dir / domain / "metadata"
        csv_file = metadata_dir / "documents.csv"
        if not csv_file.exists():
            continue
        with csv_file.open(encoding="utf-8-sig", newline="") as stream:
            for record in csv.DictReader(stream):
                local_path = record.get("file") or record.get("local_path") or ""
                if not local_path.strip():
                    continue
                key = (domain, Path(local_path.replace("\\", "/")).name.casefold())
                records.setdefault(key, []).append(record)
    return {
        key: values[0]
        for key, values in records.items()
        if len({(value.get("url"), value.get("license")) for value in values}) == 1
    }


def metadata_for(filename, source_path=None, domain=None, source_record=None):
    category, country, doc_type, language = DOC_INFO.get(
        filename,
        ("a_classifier", "non_déterminé", "non_déterminé", "non_déterminé")
    )
    domain = domain or domain_for_path(source_path, filename)
    source_record = source_record or {}
    license_name = source_record.get("license") or source_record.get("licence") or ""
    license_source = source_record.get("license_source") or ""
    rag_status = (source_record.get("rag_status") or "").strip().lower()
    verified = bool(
        license_name
        and license_source == "registre_verifie"
        and rag_status in {"pret", "pret_sous_conditions"}
    )
    return {
        "domain": domain,
        "category": category,
        "country": country,
        "document_type": doc_type,
        "language": language,
        "title": source_record.get("title") or filename,
        "author": source_record.get("author") or "",
        "source_url": source_record.get("url") or "",
        "source_page": source_record.get("source_page") or "",
        "license": license_name,
        "license_proof": source_record.get("license_proof") or "",
        "license_source": license_source,
        "rag_status": rag_status,
        "license_status": "verified" if verified else "to_verify",
        "verification_status": "verified" if verified else "to_verify",
        "attribution": source_record.get("attribution") or "",
    }


def source_directories():
    directories = [SOURCES_DIR]
    data_dir = BASE_DIR / "data"
    for domain in DOMAIN_NAMES:
        directories.extend((
            data_dir / "domains" / domain,
            data_dir / domain / "documents",
            data_dir / domain / "livres",
        ))
    return [path for path in directories if path.is_dir()]


def load_existing_chunks():
    if not CHUNKS_FILE.exists():
        return []
    chunks = []
    with CHUNKS_FILE.open(encoding="utf-8") as stream:
        for number, line in enumerate(stream, 1):
            if not line.strip():
                continue
            try:
                chunk = json.loads(line)
            except json.JSONDecodeError as exc:
                raise ValueError(f"JSON invalide dans {CHUNKS_FILE}, ligne {number}: {exc}") from exc
            if isinstance(chunk, dict):
                chunks.append(chunk)
    return chunks


def source_reference(path, relative, document_hash, metadata):
    return {
        "source_file": path.name,
        "source_path": relative.replace("\\", "/"),
        "document_hash": document_hash,
        "domain": metadata["domain"],
        "source_url": metadata["source_url"],
        "license": metadata["license"],
        "license_proof": metadata["license_proof"],
        "license_source": metadata["license_source"],
        "license_status": metadata["license_status"],
    }


def main():
    print("\n========================================")
    print("       ELITE AI - INGESTION V2")
    print("========================================\n")
    SOURCES_DIR.mkdir(parents=True, exist_ok=True)
    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)

    all_files = sorted({
        p for root in source_directories() for p in root.rglob("*")
        if p.is_file() and p.suffix.lower() in EXTENSIONS
    })
    excluded = [p for p in all_files if p.name in EXCLUDED_FILES]
    files = [p for p in all_files if p.name not in EXCLUDED_FILES]

    print(f"Documents détectés : {len(all_files)}")
    print(f"Documents mis de côté : {len(excluded)}")
    for p in excluded:
        print(f"  - {p.name}")
    print(f"Documents traités : {len(files)}\n")

    all_chunks = load_existing_chunks()
    document_metadata = load_document_metadata()
    seen = {}
    for chunk in all_chunks:
        metadata = chunk.get("metadata", {})
        key = (metadata.get("domain", "non_classe"), metadata.get("content_hash"))
        if key[1]:
            seen.setdefault(key, chunk)
    reports = []
    duplicate_count = 0

    for index, path in enumerate(files, 1):
        relative = str(path.relative_to(BASE_DIR))
        print(f"[{index}/{len(files)}] {relative}")
        try:
            parts = extract_file(path)
            char_count = sum(len(p["text"]) for p in parts)
            doc_hash = hash_file(path)
            domain = domain_for_path(path, path.name)
            source_record = document_metadata.get((domain, path.name.casefold()))
            doc_meta = metadata_for(path.name, path, source_record=source_record)
            created = 0

            for part in parts:
                for chunk_number, content in enumerate(split_text(part["text"]), 1):
                    content_hash = hash_text(content)
                    key = (doc_meta["domain"], content_hash)
                    reference = source_reference(path, relative, doc_hash, doc_meta)
                    if key in seen:
                        duplicate_count += 1
                        metadata = seen[key].setdefault("metadata", {})
                        provenance = metadata.setdefault("provenance", [])
                        if not provenance:
                            provenance.append({
                                field: metadata[field]
                                for field in (
                                    "source_file", "source_path", "document_hash",
                                    "domain", "source_url", "license", "license_status",
                                )
                                if metadata.get(field) is not None
                            })
                        if reference not in provenance:
                            provenance.append(reference)
                        continue
                    seen[key] = {
                        "chunk_id": hash_text(
                            f"{relative}|{part['location_number']}|{chunk_number}|{content_hash}"
                        )[:24],
                        "content": content,
                        "metadata": {
                            **doc_meta,
                            "source_file": path.name,
                            "source_path": relative.replace("\\", "/"),
                            "file_type": path.suffix.lower().lstrip("."),
                            "document_hash": doc_hash,
                            "content_hash": content_hash,
                            "location_type": part["location_type"],
                            "location_number": part["location_number"],
                            "chunk_number": chunk_number,
                            "ingested_at": datetime.now().astimezone().isoformat(timespec="seconds"),
                            "provenance": [reference],
                        },
                    }
                    all_chunks.append(seen[key])
                    created += 1

            needs_ocr = path.suffix.lower() == ".pdf" and char_count == 0
            reports.append({
                "file": relative,
                "status": "success" if created else "empty",
                "characters": char_count,
                "chunks": created,
                "needs_ocr": needs_ocr,
                "error": "",
            })
            print(f"    {created} chunk(s) | {char_count} caractères")
            if needs_ocr:
                print("    OCR probablement nécessaire.")
        except Exception as exc:
            reports.append({
                "file": relative, "status": "error", "characters": 0,
                "chunks": 0, "needs_ocr": False, "error": str(exc)
            })
            print(f"    ERREUR : {exc}")

    temporary_chunks = CHUNKS_FILE.with_name(CHUNKS_FILE.name + ".tmp")
    with temporary_chunks.open("w", encoding="utf-8") as output:
        for chunk in all_chunks:
            output.write(json.dumps(chunk, ensure_ascii=False) + "\n")
    os.replace(temporary_chunks, CHUNKS_FILE)

    lines = [
        "RAPPORT D'INGESTION - ELITE AI V2",
        "=" * 42,
        f"Date : {datetime.now().astimezone().isoformat(timespec='seconds')}",
        f"Documents détectés : {len(all_files)}",
        f"Documents mis de côté : {len(excluded)}",
        f"Documents traités : {len(files)}",
        f"Chunks créés : {len(all_chunks)}",
        f"Doublons exacts ignorés : {duplicate_count}",
        f"Erreurs : {sum(r['status'] == 'error' for r in reports)}",
        f"PDF nécessitant probablement un OCR : {sum(r['needs_ocr'] for r in reports)}",
        "",
        "DOCUMENTS MIS DE CÔTÉ",
        "-" * 42,
    ]
    lines += [f"- {p.name}" for p in excluded]
    lines += ["", "DÉTAIL DES DOCUMENTS TRAITÉS", "-" * 42]
    for r in reports:
        lines += [
            "",
            f"Fichier : {r['file']}",
            f"Statut : {r['status']}",
            f"Caractères extraits : {r['characters']}",
            f"Chunks créés : {r['chunks']}",
        ]
        if r["error"]:
            lines.append(f"Erreur : {r['error']}")
    lines += [
        "",
        "RAPPELS",
        "-" * 42,
        "Catégories et pays : classement initial à contrôler.",
        "Toutes les licences restent à vérifier.",
        "Pas d'OCR, d'embeddings ni d'indexation Supabase à cette étape.",
    ]
    REPORT_FILE.write_text("\n".join(lines), encoding="utf-8")

    print("\n========================================")
    print("INGESTION V2 TERMINÉE")
    print("========================================")
    print(f"Chunks : {len(all_chunks)}")
    print(f"Fichier : {CHUNKS_FILE}")
    print(f"Rapport : {REPORT_FILE}")

if __name__ == "__main__":
    main()
