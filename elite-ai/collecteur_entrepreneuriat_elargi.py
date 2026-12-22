"""
ELITE AI - COLLECTEUR DE RESSOURCES (v2) - entrepreneuriat

Télécharge en direct (HTTP, jamais via Firecrawl : 0 crédit) :
  1. les livres/documents listés dans sources_autorisees.csv (colonne download_url) ;
  2. tous les documents de l'inventaire (documents.jsonl, alimenté par crawler.py)
     dont la licence est VÉRIFIÉE : registre sources_autorisees.csv ou approved_downloads.txt ;
  3. les cours web sous licence ouverte (lignes kind=webbook du registre), archivés en Markdown.

Garanties : robots.txt respecté, 429/5xx réessayés avec délais croissants (Retry-After honoré),
un seul accès à la fois par site, reprise des fichiers interrompus (Range), contrôle d'intégrité
(taille, signature, structure), dédoublonnage par SHA-256, métadonnées et attributions conservées.
Une licence inconnue ou restrictive n'est JAMAIS téléchargée automatiquement.

Commandes :  python collecteur_entrepreneuriat_elargi.py [run|documents|lecons|verify|status] [options]
             python collecteur_entrepreneuriat_elargi.py --test       (petit essai mesuré)
             python collecteur_entrepreneuriat_elargi.py --dry-run    (aucun téléchargement)
"""

import argparse
import csv
import os
import re
import sys
import threading
import time
from collections import Counter, defaultdict
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path
from urllib.parse import unquote, urlparse

import requests
from bs4 import BeautifulSoup

from elite_commun import (
    COURS, DOC_EXTS, DOCUMENTS, LIVRES, LOGS, METADATA, PAGES, PARTS, RETRY_STATUS,
    HashIndex, HttpClient, RobotsCache, RunLock, backoff_seconds, canonical_url, dedupe_key,
    detect_format, doc_extension, ensure_dirs, evaluate_document, host_of, html_to_markdown,
    load_approved, load_documents, load_registry, log, looks_like_download, merge_doc, normalize_doc, now_iso,
    read_json, rel_posix, resolve_rel, retry_after_seconds, save_documents, setup_logging,
    sha256_file, slugify, url_hash, validate_document, write_json,
)

MAX_FILE_MB = 150
WORKERS = 3
DELAY_SECONDS = 2.0
TRIES_PER_RUN = 5          # tentatives espacées pour un même fichier pendant une exécution
MAX_RUN_ATTEMPTS = 4       # après N exécutions en échec, le document passe en 'echec_definitif'
REPORT_CSV = METADATA / "collecte_entrepreneuriat_elargie.csv"
ATTRIBUTIONS_TXT = METADATA / "ATTRIBUTIONS_RESSOURCES.txt"
LEGACY_CSVS = [METADATA / "telechargements_ouverts.csv"]


def _filename(disposition):
    match = re.search(r"filename\*?=(?:UTF-8'')?\"?([^\";]+)", disposition or "", re.I)
    return unquote(match.group(1)) if match else ""



# Téléchargement d'un fichier : reprise, intégrité, doublons

