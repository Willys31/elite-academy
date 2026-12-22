"""Convertit un PDF à licence vérifiée en Markdown pour le corpus, avec attribution.

    python importer_livres.py "data/sources/52d4ac3b1dea576cf3.pdf" "https://oasis.col.org/bitstreams/3c4f1c72-5997-40e7-8488-416035d200e9"

Le second argument est le `url_prefix` d'une ligne de sources_autorisees.csv
(scope_verified=YES) : la licence et l'attribution viennent de là. Sans ligne
vérifiée dans le registre, rien n'est importé.
Le fichier est écrit dans data/entrepreneuriat/pages/livres/ ; corpus.py le lit ensuite.
"""
import re
import sys
import unicodedata
from collections import Counter
from pathlib import Path

from pypdf import PdfReader

from corpus import charger_registre

ROOT = Path(__file__).resolve().parent
SORTIE = ROOT / "data" / "entrepreneuriat" / "pages" / "livres"
TITRE_SECTION = re.compile(r"^(module|chapter|chapitre|unit|unité|unite|section|lesson|leçon|part|partie)\s+[\dIVXivx]+\b.{0,80}$", re.I)


def texte_pdf(chemin):
    """Texte du PDF page par page, sans en-têtes répétés ni numéros de page."""
    pages = [(p.extract_text() or "") for p in PdfReader(str(chemin)).pages]
    lignes_par_page = [[l.strip() for l in page.splitlines() if l.strip()] for page in pages]
    compte = Counter(l for lignes in lignes_par_page for l in set(lignes))
    repetees = {l for l, n in compte.items() if n >= max(4, len(pages) * 0.3) and len(l) < 100}
    lignes = []
    for page in lignes_par_page:
        lignes += [l for l in page if l not in repetees and not re.fullmatch(r"[\d\sivxlc.-]{1,6}", l, re.I)
                   and not re.search(r"\.{4,}", l)]  # numéros de page seuls et lignes de sommaire
        lignes.append("")
    return lignes


def vers_markdown(lignes):
    """Regroupe les lignes en paragraphes et marque les titres de sections."""
    blocs, courant = [], ""
    for ligne in lignes:
        if not ligne:
            continue
        if TITRE_SECTION.match(ligne):
            if courant:
                blocs.append(courant)
                courant = ""
            blocs.append("## " + ligne)
            continue
        if courant.endswith("-") and ligne[:1].islower():
            courant = courant[:-1] + ligne
        else:
            courant = f"{courant} {ligne}".strip()
        if re.search(r"[.!?:»)]$", ligne) and len(courant) > 600:
            blocs.append(courant)
            courant = ""
    if courant:
        blocs.append(courant)
    return "\n\n".join(blocs)


def importer(pdf, url_prefix):
    ligne = next((r for r in charger_registre() if r["url_prefix"] == url_prefix), None)
    if not ligne:
        raise SystemExit("Ce url_prefix n'est pas une ligne vérifiée (scope_verified=YES) du registre.")
    if not Path(pdf).is_file():
        raise SystemExit(f"Fichier introuvable : {pdf}\nVérifie le chemin (guillemets si espaces, pas de signes < >) "
                         "et que le PDF est bien téléchargé.")
    corps = vers_markdown(texte_pdf(pdf))
    if len(corps) < 2000:
        raise SystemExit(f"Texte extrait trop court ({len(corps)} caractères) : PDF scanné ? Rien d'écrit.")
    source = ligne["download_url"] if ligne["download_url"].startswith(url_prefix) else url_prefix
    entete = (f"# {ligne['title']}\n\n- Auteur : {ligne['author']}\n- Source : {source}\n"
              f"- Licence : {ligne['license']}\n- Preuve de licence : {ligne['proof_url']}\n"
              f"- Attribution : {ligne['attribution']}\n\n---\n\n")
    nom = re.sub(r"[^a-z0-9]+", "_", unicodedata.normalize("NFD", ligne["title"].lower()).encode("ascii", "ignore").decode()).strip("_")[:60]
    SORTIE.mkdir(parents=True, exist_ok=True)
    chemin = SORTIE / f"{nom}.md"
    chemin.write_text(entete + corps, encoding="utf-8")
    return chemin, len(corps)


if __name__ == "__main__":
    if len(sys.argv) != 3:
        raise SystemExit(__doc__)
    chemin, taille = importer(sys.argv[1], sys.argv[2])
    print(f"Écrit : {chemin} ({taille} caractères)")
