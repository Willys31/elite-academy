"""Génère un cours avec Gemini, puis des exercices ou une évaluation au niveau choisi.

    python generer_cours.py "Business model canvas"                     -> le cours seul
    python generer_cours.py "Business model canvas" --exercices         -> demande le niveau
    python generer_cours.py "Business model canvas" --exercices moyen   -> cas pratiques et exercices
    python generer_cours.py "Business model canvas" --evaluation expert -> examen noté
    options : --langue fr|en, --passages N (nombre de passages du corpus fournis au modèle)

Niveaux : debutant, moyen, expert. Les exercices et l'évaluation s'appuient sur le cours déjà généré
et sur les mêmes sources (leurs renvois [S#] restent cohérents). Chaque résultat est un fichier
Markdown avec la liste des sources et leurs attributions.
"""
import argparse
import json
import random
import re
import sys
import time
import unicodedata
from datetime import date, datetime
from pathlib import Path

from google import genai
from google.genai import types

from config import GEMINI_API_KEY, GEMINI_MODEL, GEMINI_MODELES_SECOURS
from corpus import DOMAIN_NAMES, normaliser_domaine, rechercher

ROOT = Path(__file__).resolve().parent
MODELE = GEMINI_MODEL
MODELES = list(dict.fromkeys([GEMINI_MODEL, *GEMINI_MODELES_SECOURS]))  # principal d'abord, sans doublon
_MODELES_EPUISES = set()  # quota du jour atteint pendant cette exécution
DELAI_MAX_APPEL = 240     # secondes ; un appel normal prend 10 à 40 s
SORTIE = ROOT / "data" / "entrepreneuriat" / "cours"
LANGUES = {"fr": "français", "en": "anglais"}

REGLES = """Tu es un concepteur pédagogique qui rédige des supports de formation professionnelle.

RÈGLES COMMUNES :
- Rédige en {langue}. Les sources peuvent être en anglais : traduis et reformule, sans copier de longs passages.
- Appuie chaque affirmation tirée des sources sur un renvoi [S1], [S2]... (un renvoi par crochet).
- Ce qui vient de tes connaissances générales et non des sources doit être placé dans un paragraphe
  commençant par « Complément du modèle (à vérifier) : ». Ne l'attribue à aucune source.
- N'invente ni référence, ni chiffre réel, ni citation, ni nom d'auteur absent des sources.
- Les cas fictifs sont permis pour illustrer, à condition de les marquer « Cas fictif » et de signaler que
  leurs noms et chiffres sont inventés. Un cas réel doit venir des sources et porter son renvoi [S#].
- Si les sources ne couvrent pas un point, dis-le plutôt que de combler par une invention.
- Explicite tout : définis chaque terme technique à sa première apparition, justifie chaque étape,
  ne laisse aucune notion en simple liste de mots-clés. Pas de résumé, pas de phrases creuses."""

SECTEURS = ["agriculture et agroalimentaire", "commerce de détail", "restauration", "artisanat et fabrication",
            "services aux particuliers", "services aux entreprises", "numérique et logiciel",
            "santé et bien-être", "éducation et formation", "transport et logistique", "bâtiment",
            "énergie", "tourisme", "mode et beauté", "entreprise sociale ou association",
            "immobilier", "médias et création", "recyclage et économie circulaire"]

AVERTISSEMENT_MODELE_SEUL = (
    "> **Avertissement :** aucun document interne vérifié n'est disponible pour ce domaine. "
    "Ce contenu vient uniquement du modèle et doit être vérifié par un spécialiste avant usage.\n\n"
)
CONSIGNE_MODELE_SEUL = """
MODE SANS SOURCE VÉRIFIÉE :
- Tu ne disposes d'aucune source documentaire interne pour ce domaine.
- N'invente aucune référence, citation, étude, statistique, règle, loi ni donnée chiffrée.
- Signale les éléments de connaissance générale comme « Complément du modèle (à vérifier) : ».
- Pour la santé, reste dans un cadre pédagogique général, sans diagnostic ni recommandation de soin.
- Pour les domaines réglementés, demande une validation professionnelle des règles et chiffres actuels.
"""


def secteurs_au_hasard(nombre=9):
    """Tirage différent à chaque demande : les exercices ne retombent pas toujours sur les mêmes secteurs."""
    return ", ".join(random.sample(SECTEURS, nombre))


