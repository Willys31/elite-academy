"""Recherche documentaire Elite AI : passages pertinents avec leur source.

Par défaut, seules les ressources dont la licence est vérifiée sont utilisées
(lignes `scope_verified=YES` de sources_autorisees.csv et chunks vérifiés).
Les chunks de `data/processed/chunks.jsonl` et les pages sont filtrés par domaine.
L'option --tout inclut aussi les ressources « à vérifier », pour des essais uniquement.

    python corpus.py "Identification des opportunités entrepreneuriales"
    python corpus.py "sécurité des patients" --domaine=sante
    python corpus.py "business model" --tout
    python corpus.py "sujet" --lexical      (sans embeddings)

La recherche combine les mots-clés et les embeddings multilingues (français et
anglais) : une question en français retrouve les passages anglais, et inversement.
"""
import csv
import hashlib
import json
import math
import re
import sys
import unicodedata
from collections import Counter
from pathlib import Path

try:
    from ftfy import fix_text
except ImportError:  # l'encodage ne sera pas corrigé, mais le script fonctionne
    def fix_text(texte):
        return texte

ROOT = Path(__file__).resolve().parent
PAGES_DIR = ROOT / "data" / "entrepreneuriat" / "pages"
PAGES_META = ROOT / "data" / "entrepreneuriat" / "metadata" / "pages.jsonl"
REGISTRE = ROOT / "sources_autorisees.csv"
MODELE = "intfloat/multilingual-e5-small"
CACHE = ROOT / "data" / "entrepreneuriat" / "metadata" / "corpus_embeddings.npz"
CHUNKS_FILE = ROOT / "data" / "processed" / "chunks.jsonl"
_modele = None
DOMAIN_NAMES = {
    "administration_publique", "banque", "education", "entrepreneuriat",
    "hotellerie", "luxe", "marketing", "restauration", "sante",
    "telecommunications", "vente",
}
VERIFIED_STATUSES = {"verified", "valide", "validé", "yes", "oui", "true", "1"}

MOTS_VIDES = set(
    "de la le les des du un une et ou en dans pour par sur avec au aux est sont qui que "
    "the of and to in for on with is are that this as be or by an at from it its".split()
)


SECTIONS_IGNOREES = {"references", "reference", "bibliography", "bibliographie", "sources", "further reading"}


def nettoyer(texte):
    """Garde le texte des liens Markdown [texte](url) et retire les liens d'accessibilité."""
    texte = re.sub(r"\[Skip to main content\]\([^)]*\)", "", texte)
    texte = re.sub(r"</?[a-zA-Z][^>]*>", "", texte)  # balises HTML des exports Pressbooks
    return re.sub(r"\[([^\]]*)\]\([^)]*\)", r"\1", texte)


def mots(texte):
    """Mots en minuscules, sans accents ni pluriels simples, sans mots vides."""
    texte = unicodedata.normalize("NFD", texte.lower())
    texte = "".join(c for c in texte if unicodedata.category(c) != "Mn")
    resultat = []
    for mot in re.findall(r"[a-z0-9]+", texte):
        if len(mot) > 2 and mot not in MOTS_VIDES:
            resultat.append(mot[:-1] if mot.endswith("s") and len(mot) > 3 else mot)
    return resultat


def normaliser_domaine(domaine):
    if domaine is None:
        return None
    value = unicodedata.normalize("NFD", str(domaine).strip().lower())
    value = "".join(c for c in value if unicodedata.category(c) != "Mn")
    value = re.sub(r"[^a-z0-9]+", "_", value).strip("_")
    if value not in DOMAIN_NAMES:
        raise ValueError(f"Domaine non pris en charge : {domaine}")
    return value


def charger_registre():
    """Lignes du registre dont le périmètre de licence est vérifié."""
    if not REGISTRE.exists():
        return []
    with REGISTRE.open(encoding="utf-8-sig", newline="") as f:
        return [r for r in csv.DictReader(f)
                if r.get("scope_verified", "").strip().upper() == "YES"]


def charger_urls_pages():
    """Nom de fichier -> (url, titre), d'après metadata/pages.jsonl."""
    urls = {}
    if PAGES_META.exists():
        for ligne in PAGES_META.read_text(encoding="utf-8").splitlines():
            try:
                r = json.loads(ligne)
            except ValueError:
                continue
            fichier = r.get("content_file") or r.get("file")
            if fichier:
                nom = Path(fichier.replace("\\", "/")).name.removesuffix(".md")
                urls[nom] = (r.get("url", ""), r.get("title", ""))
    return urls


def entete_lecon(texte):
    """Lit l'en-tête « - Source : ... » des leçons archivées ; renvoie (infos, corps)."""
    debut, separateur, corps = texte.partition("\n---\n")
    if not separateur or not debut.startswith("# "):
        return {}, texte
    infos = {"titre": debut.splitlines()[0][2:].strip()}
    for ligne in debut.splitlines()[1:]:
        m = re.match(r"- (Source|Licence|Attribution) : (.+)", ligne)
        if m:
            infos[m.group(1).lower()] = m.group(2).strip()
    return infos, corps


