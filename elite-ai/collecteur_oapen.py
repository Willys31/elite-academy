"""Collecte des livres en libre accès depuis OAPEN (API REST officielle), pour tous les domaines.

    python collecteur_oapen.py --domaine hotellerie --dry-run   liste les livres retenus, sans rien télécharger
    python collecteur_oapen.py --domaine hotellerie             télécharge (15 livres par exécution)
    python collecteur_oapen.py --domaine all --limite 5         tous les domaines
    python collecteur_oapen.py --domaine sante --query "nursing" --limite 5

Règles : seuls les livres dont la licence lue dans les métadonnées d'OAPEN est CC BY ou
CC BY-SA sont retenus (jamais NC ni ND). Aucun contournement d'un refus d'accès.
- entrepreneuriat : le livre est ajouté au registre sources_autorisees.csv puis converti en
  Markdown par importer_livres.py (circuit historique, lu directement par corpus.py) ;
- autres domaines : le PDF va dans data/domains/<domaine>/livres/ et sa licence vérifiée est
  inscrite dans data/<domaine>/metadata/documents.csv. Lancer ensuite ingestion_elite_ai_v2.py.
"""
import argparse
import csv
import hashlib
import re
import sys
import time
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import quote, urljoin

import requests

import corpus
import importer_livres

ROOT = Path(__file__).resolve().parent
BASE = "https://library.oapen.org"
LANGUES = {"en", "eng", "fr", "fre", "fra"}
LICENCE_OK = re.compile(r"creativecommons\.org/licenses/(by|by-sa)/(\d\.\d)", re.I)
ENTETE = {"User-Agent": "EliteAI-corpus/1.0 (collecte éducative de livres en libre accès)"}

# Par domaine : requêtes OAPEN et filtre de sujet (titre, mots-clés, résumé).
DOMAINES = {
    "entrepreneuriat": (
        ["entrepreneurship", "entrepreneuriat", "small business", "business plan", "startup",
         "social entrepreneurship", "innovation management", "business model", "SME", "microfinance"],
        r"entrepreneur|start-?up|small business|business (plan|model)|enterprise|entreprise|venture|\bSME"),
    "administration_publique": (
        ["public administration", "public management", "public policy", "governance", "public sector",
         "administration publique", "e-government"],
        r"public (administration|management|policy|sector|service)|governance|gouvernance|"
        r"administration publique|politiques? publiques?|e-government|bureaucra"),
    "banque": (
        ["banking", "bank management", "financial inclusion", "microfinance", "credit risk", "banque"],
        r"\bbank|banque|bancaire|financial (inclusion|institution|services)|microfinance|credit|crédit|"
        r"mobile money|fintech"),
    "education": (
        ["teaching", "pedagogy", "teacher education", "curriculum", "adult learning", "pédagogie"],
        r"educat|teach|pedagog|pédagog|learning|curricul|enseignement|formation des|school|classroom"),
    "hotellerie": (
        ["hospitality", "hotel management", "tourism management", "hospitality industry", "tourisme"],
        r"hospitality|hotel|hôtel|lodging|accommodation|touris"),
    "restauration": (
        ["food service", "restaurant", "culinary", "food safety", "catering", "gastronomy"],
        r"food ?service|restaurant|culinar|catering|food safety|hygiene|gastronom|cuisine|"
        r"restauration|kitchen"),
    "sante": (
        ["public health", "nursing", "health systems", "primary health care", "patient safety",
         "santé publique"],
        r"health|santé|nursing|infirmi|patient|medic|médic|clinical|clinique|epidemi|épidémi|care"),
    "marketing": (
        ["marketing", "consumer behaviour", "digital marketing", "branding", "advertising"],
        r"marketing|consumer|consommat|brand|marque|advertis|publicit|market research"),
    "vente": (
        ["sales management", "selling", "negotiation", "retail", "customer service", "vente"],
        r"\bsales|selling|negotiat|négociat|retail|commerce de détail|customer (service|relationship)|"
        r"\bvente"),
    "luxe": (
        ["luxury", "fashion industry", "luxury brands", "fashion management"],
        r"luxury|luxe|fashion|mode\b|haute couture|premium"),
    "telecommunications": (
        ["telecommunications", "mobile communications", "broadband", "ICT for development",
         "telecommunications policy"],
        r"telecom|télécom|mobile (network|communication|phone)|broadband|wireless|\bICT|"
        r"spectrum|internet access|connectivit"),
}

COLONNES_METADONNEES = [
    "title", "author", "url", "source_page", "format", "type_probable", "domain", "eligibilite", "etat",
    "status", "license", "license_proof", "license_source", "attribution", "rag_status", "usage_notes",
    "restriction", "file", "sha256", "size_mb", "pages", "duplicate_of", "error", "attempts",
    "first_seen", "downloaded_at",
]