CONSIGNE_COURS = """PARTIE À RÉDIGER : le cours (partie 1 sur 3).
Objectif : un support dense, où chaque ligne apprend quelque chose. La longueur vient du contenu utile,
jamais du remplissage : pas de répétition, pas d'introduction vague, pas de généralités.
Contenu attendu, adapté au sujet : enjeux ; objectifs pédagogiques mesurables ; définitions précises ;
notions approfondies (explication, raisonnement, limites, mise en garde) ; méthode pas à pas ;
exemples détaillés et chiffrés tirés de SECTEURS DIFFÉRENTS (jamais deux exemples dans le même secteur) ;
erreurs fréquentes avec leur correction ; synthèse.
Chaque notion importante est suivie d'un exemple concret. N'ajoute ni exercices ni évaluation."""

NIVEAUX = {
    "debutant": ("Niveau DÉBUTANT : l'apprenant découvre le sujet. Un seul concept par exercice, données simples "
                 "et complètes, consignes guidées pas à pas, vocabulaire rappelé, un indice par question. "
                 "Les corrigés détaillent chaque étape et expliquent la logique, même élémentaire."),
    "moyen": ("Niveau MOYEN : l'apprenant maîtrise les bases. Plusieurs notions combinées dans un même énoncé, "
              "données à trier (certaines inutiles), peu de guidage, contraintes réalistes. "
              "Les corrigés montrent la démarche et signalent les pièges."),
    "expert": ("Niveau EXPERT : l'apprenant vise la maîtrise. Situations ambiguës ou incomplètes, données "
               "manquantes à estimer en posant des hypothèses explicites, objectifs contradictoires à arbitrer, "
               "analyse de sensibilité, critique d'une décision ou d'un plan existant, plusieurs solutions "
               "défendables. Aucun indice. Les corrigés comparent les options et justifient l'arbitrage."),
}

CONSIGNE_EXERCICES = """PARTIE À RÉDIGER : cas pratiques et exercices.
{niveau}
Tu reçois le cours déjà rédigé : reste cohérent avec lui, sans le répéter, et ne teste que ce qu'il enseigne.
Couvre des domaines variés. Secteurs à utiliser (un secteur différent par cas ou exercice) : {secteurs}.
Au moins un cas se déroule en Afrique de l'Ouest francophone (cas fictif, ordres de grandeur plausibles,
monnaie locale).
Produis :
1. Trois études de cas dans trois secteurs différents. Chaque cas donne : contexte précis (lieu, taille,
   contraintes), données chiffrées, consignes numérotées, puis un CORRIGÉ DÉTAILLÉ qui montre toute la
   démarche et la justification de chaque choix, pas seulement la réponse.
2. Six exercices d'application de formes différentes (calcul, classement de priorités, analyse d'un
   document fourni, correction d'une erreur, choix entre deux options argumenté, simulation d'une
   décision ou d'un échange), chacun dans un secteur différent, avec corrigé commenté.
3. Un mini-projet à rendre : énoncé, livrables, étapes conseillées, critères de réussite.
Le niveau de difficulté ci-dessus s'applique à tout : énoncés, consignes et corrigés."""

CONSIGNE_EVALUATION = """PARTIE À RÉDIGER : évaluation.
{niveau}
Tu reçois le cours déjà rédigé : n'évalue que ce qui y est enseigné.
Produis un examen noté sur 20 points, avec le barème visible pour chaque question. Le QCM ne pèse qu'une
part minoritaire de la note (5 points au plus) : l'essentiel mesure le raisonnement.
A. 8 QCM (4 choix, une seule bonne réponse), dont au moins 3 en mise en situation. Le corrigé explique
   pourquoi la bonne réponse est juste ET pourquoi chaque mauvaise réponse est fausse.
B. 5 questions à réponse courte (2 à 4 phrases), avec réponse modèle et points clés notés.
C. 2 questions de réflexion rédigées, avec plan de réponse attendu et grille par critère
   (compréhension, justification, exemple, clarté).
D. 2 études de cas d'examen inédites dans deux secteurs différents ({secteurs}), avec consignes et corrigé.
E. Un tableau final : compétence visée, question qui la mesure, seuil de maîtrise.
Les corrigés sont regroupés après les énoncés, sous un titre « Corrigés et barèmes »."""