def est_bibliographie(texte):
    """Vrai si le passage est surtout une liste de références (nombreuses années et DOI)."""
    indices = len(re.findall(r"\((?:19|20)\d\d[a-z]?\)|doi\.org|\bpp?\. ?\d", texte))
    return indices >= 4 and indices * 250 > len(texte)


def decouper(texte, taille=1200, chevauchement=150):
    """Découpe en passages (titre de section, texte), en respectant titres et paragraphes."""
    passages = []
    for section in re.split(r"\n(?=#{1,4} )", texte):
        titre = section.split("\n", 1)[0].lstrip("# ").strip() if section.startswith("#") else ""
        if titre.lower() in SECTIONS_IGNOREES:
            continue
        courant = ""
        for paragraphe in re.split(r"\n\s*\n", section):
            if courant and len(courant) + len(paragraphe) > taille:
                passages.append((titre, courant.strip()))
                courant = courant[-chevauchement:]
            courant += paragraphe + "\n\n"
        if len(courant.strip()) > 80:
            passages.append((titre, courant.strip()))
    return [p for p in passages if not est_bibliographie(p[1])]


def charger_passages(tout=False, domaine="entrepreneuriat"):
    domaine = normaliser_domaine(domaine)
    passages, vus = [], set()
    if domaine in (None, "entrepreneuriat"):
        registre = charger_registre()
        urls = charger_urls_pages()
        page_files = sorted(PAGES_DIR.rglob("*.md"))
    else:
        registre, urls, page_files = [], {}, []
    for fichier in page_files:
        texte = fix_text(fichier.read_bytes().decode("utf-8", errors="replace"))
        infos, corps = entete_lecon(texte)
        url, titre_page = urls.get(fichier.stem, ("", ""))
        url = infos.get("source", url)
        ligne = next((r for r in registre if url.startswith(r["url_prefix"].rstrip("/"))), None)
        if not ligne and not tout:
            continue
        cibles = re.findall(r"\]\(([^)]*)\)", corps)
        if sum(map(len, cibles)) > 0.15 * max(len(corps), 1):
            continue  # page de navigation (sommaire, accueil) : surtout des liens
        for section, extrait in decouper(nettoyer(corps)):
            empreinte = ("entrepreneuriat", tuple(mots(extrait)[:25]))
            if empreinte in vus:
                continue
            vus.add(empreinte)
            passages.append({
                "domaine": "entrepreneuriat",
                "document": infos.get("titre") or titre_page or fichier.stem,
                "auteur": "",
                "section": section,
                "texte": extrait,
                "url": url,
                "source_page": url,
                "licence": infos.get("licence") or (ligne or {}).get("license", ""),
                "attribution": infos.get("attribution") or (ligne or {}).get("attribution", ""),
                "verifie": ligne is not None,
                "statut_verification": "verified" if ligne else "to_verify",
                "fichier": str(fichier.relative_to(ROOT)),
                "provenance": [],
            })

    if CHUNKS_FILE.exists():
        with CHUNKS_FILE.open(encoding="utf-8") as stream:
            for number, line in enumerate(stream, 1):
                if not line.strip():
                    continue
                try:
                    chunk = json.loads(line)
                except json.JSONDecodeError as exc:
                    raise ValueError(f"JSON invalide dans {CHUNKS_FILE}, ligne {number}: {exc}") from exc
                metadata = chunk.get("metadata") or {}
                try:
                    chunk_domain = normaliser_domaine(metadata.get("domain", "non_classe"))
                except ValueError:
                    continue
                if domaine and chunk_domain != domaine:
                    continue
                status = str(
                    metadata.get("verification_status")
                    or metadata.get("license_status")
                    or ""
                ).strip().lower()
                verifie = status in VERIFIED_STATUSES
                if not tout and not verifie:
                    continue
                texte = chunk.get("content", "").strip()
                empreinte = (chunk_domain, tuple(mots(texte)[:25]))
                if not texte or empreinte in vus:
                    continue
                vus.add(empreinte)
                passages.append({
                    "domaine": chunk_domain,
                    "document": metadata.get("title") or metadata.get("source_file") or "Document sans titre",
                    "auteur": metadata.get("author", ""),
                    "section": metadata.get("section", ""),
                    "texte": texte,
                    "url": metadata.get("source_url") or metadata.get("url", ""),
                    "source_page": metadata.get("source_page", ""),
                    "licence": metadata.get("license") or metadata.get("licence", ""),
                    "attribution": metadata.get("attribution", ""),
                    "verifie": verifie,
                    "statut_verification": status or "to_verify",
                    "fichier": metadata.get("source_path") or metadata.get("source_file", ""),
                    "provenance": metadata.get("provenance", []),
                })
    return passages


