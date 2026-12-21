"""
ELITE AI - CRAWLER DE DÉCOUVERTE (v2) - entrepreneuriat

Rôle : TROUVER les ressources et les inventorier. Il ne télécharge plus rien :
le téléchargement est fait, gratuitement et en direct, par
collecteur_entrepreneuriat_elargi.py à partir de l'inventaire produit ici.

Trois phases indépendantes et reprenables :
  search   : recherche Firecrawl (2 crédits / requête, résultats mis en cache 30 jours)
  explore  : exploration des pages par ordre de pertinence. Chaque page est lue
             d'abord en direct (GRATUIT). Firecrawl n'est utilisé que si la page
             a besoin d'un rendu JavaScript. Aucun contournement d'un refus 403.
  report   : bilan chiffré + liste des documents à vérifier (a_verifier.csv)

Commandes :  python crawler.py [run|search|explore|status] [options]
             python crawler.py --test          (petit essai mesuré)
             python crawler.py --dry-run       (aucun appel réseau, aucun crédit)
"""

import argparse
import csv
import heapq
import math
import os
import re
import sys
import time
from collections import Counter
from pathlib import Path
from urllib.parse import urljoin, urlparse

import requests
from bs4 import BeautifulSoup

from elite_commun import (
    LOGS, METADATA, MIME_TO_EXT, PAGES, ROOT, HttpClient, RobotsCache, RunLock, _in_prefix,
    canonical_url, cc_url_to_name, dedupe_key, doc_extension, ensure_dirs, evaluate_document,
    host_of, html_to_markdown, is_static_asset, load_approved, load_documents, load_registry, log,
    looks_like_download, merge_doc, normalize_doc, now_iso, probe_url, read_json, read_jsonl,
    resolve_rel, restricted_reason, save_documents, setup_logging, sha256_text, url_hash,
    write_json, write_jsonl,
)

try:
    from dotenv import load_dotenv
    load_dotenv(ROOT / ".env")
except Exception:  # python-dotenv absent : on lit la variable d'environnement seule
    pass

API_KEY = os.getenv("FIRECRAWL_API_KEY", "").strip()
FIRECRAWL_BASE = os.getenv("FIRECRAWL_API_URL", "https://api.firecrawl.dev/v2").rstrip("/")

PAGES_JSONL = METADATA / "pages.jsonl"
SEARCH_CACHE_FILE = METADATA / "search_cache.json"
FRONTIER_FILE = METADATA / "frontier.json"
TO_CHECK_CSV = METADATA / "a_verifier.csv"

# --------------------------------------------------------------------------
# Réglages (modifiables aussi en ligne de commande)
# --------------------------------------------------------------------------
MAX_DEPTH = 3
MAX_NEW_PAGES = 40            # nouvelles pages lues par exécution (le cache local ne compte pas)
MAX_PAGES_PER_HOST = 25
MAX_NEW_QUERIES = 12          # nouvelles requêtes Firecrawl Search par exécution
MAX_CREDITS = 60              # plafond de crédits Firecrawl par exécution (estimation)
SEARCH_LIMIT = 10             # 2 crédits par bloc de 10 résultats : autant demander 10 que 5
SEARCH_CACHE_DAYS = 30
EARLY_STOP_PAGES = 6          # un site qui n'a donné aucun document après N pages est abandonné
MIN_LINK_SCORE = 0            # score minimal pour mettre un lien dans la file
MAX_PROBES_PER_PAGE = 8
MAX_PROBES_PER_RUN = 80
MAX_PAGE_BYTES = 3 * 1024 * 1024
DELAY_SECONDS = 1.5

# Requêtes déjà en cache en premier (0 crédit), puis nouvelles requêtes.
# Elles couvrent tout l'entrepreneuriat, en français et en anglais.
_EXCL = " -site:researchgate.net -site:scribd.com -site:slideshare.net"
QUERIES = [
    "cours entrepreneuriat PDF université",
    "support de formation création entreprise PDF",
    "exercices entrepreneuriat corrigés PDF",
    "business plan cours PowerPoint",
    "étude de marché travaux pratiques PDF",
    "gestion financière entrepreneur cours PDF",
    "entrepreneuriat formation Côte d'Ivoire PDF",
    "entrepreneuriat Afrique francophone cours PDF",
] + [q + _EXCL for q in (
    "open textbook entrepreneurship Creative Commons PDF",
    "entrepreneurship course syllabus lecture notes university PDF",
    "manuel libre entrepreneuriat licence Creative Commons",
    "business model canvas guide cours pdf",
    "lean startup validation client cours pdf",
    "financement création d'entreprise guide pratique pdf",
    "guide du créateur d'entreprise OHADA pdf",
    "marketing pour entrepreneurs startups course materials PDF",
    "entrepreneuriat social innovation sociale cours pdf",
    "small business management open educational resources",
    "gestion de PME support de cours pdf",
    "entrepreneuriat féminin guide formation pdf",
    "innovation design thinking entrepreneurs course pdf",
    "startup funding pitch investors course materials",
    "études de cas entrepreneuriat Afrique pdf",
    "entrepreneurship teaching resources instructor guide exercises",
    "oercommons entrepreneurship course",
    "entrepreneuriat ouvrage libre accès bibliothèque numérique pdf",
)]