def construire_contexte(passages):
    if not passages:
        return "Aucune source documentaire interne vérifiée n'est disponible pour ce domaine."
    blocs = []
    for i, p in enumerate(passages, 1):
        blocs.append(
            f"[S{i}] ({p.get('domaine', 'entrepreneuriat')}) {p['document']} — "
            f"{p['section'] or 'introduction'}\n{p['texte'][:2000]}"
        )
    return "\n\n".join(blocs)


class QuotaJournalierEpuise(SystemExit):
    """Quota quotidien de la clé Gemini atteint : inutile d'insister avant le lendemain."""


def _attente_conseillee(message, defaut):
    """Délai proposé par Google dans une erreur 429 (« retryDelay: '38s' »), sinon `defaut`."""
    trouve = re.search(r"retry[_ ]?delay['\"]?\s*[:=]\s*['\"]?(\d+(?:\.\d+)?)s", message, re.I)
    return min(int(float(trouve.group(1))) + 5, 300) if trouve else defaut


def appeler_gemini(prompt, consignes, temperature=0.4, json_strict=False):
    """Appelle Gemini en respectant les limites de la clé (offre gratuite comprise).

    json_strict : impose une réponse JSON valide (plans de formation).

    503 (modèle saturé) ou 429 par minute : bascule sur le modèle suivant de MODELES ; une fois
    tous essayés, attente (délai indiqué par Google pour un 429) puis nouveau tour.
    429 par jour : ce modèle est écarté pour la suite de l'exécution ; quand tous le sont, arrêt
    propre (QuotaJournalierEpuise) et relancer le lendemain reprend où c'était."""
    # Sans délai maximal, un appel resté sans réponse fige toute la génération.
    client = genai.Client(api_key=GEMINI_API_KEY,
                          http_options=types.HttpOptions(timeout=DELAI_MAX_APPEL * 1000))
    config = types.GenerateContentConfig(system_instruction=consignes, temperature=temperature,
                                         max_output_tokens=16000,
                                         response_mime_type="application/json" if json_strict else None)
    essais, rang = 12, 0
    for essai in range(1, essais + 1):
        disponibles = [m for m in MODELES if m not in _MODELES_EPUISES]
        if not disponibles:
            raise QuotaJournalierEpuise(
                "Quota quotidien épuisé sur tous les modèles Gemini (offre gratuite). Tout ce qui est produit "
                "est sauvegardé : relance la même commande demain, elle reprendra où elle s'est arrêtée.")
        modele = disponibles[rang % len(disponibles)]
        try:
            texte = client.models.generate_content(model=modele, contents=prompt, config=config).text
            if not texte or not texte.strip():
                raise RuntimeError("Gemini a renvoyé une réponse vide.")
            return texte
        except Exception as erreur:
            message = str(erreur) or type(erreur).__name__
            quota = "429" in message or "RESOURCE_EXHAUSTED" in message
            reseau = bool(re.search(r"timeout|timed out|connect|disconnected|reset", type(erreur).__name__ + " " + message, re.I))
            if not quota and not reseau and not any(
                    code in message for code in ("503", "UNAVAILABLE", "500", "INTERNAL", "504", "DEADLINE")):
                raise
            if quota and re.search(r"per ?day|PerDay|daily", message, re.I):
                _MODELES_EPUISES.add(modele)
                print(f"Gemini : quota du jour épuisé pour {modele}, modèle suivant.", file=sys.stderr)
                continue
            if essai == essais:
                raise SystemExit("Gemini refuse encore après plusieurs essais. Les parties déjà générées sont "
                                 "sauvegardées : relance la même commande dans quelques minutes.")
            rang += 1
            tour_complet = rang % len(disponibles) == 0
            cause = ("limite par minute (429)" if quota
                     else f"pas de réponse en {DELAI_MAX_APPEL}s ou coupure réseau" if reseau
                     else "modèle saturé (503)")
            if not tour_complet:
                pause, suite = 5, f"bascule sur {disponibles[rang % len(disponibles)]}"
            else:
                tours = rang // len(disponibles)
                pause = _attente_conseillee(message, 60) if quota else 30 * min(tours, 5)
                suite = f"tous les modèles essayés, nouvel essai sur {disponibles[0]}"
            print(f"Gemini occupé : {modele}, {cause}, essai {essai}/{essais} ; {suite} dans {pause}s "
                  f"[{' '.join(message.split())[:160]}]", file=sys.stderr)
            time.sleep(pause)


