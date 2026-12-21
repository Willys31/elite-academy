"""
ELITE AI - Socle commun du crawler et du collecteur.

Pourquoi un module partagé : crawler.py et collecteur_entrepreneuriat_elargi.py
dupliquaient (et faisaient diverger) la vérification robots.txt, la gestion des
licences, la détection des formats et les en-têtes HTTP. Ici, une seule version.

Aucune clé API ici. Dépendances : requests (déjà installé). pypdf est optionnel.
"""

import csv
import hashlib
import json
import logging
import os
import random
import re
import sys
import threading
import time
import unicodedata
import zipfile
from collections import Counter
from contextlib import contextmanager
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
from pathlib import Path
from urllib.parse import parse_qsl, unquote, urlencode, urldefrag, urlparse, urlunparse
from urllib.robotparser import RobotFileParser

import requests

# ----------------------------------------------------------------------------
# Chemins
# ----------------------------------------------------------------------------
ROOT = Path(__file__).resolve().parent
DATA = ROOT / "data" / "entrepreneuriat"
DOCUMENTS = DATA / "documents"
LIVRES = DATA / "livres"
COURS = DATA / "cours"
PAGES = DATA / "pages"
METADATA = DATA / "metadata"
LOGS = DATA / "logs"
PARTS = DOCUMENTS / "_parts"          # téléchargements en cours (reprise)

REGISTRY_FILE = ROOT / "sources_autorisees.csv"
APPROVED_FILE = ROOT / "approved_downloads.txt"
DOCS_JSONL = METADATA / "documents.jsonl"
DOCS_CSV = METADATA / "documents.csv"
HASH_INDEX_FILE = METADATA / "hash_index.json"
LOCK_FILE = METADATA / ".run_lock"

USER_AGENT = "EliteAIResearchBot/2.0 (educational research)"

DOC_EXTS = (".pdf", ".epub", ".docx", ".doc", ".pptx", ".ppt", ".odt", ".odp")

MIME_TO_EXT = {
    "application/pdf": ".pdf",
    "application/x-pdf": ".pdf",
    "application/epub+zip": ".epub",
    "application/msword": ".doc",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document": ".docx",
    "application/vnd.ms-powerpoint": ".ppt",
    "application/vnd.openxmlformats-officedocument.presentationml.presentation": ".pptx",
    "application/vnd.oasis.opendocument.text": ".odt",
    "application/vnd.oasis.opendocument.presentation": ".odp",
}

# Plateformes à accès restreint : connexion obligatoire et/ou conditions
# d'utilisation interdisant l'extraction automatique. Jamais scrapées ni téléchargées.
RESTRICTED_HOSTS = {
    "researchgate.net": "ResearchGate : connexion requise, extraction automatique non autorisée",
    "scribd.com": "Scribd : contenu déposé par des tiers, accès restreint",
    "slideshare.net": "SlideShare : contenu déposé par des tiers, accès restreint",
    "slideserve.com": "SlideServe : contenu déposé par des tiers, accès restreint",
    "academia.edu": "Academia.edu : connexion requise",
    "studocu.com": "Studocu : accès restreint",
    "coursehero.com": "Course Hero : accès restreint",
    "pdfcoffee.com": "PDFCoffee : contenu de tiers sans licence",
    "vdocuments.mx": "VDocuments : contenu de tiers sans licence",
    "dokumen.pub": "Dokumen.pub : contenu de tiers sans licence",
}

TRACKING_PARAMS = {"fbclid", "gclid", "ref", "ref_src", "mc_cid", "mc_eid", "_ga",
                   "source", "campaign", "sessionid", "jsessionid", "phpsessid"}
RETRY_STATUS = {429, 500, 502, 503, 504}
YES_VALUES = {"yes", "oui", "true", "1", "y", "o", "vrai"}

_STATIC_EXT = {".jpg", ".jpeg", ".png", ".gif", ".svg", ".webp", ".ico", ".css", ".js",
               ".woff", ".woff2", ".ttf", ".mp3", ".mp4", ".avi", ".mov", ".xml", ".rss",
               ".zip", ".rar", ".7z", ".exe", ".xls", ".xlsx", ".csv"}


# ----------------------------------------------------------------------------
# Utilitaires généraux
# ----------------------------------------------------------------------------
def now_iso():
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def ensure_dirs():
    for folder in (DOCUMENTS, LIVRES, COURS, PAGES, METADATA, LOGS):
        folder.mkdir(parents=True, exist_ok=True)