def get(url, json_demande=False, **params):
    """GET poli : 3 essais, attente en cas de 429/5xx. L'API REST d'OAPEN exige Accept: application/json."""
    entete = {**ENTETE, "Accept": "application/json"} if json_demande else ENTETE
    for essai in range(1, 4):
        reponse = requests.get(url, params=params, headers=entete, timeout=60)
        if reponse.status_code in (429, 500, 502, 503) and essai < 3:
            time.sleep(int(reponse.headers.get("Retry-After", 10 * essai)))
            continue
        if reponse.status_code in (401, 403):
            indices = {k: v for k, v in reponse.headers.items() if k.lower() in ("server", "cf-mitigated", "cf-ray", "www-authenticate")}
            extrait = re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", reponse.text))[:250]
            raise SystemExit(f"Accès refusé par le site ({reponse.status_code}) : on n'insiste pas.\n"
                             f"En-têtes utiles : {indices}\nDébut de la réponse : {extrait}")
        reponse.raise_for_status()
        return reponse
    return reponse


def metadonnees(item):
    meta = {}
    for m in item.get("metadata", []):
        meta.setdefault(m.get("key", ""), []).append(m.get("value", ""))
    return meta


def evaluer(item, sujet):
    """Renvoie un dict (livre retenu) ou une chaîne (motif du rejet)."""
    meta = metadonnees(item)
    titre = (meta.get("dc.title") or [""])[0]
    droits = " ".join(v for k, vals in meta.items() if "rights" in k for v in vals)
    licence = LICENCE_OK.search(droits)
    if not licence:
        return f"licence non retenue ({droits[:50] or 'aucune'}) : {titre[:50]}"
    langues = {v.lower() for v in meta.get("dc.language", [])}
    if langues and not langues & LANGUES:
        return f"langue {sorted(langues)} : {titre[:50]}"
    texte = " ".join([titre] + meta.get("dc.subject.other", []) + meta.get("dc.description.abstract", []))
    if not sujet.search(texte):
        return f"hors sujet : {titre[:50]}"
    pdfs = [b for b in item.get("bitstreams", [])
            if b.get("bundleName") == "ORIGINAL" and "pdf" in (b.get("mimeType") or "").lower()]
    if not pdfs:
        return f"pas de PDF : {titre[:50]}"
    pdf = max(pdfs, key=lambda b: b.get("sizeBytes") or 0)
    identifiant = (meta.get("dc.identifier.uri") or [f"{BASE}/handle/{item.get('handle', '')}"])[0]
    return {"titre": titre, "auteurs": "; ".join(meta.get("dc.contributor.author", [])) or "Auteurs non indiqués",
            "annee": (meta.get("dc.date.issued") or [""])[0][:4], "editeur": (meta.get("publisher.name") or meta.get("dc.publisher") or [""])[0],
            "licence": f"CC {licence.group(1).upper()} {licence.group(2)}", "langue": "fr" if langues & {"fr", "fre", "fra"} else "en",
            "page": identifiant, "pdf": urljoin(BASE, pdf["retrieveLink"]), "mo": (pdf.get("sizeBytes") or 0) / 1e6}


def attribution(livre):
    return (f"{livre['auteurs']} ({livre['annee']}), {livre['titre']}. {livre['editeur']}. {livre['licence']}. "
            "Attribuer l'auteur, le titre, la source et la licence ; signaler les modifications.")


def fichier_metadonnees(domaine):
    return ROOT / "data" / domaine / "metadata" / "documents.csv"


def deja_collecte(livre, domaine):
    if any(r["url_prefix"] == livre["page"] for r in corpus.charger_registre()):
        return True
    fichier = fichier_metadonnees(domaine)
    if domaine == "entrepreneuriat" or not fichier.exists():
        return False
    with fichier.open(encoding="utf-8-sig", newline="") as f:
        return any(r.get("url") == livre["pdf"] or r.get("source_page") == livre["page"] for r in csv.DictReader(f))


def ajouter_au_registre(livre):
    registre = corpus.REGISTRE
    with registre.open(encoding="utf-8-sig", newline="") as f:
        colonnes = next(csv.reader(f))
    ligne = {"url_prefix": livre["page"], "license": livre["licence"], "proof_url": livre["page"], "scope_verified": "YES",
             "kind": "livre", "title": livre["titre"], "author": livre["auteurs"], "language": livre["langue"],
             "download_url": livre["pdf"], "local_dir": "", "attribution": attribution(livre),
             "note": "Licence lue dans les métadonnées OAPEN (API officielle) par collecteur_oapen.py"}
    with registre.open("a", encoding="utf-8-sig", newline="") as f:
        csv.DictWriter(f, fieldnames=colonnes).writerow({c: ligne.get(c, "") for c in colonnes})