class Downloader:
    def __init__(self, http, robots, index, max_mb):
        self.http, self.robots, self.index = http, robots, index
        self.max_bytes = int(max_mb * 1024 * 1024)
        self.index_lock = threading.Lock()

    def part_paths(self, url):
        name = url_hash(canonical_url(url))[:16]
        return PARTS / f"{name}.part", PARTS / f"{name}.json"

    def target_dir(self, rec):
        return {"livre": LIVRES, "cours": COURS}.get(rec.get("kind", ""), DOCUMENTS)

    def _attempt(self, url, part, side, meta, attempt):
        """Une tentative HTTP. -> {'kind': done|retry|fatal, ...}"""
        offset = part.stat().st_size if part.exists() else 0
        headers = {"Accept": "*/*", "Accept-Encoding": "identity"}
        if offset > 0:
            headers["Range"] = f"bytes={offset}-"
            validator = meta.get("etag") or meta.get("last_modified")
            if validator:
                headers["If-Range"] = validator
        self.http.count("requetes")
        with self.http.session.get(url, headers=headers, stream=True, timeout=(15, 60), allow_redirects=True) as r:
            code = r.status_code
            if code in RETRY_STATUS:
                self.http.count(f"http_{code}")
                self.http.count("retries")
                return {"kind": "retry", "wait": retry_after_seconds(r) or backoff_seconds(attempt),
                        "error": f"HTTP {code} (serveur occupé)"}
            if code == 416:  # la reprise n'est plus valable : on repart de zéro
                part.unlink(missing_ok=True)
                return {"kind": "retry", "wait": 0, "error": "reprise refusée par le serveur"}
            if code in (401, 403):
                return {"kind": "fatal", "error": f"accès refusé (HTTP {code}) : non contourné"}
            if code in (404, 410):
                return {"kind": "fatal", "error": f"introuvable (HTTP {code})"}
            if code >= 400:
                return {"kind": "fatal", "error": f"HTTP {code}"}
            ctype = r.headers.get("Content-Type", "").split(";")[0].strip().lower()
            if "html" in ctype or "json" in ctype:
                return {"kind": "fatal", "error": f"le serveur renvoie du {ctype} (page de connexion, d'erreur ou protégée), pas un document"}
            encoded = bool(r.headers.get("Content-Encoding", "").strip().lower() not in ("", "identity"))
            resuming = code == 206 and offset > 0
            if not resuming:
                offset = 0
            total = None
            content_range = r.headers.get("Content-Range", "")
            if resuming and content_range.rsplit("/", 1)[-1].isdigit():
                total = int(content_range.rsplit("/", 1)[-1])
            elif code == 200 and not encoded and r.headers.get("Content-Length", "").isdigit():
                total = int(r.headers["Content-Length"])
            if total and total > self.max_bytes:
                return {"kind": "fatal", "error": f"fichier de {total // 1048576} Mo, au-delà de {self.max_bytes // 1048576} Mo"}
            meta.update(etag=r.headers.get("ETag", ""), last_modified=r.headers.get("Last-Modified", ""), total=total)
            write_json(side, meta)
            written, first = offset, offset == 0
            try:
                with open(part, "ab" if resuming else "wb") as out:
                    for chunk in r.iter_content(128 * 1024):
                        if not chunk:
                            continue
                        if first:
                            first = False
                            if not (chunk.startswith((b"%PDF-", b"PK\x03\x04", b"\xD0\xCF\x11\xE0"))):
                                out.close()
                                part.unlink(missing_ok=True)
                                return {"kind": "fatal", "error": "le contenu reçu n'est pas un document (signature absente)"}
                        written += len(chunk)
                        if written > self.max_bytes:
                            out.close()
                            part.unlink(missing_ok=True)
                            return {"kind": "fatal", "error": f"fichier au-delà de {self.max_bytes // 1048576} Mo"}
                        out.write(chunk)
            except (requests.exceptions.ChunkedEncodingError, requests.exceptions.ConnectionError,
                    requests.exceptions.Timeout) as exc:
                self.http.count("coupures")
                return {"kind": "retry", "wait": backoff_seconds(attempt, 2),
                        "error": f"coupure réseau ({type(exc).__name__}), reprise à {written} octets"}
            if total and written != total:
                return {"kind": "retry", "wait": 1, "error": f"fichier incomplet ({written}/{total} octets), reprise"}
            flags = []
            if r.headers.get("tdm-reservation", "").strip() == "1":
                flags.append("tdm_reservation : le site réserve la fouille de texte et de données")
            if re.search(r"\bnoai\b|noimageai", r.headers.get("X-Robots-Tag", ""), re.I):
                flags.append("x_robots_noai : le site refuse l'usage IA")
            return {"kind": "done", "ctype": ctype, "http": code, "total": total, "flags": flags,
                    "filename": _filename(r.headers.get("Content-Disposition", ""))}


    def run(self, rec):
        url = rec["url"]
        allowed, why = self.robots.check(url)
        if not allowed:
            if why == "robots_indetermine":
                return {"etat": "echec", "error": "robots.txt indéterminé (429/5xx) : nouvel essai à la prochaine exécution"}
            return {"etat": "echec_definitif", "error": f"robots.txt : {why.replace('robots_', '')}"}
        PARTS.mkdir(parents=True, exist_ok=True)
        part, side = self.part_paths(url)
        meta = (read_json(side, {}) or {}) if part.exists() else {}
        host = host_of(url)
        last_error, outcome = "", None
        for attempt in range(1, TRIES_PER_RUN + 1):
            wait = 0
            try:
                with self.http.throttle.slot(host):
                    outcome = self._attempt(url, part, side, meta, attempt)
            except requests.exceptions.SSLError as exc:
                return {"etat": "echec_definitif", "error": f"certificat TLS invalide : {exc.__class__.__name__}"}
            except (requests.exceptions.ConnectionError, requests.exceptions.Timeout) as exc:
                outcome = {"kind": "retry", "wait": backoff_seconds(attempt), "error": f"réseau : {type(exc).__name__}"}
            except OSError as exc:
                return {"etat": "echec", "error": f"erreur disque : {exc}"}
            if outcome["kind"] == "done":
                break
            if outcome["kind"] == "fatal":
                return {"etat": "echec_definitif", "error": outcome["error"]}
            last_error, wait = outcome["error"], outcome["wait"]
            if attempt == TRIES_PER_RUN:
                return {"etat": "echec", "error": f"{last_error} (après {TRIES_PER_RUN} essais)"}
            log.info("   %s : %s ; nouvel essai dans %.0fs", host, last_error, wait)
            self.http.throttle.penalize(host, wait)
            time.sleep(wait)

        real = detect_format(part, rec.get("format", ""))
        if not real:
            part.unlink(missing_ok=True)
            side.unlink(missing_ok=True)
            return {"etat": "echec_definitif", "error": "format de document non reconnu"}
        ok, note, pages = validate_document(part, real, length_known=bool(outcome.get("total")))
        if not ok:
            part.unlink(missing_ok=True)
            side.unlink(missing_ok=True)
            return {"etat": "echec_definitif", "error": f"fichier invalide : {note}"}
        digest = sha256_file(part)
        size = part.stat().st_size
        with self.index_lock:
            existing = self.index.lookup(digest)
            if existing:
                part.unlink(missing_ok=True)
                side.unlink(missing_ok=True)
                return {"etat": "doublon", "file": existing, "sha256": digest, "duplicate_of": existing,
                        "format": real, "size": size, "ia_flags": outcome["flags"]}
            stem = slugify(rec.get("title") or Path(unquote(outcome.get("filename", "") or urlparse(url).path)).stem, 70)
            final = self.target_dir(rec) / f"{stem}__{digest[:8]}{real}"
            final.parent.mkdir(parents=True, exist_ok=True)
            os.replace(part, final)
            self.index.add(final, digest)
        side.unlink(missing_ok=True)
        return {"etat": "fait", "file": rel_posix(final), "sha256": digest, "format": real, "size": size,
                "pages": pages, "integrity_note": note, "content_type": outcome["ctype"], "http_status": outcome["http"],
                "ia_flags": outcome["flags"]}



