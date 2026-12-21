"""Export PDF d'une formation Elite AI (markdown -> PDF).

    python exporter_pdf.py data/<domaine>/formations/<id>/formation_complete.md [-o sortie.pdf]

Le PDF produit est un document propre que le formateur garde, imprime ou distribue, et dont le
texte reste extractible : un PDF exporté ici peut être réimporté par le Mode B (formation_pdf.py),
la boucle génération -> document -> réimport est donc fermée.
Dépendance : fpdf2 (pip install fpdf2). La police est cherchée parmi les polices Unicode du
système (Arial/Calibri sous Windows, DejaVu sous Linux) ; sans police trouvée, l'export échoue
avec un message clair plutôt que de produire un PDF aux accents cassés.
"""
import argparse
import re
import sys
from pathlib import Path

# (normal, gras, italique) — le premier trio complet trouvé est utilisé.
CANDIDATS_POLICES = [
    (r"C:\Windows\Fonts\arial.ttf", r"C:\Windows\Fonts\arialbd.ttf", r"C:\Windows\Fonts\ariali.ttf"),
    (r"C:\Windows\Fonts\calibri.ttf", r"C:\Windows\Fonts\calibrib.ttf", r"C:\Windows\Fonts\calibrii.ttf"),
    ("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
     "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
     "/usr/share/fonts/truetype/dejavu/DejaVuSans-Oblique.ttf"),
]
TAILLES_TITRES = {1: 17, 2: 14, 3: 12, 4: 11, 5: 10.5, 6: 10}
PIED = "Généré par Elite AI — contenu à valider par un spécialiste avant publication."


def _police():
    for trio in CANDIDATS_POLICES:
        if all(Path(f).exists() for f in trio):
            return trio
    raise RuntimeError("Aucune police Unicode trouvée (Arial, Calibri ou DejaVu) : "
                       "installe-en une ou ajoute son chemin dans CANDIDATS_POLICES.")


def _inline(texte):
    """Garde **gras** (rendu par fpdf2), retire les autres marqueurs markdown en ligne."""
    texte = re.sub(r"(?<!\*)\*(?!\*)([^*\n]+)\*(?!\*)", r"\1", texte)  # *italique* -> plat
    texte = re.sub(r"`([^`\n]*)`", r"\1", texte)
    texte = re.sub(r"\[([^\]]+)\]\((https?://[^)]+)\)", r"\1 (\2)", texte)
    return texte.strip()


def exporter_pdf(markdown, sortie, titre_document=None):
    """Rend un texte markdown en PDF à `sortie`. Renvoie le chemin écrit."""
    from fpdf import FPDF  # import paresseux : l'API démarre même sans fpdf2

    normal, gras, italique = _police()

    class _PDF(FPDF):
        def footer(self):
            self.set_y(-14)
            self.set_font("corps", "I", 7.5)
            self.set_text_color(120)
            self.cell(0, 5, PIED, align="C", new_x="LMARGIN", new_y="NEXT")
            self.cell(0, 5, f"Page {self.page_no()}/{{nb}}", align="C")
            self.set_text_color(0)

    pdf = _PDF(format="A4")
    pdf.add_font("corps", "", normal)
    pdf.add_font("corps", "B", gras)
    pdf.add_font("corps", "I", italique)
    pdf.add_font("corps", "BI", gras)  # gras-italique : rendu en gras (variante dédiée inutile)
    pdf.set_margins(18, 16, 18)
    pdf.set_auto_page_break(True, margin=20)
    pdf.add_page()
    if titre_document:
        pdf.set_title(titre_document)
    largeur = pdf.w - pdf.l_margin - pdf.r_margin

    def paragraphe(texte, taille=10, style="", interligne=5.2, retrait=0):
        pdf.set_font("corps", style, taille)
        pdf.set_x(pdf.l_margin + retrait)
        pdf.multi_cell(largeur - retrait, interligne, _inline(texte),
                       markdown=True, new_x="LMARGIN", new_y="NEXT")

    dans_code = False
    for brute in markdown.splitlines():
        ligne = brute.rstrip()
        if ligne.lstrip().startswith("```"):
            dans_code = not dans_code
            continue
        if dans_code:
            paragraphe(ligne or " ", taille=8.5, interligne=4.2, retrait=4)
            continue
        if not ligne.strip():
            pdf.ln(2.5)
            continue
        if re.fullmatch(r"\s*(---+|\*\*\*+)\s*", ligne):
            y = pdf.get_y() + 1.5
            pdf.line(pdf.l_margin, y, pdf.w - pdf.r_margin, y)
            pdf.ln(4)
            continue
        entete = re.match(r"^(#{1,6})\s+(.*)", ligne)
        if entete:
            niveau = len(entete.group(1))
            pdf.ln(3 if niveau > 2 else 5)
            paragraphe(entete.group(2).strip("# ").strip(),
                       taille=TAILLES_TITRES[niveau], style="B", interligne=TAILLES_TITRES[niveau] * 0.5)
            pdf.ln(1.5)
            continue
        if re.match(r"^\s*\|.*\|\s*$", ligne):  # tableau : une ligne par rangée
            cellules = [c.strip() for c in ligne.strip().strip("|").split("|")]
            if all(re.fullmatch(r":?-{2,}:?", c) for c in cellules if c):
                continue  # ligne séparatrice
            paragraphe("  —  ".join(c for c in cellules if c), taille=9, interligne=4.6, retrait=2)
            continue
        citation = re.match(r"^\s*>\s?(.*)", ligne)
        if citation:
            paragraphe(citation.group(1) or " ", taille=9.5, style="I", retrait=5)
            continue
        liste = re.match(r"^(\s*)([-*+]|\d+[.)])\s+(.*)", ligne)
        if liste:
            retrait = 4 + min(len(liste.group(1)), 8)
            puce = "•" if liste.group(2) in "-*+" else liste.group(2)
            paragraphe(f"{puce} {liste.group(3)}", retrait=retrait)
            continue
        paragraphe(ligne)

    sortie = Path(sortie)
    sortie.parent.mkdir(parents=True, exist_ok=True)
    pdf.output(str(sortie))
    return sortie


if __name__ == "__main__":
    parseur = argparse.ArgumentParser(description="Export PDF d'un markdown Elite AI")
    parseur.add_argument("markdown", help="fichier .md à exporter")
    parseur.add_argument("-o", "--sortie", help="chemin du PDF (défaut : même nom en .pdf)")
    args = parseur.parse_args()
    source = Path(args.markdown)
    if not source.exists():
        raise SystemExit(f"Fichier introuvable : {source}")
    cible = Path(args.sortie) if args.sortie else source.with_suffix(".pdf")
    exporter_pdf(source.read_text(encoding="utf-8"), cible, titre_document=source.stem)
    print(f"PDF écrit : {cible}", file=sys.stderr)