def ajouter_aux_metadonnees(livre, domaine, chemin):
    """Ligne lue par ingestion_elite_ai_v2.py : licence vérifiée => passages utilisables par la recherche."""
    fichier = fichier_metadonnees(domaine)
    fichier.parent.mkdir(parents=True, exist_ok=True)
    nouveau = not fichier.exists()
    maintenant = datetime.now(timezone.utc).isoformat(timespec="seconds")
    contenu = chemin.read_bytes()
    ligne = {"title": livre["titre"], "author": livre["auteurs"], "url": livre["pdf"], "source_page": livre["page"],
             "format": ".pdf", "type_probable": "livre", "domain": domaine, "eligibilite": "verifiee",
             "etat": "telecharge", "status": "Licence vérifiée (métadonnées OAPEN)", "license": livre["licence"],
             "license_proof": livre["page"], "license_source": "registre_verifie", "attribution": attribution(livre),
             "rag_status": "pret", "usage_notes": "Licence lue dans les métadonnées OAPEN par collecteur_oapen.py",
             "file": chemin.relative_to(ROOT).as_posix(), "sha256": hashlib.sha256(contenu).hexdigest(),
             "size_mb": f"{len(contenu) / 1e6:.2f}", "first_seen": maintenant, "downloaded_at": maintenant}
    with fichier.open("a", encoding="utf-8-sig" if nouveau else "utf-8", newline="") as f:
        ecrivain = csv.DictWriter(f, fieldnames=COLONNES_METADONNEES)
        if nouveau:
            ecrivain.writeheader()
        ecrivain.writerow({c: ligne.get(c, "") for c in COLONNES_METADONNEES})


def dossier_livres(domaine):
    if domaine == "entrepreneuriat":
        return ROOT / "data" / "entrepreneuriat" / "livres"
    return ROOT / "data" / "domains" / domaine / "livres"


def telecharger(livre, domaine, max_mo):
    dossier = dossier_livres(domaine)
    dossier.mkdir(parents=True, exist_ok=True)
    chemin = dossier / ("oapen_" + re.sub(r"[^0-9A-Za-z]+", "_", livre["page"].split("handle/")[-1]) + ".pdf")
    if not chemin.exists():
        reponse = get(livre["pdf"])
        if not reponse.content.startswith(b"%PDF") or len(reponse.content) > max_mo * 1e6:
            raise ValueError("fichier reçu invalide ou trop gros")
        chemin.write_bytes(reponse.content)
    return chemin


def collecter(domaine, requetes, limite, max_mo, dry_run):
    requetes_defaut, motif = DOMAINES[domaine]
    sujet = re.compile(motif, re.I)
    retenus, rejets, vus = [], [], set()
    print(f"\n=== {domaine} ===")
    for requete in requetes or requetes_defaut:
        resultat = get(f"{BASE}/rest/search?query={quote(requete)}&expand=metadata,bitstreams", json_demande=True, limit=50).json()
        items = resultat if isinstance(resultat, list) else resultat.get("items") or resultat.get("results") or []
        print(f"[{requete}] {len(items)} résultat(s)")
        for item in items:
            cle = item.get("handle") or item.get("uuid") or id(item)
            if cle in vus:
                continue
            vus.add(cle)
            evaluation = evaluer(item, sujet)
            (retenus if isinstance(evaluation, dict) else rejets).append(evaluation)
        time.sleep(2)

    retenus = [l for l in retenus if not deja_collecte(l, domaine)]
    print(f"{len(retenus)} livre(s) retenu(s) (CC BY / CC BY-SA, {domaine}), {len(rejets)} rejeté(s).")
    for l in retenus[:limite]:
        print(f" - {l['titre'][:70]} | {l['auteurs'][:30]} | {l['licence']} | {l['langue']} | {l['mo']:.1f} Mo")
    if dry_run:
        for motif_rejet in rejets[:5]:
            print("   rejeté :", motif_rejet)
        return 0
    importes = 0
    for livre in retenus[:limite]:
        try:
            pdf = telecharger(livre, domaine, max_mo)
            if domaine == "entrepreneuriat":
                ajouter_au_registre(livre)
                importer_livres.importer(pdf, livre["page"])
            else:
                ajouter_aux_metadonnees(livre, domaine, pdf)
            importes += 1
            print("importé :", livre["titre"][:70])
        except (requests.RequestException, ValueError, SystemExit) as erreur:
            print(f"échec : {livre['titre'][:60]} — {erreur}", file=sys.stderr)
        time.sleep(3)
    return importes


def main():
    parseur = argparse.ArgumentParser(description="Collecte OAPEN (CC BY / CC BY-SA), par domaine")
    parseur.add_argument("--domaine", required=True, choices=[*sorted(DOMAINES), "all"])
    parseur.add_argument("--query", action="append", help="requête (répétable) ; sinon la liste du domaine")
    parseur.add_argument("--limite", type=int, default=15, help="livres importés au maximum par domaine et par exécution")
    parseur.add_argument("--max-mo", type=int, default=80)
    parseur.add_argument("--dry-run", action="store_true")
    args = parseur.parse_args()

    domaines = sorted(DOMAINES) if args.domaine == "all" else [args.domaine]
    total = sum(collecter(d, args.query, args.limite, args.max_mo, args.dry_run) for d in domaines)
    if not args.dry_run:
        print(f"\n{total} livre(s) importé(s). Étape suivante : python ingestion_elite_ai_v2.py "
              "(puis corpus.py calcule les vecteurs à la première recherche).")


if __name__ == "__main__":
    main()