# Constitution de la file de téléchargement

def ingest_catalogue(docs, registry):
    """Chaque ligne du registre qui a une colonne download_url devient un document à télécharger."""
    for row in registry:
        download = row.get("download_url")
        if not download or not canonical_url(download):
            continue
        rec = {
            "title": row.get("title") or Path(urlparse(download).path).stem, "author": row.get("author", ""),
            "url": canonical_url(download), "source_page": row.get("proof_url") or row["prefix"],
            "format": doc_extension(download) or ".pdf", "license": row.get("license", ""),
            "license_proof": row.get("proof_url", ""), "attribution": row.get("attribution", ""),
            "language": row.get("language", ""), "topics": row.get("topics", ""),
            "kind": row.get("kind") or "livre", "origin": "catalogue",
        }
        key = dedupe_key(download)
        # Un document déjà connu garde son état (fait, doublon, échec...) : on ne le remet pas 'à faire'.
        docs[key] = merge_doc(docs[key], rec) if key in docs else normalize_doc(rec)


def ingest_approved(docs, approved):
    """URLs ajoutées à la main dans approved_downloads.txt : elles rejoignent l'inventaire même
    si le crawler ne les a jamais vues (collecte manuelle)."""
    added = 0
    for row in approved:
        url = row["prefix"]
        key = dedupe_key(url)
        if key in docs or not (doc_extension(url) or looks_like_download(url)):
            continue
        docs[key] = normalize_doc({
            "title": Path(unquote(urlparse(url).path)).stem or "document", "url": url, "source_page": "approved_downloads.txt",
            "format": doc_extension(url), "origin": "approuve_manuellement",
        })
        added += 1
    return added