EXTRA_SEEDS = [
    "https://pressbooks.bccampus.ca/entrepreneurship/",
    "https://pressbooks.atlanticoer-relatlantique.ca/businessplan/",
    "https://wtcs.pressbooks.pub/innovativebusinessmindset/",
    "https://e-courseware.cirep.ac.cd/wp-content/uploads/2024/03/Unite-II-Creation-dentreprises.pdf",
]

# --------------------------------------------------------------------------
# Score de pertinence d'un lien (gratuit) : on explore d'abord ce qui mène à des fichiers
# --------------------------------------------------------------------------
POSITIVE = {
    "pdf": 3, "epub": 3, "docx": 2, "pptx": 2, "ppt": 1, "download": 3, "telecharg": 3,
    "syllabus": 3, "manuel": 3, "textbook": 3, "toolkit": 2, "handbook": 2, "ebook": 2,
    "cours": 2, "course": 2, "lecon": 2, "lesson": 2, "chapitre": 2, "chapter": 2, "module": 2,
    "guide": 2, "exercice": 2, "exercise": 2, "corrige": 2, "ressource": 2, "resource": 2,
    "oer": 2, "book": 2, "livre": 2, "support": 1, "open": 1, "library": 1, "bibliotheque": 1,
    "publication": 1, "formation": 1, "training": 1, "entrepreneur": 2, "entreprise": 1,
    "business": 1, "startup": 1, "creation": 1, "read": 1, "teaching": 1, "instructor": 1,
}
NEGATIVE = {
    "login": -6, "signin": -6, "sign-in": -6, "register": -4, "inscription": -3, "cart": -6,
    "panier": -6, "checkout": -6, "privacy": -5, "confidentialite": -5, "cookie": -5,
    "mentions-legales": -5, "terms": -4, "conditions-generales": -4, "contact": -3,
    "/tag/": -3, "/author/": -3, "/feed": -6, "wp-json": -6, "replytocom": -6, "/share": -4,
    "facebook.com": -8, "twitter.com": -8, "linkedin.com": -8, "instagram.com": -8,
    "youtube.com": -6, "calendar": -3, "event": -2, "shop": -3, "boutique": -3, "?s=": -4,
    "/search": -3, "sitemap": -3, "print": -2, "mailto": -9,
}


def keyword_score(text):
    text = re.sub(r"[^a-z0-9/?=.\-: ]", "", (text or "").lower().replace("é", "e").replace("è", "e")
                  .replace("ç", "c").replace("à", "a").replace("ê", "e"))
    score = 0
    for word, value in POSITIVE.items():
        if word in text:
            score += value
    for word, value in NEGATIVE.items():
        if word in text:
            score += value
    return max(-10, min(score, 14))


# --------------------------------------------------------------------------
# Lecture d'une page HTML (gratuit)
# --------------------------------------------------------------------------
def extract_html(raw, final_url):
    """-> dict(title, description, markdown, links[(url, texte)], license_hint, needs_render)."""
    soup = BeautifulSoup(raw, "html.parser")
    title = (soup.title.get_text(" ", strip=True) if soup.title else "") or ""
    og = soup.find("meta", attrs={"property": "og:title"})
    if not title and og:
        title = og.get("content", "")
    desc_tag = soup.find("meta", attrs={"name": "description"})
    description = desc_tag.get("content", "") if desc_tag else ""

    base_tag = soup.find("base", href=True)
    base = urljoin(final_url, base_tag["href"]) if base_tag else final_url

    links, seen = [], set()

    def add(href, text=""):
        if not href or href.startswith(("#", "mailto:", "javascript:", "tel:", "data:")):
            return
        absolute = canonical_url(urljoin(base, href.strip()))
        if absolute and absolute not in seen:
            seen.add(absolute)
            links.append((absolute, re.sub(r"\s+", " ", text or "").strip()[:200]))

    for meta in soup.find_all("meta", attrs={"name": "citation_pdf_url"}):  # dépôts universitaires
        add(meta.get("content", ""), "PDF (citation_pdf_url)")
    for tag in soup.find_all("link", href=True):
        if (tag.get("type") or "").lower() in MIME_TO_EXT:
            add(tag["href"], title)
    for anchor in soup.find_all("a", href=True):
        add(anchor["href"], anchor.get_text(" ", strip=True) or anchor.get("title", ""))

    license_hint = ""
    for tag in soup.find_all(["a", "link"], rel=True):
        rel = tag.get("rel")
        rel = [rel] if isinstance(rel, str) else rel
        if "license" in [r.lower() for r in rel]:
            license_hint = cc_url_to_name(tag.get("href", "")) or license_hint
    if not license_hint:
        for tag in soup.find_all("a", href=re.compile(r"creativecommons\.org/(licenses|publicdomain)/", re.I)):
            license_hint = cc_url_to_name(tag["href"])
            if license_hint:
                break
    if not license_hint:
        match = re.search(r'"license"\s*:\s*"(https?://[^"]*creativecommons[^"]+)"', raw.decode("utf-8", "ignore"))
        license_hint = cc_url_to_name(match.group(1)) if match else ""

    scripts = len(soup.find_all("script"))
    markdown = html_to_markdown(soup)
    needs_render = len(markdown) < 300 and (scripts >= 5 or not links)
    return {"title": title.strip(), "description": description.strip(), "markdown": markdown,
            "links": links, "license_hint": license_hint, "needs_render": needs_render}