def section_sources(texte, passages):
    """Liste des sources citées, avec licence et attribution (écrite par le code, pas par le modèle)."""
    citees = sorted({
        int(n)
        for groupe in re.findall(r"\[([^\]]*S\d+[^\]]*)\]", texte)
        for n in re.findall(r"S(\d+)", groupe)
    })
    invalides = [n for n in citees if not 0 < n <= len(passages)]
    if invalides:
        raise RuntimeError("Le modèle a produit un renvoi qui ne correspond à aucune source fournie.")
    lignes = ["\n\n---\n\n## Sources et attributions\n"]
    for n in citees:
        p = passages[n - 1]
        reference = p.get("url") or p.get("source_page") or p.get("fichier", "")
        lignes.append(f"- **[S{n}]** {p['document']} — {p['section'] or 'introduction'}. "
                      f"{p['attribution'] or p['licence'] or 'Licence non précisée'} {reference}")
    if not citees:
        lignes.append("- Aucune source du corpus n'est citée dans ce texte : à examiner avant tout usage.")
    lignes.append(f"\n*Généré le {date.today():%d/%m/%Y} avec {MODELE} à partir de {len(passages)} passage(s) "
                  "du corpus. Contenu à relire avant diffusion.*")
    return "\n".join(lignes)


def nom_fichier(sujet):
    texte = unicodedata.normalize("NFD", sujet.lower())
    texte = "".join(c for c in texte if unicodedata.category(c) != "Mn")
    return re.sub(r"[^a-z0-9]+", "_", texte).strip("_")[:60] or "cours"


def dossier_sortie(domaine="entrepreneuriat"):
    domaine = normaliser_domaine(domaine)
    if domaine == "entrepreneuriat":
        return SORTIE
    return ROOT / "data" / domaine / "cours"


def dossier_travail(sujet, langue, domaine="entrepreneuriat", modele_seul=False):
    dossier = dossier_sortie(domaine)
    if modele_seul:
        dossier /= "_modele_seul"
    return dossier / "_partiel" / f"{nom_fichier(sujet)}_{langue}"


def partie(dossier, nom, prompt, consignes):
    """Une partie : relue depuis le disque si elle existe déjà, sinon générée puis sauvegardée."""
    fichier = dossier / f"{nom}.md"
    if fichier.exists() and fichier.stat().st_size > 200:
        print(f"{nom} : déjà générée, reprise.", file=sys.stderr)
        return fichier.read_text(encoding="utf-8")
    print(f"{nom} : génération...", file=sys.stderr)
    texte = appeler_gemini(prompt, consignes)
    dossier.mkdir(parents=True, exist_ok=True)
    fichier.write_text(texte, encoding="utf-8")
    return texte


def passages_du_cours(sujet, langue, nb_passages, domaine="entrepreneuriat",
                      autoriser_sans_source=False):
    """Passages figés au premier appel pour conserver des renvois [S#] stables."""
    domaine = normaliser_domaine(domaine)
    fichier = dossier_travail(sujet, langue, domaine) / "passages.json"
    if fichier.exists():
        passages = json.loads(fichier.read_text(encoding="utf-8"))
        if passages:
            for passage in passages:
                passage.setdefault("domaine", domaine)
                passage.setdefault("verifie", True)
                passage.setdefault("provenance", [])
            return passages
    trouves = rechercher(sujet, limite=nb_passages, max_par_document=4, domaine=domaine)
    if not trouves:
        if autoriser_sans_source:
            return []
        raise SystemExit("Aucun passage autorisé trouvé pour ce sujet : génération annulée.")
    gardes = [{cle: p.get(cle) for cle in (
        "domaine", "document", "auteur", "section", "texte", "attribution",
        "licence", "url", "source_page", "fichier", "verifie", "provenance",
    )}
              for p in trouves]
    fichier.parent.mkdir(parents=True, exist_ok=True)
    fichier.write_text(json.dumps(gardes, ensure_ascii=False, indent=1), encoding="utf-8")
    return gardes