def import_legacy(docs):
    """Reprend les fichiers déjà téléchargés par les anciens scripts : on ne les retélécharge pas."""
    imported = 0
    for path in LEGACY_CSVS:
        if not path.exists():
            continue
        with open(path, encoding="utf-8-sig", newline="") as stream:
            for row in csv.DictReader(stream):
                url, file = row.get("url", ""), resolve_rel(row.get("file", ""))
                key = dedupe_key(url)
                if not key or not file or not file.exists() or file.suffix.lower() not in DOC_EXTS:
                    continue
                rec = docs.get(key)
                if rec and rec.get("etat") != "fait":
                    rec.update(etat="fait", file=rel_posix(file), sha256=row.get("sha256") or sha256_file(file),
                               size_mb=round(file.stat().st_size / 1048576, 2))
                    imported += 1
    return imported


def build_queue(docs, args):
    wanted = {"." + f.strip(".").lower() for f in args.formats.split(",")}
    selected, skipped = [], Counter()
    for rec in docs.values():
        if rec.get("resource_type") == "lecon_web" or rec.get("etat") in ("fait", "doublon"):
            continue
        if rec.get("etat") == "echec_definitif" and not args.retry_failed:
            skipped["echec_definitif"] += 1
            continue
        if rec.get("etat") == "echec" and rec.get("attempts", 0) >= MAX_RUN_ATTEMPTS and not args.retry_failed:
            rec["etat"] = "echec_definitif"
            skipped["echec_definitif"] += 1
            continue
        eligible = rec.get("eligibilite") == "autorise" or (
            rec.get("eligibilite") == "detectee" and args.inclure_licences_detectees)
        if not eligible:
            skipped["licence_non_verifiee_ou_restreinte"] += 1
            continue
        if rec.get("format") and rec["format"] not in wanted:
            skipped["format_exclu"] += 1
            continue
        selected.append(rec)
    # catalogue d'abord, puis alternance entre sites pour paralléliser sans surcharger un seul serveur
    by_host = defaultdict(list)
    for rec in sorted(selected, key=lambda r: (r.get("origin") != "catalogue", r.get("kind") != "livre")):
        by_host[host_of(rec["url"])].append(rec)
    ordered = []
    while any(by_host.values()):
        for host in list(by_host):
            if by_host[host]:
                ordered.append(by_host[host].pop(0))
    if args.limit:
        ordered = ordered[:args.limit]
    return ordered, skipped