def links_from_markdown(markdown, page_url):
    """Liens d'une page déjà en cache (aucun appel réseau)."""
    found, out = set(), []
    candidates = re.findall(r"\]\((https?://[^)\s]+|/[^)\s]+)", markdown or "")
    candidates += re.findall(r"https?://[^\s<>\]\)\"']+", markdown or "")
    for item in candidates:
        absolute = canonical_url(urljoin(page_url, item))
        if absolute and absolute not in found:
            found.add(absolute)
            out.append((absolute, ""))
    return out


def pick_title(text, url, page_title):
    generic = {"pdf", "download", "télécharger", "telecharger", "lien", "link", "here", "ici", "epub", "docx"}
    text = (text or "").strip()
    if len(text) >= 4 and text.lower() not in generic:
        return text
    name = Path(urlparse(url).path).stem.replace("-", " ").replace("_", " ").strip()
    if len(name) >= 4:
        return name
    return f"Document lié depuis : {page_title or 'page'}"


# --------------------------------------------------------------------------
# Client Firecrawl (utilisé en dernier recours)
# --------------------------------------------------------------------------
class Firecrawl:
    def __init__(self, http, key):
        self.http, self.key = http, key
        self.disabled = not key
        self.credits_estimated = 0
        self.calls = Counter()
        self.headers = {"Authorization": f"Bearer {key}", "Content-Type": "application/json"} if key else {}

    @property
    def available(self):
        return not self.disabled

    def _post(self, path, body):
        if self.disabled:
            return None
        try:
            response = self.http.request("POST", FIRECRAWL_BASE + path, headers=self.headers,
                                         json=body, timeout=(15, 120), retries=4)
        except requests.RequestException as exc:
            log.warning("Firecrawl injoignable : %s", exc)
            return None
        if response.status_code in (401, 403):
            log.error("Firecrawl refuse la clé API (HTTP %s) : appels Firecrawl désactivés.", response.status_code)
            self.disabled = True
        elif response.status_code == 402:
            log.error("Crédits Firecrawl épuisés (HTTP 402) : appels Firecrawl désactivés pour cette exécution.")
            self.disabled = True
        elif response.status_code != 200:
            log.warning("Firecrawl %s : HTTP %s", path, response.status_code)
            return None
        try:
            return response.json()
        except ValueError:
            return None

    def balance(self):
        """Crédits restants (point d'accès GET /team/credit-usage) ou None."""
        if self.disabled:
            return None
        try:
            response = self.http.request("GET", FIRECRAWL_BASE + "/team/credit-usage",
                                         headers=self.headers, retries=2, timeout=(10, 30))
            if response.status_code == 200:
                return response.json().get("data", {}).get("remainingCredits")
        except (requests.RequestException, ValueError):
            pass
        return None

    def search(self, query, limit=SEARCH_LIMIT):
        payload = self._post("/search", {"query": query, "limit": limit})
        if payload is None:
            return None
        self.calls["search"] += 1
        self.credits_estimated += 2 * math.ceil(limit / 10)
        data = payload.get("data", {})
        if isinstance(data, dict):
            return data.get("web", []) or data.get("results", []) or []
        return data if isinstance(data, list) else []

    def scrape(self, url):
        # parsers: [] = si l'URL est finalement un PDF, 1 crédit forfaitaire (et non 1 par page de PDF).
        payload = self._post("/scrape", {"url": url, "formats": ["markdown", "links"],
                                         "parsers": [], "timeout": 60000})
        if payload is None:
            return None
        self.calls["scrape"] += 1
        self.credits_estimated += 1
        return payload.get("data", {}) or {}