def scores_lexicaux(sujet, passages):
    """Score BM25 de chaque passage (mots-clés) avec un bonus pour les titres."""
    requete = set(mots(sujet))
    termes = [Counter(mots(p["texte"])) for p in passages]
    longueur_moyenne = sum(sum(t.values()) for t in termes) / len(passages) or 1
    frequence = Counter(m for t in termes for m in t)
    scores = []
    for passage, t in zip(passages, termes):
        longueur = sum(t.values()) or 1
        score = 0.0
        for mot in requete:
            if t[mot]:
                idf = math.log(1 + (len(passages) - frequence[mot] + 0.5) / (frequence[mot] + 0.5))
                score += idf * t[mot] * 2.5 / (t[mot] + 1.5 * (0.25 + 0.75 * longueur / longueur_moyenne))
        titres = set(mots(passage["document"] + " " + passage["section"] + " " + passage["fichier"]))
        scores.append(score + 2 * len(requete & titres) if score else 0.0)
    return scores


def vecteurs_passages(passages, modele):
    """Vecteurs des passages ; seuls les nouveaux passages sont calculés (cache sur disque)."""
    import numpy as np
    cles = [hashlib.sha1(p["texte"].encode("utf-8")).hexdigest() for p in passages]
    connus = {}
    if CACHE.exists():
        with np.load(CACHE) as f:
            connus = dict(zip(f["cles"].tolist(), f["vecteurs"]))
    manquants = [i for i, c in enumerate(cles) if c not in connus]
    if manquants:
        print(f"Calcul des vecteurs de {len(manquants)} passage(s)...", file=sys.stderr)
        nouveaux = modele.encode(["passage: " + passages[i]["texte"] for i in manquants],
                                 batch_size=16, normalize_embeddings=True,
                                 show_progress_bar=len(manquants) > 50)
        for i, vecteur in zip(manquants, nouveaux):
            connus[cles[i]] = vecteur.astype("float32")
        np.savez_compressed(CACHE, cles=np.array(list(connus)),
                            vecteurs=np.array(list(connus.values())))
    return np.array([connus[c] for c in cles])


def scores_semantiques(sujet, passages):
    """Similarité de sens entre la question et chaque passage (français ou anglais)."""
    global _modele
    from sentence_transformers import SentenceTransformer
    if _modele is None:
        _modele = SentenceTransformer(MODELE)
    matrice = vecteurs_passages(passages, _modele)
    requete = _modele.encode("query: " + sujet, normalize_embeddings=True)
    return (matrice @ requete).tolist()


def rechercher(sujet, limite=5, tout=False, max_par_document=2, semantique=True,
               domaine="entrepreneuriat"):
    """Passages les plus pertinents du domaine : BM25 et sens, fusionnés par rangs (RRF)."""
    passages = charger_passages(tout, domaine)
    if not passages or not mots(sujet):
        return []
    lexical = scores_lexicaux(sujet, passages)
    sens = None
    if semantique:
        try:
            sens = scores_semantiques(sujet, passages)
        except ImportError:
            print("sentence-transformers absent : recherche par mots-clés seule.", file=sys.stderr)
    fusion = [0.0] * len(passages)
    for scores in (s for s in (lexical, sens) if s):
        ordre = sorted(range(len(passages)), key=lambda i: scores[i], reverse=True)
        for rang, i in enumerate(ordre):
            if scores[i] > 0:
                fusion[i] += 1 / (60 + rang + 1)
    classes = sorted((i for i in range(len(passages)) if fusion[i] > 0),
                     key=lambda i: fusion[i], reverse=True)
    retenus, par_document = [], Counter()
    for i in classes:
        passage = passages[i]
        if par_document[passage["document"]] < max_par_document:
            retenus.append({**passage, "score": round(fusion[i] * 100, 2),
                            "sens": round(sens[i], 3) if sens else None})
            par_document[passage["document"]] += 1
        if len(retenus) == limite:
            break
    return retenus


if __name__ == "__main__":
    domaine_option = next((a.split("=", 1)[1] for a in sys.argv[1:]
                           if a.startswith("--domaine=")), "entrepreneuriat")
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    sujet = " ".join(args) or input("Sujet du cours : ")
    tout = "--tout" in sys.argv
    trouves = rechercher(sujet, tout=tout, semantique="--lexical" not in sys.argv,
                         domaine=domaine_option)
    print(f"\n{len(trouves)} passage(s) trouvé(s)" + (" [mode --tout : sources non vérifiées incluses]" if tout else ""))
    for r in trouves:
        etat = "vérifié" if r["verifie"] else "À VÉRIFIER"
        sens = f" | sens {r['sens']}" if r["sens"] is not None else ""
        print(f"\n--- {r['document']} | {r['section'] or '(début)'} | score {r['score']}{sens} | {etat}")
        print(f"    {r['licence'] or 'licence inconnue'} | {r['url']}")
        print("    " + r["texte"][:400].replace("\n", " "))