def apply_result(rec, result, metrics):
    etat = result["etat"]
    rec["etat"] = etat
    if etat in ("fait", "doublon"):
        rec.update(file=result["file"], sha256=result["sha256"], format=result.get("format") or rec.get("format"),
                   size_mb=round(result["size"] / 1048576, 2), downloaded_at=now_iso(), error="")
        if result.get("pages"):
            rec["pages"] = result["pages"]
        if result.get("integrity_note"):
            rec["integrity_note"] = result["integrity_note"]
        if etat == "doublon":
            rec["duplicate_of"] = result["duplicate_of"]
        if result.get("ia_flags"):
            rec["usage_notes"] = list(rec.get("usage_notes", [])) + result["ia_flags"]
            rec["rag_status"] = "pret_sous_conditions"
        metrics["telecharges" if etat == "fait" else "doublons_de_contenu"] += 1
        metrics["octets"] += result["size"]
    else:
        rec["error"] = result["error"]
        rec["attempts"] = rec.get("attempts", 0) + 1
        if etat == "echec" and rec["attempts"] >= MAX_RUN_ATTEMPTS:
            rec["etat"] = "echec_definitif"
        metrics["echecs_temporaires" if etat == "echec" else "echecs_definitifs"] += 1


def run_documents(args, http, robots, index, docs, metrics):
    queue, skipped = build_queue(docs, args)
    metrics["deja_presents_ou_dedoublonnes"] = sum(1 for r in docs.values() if r.get("etat") in ("fait", "doublon"))
    log.info("File de téléchargement : %d documents (licence vérifiée) | ignorés : %s",
             len(queue), dict(skipped) or "aucun")
    if args.dry_run:
        for rec in queue[:30]:
            log.info("   [dry-run] %s  %s  (%s)", rec.get("format", "?"), rec.get("title", "")[:60], host_of(rec["url"]))
        return []
    if not queue:
        return []
    downloader = Downloader(http, robots, index, args.max_mb)
    rows = []
    executor = ThreadPoolExecutor(max_workers=args.workers)
    futures = {executor.submit(downloader.run, rec): rec for rec in queue}
    done = 0
    try:
        for future in as_completed(futures):
            rec = futures[future]
            try:
                result = future.result()
            except Exception as exc:  # une erreur inattendue ne doit pas arrêter les autres
                result = {"etat": "echec", "error": f"erreur inattendue : {type(exc).__name__}: {exc}"}
            apply_result(rec, result, metrics)
            done += 1
            log.info("[%d/%d] %s : %s", done, len(queue), rec.get("etat"), (rec.get("title") or rec["url"])[:70])
            rows.append(rec)
            if done % 5 == 0:
                save_documents(docs)
    except KeyboardInterrupt:
        log.warning("Interruption : arrêt des téléchargements en cours (les .part permettent la reprise).")
        executor.shutdown(wait=False, cancel_futures=True)
        raise
    finally:
        executor.shutdown(wait=True, cancel_futures=True)
    return rows


# --------------------------------------------------------------------------
# Cours web sous licence ouverte (kind=webbook dans le registre)
# --------------------------------------------------------------------------
def migrate_old_lessons(lesson_dir, prefix):
    """L'ancienne version nommait les fichiers d'après le premier titre de la page : plusieurs leçons
    se sont écrasées (24 leçons -> 17 fichiers). On retrouve l'URL de chaque ancien fichier dans son
    en-tête et on le renomme proprement, sans le retélécharger."""
    moved = {}
    if not lesson_dir.exists():
        return moved
    for path in lesson_dir.glob("*.md"):
        head = path.read_text(encoding="utf-8", errors="replace")[:1500]
        match = re.search(r"^- Source : (\S+)", head, re.M)
        if not match:
            continue
        url = canonical_url(match.group(1))
        if url:
            moved[url] = path
    return moved


def lesson_slug(url, prefix):
    rest = canonical_url(url)[len(prefix):].strip("/")
    return slugify(unquote(rest).replace("/", "_"), 90) if rest else "index"