# --------------------------------------------------------------------------
# Le crawler
# --------------------------------------------------------------------------
class Crawler:
    def __init__(self, args):
        self.args = args
        self.http = HttpClient(delay=args.delay)
        self.robots = RobotsCache(self.http)
        self.firecrawl = Firecrawl(self.http, "" if args.no_firecrawl else API_KEY)
        self.metrics = Counter()
        self.frontier = {}
        self.hosts = {}
        self.pages = {}
        self.docs = {}
        self.content_hashes = {}
        self.registry = load_registry()
        self.approved = load_approved()
        self.heap, self.seq = [], 0
        self.credits_before = self.credits_after = None
        self.dry = args.dry_run

    # ---------------- état ----------------
    def load_state(self):
        self.docs = load_documents()
        for rec in self.docs.values():
            evaluate_document(rec, self.registry, self.approved)
        for rec in read_jsonl(PAGES_JSONL):
            key = canonical_url(rec.get("url", ""))
            if key:
                self.pages[key] = rec
        self.metrics["pages_cache_local"] = len(self.pages)
        stored = read_json(FRONTIER_FILE, {}) or {}
        self.frontier = stored.get("entries", {})
        self.hosts = stored.get("hosts", {})

    def save_state(self):
        if self.dry:
            return
        write_json(FRONTIER_FILE, {"version": 2, "saved": now_iso(), "entries": self.frontier, "hosts": self.hosts})
        write_jsonl(PAGES_JSONL, list(self.pages.values()))
        save_documents(self.docs)

    def page_file(self, rec):
        if rec.get("content_file"):
            return PAGES / rec["content_file"]
        if rec.get("file"):
            return resolve_rel(rec["file"])
        return None

    def webbook_prefix(self, url):
        for row in self.registry:
            if row.get("kind") == "webbook" and _in_prefix(canonical_url(url), row["prefix"]):
                return row
        return None

    # ---------------- file d'exploration ----------------
    def push(self, url, depth, root_host, score, origin):
        """Ajoute une page à explorer (une seule fois, quelle que soit la variante d'URL)."""
        key = canonical_url(url)
        if not key or is_static_asset(key):
            return None
        entry = self.frontier.get(key)
        if entry:
            if entry["state"] == "queued" and score > entry["score"]:
                entry["score"] = score
            return None
        if key in self.pages:
            return None
        reason = restricted_reason(key)
        if reason:
            self.frontier[key] = {"url": key, "depth": depth, "root_host": root_host, "score": score,
                                  "state": "skipped", "reason": reason, "origin": origin}
            self.metrics["pages_restreintes_ignorees"] += 1
            return None
        if self.webbook_prefix(key):
            self.frontier[key] = {"url": key, "depth": depth, "root_host": root_host, "score": score,
                                  "state": "skipped", "origin": origin,
                                  "reason": "ressource web gérée gratuitement par le collecteur"}
            self.metrics["pages_webbook_ignorees"] += 1
            return None
        self.frontier[key] = {"url": key, "depth": depth, "root_host": root_host, "score": score,
                              "state": "queued", "origin": origin, "attempts": 0}
        self.metrics["pages_mises_en_file"] += 1
        self._heap_push(key)
        return key

    def _heap_push(self, key):
        entry = self.frontier[key]
        self.seq += 1
        heapq.heappush(self.heap, (-entry["score"], entry["depth"], self.seq, key))

    # ---------------- documents ----------------
    def register_document(self, url, text, source_page, page_title, page_host, license_hint="", size=0, ext=""):
        key = dedupe_key(url)
        if not key:
            return False
        canon = canonical_url(url)
        data = {
            "title": pick_title(text, canon, page_title), "url": canon, "source_page": source_page,
            "format": ext or doc_extension(canon), "domain": host_of(canon),
            "size_hint_mb": round(size / 1048576, 2) if size else "",
        }
        if license_hint:
            data["license_hint"] = license_hint
            data["license_hint_same_host"] = host_of(canon) == page_host
        is_new = key not in self.docs
        if is_new:
            rec = normalize_doc(dict(data))
            self.docs[key] = rec
            self.metrics["documents_nouveaux"] += 1
        else:
            rec = merge_doc(self.docs[key], data)
            self.docs[key] = rec
            self.metrics["documents_deja_connus"] += 1
        evaluate_document(rec, self.registry, self.approved)
        return is_new

    def process_links(self, page_url, depth, root_host, links, license_hint, page_title):
        page_host = host_of(page_url)
        docs_found, probes, external = 0, 0, 0
        for url, text in links:
            self.metrics["liens_vus"] += 1
            if is_static_asset(url):
                continue
            ext = doc_extension(url)
            if ext:
                self.register_document(url, text, page_url, page_title, page_host, license_hint, ext=ext)
                docs_found += 1
                continue
            if looks_like_download(url):
                if (probes < MAX_PROBES_PER_PAGE and self.metrics["sondes"] < MAX_PROBES_PER_RUN
                        and not restricted_reason(url) and not self.dry):
                    probes += 1
                    self.metrics["sondes"] += 1
                    info = probe_url(self.http, self.robots, url)
                    if info:
                        if info.get("filename") and not text:
                            text = Path(info["filename"]).stem
                        self.register_document(url, text, page_url, page_title, page_host, license_hint,
                                               size=info["size"], ext=info["ext"])
                        docs_found += 1
                continue
            if depth + 1 > self.args.max_depth:
                continue
            same_host = host_of(url) == root_host
            score = keyword_score(url + " " + text)
            if same_host:
                self.push(url, depth + 1, root_host, score + 1 - 0.5 * depth, "lien")
            elif score >= 5 and external < 5:  # sortie vers un autre site seulement si très prometteur
                external += 1
                self.push(url, depth + 1, host_of(url), score - 1 - 0.5 * depth, "lien_externe")
        return docs_found

    # ---------------- bootstrap : relire le cache local, 0 crédit ----------------
    def bootstrap(self):
        legacy_new = 0
        for key, rec in list(self.pages.items()):
            entry = self.frontier.get(key)
            if entry and entry.get("expanded"):
                continue
            path = self.page_file(rec)
            if not path or not path.exists():
                continue
            markdown = path.read_text(encoding="utf-8", errors="replace")
            depth = rec.get("depth") if isinstance(rec.get("depth"), int) else 1
            root_host = host_of(key)
            entry = self.frontier.setdefault(key, {"url": key, "depth": depth, "root_host": root_host,
                                                    "score": 0, "state": "done", "origin": "legacy"})
            entry["state"] = "done"
            entry["expanded"] = True
            if len(markdown.strip()) < 100:
                entry["state"], entry["reason"] = "dead", "contenu vide (page déjà collectée sans texte)"
                self.metrics["pages_vides_historiques"] += 1
                continue
            digest = sha256_text(re.sub(r"\s+", " ", markdown))
            rec["content_sha256"] = digest
            if digest in self.content_hashes:
                rec["duplicate_of"] = self.content_hashes[digest]
                self.metrics["pages_doublons_historiques"] += 1
                continue
            self.content_hashes[digest] = key
            if restricted_reason(key) or self.webbook_prefix(key):
                continue
            legacy_new += 1
            self.process_links(key, depth, root_host, links_from_markdown(markdown, key), "", rec.get("title", ""))
        if legacy_new:
            log.info("Cache local relu : %d pages déjà collectées réexploitées pour retrouver liens et documents (0 crédit).", legacy_new)
        for seed in self.args.seed or EXTRA_SEEDS:
            if doc_extension(seed):
                self.register_document(seed, "", "", "seed", host_of(seed), ext=doc_extension(seed))
            else:
                self.push(seed, 0, host_of(seed), 8, "seed")

    # ---------------- phase 1 : recherche ----------------
    def phase_search(self):
        cache = read_json(SEARCH_CACHE_FILE, {}) or {}
        queries = self.args.query or QUERIES
        fresh = new_calls = 0
        for query in queries:
            cached = cache.get(query)
            age_ok = cached and time.time() - cached.get("timestamp", 0) < SEARCH_CACHE_DAYS * 86400
            if age_ok and not self.args.refresh_search:
                results = cached.get("results", [])
                self.metrics["recherches_en_cache"] += 1
            elif self.dry:
                self.metrics["recherches_a_faire"] += 1
                continue
            elif (new_calls >= self.args.max_queries or not self.firecrawl.available
                  or self.firecrawl.credits_estimated + 2 > self.args.max_credits):
                self.metrics["recherches_reportees"] += 1
                continue
            else:
                log.info("Recherche Firecrawl : %s", query)
                results = self.firecrawl.search(query)
                if results is None:
                    continue
                new_calls += 1
                self.metrics["recherches_firecrawl"] += 1
                cache[query] = {"timestamp": time.time(), "results": results}
                write_json(SEARCH_CACHE_FILE, cache)
            for result in results:
                if isinstance(result, dict):
                    fresh += self._ingest_search_result(result, query)
        log.info("Recherche : %d en cache, %d nouvelles, %d reportées (budget), %d à faire (dry-run) ; %d nouveaux liens exploitables.",
                 self.metrics["recherches_en_cache"], self.metrics["recherches_firecrawl"],
                 self.metrics["recherches_reportees"], self.metrics["recherches_a_faire"], fresh)

    def _ingest_search_result(self, result, query):
        url = canonical_url(result.get("url", ""))
        if not url:
            return 0
        title = result.get("title") or ""
        relevance = keyword_score(f"{title} {result.get('description', '')} {url}")
        if doc_extension(url):
            return int(self.register_document(url, title, "recherche : " + query, "", host_of(url), ext=doc_extension(url)))
        return int(bool(self.push(url, 0, host_of(url), 5 + relevance, "recherche")))

    # ---------------- phase 2 : exploration ----------------
    def fetch_direct(self, url):
        try:
            response = self.http.request("GET", url, stream=True, timeout=(15, 30), retries=3,
                                         headers={"Accept": "text/html,application/xhtml+xml;q=0.9,*/*;q=0.4"})
        except requests.RequestException as exc:
            return {"outcome": "transient", "error": str(exc)[:200]}
        with response:
            code = response.status_code
            if code in (401, 403):
                return {"outcome": "refused", "http": code}
            if code in (404, 410):
                return {"outcome": "gone", "http": code}
            if code == 429 or code >= 500:
                return {"outcome": "transient", "http": code}
            if code >= 400:
                return {"outcome": "gone", "http": code}
            ctype = response.headers.get("Content-Type", "").split(";")[0].strip().lower()
            if ctype in MIME_TO_EXT:
                return {"outcome": "document", "ext": MIME_TO_EXT[ctype], "url": response.url}
            if ctype and "html" not in ctype and "xml" not in ctype:
                return {"outcome": "skip", "error": f"type {ctype}"}
            raw = b""
            for chunk in response.iter_content(65536):
                raw += chunk
                if len(raw) > MAX_PAGE_BYTES:
                    break
            final = response.url
        page = extract_html(raw, final)
        page.update(outcome="html", method="direct", http=200)
        return page

    def fetch_firecrawl(self, url):
        data = self.firecrawl.scrape(url)
        if data is None:
            return None
        meta = data.get("metadata", {}) or {}
        if isinstance(meta.get("statusCode"), int) and meta["statusCode"] >= 400:
            return {"outcome": "gone", "http": meta["statusCode"]}
        links = []
        for item in data.get("links", []) or []:
            href = item.get("url") if isinstance(item, dict) else item
            absolute = canonical_url(urljoin(url, href or ""))
            if absolute:
                links.append((absolute, ""))
        links += links_from_markdown(data.get("markdown", ""), url)
        return {"outcome": "html", "method": "firecrawl", "http": meta.get("statusCode", 200),
                "title": meta.get("title") or "", "description": meta.get("description") or "",
                "markdown": data.get("markdown", "") or "", "links": links, "license_hint": "",
                "needs_render": False}

    def set_state(self, key, state, reason=""):
        entry = self.frontier[key]
        entry["state"] = state
        if reason:
            entry["reason"] = reason

    def phase_explore(self):
        self.heap = []
        for key, entry in self.frontier.items():
            if entry["state"] == "queued":
                self._heap_push(key)
        planned = []
        new_fetches = 0
        while self.heap:
            _, _, _, key = heapq.heappop(self.heap)
            entry = self.frontier.get(key)
            if not entry or entry["state"] != "queued":
                continue
            host = host_of(key)
            stats = self.hosts.setdefault(host, {"fetched": 0, "docs": 0})
            if stats.get("stopped"):
                self.set_state(key, "skipped", "site abandonné : aucun document trouvé après %d pages" % EARLY_STOP_PAGES)
                self.metrics["pages_sites_abandonnes"] += 1
                continue
            if entry["depth"] > self.args.max_depth or entry["score"] < MIN_LINK_SCORE and entry.get("origin") != "seed":
                self.set_state(key, "skipped", "pertinence insuffisante ou trop profond")
                self.metrics["pages_peu_pertinentes"] += 1
                continue
            if stats["fetched"] >= self.args.per_host:
                continue  # reste en file pour la prochaine exécution
            if new_fetches >= self.args.max_pages:
                break
            if self.dry:
                planned.append((entry["score"], entry["depth"], key))
                new_fetches += 1
                continue
            allowed, why = self.robots.check(key)
            if not allowed:
                if why == "robots_indetermine":
                    entry["attempts"] = entry.get("attempts", 0) + 1
                    self.metrics["pages_robots_indetermine"] += 1
                else:
                    self.set_state(key, "dead", "robots.txt : " + why)
                    self.metrics["pages_refusees_robots"] += 1
                continue

            new_fetches += 1
            log.info("[%d/%d] score %.1f profondeur %d : %s", new_fetches, self.args.max_pages,
                     entry["score"], entry["depth"], key)
            result = self.fetch_direct(key)
            if result["outcome"] == "html" and result["needs_render"]:
                if self.firecrawl.available and self.firecrawl.credits_estimated + 1 <= self.args.max_credits:
                    log.info("   page à rendu JavaScript : repli sur Firecrawl (1 crédit)")
                    rendered = self.fetch_firecrawl(key)
                    if rendered and rendered["outcome"] == "html":
                        result = rendered
                else:
                    self.metrics["pages_rendu_js_non_traitees"] += 1
            self._handle_result(key, entry, stats, result)
            if new_fetches % 3 == 0:
                self.save_state()

        if self.dry:
            log.info("DRY-RUN : %d pages seraient lues (les meilleures d'abord) :", len(planned))
            for score, depth, key in planned[:15]:
                log.info("   score %.1f profondeur %d  %s", score, depth, key)
        return new_fetches

    def _handle_result(self, key, entry, stats, result):
        outcome = result["outcome"]
        if outcome == "document":
            self.register_document(result.get("url", key), "", "", "", host_of(key), ext=result["ext"])
            self.set_state(key, "done", "c'était un document")
            return
        if outcome == "refused":
            self.set_state(key, "dead", f"accès refusé (HTTP {result['http']}) : non contourné")
            self.metrics["pages_acces_refuse"] += 1
            return
        if outcome in ("gone", "skip"):
            self.set_state(key, "dead", result.get("error") or f"HTTP {result.get('http')}")
            self.metrics["pages_introuvables"] += 1
            return
        if outcome == "transient":
            entry["attempts"] = entry.get("attempts", 0) + 1
            if entry["attempts"] >= 3:
                self.set_state(key, "dead", "échecs répétés : " + str(result.get("error") or result.get("http")))
            self.metrics["pages_erreur_temporaire"] += 1
            return

        markdown, links = result["markdown"], result["links"]
        stats["fetched"] += 1
        self.metrics["pages_lues_" + result["method"]] += 1
        if len(markdown.strip()) < 100 and not links:
            self.set_state(key, "dead", "contenu vide")
            self.metrics["pages_vides"] += 1
            return
        digest = sha256_text(re.sub(r"\s+", " ", markdown))
        record = {
            "title": result["title"] or "Page sans titre", "url": key, "depth": entry["depth"],
            "resource_type": "web_page", "content_file": url_hash(key) + ".md",
            "description": result["description"], "status": "Page collectée - droits à vérifier",
            "collected_at": now_iso(), "method": result["method"], "content_sha256": digest,
            "license_hint": result["license_hint"], "links_found": len(links),
        }
        if digest in self.content_hashes:
            record["duplicate_of"] = self.content_hashes[digest]
            record.pop("content_file")
            self.pages[key] = record
            self.set_state(key, "done", "contenu identique à " + self.content_hashes[digest])
            self.metrics["pages_doublons"] += 1
            return
        self.content_hashes[digest] = key
        (PAGES / record["content_file"]).write_text(markdown, encoding="utf-8")
        found = self.process_links(key, entry["depth"], entry["root_host"], links,
                                   result["license_hint"], record["title"])
        record["documents_found"] = found
        self.pages[key] = record
        entry["expanded"] = True
        self.set_state(key, "done")
        stats["docs"] += found
        if found:
            self.metrics["pages_avec_documents"] += 1
        if stats["fetched"] >= EARLY_STOP_PAGES and stats["docs"] == 0:
            stats["stopped"] = True
            log.info("   %s : %d pages sans aucun document, site abandonné.", host_of(key), stats["fetched"])

    # ---------------- bilan ----------------
    def write_to_check(self):
        rows = []
        actions = {
            "a_verifier": "Vérifier la licence sur la page source, puis ajouter une ligne dans sources_autorisees.csv "
                          "(ou l'URL dans approved_downloads.txt)",
            "detectee": "Confirmer la licence détectée : l'ajouter au registre, ou lancer le collecteur avec --inclure-licences-detectees",
            "restreint": "Autorisation du titulaire requise (notamment pour un usage IA) ou ignorer",
        }
        for rec in self.docs.values():
            if rec.get("etat") in ("fait", "doublon") or rec.get("eligibilite") == "autorise":
                continue
            rows.append({
                "eligibilite": rec.get("eligibilite", ""), "title": rec.get("title", ""), "url": rec.get("url", ""),
                "source_page": rec.get("source_page", ""), "domain": rec.get("domain", ""),
                "format": rec.get("format", ""),
                "licence_detectee": rec.get("license_hint", "") if rec.get("license_hint_same_host") else "",
                "motif": rec.get("restriction", ""), "taille_mo": rec.get("size_hint_mb", ""),
                "action_suggeree": actions.get(rec.get("eligibilite"), ""),
            })
        rows.sort(key=lambda r: (r["eligibilite"], r["domain"]))
        if self.dry:
            return len(rows)
        with open(TO_CHECK_CSV, "w", newline="", encoding="utf-8-sig") as stream:
            writer = csv.DictWriter(stream, fieldnames=list(rows[0].keys()) if rows else ["url"])
            writer.writeheader()
            writer.writerows(rows)
        return len(rows)

    def report(self, started):
        m = self.metrics
        by_elig = Counter(r.get("eligibilite", "?") for r in self.docs.values())
        queued = sum(1 for e in self.frontier.values() if e["state"] == "queued")
        measured = None
        if self.credits_before is not None and self.credits_after is not None:
            measured = self.credits_before - self.credits_after
        to_check = self.write_to_check()
        summary = {
            "date": now_iso(), "duree_s": round(time.time() - started), "mode": "dry-run" if self.dry else
            ("test" if self.args.test else "normal"),
            "pages_lues_en_direct_gratuit": m["pages_lues_direct"],
            "pages_lues_avec_firecrawl": m["pages_lues_firecrawl"],
            "pages_deja_en_cache_local_reexploitees": m["pages_cache_local"],
            "pages_doublons_de_contenu": m["pages_doublons"] + m["pages_doublons_historiques"],
            "pages_refus_ou_introuvables": m["pages_acces_refuse"] + m["pages_introuvables"] + m["pages_refusees_robots"],
            "pages_ignorees_plateformes_restreintes": m["pages_restreintes_ignorees"],
            "pages_ignorees_webbook_gratuit": m["pages_webbook_ignorees"],
            "pages_restantes_en_file": queued,
            "documents_identifies_au_total": len(self.docs),
            "documents_nouveaux_cette_fois": m["documents_nouveaux"],
            "documents_revus_doublons_d_url": m["documents_deja_connus"],
            "documents_autorises_a_telecharger": by_elig["autorise"],
            "documents_licence_detectee": by_elig["detectee"],
            "documents_licence_a_verifier": by_elig["a_verifier"],
            "documents_restreints": by_elig["restreint"],
            "recherches_firecrawl": m["recherches_firecrawl"], "recherches_en_cache": m["recherches_en_cache"],
            "recherches_restant_a_faire": m["recherches_a_faire"] + m["recherches_reportees"],
            "sondes_gratuites_liens_sans_extension": m["sondes"],
            "credits_firecrawl_estimes": self.firecrawl.credits_estimated,
            "credits_firecrawl_mesures_avant_apres": measured,
            "statistiques_http": dict(self.http.stats),
        }
        if not self.dry:
            write_json(LOGS / f"rapport_crawler_{time.strftime('%Y%m%d_%H%M%S')}.json", summary)
        log.info("=" * 60)
        log.info("BILAN DU CRAWLER%s", " (DRY-RUN : rien n'a été appelé)" if self.dry else "")
        for key, value in summary.items():
            if key not in ("date", "statistiques_http"):
                log.info("  %-48s %s", key, value)
        log.info("  %-48s %s", "statistiques_http", summary["statistiques_http"])
        log.info("  Documents à examiner ou à autoriser : %d  ->  %s", to_check, TO_CHECK_CSV)
        if not self.dry and measured is None:
            log.info("  (Mesure des crédits indisponible : le chiffre estimé compte 1 crédit/page Firecrawl, 2/recherche.)")
        log.info("=" * 60)
        return summary