def setup_logging(name, verbose=True):
    """Journal console + fichier dans data/entrepreneuriat/logs/."""
    ensure_dirs()
    for stream in (sys.stdout, sys.stderr):
        try:
            stream.reconfigure(encoding="utf-8", errors="replace")
        except Exception:
            pass
    logger = logging.getLogger("elite")
    logger.setLevel(logging.INFO)
    logger.handlers.clear()
    fmt = logging.Formatter("%(asctime)s [%(levelname)s] %(message)s", "%H:%M:%S")
    if verbose:
        console = logging.StreamHandler(sys.stdout)
        console.setFormatter(fmt)
        logger.addHandler(console)
    logfile = LOGS / f"{name}_{datetime.now().strftime('%Y%m%d_%H%M%S')}.log"
    file_handler = logging.FileHandler(logfile, encoding="utf-8")
    file_handler.setFormatter(fmt)
    logger.addHandler(file_handler)
    return logger, logfile


log = logging.getLogger("elite")


def atomic_write_text(path, text):
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(path.name + ".tmp")
    tmp.write_text(text, encoding="utf-8")
    os.replace(tmp, path)


def read_json(path, default=None):
    try:
        return json.loads(Path(path).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return default


def write_json(path, data):
    atomic_write_text(path, json.dumps(data, ensure_ascii=False, indent=1))


def read_jsonl(path):
    items = []
    path = Path(path)
    if not path.exists():
        return items
    with open(path, encoding="utf-8") as stream:
        for line in stream:
            line = line.strip()
            if not line:
                continue
            try:
                value = json.loads(line)
                if isinstance(value, dict):
                    items.append(value)
            except ValueError:
                continue
    return items


def write_jsonl(path, items):
    atomic_write_text(path, "".join(json.dumps(i, ensure_ascii=False) + "\n" for i in items))


def sha256_file(path):
    digest = hashlib.sha256()
    with open(path, "rb") as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def sha256_text(text):
    return hashlib.sha256(text.encode("utf-8", errors="replace")).hexdigest()


def url_hash(value):
    return hashlib.sha256(value.encode("utf-8")).hexdigest()


def slugify(text, maxlen=80):
    text = unicodedata.normalize("NFKD", text or "").encode("ascii", "ignore").decode()
    text = re.sub(r"[^A-Za-z0-9._-]+", "_", text).strip("._-")
    return (text[:maxlen].strip("._-")) or "ressource"


def rel_posix(path):
    """Chemin relatif au projet, avec / (lisible sous Windows et Linux)."""
    return Path(path).resolve().relative_to(ROOT).as_posix()


def resolve_rel(value):
    """Accepte les anciens chemins avec antislash."""
    if not value:
        return None
    return ROOT / Path(str(value).replace("\\", "/"))


class RunLock:
    """Empêche deux scripts d'écrire en même temps dans les mêmes fichiers d'état."""

    def __init__(self, name, force=False, stale_hours=6):
        self.name, self.force, self.stale = name, force, stale_hours * 3600
        self.held = False

    def __enter__(self):
        ensure_dirs()
        if self.force:
            LOCK_FILE.unlink(missing_ok=True)
        elif LOCK_FILE.exists() and time.time() - LOCK_FILE.stat().st_mtime > self.stale:
            LOCK_FILE.unlink(missing_ok=True)
        try:
            fd = os.open(LOCK_FILE, os.O_CREAT | os.O_EXCL | os.O_WRONLY)
        except FileExistsError:
            raise SystemExit(
                f"Un autre traitement Elite AI est en cours (verrou : {LOCK_FILE}).\n"
                "Attends sa fin, ou relance avec --force-unlock si un arrêt brutal l'a laissé."
            )
        os.write(fd, f"{self.name} {now_iso()}".encode())
        os.close(fd)
        self.held = True
        return self

    def __exit__(self, *exc):
        if self.held:
            LOCK_FILE.unlink(missing_ok=True)


# ----------------------------------------------------------------------------
# URL : normalisation, extensions, hôtes
# ----------------------------------------------------------------------------
def canonical_url(url):
    """Forme unique d'une URL : sans fragment, sans suivi marketing, paramètres triés."""
    if not isinstance(url, str):
        return ""
    url = url.strip().strip("<>").rstrip(".,;)\"'")
    url, _ = urldefrag(url)
    try:
        parsed = urlparse(url)
        port = parsed.port
    except ValueError:
        return ""
    if parsed.scheme.lower() not in ("http", "https") or not parsed.hostname:
        return ""
    host = parsed.hostname.lower()
    scheme = parsed.scheme.lower()
    default = (scheme == "http" and port == 80) or (scheme == "https" and port == 443)
    netloc = host if (port is None or default) else f"{host}:{port}"
    # Variantes de vignette EPrints : /5377/1.haslightboxThumbnailVersion/x.pdf == /5377/1/x.pdf
    path = re.sub(r"(/\d+)\.has[A-Za-z]+ThumbnailVersion/", r"\1/", parsed.path)
    path = re.sub(r"/{2,}", "/", path)
    if len(path) > 1:
        path = path.rstrip("/")
    query = [(k, v) for k, v in parse_qsl(parsed.query, keep_blank_values=True)
             if k.lower() not in TRACKING_PARAMS and not k.lower().startswith("utm_")]
    query.sort()
    return urlunparse((scheme, netloc, path or "/", "", urlencode(query), ""))


def dedupe_key(url):
    """Clé de dédoublonnage : print_pdf / digital_pdf d'un même livre = un seul document."""
    canon = canonical_url(url)
    if not canon:
        return ""
    parsed = urlparse(canon)
    query = [(k, "pdf" if (k == "type" and v in ("print_pdf", "digital_pdf")) else v)
             for k, v in parse_qsl(parsed.query, keep_blank_values=True)]
    return urlunparse(parsed._replace(query=urlencode(sorted(query))))


def host_of(url):
    return (urlparse(url).hostname or "").lower()


def restricted_reason(url_or_host):
    host = url_or_host if "/" not in url_or_host else host_of(url_or_host)
    for domain, reason in RESTRICTED_HOSTS.items():
        if host == domain or host.endswith("." + domain):
            return reason
    return ""


def doc_extension(url):
    """Extension de document déduite de l'URL ('' si inconnue)."""
    parsed = urlparse(url)
    ext = Path(unquote(parsed.path)).suffix.lower()
    if ext in DOC_EXTS:
        return ext
    query = {k.lower(): v for k, v in parse_qsl(parsed.query)}
    kind = (query.get("type") or query.get("format") or query.get("fmt") or "").lower()
    if kind in ("pdf", "print_pdf", "digital_pdf"):
        return ".pdf"
    if "." + kind in DOC_EXTS:
        return "." + kind
    for key in ("file", "filename", "name", "f", "url"):
        value_ext = Path(unquote(query.get(key, ""))).suffix.lower()
        if value_ext in DOC_EXTS:
            return value_ext
    return ""


_DOWNLOAD_HINT = re.compile(
    r"(download|bitstream|pluginfile|attachment|getfile|fileserver|document_download|/dl(/|\?|$)|"
    r"telecharg|/files?/|/media/docs|asset_?download)", re.I)


def looks_like_download(url):
    """Lien sans extension qui ressemble à un téléchargement : à sonder par HEAD (gratuit)."""
    if doc_extension(url):
        return False
    parsed = urlparse(url)
    if Path(unquote(parsed.path)).suffix.lower() in _STATIC_EXT:
        return False
    return bool(_DOWNLOAD_HINT.search(parsed.path + "?" + parsed.query))


def is_static_asset(url):
    return Path(unquote(urlparse(url).path)).suffix.lower() in _STATIC_EXT


def classify_resource(title, url):
    """Type probable, SEULEMENT indicatif : ne détermine plus le dossier de stockage."""
    text = f"{title} {url}".lower()
    groups = (
        ("corriges", ("corrig", "correction", "solution")),
        ("exercices", ("exercice", "travaux-pratiques", "quiz", "qcm", "worksheet")),
        ("evaluations", ("devoir", "examen", "evaluation", "évaluation", "assignment", "exam")),
        ("business_plans", ("business plan", "business-plan", "plan d'affaires", "businessplan")),
        ("etudes_de_marche", ("étude de marché", "etude de marche", "market study", "market research")),
        ("etudes_de_cas", ("étude de cas", "etude de cas", "case study")),
        ("livre", ("textbook", "manuel", "handbook", "toolkit", "ebook", "epub")),
    )
    for label, words in groups:
        if any(w in text for w in words):
            return label
    return "cours"


# ----------------------------------------------------------------------------
# Licences
# ----------------------------------------------------------------------------
def _ascii(value):
    return unicodedata.normalize("NFKD", value or "").encode("ascii", "ignore").decode()


def classify_license(name):
    """'ouvert' (CC0/BY/BY-SA/domaine public), 'nc', 'nd', 'autorise_ecrit', 'inconnu'."""
    value = re.sub(r"\s+", " ", _ascii(name).strip().lower()).replace("creative commons", "cc")
    if not value or value in ("a verifier", "inconnue", "inconnu", "non verifiee"):
        return "inconnu"
    tokens = set(re.findall(r"[a-z0-9]+", value))
    if "nc" in tokens or "non commercial" in value or "non-commercial" in value or "noncommercial" in tokens:
        return "nc"
    if "nd" in tokens or "no derivatives" in value or "noderivatives" in tokens:
        return "nd"
    if "cc0" in tokens or "public domain" in value or "domaine public" in value:
        return "ouvert"
    if "cc" in tokens and "by" in tokens:
        return "ouvert"
    if "autorisation ecrite" in value or "written permission" in value:
        return "autorise_ecrit"
    return "inconnu"


def cc_url_to_name(href):
    """https://creativecommons.org/licenses/by-sa/4.0/ -> 'CC BY-SA 4.0'."""
    match = re.search(r"creativecommons\.org/(licenses|publicdomain)/([a-z\-]+)/?([0-9.]*)", href or "", re.I)
    if not match:
        return ""
    kind, code, version = match.group(1).lower(), match.group(2).lower(), match.group(3)
    if kind == "publicdomain" or code in ("zero", "mark"):
        return "CC0 / domaine public"
    return f"CC {code.upper()} {version}".strip()


def usage_notes(license_name, extra=None):
    notes = []
    value = _ascii(license_name).lower()
    kind = classify_license(license_name)
    if kind == "nc":
        notes.append("Usage non commercial uniquement : autorisation requise si Elite AI est un service commercial.")
    if kind == "nd":
        notes.append("Pas de modification (ND) : l'utilisation en IA/RAG (découpage, reformulation) est à autoriser par le titulaire.")
    if re.search(r"\bsa\b", value):
        notes.append("Partage à l'identique (SA) : les adaptations doivent rester sous la même licence ; à vérifier pour les contenus générés.")
    if "sauf indication" in value or "except where" in value or "otherwise noted" in value:
        notes.append("Éléments tiers possibles (images, extraits) sous d'autres licences.")
    if kind == "ouvert":
        notes.append("Attribution obligatoire dans les contenus générés : auteur, titre, source, licence.")
    notes.extend(extra or [])
    return notes


# ----------------------------------------------------------------------------
# Registre des sources autorisées + approbations manuelles
# ----------------------------------------------------------------------------
def _in_prefix(doc_url, prefix):
    return doc_url == prefix or doc_url.startswith(prefix + "/") or doc_url.startswith(prefix + "?")


def load_registry():
    """Lignes de sources_autorisees.csv dont scope_verified = YES."""
    rows = []
    if not REGISTRY_FILE.exists():
        return rows
    with open(REGISTRY_FILE, encoding="utf-8-sig", newline="") as stream:
        for row in csv.DictReader(stream):
            prefix = canonical_url((row.get("url_prefix") or "").strip())
            verified = (row.get("scope_verified") or "").strip().lower() in YES_VALUES
            if not prefix or not verified:
                continue
            row = {k: (v or "").strip() for k, v in row.items() if k}
            row["prefix"] = prefix
            row["manual"] = False
            rows.append(row)
    rows.sort(key=lambda r: len(r["prefix"]), reverse=True)  # préfixe le plus précis d'abord
    return rows


def load_approved():
    """approved_downloads.txt : 'URL' ou 'URL | licence | preuve', # = commentaire."""
    rows = []
    if not APPROVED_FILE.exists():
        return rows
    for line in APPROVED_FILE.read_text(encoding="utf-8-sig").splitlines():
        line = line.strip()
        if not line or line.startswith("#"):
            continue
        parts = [p.strip() for p in line.split("|")]
        prefix = canonical_url(parts[0])
        if not prefix:
            continue
        rows.append({
            "prefix": prefix,
            "license": parts[1] if len(parts) > 1 and parts[1] else "Approuvé manuellement (licence à documenter)",
            "proof_url": parts[2] if len(parts) > 2 else "",
            "attribution": "", "kind": "", "manual": True,
        })
    return rows


def registry_match(url, registry, approved):
    key = canonical_url(url)
    for row in registry + approved:
        if _in_prefix(key, row["prefix"]):
            return row
    return None


def default_attribution(row, rec):
    if row.get("attribution"):
        return row["attribution"]
    author = row.get("author") or rec.get("author") or "auteur non précisé"
    title = rec.get("title") or row.get("title") or "document"
    return (f"{author}, {title}. Licence : {row.get('license', '')}. "
            "Attribuer l'auteur, le titre, la source et la licence ; signaler les modifications.")


def evaluate_document(rec, registry, approved, accept_detected=False):
    """
    Décide si un document peut être téléchargé automatiquement.
    eligibilite : autorise | detectee | a_verifier | restreint
    rag_status  : pret | pret_sous_conditions | exclu
    Ne contourne rien : une licence inconnue ou restrictive n'est jamais téléchargée.
    """
    url = rec.get("url", "")
    reason = restricted_reason(url)
    if reason:
        rec.update(eligibilite="restreint", restriction=reason, rag_status="exclu")
        return "restreint"

    row = registry_match(url, registry, approved)
    if row:
        license_name = row.get("license") or rec.get("license") or ""
        kind = classify_license(license_name)
        if row.get("manual") or kind in ("ouvert", "autorise_ecrit"):
            rec.update(
                eligibilite="autorise", license=license_name, license_proof=row.get("proof_url", ""),
                attribution=default_attribution(row, rec), restriction="",
                license_source="approbation_manuelle" if row.get("manual") else "registre_verifie",
            )
            extra = ["Approbation manuelle : documenter la licence et sa preuve."] if row.get("manual") else []
            rec["usage_notes"] = usage_notes(license_name, extra)
            conditions = any("SA" in n or "tiers" in n or "manuelle" in n for n in rec["usage_notes"])
            rec["rag_status"] = "pret_sous_conditions" if conditions else "pret"
            for field in ("author", "kind", "language", "topics"):
                if row.get(field) and not rec.get(field):
                    rec[field] = row[field]
            return "autorise"
        rec.update(eligibilite="restreint", license=license_name, rag_status="exclu",
                   restriction=f"Licence {license_name} : usage restreint ({kind})",
                   usage_notes=usage_notes(license_name))
        return "restreint"

    if rec.get("verified_inline"):  # entrée de catalogue vérifiée dans le script
        license_name = rec.get("license", "")
        if classify_license(license_name) in ("ouvert", "autorise_ecrit"):
            rec.update(eligibilite="autorise", license_source="catalogue_verifie", restriction="",
                       usage_notes=usage_notes(license_name), rag_status="pret_sous_conditions"
                       if any("SA" in n or "tiers" in n for n in usage_notes(license_name)) else "pret")
            return "autorise"

    hint = rec.get("license_hint", "")
    if hint:
        kind = classify_license(hint)
        if kind in ("nc", "nd"):
            rec.update(eligibilite="restreint", restriction=f"Licence détectée {hint} : usage restreint",
                       rag_status="exclu", usage_notes=usage_notes(hint))
            return "restreint"
        if kind == "ouvert" and rec.get("license_hint_same_host"):
            rec.update(eligibilite="detectee", license=hint, license_source="detectee_sur_page",
                       rag_status="pret_sous_conditions", restriction="",
                       usage_notes=usage_notes(hint, ["Licence détectée automatiquement : vérification humaine requise."]))
            return "detectee"

    rec.update(eligibilite="a_verifier", rag_status="exclu", restriction="")
    return "a_verifier"


# ----------------------------------------------------------------------------
# HTTP poli : limitation par hôte, 429/5xx, Retry-After
# ----------------------------------------------------------------------------
def retry_after_seconds(response):
    value = response.headers.get("Retry-After", "") if response is not None else ""
    if not value:
        return None
    try:
        return min(float(value), 300)
    except ValueError:
        try:
            delta = (parsedate_to_datetime(value) - datetime.now(timezone.utc)).total_seconds()
            return min(max(delta, 0), 300)
        except Exception:
            return None


def backoff_seconds(attempt, base=5):
    return min(base * (2 ** (attempt - 1)), 120) + random.uniform(0, 2)


class HostThrottle:
    """Une seule requête à la fois par hôte, avec un délai minimum entre deux requêtes."""

    def __init__(self, min_delay=2.0):
        self.min_delay = min_delay
        self._next = {}
        self._sems = {}
        self._lock = threading.Lock()

    def _sem(self, host):
        with self._lock:
            return self._sems.setdefault(host, threading.Semaphore(1))

    @contextmanager
    def slot(self, host):
        sem = self._sem(host)
        sem.acquire()
        try:
            with self._lock:
                delay = self._next.get(host, 0) - time.monotonic()
            if delay > 0:
                time.sleep(delay)
            yield
        finally:
            with self._lock:
                self._next[host] = max(self._next.get(host, 0), time.monotonic() + self.min_delay)
            sem.release()

    def penalize(self, host, seconds):
        with self._lock:
            self._next[host] = max(self._next.get(host, 0), time.monotonic() + seconds)


class HttpClient:
    def __init__(self, delay=2.0, user_agent=USER_AGENT):
        self.session = requests.Session()
        self.session.headers.update({"User-Agent": user_agent})
        self.throttle = HostThrottle(delay)
        self.stats = Counter()
        self._lock = threading.Lock()

    def count(self, key, n=1):
        with self._lock:
            self.stats[key] += n

    def request(self, method, url, *, stream=False, headers=None, timeout=(15, 60), retries=4, json=None):
        """Requête avec nouvelles tentatives espacées sur 429/5xx/erreurs réseau.
        Après épuisement : renvoie la dernière réponse (statut à tester) ou lève l'exception."""
        host = host_of(url)
        for attempt in range(1, retries + 1):
            try:
                with self.throttle.slot(host):
                    response = self.session.request(method, url, headers=headers, timeout=timeout,
                                                    stream=stream, allow_redirects=True, json=json)
                self.count("requetes")
            except requests.exceptions.SSLError:
                raise
            except (requests.exceptions.ConnectionError, requests.exceptions.Timeout,
                    requests.exceptions.ChunkedEncodingError):
                self.count("erreurs_reseau")
                if attempt >= retries:
                    raise
                self.throttle.penalize(host, backoff_seconds(attempt))
                self.count("retries")
                continue
            if response.status_code in RETRY_STATUS:
                self.count(f"http_{response.status_code}")
                if attempt < retries:
                    wait = retry_after_seconds(response) or backoff_seconds(attempt)
                    response.close()
                    log.info("HTTP %s sur %s : nouvel essai dans %.0fs", response.status_code, host, wait)
                    self.throttle.penalize(host, wait)
                    self.count("retries")
                    continue
            return response
        raise RuntimeError("inatteignable")


class RobotsCache:
    """robots.txt : refus explicite = refus ; 429/5xx = 'indéterminé' (on réessaiera plus tard,
    jamais mémorisé comme un refus définitif)."""

    def __init__(self, http, ua=USER_AGENT):
        self.http, self.ua = http, ua
        self.cache = {}
        self._lock = threading.Lock()

    def _load(self, origin):
        try:
            response = self.http.request("GET", origin + "/robots.txt", retries=3, timeout=(10, 20))
        except requests.RequestException as exc:
            log.info("robots.txt injoignable pour %s : %s", origin, exc)
            return ("unknown", None, time.time())
        code = response.status_code
        if code == 200:
            parser = RobotFileParser()
            parser.parse(response.text.splitlines())
            return ("rules", parser, time.time())
        if code in (404, 410):
            return ("allow", None, time.time())
        if code in (401, 403):
            return ("denied", None, time.time())
        if code == 429 or code >= 500:
            return ("unknown", None, time.time())
        return ("allow", None, time.time())

    def check(self, url):
        """-> (autorisé, motif) ; motif : '', robots_interdit, robots_inaccessible, robots_indetermine."""
        parsed = urlparse(url)
        origin = f"{parsed.scheme}://{parsed.netloc}"
        with self._lock:
            entry = self.cache.get(origin)
            if entry is None or (entry[0] == "unknown" and time.time() - entry[2] > 600):
                entry = self._load(origin)
                self.cache[origin] = entry
        state, parser, _ = entry
        if state == "allow":
            return True, ""
        if state == "denied":
            return False, "robots_inaccessible"
        if state == "unknown":
            return False, "robots_indetermine"
        return (True, "") if parser.can_fetch(self.ua, url) else (False, "robots_interdit")


# ----------------------------------------------------------------------------
# Fichiers : détection de format, intégrité, empreintes
# ----------------------------------------------------------------------------
def detect_format(path, hint=""):
    """Format réel d'après le contenu ('' si ce n'est pas un document reconnu)."""
    try:
        with open(path, "rb") as stream:
            head = stream.read(8)
    except OSError:
        return ""
    if head.startswith(b"%PDF-"):
        return ".pdf"
    if head.startswith(b"\xD0\xCF\x11\xE0\xA1\xB1\x1A\xE1"):
        return hint if hint in (".doc", ".ppt") else ".doc"
    if head.startswith(b"PK\x03\x04"):
        try:
            with zipfile.ZipFile(path) as archive:
                names = archive.namelist()
                if "mimetype" in names:
                    mime = archive.read("mimetype").decode("ascii", "ignore").strip()
                    return {"application/epub+zip": ".epub",
                            "application/vnd.oasis.opendocument.text": ".odt",
                            "application/vnd.oasis.opendocument.presentation": ".odp"}.get(mime, "")
                if any(n.startswith("word/") for n in names):
                    return ".docx"
                if any(n.startswith("ppt/") for n in names):
                    return ".pptx"
        except (zipfile.BadZipFile, OSError):
            return ""
    return ""


_PYPDF = None


def _pdf_pages(path):
    """Nombre de pages si pypdf est installé ; (None, avertissement) si le PDF n'est pas analysable.
    Un PDF que pypdf ne sait pas lire reste utilisable (PDF chiffré, légèrement atypique) : on le
    signale sans le rejeter. Seule une troncature évidente fait échouer la validation."""
    global _PYPDF
    if _PYPDF is None:
        try:
            import logging as _logging
            from pypdf import PdfReader  # optionnel
            _logging.getLogger("pypdf").setLevel(_logging.CRITICAL)
            _PYPDF = PdfReader
        except Exception:
            _PYPDF = False
    if not _PYPDF:
        return None, ""
    try:
        return len(_PYPDF(str(path), strict=False).pages), ""
    except Exception as exc:
        return None, f"PDF non analysable par pypdf ({type(exc).__name__}) : à ouvrir manuellement si doute"


def validate_document(path, ext, length_known=True):
    """-> (ok, note, pages). Vérifie signature, fin de fichier, structure ZIP, lisibilité PDF."""
    path = Path(path)
    size = path.stat().st_size
    if size == 0:
        return False, "fichier vide", None
    if ext == ".pdf":
        with open(path, "rb") as stream:
            if stream.read(5) != b"%PDF-":
                return False, "signature PDF absente", None
            stream.seek(max(0, size - 2048))
            tail = stream.read()
        if b"%%EOF" not in tail and not length_known:
            return False, "PDF probablement tronqué (pas de %%EOF)", None
        pages, warning = _pdf_pages(path)
        return True, warning, pages
    if ext in (".docx", ".pptx", ".epub", ".odt", ".odp"):
        try:
            with zipfile.ZipFile(path) as archive:
                bad = archive.testzip()
                if bad:
                    return False, f"archive corrompue ({bad})", None
        except zipfile.BadZipFile:
            return False, "archive ZIP invalide", None
        if detect_format(path) != ext:
            return False, f"contenu ne correspondant pas à {ext}", None
        return True, "", None
    if ext in (".doc", ".ppt"):
        ok = detect_format(path, ext) in (".doc", ".ppt")
        return ok, "" if ok else "signature Office absente", None
    return False, "format non géré", None


class HashIndex:
    """Empreintes SHA-256 des documents déjà présents (cache : on ne rehache que ce qui change)."""

    def __init__(self):
        self.entries = read_json(HASH_INDEX_FILE, {}) or {}
        self.by_hash = {}
        self._lock = threading.Lock()

    def scan(self):
        alive = {}
        for base in (DOCUMENTS, LIVRES, COURS):
            if not base.exists():
                continue
            for path in base.rglob("*"):
                if not path.is_file() or PARTS in path.parents or path.suffix.lower() not in DOC_EXTS:
                    continue
                rel = rel_posix(path)
                stat = path.stat()
                old = self.entries.get(rel)
                if old and old.get("size") == stat.st_size and old.get("mtime") == int(stat.st_mtime):
                    alive[rel] = old
                else:
                    try:
                        alive[rel] = {"size": stat.st_size, "mtime": int(stat.st_mtime), "sha256": sha256_file(path)}
                    except OSError:
                        continue
        self.entries = alive
        self.by_hash = {v["sha256"]: k for k, v in alive.items()}
        self.save()
        return len(alive)

    def lookup(self, digest):
        with self._lock:
            return self.by_hash.get(digest)

    def add(self, path, digest):
        rel = rel_posix(path)
        stat = Path(path).stat()
        with self._lock:
            self.entries[rel] = {"size": stat.st_size, "mtime": int(stat.st_mtime), "sha256": digest}
            self.by_hash[digest] = rel

    def save(self):
        with self._lock:
            write_json(HASH_INDEX_FILE, self.entries)


# ----------------------------------------------------------------------------
# Inventaire des documents (documents.jsonl / documents.csv)
# ----------------------------------------------------------------------------
CSV_FIELDS = [
    "title", "author", "url", "source_page", "format", "type_probable", "domain",
    "eligibilite", "etat", "status", "license", "license_proof", "license_source",
    "attribution", "rag_status", "usage_notes", "restriction", "file", "sha256", "size_mb",
    "pages", "duplicate_of", "error", "attempts", "first_seen", "downloaded_at",
]

_LEGACY_STATUS_FAIL = ("Échec", "Echec")


def _old_normalize_url(url):
    url, _ = urldefrag((url or "").strip())
    return url.rstrip(".,;)")


def _legacy_file_guess(rec):
    """L'ancien crawler nommait le fichier sha256(url)[:20] + extension, sans l'enregistrer."""
    digest = url_hash(_old_normalize_url(rec.get("url", "")))[:20]
    ext = rec.get("format") or doc_extension(rec.get("url", ""))
    if ext and not ext.startswith("."):
        ext = "." + ext
    if DOCUMENTS.exists() and ext:
        for path in DOCUMENTS.glob(f"*/{digest}{ext}"):
            return path
    return None


def normalize_doc(rec):
    """Met un enregistrement (ancien ou nouveau) au format courant, sans rien perdre."""
    url = rec.get("url", "")
    rec["doc_key"] = dedupe_key(url)
    ext = rec.get("format") or doc_extension(url)
    if ext and not ext.startswith("."):
        ext = "." + ext
    rec["format"] = ext or doc_extension(url)
    rec.setdefault("domain", host_of(url))
    rec.setdefault("first_seen", now_iso())
    if "type_probable" not in rec:
        rec["type_probable"] = rec.pop("category", None) or classify_resource(rec.get("title", ""), url)
    rec.pop("category", None)
    if "license_proof" not in rec and rec.get("license_proof_url"):
        rec["license_proof"] = rec["license_proof_url"]
    if rec.get("license", "") in ("À vérifier", "A verifier"):
        rec["license"] = ""
    legacy_status = rec.get("status", "")
    if not rec.get("etat"):
        rec["etat"] = "a_faire"
        if legacy_status.startswith(_LEGACY_STATUS_FAIL):
            rec["etat"], rec["error"], rec["attempts"] = "echec", legacy_status, 1
        elif legacy_status == "Téléchargé":
            guess = _legacy_file_guess(rec)
            if guess:
                rec["etat"], rec["file"] = "fait", rel_posix(guess)
    if rec.get("file") and not resolve_rel(rec["file"]).exists() and rec.get("etat") == "fait":
        rec["etat"] = "a_faire"
        rec.pop("file", None)
    return rec


def merge_doc(old, new):
    """Fusionne deux enregistrements du même document ; l'information la plus riche gagne."""
    merged = dict(old)
    for key, value in new.items():
        if value in (None, "", [], {}):
            continue
        if key in ("etat",) and old.get("etat") == "fait":
            continue
        if key in ("title", "source_page") and old.get(key) and not str(old[key]).startswith("Document lié"):
            continue
        merged[key] = value
    alts = set(old.get("alt_urls", [])) | set(new.get("alt_urls", []))
    for url in (old.get("url"), new.get("url")):
        if url and url != merged.get("url"):
            alts.add(url)
    if alts:
        merged["alt_urls"] = sorted(alts)[:10]
    return merged


def load_documents():
    docs = {}
    for rec in read_jsonl(DOCS_JSONL):
        if not rec.get("url"):
            continue
        rec = normalize_doc(rec)
        key = rec["doc_key"]
        if not key:
            continue
        docs[key] = merge_doc(docs[key], rec) if key in docs else rec
    return docs


def status_label(rec):
    etat, elig = rec.get("etat", ""), rec.get("eligibilite", "")
    if etat == "fait":
        return "Téléchargé"
    if etat == "doublon":
        return "Doublon de contenu ignoré"
    if etat in ("echec", "echec_definitif"):
        return f"Échec : {rec.get('error', '')}"
    if elig == "restreint":
        return f"Restreint : {rec.get('restriction', 'autorisation requise')}"
    if elig == "a_verifier":
        return "Licence à vérifier : non téléchargé"
    if elig == "detectee":
        return "Licence détectée sur la page : à confirmer"
    return "Prêt au téléchargement"


def save_documents(docs):
    items = []
    for rec in docs.values():
        rec["status"] = status_label(rec)
        items.append(rec)
    write_jsonl(DOCS_JSONL, items)
    tmp = DOCS_CSV.with_name(DOCS_CSV.name + ".tmp")
    with open(tmp, "w", newline="", encoding="utf-8-sig") as stream:
        writer = csv.DictWriter(stream, fieldnames=CSV_FIELDS, extrasaction="ignore")
        writer.writeheader()
        for rec in items:
            row = dict(rec)
            if isinstance(row.get("usage_notes"), list):
                row["usage_notes"] = " | ".join(row["usage_notes"])
            writer.writerow(row)
    os.replace(tmp, DOCS_CSV)


def html_to_markdown(soup):
    """Texte structuré (titres, listes, tableaux) d'une page HTML. Modifie le soupe : à appeler
    APRÈS avoir extrait les liens (la navigation est supprimée)."""
    root = soup.find("main") or soup.find("article") or soup.body or soup
    for tag in root(["script", "style", "nav", "footer", "header", "aside", "form", "noscript", "svg", "iframe"]):
        tag.decompose()
    lines, last = [], ""
    for element in root.find_all(["h1", "h2", "h3", "h4", "h5", "h6", "p", "li", "pre", "blockquote", "tr", "dt", "dd"]):
        if element.name in ("li", "blockquote") and element.find(["ul", "ol", "p", "table"]):
            continue
        if element.name == "tr":
            text = "| " + " | ".join(c.get_text(" ", strip=True) for c in element.find_all(["td", "th"])) + " |"
        else:
            text = element.get_text(" ", strip=True)
        if not text or text == last:
            continue
        last = text
        if re.fullmatch(r"h[1-6]", element.name):
            lines.append("\n" + "#" * int(element.name[1]) + " " + text)
        elif element.name == "li":
            lines.append("- " + text)
        else:
            lines.append(text)
    return "\n".join(lines).strip()


def probe_url(http, robots, url):
    """Sonde un lien sans extension (HEAD, sinon GET d'1 octet) : gratuit, aucun crédit Firecrawl.
    -> dict(ext, size, content_type) si c'est un document, sinon None."""
    allowed, _ = robots.check(url)
    if not allowed:
        return None
    response = None
    try:
        response = http.request("HEAD", url, retries=2, timeout=(10, 20))
        if response.status_code in (403, 405, 501) or response.status_code >= 400:
            response.close()
            response = http.request("GET", url, stream=True, retries=2, timeout=(10, 20),
                                    headers={"Range": "bytes=0-0", "Accept-Encoding": "identity"})
        if response.status_code >= 400:
            return None
        ctype = response.headers.get("Content-Type", "").split(";")[0].strip().lower()
        disposition = response.headers.get("Content-Disposition", "")
        ext = MIME_TO_EXT.get(ctype, "")
        match = re.search(r'filename\*?=(?:UTF-8\'\')?"?([^";]+)', disposition, re.I)
        if not ext and match:
            guess = Path(unquote(match.group(1))).suffix.lower()
            ext = guess if guess in DOC_EXTS else ""
        if not ext:
            return None
        total = response.headers.get("Content-Range", "")
        size = int(total.rsplit("/", 1)[-1]) if "/" in total and total.rsplit("/", 1)[-1].isdigit() \
            else int(response.headers.get("Content-Length") or 0)
        name = unquote(match.group(1)) if match else ""
        return {"ext": ext, "size": size, "content_type": ctype, "filename": name}
    except (requests.RequestException, ValueError):
        return None
    finally:
        if response is not None:
            response.close()