def run_lessons(args, http, robots, registry, docs, metrics):
    rows = []
    for book in [r for r in registry if r.get("kind") == "webbook"]:
        prefix, home = book["prefix"], book["prefix"] + "/"
        lesson_dir = PAGES / (book.get("local_dir") or slugify(book.get("title") or host_of(prefix)).lower())
        lesson_dir.mkdir(parents=True, exist_ok=True)
        if args.dry_run:
            log.info("[dry-run] %s : les leçons web seraient collectées gratuitement dans %s (index non consulté).",
                     book.get("title", home), lesson_dir)
            continue
        allowed, why = robots.check(home)
        if not allowed:
            log.warning("%s : robots.txt (%s), leçons non collectées.", book.get("title", home), why)
            metrics["lecons_echecs"] += 1
            continue
        try:
            response = http.request("GET", home, retries=4)
            response.raise_for_status()
        except requests.RequestException as exc:
            log.warning("Index des leçons injoignable (%s) : %s", home, exc)
            metrics["lecons_echecs"] += 1
            continue
        soup = BeautifulSoup(response.content, "html.parser")
        lessons, seen = [], set()
        for anchor in soup.select("a[href]"):
            url = canonical_url(requests.compat.urljoin(response.url, anchor["href"]))
            if url and url.startswith(prefix + "/") and url != prefix and url not in seen:
                seen.add(url)
                lessons.append((url, anchor.get_text(" ", strip=True)))
        log.info("%s : %d leçons trouvées.", book.get("title", home), len(lessons))
        if args.lessons_limit:
            lessons = lessons[:args.lessons_limit]
        old_files = migrate_old_lessons(lesson_dir, prefix)
        for url, link_title in lessons:
            target = lesson_dir / f"{lesson_slug(url, prefix)}.md"
            row = {"title": link_title or url, "url": url, "source_page": home, "format": ".md",
                   "resource_type": "lecon_web", "author": book.get("author", ""), "license": book["license"],
                   "license_proof": book.get("proof_url", ""), "attribution": book.get("attribution", "")
                   or f"{book.get('author', '')}, {book.get('title', '')}. {book['license']}. Attribuer l'auteur, le titre, la source et la licence.",
                   "language": book.get("language", ""), "type_probable": "cours", "kind": "cours",
                   "origin": "webbook"}
            if target.exists() and target.stat().st_size > 500 and not args.refresh_lessons:
                row.update(etat="fait", file=rel_posix(target), sha256=sha256_file(target))
                metrics["lecons_deja_presentes"] += 1
            elif url in old_files and not args.refresh_lessons:
                old = old_files[url]
                old.replace(target)
                row.update(etat="fait", file=rel_posix(target), sha256=sha256_file(target))
                metrics["lecons_renommees"] += 1
            else:
                allowed, why = robots.check(url)
                if not allowed:
                    row.update(etat="echec", error=f"robots.txt : {why}")
                    metrics["lecons_echecs"] += 1
                else:
                    try:
                        page = http.request("GET", url, retries=4)
                        page.raise_for_status()
                        lesson = BeautifulSoup(page.content, "html.parser")
                        h1 = lesson.find("h1")
                        title = (h1.get_text(" ", strip=True) if h1 else "") or (lesson.title.get_text(" ", strip=True) if lesson.title else "") or link_title
                        text = html_to_markdown(lesson)
                        if len(text) < 200:
                            raise ValueError("page sans contenu textuel exploitable")
                        header = (f"# {title}\n\n- Auteur : {row['author']}\n- Source : {url}\n"
                                  f"- Licence : {row['license']}\n- Preuve de licence : {row['license_proof']}\n"
                                  f"- Attribution : {row['attribution']}\n\n---\n\n")
                        target.write_text(header + text, encoding="utf-8")
                        row.update(title=title, etat="fait", file=rel_posix(target), sha256=sha256_file(target))
                        metrics["lecons_telechargees"] += 1
                    except (requests.RequestException, ValueError) as exc:
                        row.update(etat="echec", error=str(exc)[:200])
                        metrics["lecons_echecs"] += 1
            if row.get("file"):
                row["size_mb"] = round(resolve_rel(row["file"]).stat().st_size / 1048576, 3)
            key = dedupe_key(url)
            docs[key] = merge_doc(docs[key], normalize_doc(row)) if key in docs else normalize_doc(row)
            evaluate_document(docs[key], registry, [])
            rows.append(docs[key])
    return rows