def show_status(crawler):
    states = Counter(e["state"] for e in crawler.frontier.values())
    by_elig = Counter(r.get("eligibilite", "?") for r in crawler.docs.values())
    by_etat = Counter(r.get("etat", "?") for r in crawler.docs.values())
    cache = read_json(SEARCH_CACHE_FILE, {}) or {}
    pending = [q for q in QUERIES if q not in cache]
    print(f"Pages : {len(crawler.pages)} collectées | file : {dict(states)}")
    print(f"Documents : {len(crawler.docs)} | éligibilité : {dict(by_elig)} | état : {dict(by_etat)}")
    print(f"Recherches : {len(QUERIES) - len(pending)}/{len(QUERIES)} déjà en cache ; {len(pending)} à faire "
          f"(~{2 * len(pending)} crédits)")
    print(f"Clé Firecrawl : {'présente' if API_KEY else 'absente (mode 100 % gratuit)'}")


def parse_args():
    p = argparse.ArgumentParser(description="Crawler de découverte Elite AI")
    p.add_argument("command", nargs="?", default="run", choices=["run", "search", "explore", "status"])
    p.add_argument("--test", action="store_true", help="petit essai mesuré (8 pages, 2 recherches, 10 crédits max)")
    p.add_argument("--dry-run", action="store_true", help="aucun appel réseau : montre ce qui serait fait")
    p.add_argument("--max-pages", type=int, default=MAX_NEW_PAGES, help="nouvelles pages lues par exécution")
    p.add_argument("--max-queries", type=int, default=MAX_NEW_QUERIES, help="nouvelles recherches Firecrawl")
    p.add_argument("--max-credits", type=int, default=MAX_CREDITS, help="plafond de crédits Firecrawl (estimé)")
    p.add_argument("--max-depth", type=int, default=MAX_DEPTH)
    p.add_argument("--per-host", type=int, default=MAX_PAGES_PER_HOST, help="pages max par site et par exécution")
    p.add_argument("--delay", type=float, default=DELAY_SECONDS, help="secondes minimum entre deux requêtes au même site")
    p.add_argument("--query", action="append", help="requête de recherche supplémentaire (répétable)")
    p.add_argument("--seed", action="append", help="URL de départ (répétable) ; remplace les graines par défaut")
    p.add_argument("--refresh-search", action="store_true", help="ignorer le cache des recherches")
    p.add_argument("--no-firecrawl", action="store_true", help="mode 100 %% gratuit : ni recherche ni repli Firecrawl")
    p.add_argument("--reset-frontier", action="store_true", help="vider la file d'exploration (pas les pages ni les documents)")
    p.add_argument("--force-unlock", action="store_true")
    args = p.parse_args()
    if args.test:
        args.max_pages, args.max_queries, args.max_credits, args.per_host = 8, 2, 10, 4
    return args


def main():
    args = parse_args()
    ensure_dirs()
    setup_logging("crawler")
    started = time.time()
    with RunLock("crawler", force=args.force_unlock):
        crawler = Crawler(args)
        if args.reset_frontier and not args.dry_run:
            (METADATA / "frontier.json").unlink(missing_ok=True)
        crawler.load_state()
        if args.command == "status":
            show_status(crawler)
            return 0
        if not API_KEY and not args.no_firecrawl:
            log.info("Clé Firecrawl absente : recherche limitée au cache, exploration 100 %% gratuite.")
        try:
            if not args.dry_run and crawler.firecrawl.available:
                crawler.credits_before = crawler.firecrawl.balance()
            crawler.bootstrap()
            if args.command in ("run", "search"):
                crawler.phase_search()
            if args.command in ("run", "explore"):
                crawler.phase_explore()
        except KeyboardInterrupt:
            log.warning("Interruption : état sauvegardé, relance la même commande pour reprendre.")
        finally:
            if not args.dry_run and crawler.firecrawl.available:
                crawler.credits_after = crawler.firecrawl.balance()
            crawler.save_state()
        crawler.report(started)
    return 0


if __name__ == "__main__":
    sys.exit(main())