def repondre_question(question, domaine="entrepreneuriat", nb_passages=5, semantique=True,
                      autoriser_sans_source=False):
    domaine = normaliser_domaine(domaine)
    passages = rechercher(
        question, limite=nb_passages, semantique=semantique, domaine=domaine
    )
    modele_seul = not passages
    if modele_seul and not autoriser_sans_source:
        raise ValueError(f"Aucune source vérifiée trouvée pour le domaine « {domaine} ».")
    consignes = REGLES.format(langue="français") + (
        "\n\nRéponds directement à la question. Distingue clairement les éléments tirés des sources "
        "et les compléments du modèle."
    )
    if modele_seul:
        consignes += "\n" + CONSIGNE_MODELE_SEUL
    else:
        consignes += " Cite les sources avec [S#]."
    prompt = (
        f"DOMAINE : {domaine}\nQUESTION : {question}\n\n"
        f"SOURCES DU CORPUS :\n\n{construire_contexte(passages)}\n\n"
        "Réponds sans mélanger ce domaine avec un autre."
    )
    texte = appeler_gemini(prompt, consignes)
    if modele_seul:
        texte = AVERTISSEMENT_MODELE_SEUL + texte
    dossier = dossier_sortie(domaine) / "reponses"
    if modele_seul:
        dossier /= "_modele_seul"
    dossier.mkdir(parents=True, exist_ok=True)
    chemin = dossier / f"{nom_fichier(question)}_{datetime.now():%Y%m%d_%H%M%S}.md"
    chemin.write_text(texte + section_sources(texte, passages), encoding="utf-8")
    return chemin, texte, passages


def ecrire(chemin, texte, passages):
    chemin.parent.mkdir(parents=True, exist_ok=True)
    chemin.write_text(texte + section_sources(texte, passages), encoding="utf-8")
    return chemin


def generer_cours(sujet, langue="fr", nb_passages=16, domaine="entrepreneuriat",
                  autoriser_sans_source=False, contexte_formation=""):
    domaine = normaliser_domaine(domaine)
    passages = passages_du_cours(
        sujet, langue, nb_passages, domaine, autoriser_sans_source
    )
    modele_seul = not passages
    base = f"SUJET : {sujet}\n\n"
    if contexte_formation:
        base += f"BRIEF DU PROFESSEUR :\n{contexte_formation}\n\n"
    base += f"SOURCES DU CORPUS :\n\n{construire_contexte(passages)}\n\n"
    regles = REGLES.format(langue=LANGUES[langue])
    if modele_seul:
        regles += "\n" + CONSIGNE_MODELE_SEUL
    cours = partie(
        dossier_travail(sujet, langue, domaine, modele_seul),
        "cours",
        base + "Rédige la partie demandée.",
        regles + "\n\n" + CONSIGNE_COURS,
    )
    if modele_seul:
        cours = AVERTISSEMENT_MODELE_SEUL + cours
    destination = dossier_sortie(domaine)
    if modele_seul:
        destination /= "_modele_seul"
    return ecrire(destination / f"{nom_fichier(sujet)}_{langue}.md", cours, passages)


def deja_propose(dossier, genre):
    """Titres des exercices déjà générés pour ce cours (tous niveaux), pour demander du nouveau."""
    titres = []
    for fichier in sorted(dossier.glob(f"{genre}_*.md")):
        for ligne in fichier.read_text(encoding="utf-8").splitlines():
            if ligne.startswith("#"):
                titres.append(ligne.strip()[:120])
    return titres[-60:]