# --------------------------------------------------------------------------
# Rapports
# --------------------------------------------------------------------------
def write_report(rows):
    fields = ["title", "author", "url", "source_page", "format", "license", "eligibilite", "etat",
              "status", "file", "sha256", "size_mb", "error"]
    with open(REPORT_CSV, "w", newline="", encoding="utf-8-sig") as stream:
        writer = csv.DictWriter(stream, fieldnames=fields, extrasaction="ignore")
        writer.writeheader()
        writer.writerows(rows)


def write_attributions(docs):
    done = [r for r in docs.values() if r.get("etat") in ("fait", "doublon") and r.get("attribution")]
    with open(ATTRIBUTIONS_TXT, "w", encoding="utf-8") as stream:
        stream.write("ATTRIBUTIONS ET LICENCES - ELITE AI\n")
        stream.write(f"Généré le {now_iso()} - {len(done)} ressources\n\n")
        for rec in sorted(done, key=lambda r: (r.get("license", ""), r.get("title", ""))):
            stream.write(f"- {rec.get('title', '')} - {rec.get('author', '')}\n"
                         f"  Licence : {rec.get('license', '')}\n  Source : {rec.get('source_page') or rec.get('url')}\n"
                         f"  Preuve : {rec.get('license_proof', '')}\n  Fichier : {rec.get('file', '')}\n"
                         f"  Attribution : {rec.get('attribution', '')}\n")
            for note in rec.get("usage_notes", []) or []:
                stream.write(f"  Note d'usage : {note}\n")
            stream.write("\n")


def verify_files(docs):
    problems = Counter()
    for rec in docs.values():
        if rec.get("etat") not in ("fait", "doublon") or not rec.get("file"):
            continue
        path = resolve_rel(rec["file"])
        if not path.exists():
            rec["etat"] = "a_faire"
            problems["fichier_manquant"] += 1
            log.warning("MANQUANT : %s", rec["file"])
            continue
        if rec.get("sha256") and sha256_file(path) != rec["sha256"]:
            problems["empreinte_modifiee"] += 1
            log.warning("MODIFIÉ : %s", rec["file"])
        if path.suffix.lower() in DOC_EXTS:
            ok, note, _ = validate_document(path, path.suffix.lower(), length_known=True)
            if not ok:
                problems["invalide"] += 1
                log.warning("INVALIDE (%s) : %s", note, rec["file"])
        problems["verifies"] += 1
    return problems


def show_status(docs):
    print(f"Documents : {len(docs)}")
    print("  éligibilité :", dict(Counter(r.get("eligibilite", "?") for r in docs.values())))
    print("  état        :", dict(Counter(r.get("etat", "?") for r in docs.values())))
    print("  rag_status  :", dict(Counter(r.get("rag_status", "?") for r in docs.values())))


def parse_args():
    p = argparse.ArgumentParser(description="Collecteur de ressources Elite AI")
    p.add_argument("command", nargs="?", default="run", choices=["run", "documents", "lecons", "verify", "status"])
    p.add_argument("--test", action="store_true", help="essai : 3 documents, 2 leçons, 2 téléchargements en parallèle")
    p.add_argument("--dry-run", action="store_true", help="liste ce qui serait téléchargé, sans rien télécharger")
    p.add_argument("--workers", type=int, default=WORKERS, help="téléchargements en parallèle (sites différents)")
    p.add_argument("--delay", type=float, default=DELAY_SECONDS, help="secondes minimum entre deux requêtes au même site")
    p.add_argument("--max-mb", type=float, default=MAX_FILE_MB, help="taille maximale d'un fichier")
    p.add_argument("--limit", type=int, default=0, help="nombre maximal de documents à traiter")
    p.add_argument("--formats", default="pdf,epub,docx,doc,pptx,ppt,odt,odp")
    p.add_argument("--retry-failed", action="store_true", help="retenter aussi les échecs définitifs")
    p.add_argument("--inclure-licences-detectees", action="store_true",
                   help="télécharger aussi les documents dont une licence CC a été détectée sur leur page (à confirmer ensuite)")
    p.add_argument("--lessons-limit", type=int, default=0)
    p.add_argument("--refresh-lessons", action="store_true", help="retélécharger les leçons web déjà présentes")
    p.add_argument("--force-unlock", action="store_true")
    args = p.parse_args()
    if args.test:
        args.limit, args.lessons_limit, args.workers = 3, 2, 2
    return args