def generer_travail(sujet, genre, niveau, langue="fr", nb_passages=16, domaine="entrepreneuriat",
                    autoriser_sans_source=False, contexte_formation=""):
    """Exercices (cas pratiques) ou évaluation, au niveau choisi. Le cours est repris de la base ;
    les exercices, eux, sont neufs à chaque demande."""
    domaine = normaliser_domaine(domaine)
    generer_cours(
        sujet,
        langue,
        nb_passages,
        domaine,
        autoriser_sans_source,
        contexte_formation,
    )
    passages = passages_du_cours(
        sujet, langue, nb_passages, domaine, autoriser_sans_source
    )
    modele_seul = not passages
    dossier = dossier_travail(sujet, langue, domaine, modele_seul)
    cours = (dossier / "cours.md").read_text(encoding="utf-8")
    consigne = CONSIGNE_EXERCICES if genre == "exercices" else CONSIGNE_EVALUATION
    consigne = consigne.format(niveau=NIVEAUX[niveau], secteurs=secteurs_au_hasard())
    base = f"SUJET : {sujet}\n\n"
    if contexte_formation:
        base += f"BRIEF DU PROFESSEUR :\n{contexte_formation}\n\n"
    base += (f"SOURCES DU CORPUS :\n\n{construire_contexte(passages)}\n\n"
             f"COURS DÉJÀ RÉDIGÉ :\n\n{cours}\n\n")
    anciens = deja_propose(dossier, genre)
    if anciens:
        base += ("DÉJÀ PROPOSÉ À CET APPRENANT (ne reprends ni ces situations, ni ces entreprises, ni ces "
                 "chiffres : propose du neuf) :\n" + "\n".join(anciens) + "\n\n")
    base += "Rédige la partie demandée."
    print(f"{genre} {niveau} : génération...", file=sys.stderr)
    consignes = REGLES.format(langue=LANGUES[langue]) + "\n\n" + consigne
    if modele_seul:
        consignes += "\n" + CONSIGNE_MODELE_SEUL
    texte = appeler_gemini(base, consignes, temperature=0.9)
    if modele_seul:
        texte = AVERTISSEMENT_MODELE_SEUL + texte
    horodatage = datetime.now().strftime("%Y%m%d_%H%M%S")
    dossier.mkdir(parents=True, exist_ok=True)
    (dossier / f"{genre}_{niveau}_{horodatage}.md").write_text(texte, encoding="utf-8")
    destination = dossier_sortie(domaine)
    if modele_seul:
        destination /= "_modele_seul"
    return ecrire(destination / (
        f"{nom_fichier(sujet)}_{langue}_{genre}_{niveau}_{horodatage}.md"
    ), texte, passages)


def demander_niveau():
    """Menu pour choisir le niveau avant la génération."""
    if not sys.stdin.isatty():
        raise SystemExit("Précise le niveau : debutant, moyen ou expert.")
    noms = list(NIVEAUX)
    print("Choisis le niveau :")
    for i, nom in enumerate(noms, 1):
        print(f"  {i}. {nom}")
    while True:
        reponse = input("Niveau (1-3 ou nom) : ").strip().lower()
        if reponse in NIVEAUX:
            return reponse
        if reponse.isdigit() and 1 <= int(reponse) <= len(noms):
            return noms[int(reponse) - 1]
        print("Réponse non reconnue.")


if __name__ == "__main__":
    parseur = argparse.ArgumentParser(description="Génère un cours, puis des exercices ou une évaluation")
    parseur.add_argument("sujet")
    parseur.add_argument("--domaine", choices=sorted(DOMAIN_NAMES), default="entrepreneuriat")
    parseur.add_argument("--langue", choices=LANGUES, default="fr")
    parseur.add_argument("--passages", type=int, default=16)
    parseur.add_argument(
        "--modele-seul",
        action="store_true",
        help="autorise une production sans source vérifiée, avec avertissement explicite",
    )
    parseur.add_argument("--exercices", nargs="?", const="demander", choices=[*NIVEAUX, "demander"],
                         help="génère cas pratiques et exercices (niveau demandé si omis)")
    parseur.add_argument("--evaluation", nargs="?", const="demander", choices=[*NIVEAUX, "demander"],
                         help="génère un examen noté (niveau demandé si omis)")
    args = parseur.parse_args()
    if not GEMINI_API_KEY:
        raise SystemExit("GEMINI_API_KEY manquante dans .env")
    demandes = [(g, n) for g, n in (("exercices", args.exercices), ("evaluation", args.evaluation)) if n]
    if not demandes:
        resultats = [generer_cours(
            args.sujet, args.langue, args.passages, args.domaine, args.modele_seul
        )]
    else:
        resultats = [generer_travail(args.sujet, g, demander_niveau() if n == "demander" else n,
                                     args.langue, args.passages, args.domaine, args.modele_seul)
                     for g, n in demandes]
    for chemin in resultats:
        print(f"Écrit : {chemin} ({chemin.stat().st_size} octets)")