def main():
    args = parse_args()
    ensure_dirs()
    setup_logging("collecteur")
    started = time.time()
    metrics = Counter()
    with RunLock("collecteur", force=args.force_unlock):
        registry, approved = load_registry(), load_approved()
        docs = load_documents()
        ingest_catalogue(docs, registry)
        ingest_approved(docs, approved)
        for rec in docs.values():
            evaluate_document(rec, registry, approved, args.inclure_licences_detectees)
        if args.command == "status":
            show_status(docs)
            return 0
        http = HttpClient(delay=args.delay)
        robots = RobotsCache(http)
        index = HashIndex()
        log.info("Empreintes de %d fichiers déjà présents (inutile de les retélécharger).", index.scan())
        log.info("Reprise de %d fichiers des anciens scripts.", import_legacy(docs))
        if args.command == "verify":
            result = verify_files(docs)
            save_documents(docs)
            log.info("Vérification : %s", dict(result))
            return 0
        rows = []
        try:
            if args.command in ("run", "documents"):
                rows += run_documents(args, http, robots, index, docs, metrics)
            if args.command in ("run", "lecons"):
                rows += run_lessons(args, http, robots, registry, docs, metrics)
        except KeyboardInterrupt:
            log.warning("Interruption : état sauvegardé, relance la même commande pour reprendre.")
        finally:
            if not args.dry_run:
                index.save()
                save_documents(docs)
                write_report(rows)
                write_attributions(docs)
        summary = {
            "date": now_iso(), "duree_s": round(time.time() - started),
            "mode": "dry-run" if args.dry_run else ("test" if args.test else "normal"),
            "documents_dans_l_inventaire": len(docs),
            "documents_telecharges_cette_fois": metrics["telecharges"],
            "documents_deja_presents_ou_dedoublonnes_au_total": metrics["deja_presents_ou_dedoublonnes"],
            "doublons_de_contenu_detectes_cette_fois": metrics["doublons_de_contenu"],
            "echecs_temporaires_a_reessayer": metrics["echecs_temporaires"],
            "echecs_definitifs": metrics["echecs_definitifs"],
            "lecons_web_telechargees": metrics["lecons_telechargees"],
            "lecons_web_renommees_sans_retelechargement": metrics["lecons_renommees"],
            "lecons_web_deja_presentes": metrics["lecons_deja_presentes"],
            "lecons_web_echecs": metrics["lecons_echecs"],
            "mo_telecharges": round(metrics["octets"] / 1048576, 1),
            "documents_a_verifier_ou_restreints": sum(1 for r in docs.values() if r.get("eligibilite") in ("a_verifier", "restreint")),
            "statistiques_http": dict(http.stats),
            "credits_firecrawl_consommes": 0,
        }
        if not args.dry_run:
            write_json(LOGS / f"rapport_collecteur_{time.strftime('%Y%m%d_%H%M%S')}.json", summary)
        log.info("=" * 60)
        log.info("BILAN DU COLLECTEUR%s", " (DRY-RUN)" if args.dry_run else "")
        for key, value in summary.items():
            if key != "date":
                log.info("  %-52s %s", key, value)
        log.info("  Inventaire : %s", METADATA / "documents.csv")
        log.info("=" * 60)
    return 0


if __name__ == "__main__":
    sys.exit(main())
