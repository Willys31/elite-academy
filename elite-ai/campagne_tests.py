"""Campagne de tests d'Elite AI sur les 11 domaines (système actuel : Gemini + corpus + Scholar).

    python campagne_tests.py --liste
    python campagne_tests.py --domaine sante
    python campagne_tests.py --domaine tous --tests 1,2 --pause 20
    python campagne_tests.py --domaine entrepreneuriat --mode seul    (témoin : Gemini sans source)

Quatre tests par domaine : 1 cours expert, 2 recherche et analyse (publications Google Scholar),
3 étude de cas, 4 évaluation. Les demandes sont figées dans data/tests/campagne_1/demandes.json pour
refaire exactement les mêmes tests avec le futur modèle entraîné. Le script ne note rien : il conserve
chaque production et ajoute des contrôles automatiques (sections, renvois, références introuvables dans
les sources fournies). La notation sur 100 se fait ensuite, avec relecture humaine.
"""
import argparse
import json
import re
import sys
import time
from datetime import date
from pathlib import Path

from corpus import rechercher
from generer_cours import LANGUES, REGLES, appeler_gemini, construire_contexte, partie

ROOT = Path(__file__).resolve().parent
DOSSIER = ROOT / "data" / "tests" / "campagne_1"
CORPUS_DOMAINES = {"entrepreneuriat"}  # seul domaine qui possède un corpus interne
CLES = ("document", "section", "texte", "attribution", "licence", "url", "sens")

# clé: (libellé, sujet de test, requête Google Scholar en anglais)
DOMAINES = {
    "entrepreneuriat": ("Entrepreneuriat", "Identification et validation d'une opportunité commerciale",
                        "entrepreneurial opportunity identification validation"),
    "sante": ("Santé", "Management de la qualité des services de santé", "quality management healthcare services"),
    "marketing": ("Marketing", "Segmentation et comportement du consommateur", "market segmentation consumer behavior"),
    "administration_publique": ("Administration publique", "Gouvernance et performance des services publics",
                                "public sector governance performance"),
    "hotellerie": ("Hôtellerie", "Gestion de l'expérience et de la satisfaction client", "hotel guest experience satisfaction"),
    "restauration": ("Restauration", "Gestion des stocks et rentabilité d'un restaurant",
                     "restaurant inventory management profitability"),
    "vente": ("Vente", "Négociation commerciale et traitement des objections", "sales negotiation objection handling"),
    "banque": ("Banque", "Analyse du risque de crédit", "credit risk analysis banks"),
    "telecommunications": ("Télécommunications", "Transformation numérique des télécommunications",
                           "digital transformation telecommunications"),
    "education": ("Éducation", "Ingénierie pédagogique et évaluation des compétences",
                  "instructional design competency assessment"),
    "luxe": ("Luxe", "Positionnement et fidélisation dans le secteur du luxe", "luxury brand positioning customer loyalty"),
}

DEMANDES = {
    1: """Rédige un cours expert, approfondi et documenté sur : {sujet} (domaine : {domaine}).
Il comporte, selon le sujet : introduction et problématique ; objectifs et compétences visées ; définitions et
fondements scientifiques ; théories et approches de référence ; explications détaillées des concepts ; méthodes
et outils professionnels ; données et exemples documentés ; études de cas ; analyse critique ; limites et
controverses ; applications concrètes ; synthèse et exercices. Pas de cours superficiel fait surtout de
définitions : niveau d'analyse expert, explications accessibles. Utilise des titres de section explicites.
Exigence de terrain : chaque méthode ou outil professionnel majeur du sujet est traité en chapitre complet —
définition, objectifs, démarche pas à pas, exemple appliqué et chiffré ou dialogue réaliste dans un secteur
concret, erreurs fréquentes et freins avec leur correction. Les exemples parlent le langage du métier
(situations de terrain, phrases types, calculs), pas seulement celui de la théorie.
Ne cite que ce qui figure dans les sources fournies ; signale ce qui n'est pas vérifiable.""",
    2: """À partir des publications fournies, recherche et analyse les connaissances sur : {sujet}.
Pour chaque publication utile : auteurs et date, méthode, résultats, limites. N'indique que ce qui figure dans
les éléments fournis ; sinon écris « non disponible dans les éléments fournis ». Confronte ensuite les
publications entre elles (convergences, contradictions, lacunes) au lieu de les juxtaposer. Termine par un
tableau de traçabilité : publication, ce qui est vérifié, ce qui ne l'est pas. N'invente aucune référence.""",
    3: """Crée une étude de cas professionnelle approfondie sur : {sujet} (domaine : {domaine}).
Indique en tête si le cas est RÉEL (documenté par une source fournie, avec renvoi) ou FICTIF (construit pour
l'apprentissage, noms et chiffres inventés). Privilégie, lorsque c'est pertinent, la réalité africaine et
ivoirienne. Structure obligatoire, chaque partie développée :
1. Contexte détaillé avec données chiffrées (taille, effectifs, volumes, prix, coûts — inventés et plausibles
   si le cas est fictif) ; 2. Définition précise du problème ; 3. Contraintes (financières, humaines,
   réglementaires, de délai) ; 4. Analyse des causes, hiérarchisées ; 5. Au moins trois pistes de résolution,
   chacune chiffrée (investissement, coûts, gains attendus) avec ses limites ; 6. Recommandation finale :
   l'option retenue, pourquoi elle l'emporte sur les autres, les risques résiduels et les premières étapes de
   mise en œuvre ; 7. Trois questions de discussion pour l'apprenant.""",
    4: """À partir du cours fourni, produis un examen complet sur : {sujet}, noté sur 20 points, barème visible
pour chaque question. N'évalue que ce que le cours enseigne. Le QCM pèse 5 points au plus : l'essentiel mesure
le raisonnement et l'application.
A. 8 QCM (4 choix, une seule bonne réponse), dont au moins 3 en mise en situation professionnelle.
B. 5 questions à réponse courte (2 à 4 phrases attendues).
C. 2 questions de réflexion rédigées.
D. 2 études de cas d'examen inédites (différentes de celles du cours), avec données chiffrées et travail à faire.
E. Un tableau final : compétence visée, question qui la mesure, seuil de maîtrise.
Puis, sous un titre « Corrigés et barèmes » : pour chaque QCM, pourquoi la bonne réponse est juste ET pourquoi
chaque mauvaise est fausse ; réponses modèles des questions courtes avec points clés notés ; plan de réponse
attendu et grille par critère (compréhension, justification, exemple, clarté) pour les questions de réflexion ;
corrigé argumenté et chiffré des deux cas.""",
}

GRILLE = {"Profondeur des recherches": 20, "Fiabilité des informations et des sources": 20,
          "Qualité et clarté des explications": 15, "Analyse critique": 15,
          "Application professionnelle": 15, "Structure et cohérence": 10, "Adaptation au domaine": 5}

# Le cours est écrit en 4 appels : un seul appel donnait une demi-page. Chaque appel traite ses sections à fond.
GROUPES_T1 = [
    "1. Introduction et problématique (enjeux, question centrale, contexte africain et international) ; "
    "2. Objectifs et compétences visées (mesurables) ; 3. Définitions et fondements scientifiques (origine du concept, "
    "définitions comparées, vocabulaire précis).",
    "4. Théories et approches de référence : au moins quatre, chacune avec son auteur ou courant s'il figure dans les "
    "sources, son principe, ses apports, ses limites et ce qui l'oppose aux autres ; "
    "5. Concepts expliqués un par un : définition, raisonnement, exemple chiffré, erreur fréquente.",
    "6. Méthodes et outils professionnels : chaque méthode ou outil majeur en chapitre complet (définition, "
    "objectifs, démarche pas à pas, exemple appliqué et chiffré ou dialogue réaliste de terrain, erreurs "
    "fréquentes et freins avec leur correction) ; 7. Données et exemples documentés (ne cite un chiffre que "
    "s'il figure dans une source) ; "
    "8. Études de cas développées dans des secteurs différents, dont une réalité africaine ou ivoirienne.",
    "9. Analyse critique (forces et faiblesses des approches, comparaison) ; 10. Limites et controverses ; "
    "11. Applications concrètes (usages professionnels, décisions à prendre) ; 12. Synthèse ; "
    "13. Exercices d'entraînement (4 au plus, avec corrigés).",
]
CONSIGNE_PARTIE = """PARTIE {n} SUR {total} DU COURS EXPERT. Sections à rédiger, et seulement celles-ci : {sections}
Chaque section est un développement complet : explication du raisonnement, exemples chiffrés, mise en garde,
et non une liste de définitions ni un résumé. Un lecteur qui n'a jamais vu le sujet doit pouvoir comprendre
puis appliquer. Titres « ## » repris tels quels. Niveau d'analyse expert, formulation accessible. La longueur
vient du contenu utile, jamais du remplissage."""


SECTIONS_T1 = {
    "introduction et problématique": r"introduction|probl[ée]matique", "objectifs et compétences": r"objectifs?|comp[ée]tences",
    "définitions et fondements": r"d[ée]finitions?|fondements?", "théories et approches": r"th[ée]ori|approches?",
    "méthodes et outils": r"m[ée]thodes?|outils", "données et exemples": r"donn[ée]es|exemples?",
    "études de cas": r"[ée]tudes? de cas|cas pratiques?", "analyse critique": r"critique",
    "limites et controverses": r"limites?|controverses?|d[ée]bats?", "applications concrètes": r"applications?",
    "synthèse et exercices": r"synth[èe]se|exercices?",
}


def figer_demandes():
    """Écrit les demandes une seule fois : elles ne doivent plus changer entre les campagnes."""
    fichier = DOSSIER / "demandes.json"
    contenu = {"campagne": 1, "version_demandes": 2, "date": date.today().isoformat(), "demandes": DEMANDES, "grille_100_points": GRILLE,
               "sujets": {c: {"domaine": d[0], "sujet": d[1], "requete_scholar": d[2]} for c, d in DOMAINES.items()}}
    DOSSIER.mkdir(parents=True, exist_ok=True)
    if fichier.exists():
        ancien = json.loads(fichier.read_text(encoding="utf-8"))
        if ancien.get("version_demandes") == contenu["version_demandes"] and (
                ancien["demandes"] != {str(k): v for k, v in DEMANDES.items()} or ancien["sujets"] != contenu["sujets"]):
            print("ATTENTION : demandes ou sujets modifiés sans changer version_demandes : les domaines déjà "
                  "testés ne sont plus comparables.", file=sys.stderr)
        contenu["date"] = ancien.get("date", contenu["date"])
    fichier.write_text(json.dumps(contenu, ensure_ascii=False, indent=1), encoding="utf-8")


def charger_scholar(cle, requete):
    """Publications collectées pour la requête de la campagne, dédoublonnées (le collecteur en laisse passer)."""
    fichier = ROOT / "data" / "domains" / cle / "scholar" / "publications_brutes.jsonl"
    if not fichier.exists():
        return [], 0
    vus, gardes, doublons = set(), [], 0
    for ligne in fichier.read_text(encoding="utf-8").splitlines():
        if not ligne.strip():
            continue
        r = json.loads(ligne)
        if r.get("search_query") != requete:
            continue
        identifiant = r.get("link") or r.get("title")
        if identifiant in vus:
            doublons += 1
            continue
        vus.add(identifiant)
        gardes.append(r)
    return gardes, doublons


def passage_scholar(r):
    reference = (r.get("raw_record") or {}).get("displayed_link") or "non disponible"
    return {"document": r.get("title") or "(sans titre)", "section": "Google Scholar : métadonnées non vérifiées",
            "texte": f"Référence affichée par Google Scholar : {reference}\nExtrait : {r.get('snippet') or 'aucun'}\n"
                     f"Lien : {r.get('link') or 'non disponible'}",
            "attribution": "Référence Google Scholar, texte intégral non consulté", "licence": "non vérifiée",
            "url": r.get("link") or "", "sens": None}


def passages_corpus(sujet, limite):
    return [{c: p.get(c) for c in CLES} for p in rechercher(sujet, limite=limite, max_par_document=4)]


def passages_cours(cle, sujet, scholar, mode, dossier):
    """Sources figées au premier appel, pour que les renvois [S#] des tests 1, 3 et 4 restent cohérents."""
    fichier = dossier / f"contexte_{mode}.json"
    if fichier.exists():
        return json.loads(fichier.read_text(encoding="utf-8"))
    passages = []
    if mode == "systeme":
        passages = (passages_corpus(sujet, 10) if cle in CORPUS_DOMAINES else []) + [passage_scholar(r) for r in scholar[:8]]
    fichier.write_text(json.dumps(passages, ensure_ascii=False, indent=1), encoding="utf-8")
    return passages


def controler(texte, passages, sections=None):
    """Contrôles automatiques : ce n'est pas une note, seulement des faits à examiner."""
    sources = " ".join(f"{p['document']} {p['section']} {p['texte']} {p['url']}" for p in passages).lower()
    renvois = [int(n) for g in re.findall(r"\[([^\]]*S\d+[^\]]*)\]", texte) for n in re.findall(r"S(\d+)", g)]
    introuvables = []
    for nom, annee in re.findall(r"([A-ZÉ][\w'’\-]{2,})(?: et al\.?| (?:&|and|et) [A-ZÉ][\w'’\-]+)?(?:,\s*|\s*\(|\s+)"
                                 r"((?:19|20)\d{2})", texte):
        if nom.lower() not in sources or annee not in sources:
            introuvables.append(f"{nom} {annee}")
    for ref in re.findall(r"10\.\d{4,9}/[^\s)\]]+|https?://[^\s)\]>]+", texte):
        if ref.rstrip(".,;").lower() not in sources:
            introuvables.append(ref.rstrip(".,;"))
    titres = [ligne for ligne in texte.splitlines() if ligne.startswith("#")]
    resultat = {"mots": len(texte.split()), "sources_fournies": len(passages), "renvois": len(renvois),
                "sources_distinctes_citees": len(set(renvois)),
                "renvois_invalides": sorted({n for n in renvois if n < 1 or n > len(passages)}),
                "mentions_complement_du_modele": texte.count("Complément du modèle"),
                "references_introuvables_dans_les_sources": sorted(set(introuvables))[:30]}
    if sections:
        resultat["sections_absentes_des_titres"] = [s for s, motif in sections.items()
                                                    if not any(re.search(motif, t, re.I) for t in titres)]
    return resultat


def produire(dossier, nom, demande, passages, regles, pause, extra=""):
    contexte = construire_contexte(passages) if passages else "(aucune source fournie : tout relève du Complément du modèle)"
    prompt = f"SOURCES :\n\n{contexte}\n\n{extra}DEMANDE :\n{demande}"
    neuf = not (dossier / f"{nom}.md").exists()
    texte = partie(dossier, nom, prompt, regles)
    if neuf:
        time.sleep(pause)  # ménage le quota gratuit de Gemini
    return texte


def produire_cours(dossier, mode, demande, passages, regles, pause):
    """Test 1 : cours expert en plusieurs parties, chacune reprise sur disque si elle existe."""
    parties = []
    for n, sections in enumerate(GROUPES_T1, 1):
        contexte = construire_contexte(passages) if passages else "(aucune source fournie : tout relève du Complément du modèle)"
        deja = "\n".join(l for t in parties for l in t.splitlines() if l.startswith("#"))
        prompt = (f"SOURCES :\n\n{contexte}\n\nDEMANDE GÉNÉRALE :\n{demande}\n\n"
                  + (f"TITRES DÉJÀ RÉDIGÉS (ne les répète pas, poursuis le cours) :\n{deja}\n\n" if deja else "")
                  + "Rédige la partie demandée.")
        neuf = not (dossier / f"t1_cours_{mode}_p{n}.md").exists()
        parties.append(partie(dossier, f"t1_cours_{mode}_p{n}", prompt,
                              regles + "\n\n" + CONSIGNE_PARTIE.format(n=n, total=len(GROUPES_T1), sections=sections)))
        if neuf:
            time.sleep(pause)
    texte = "\n\n".join(parties)
    (dossier / f"t1_cours_{mode}.md").write_text(texte, encoding="utf-8")
    return texte


def lancer(cle, tests, mode, pause):
    libelle, sujet, requete = DOMAINES[cle]
    dossier = DOSSIER / cle
    dossier.mkdir(parents=True, exist_ok=True)
    regles = REGLES.format(langue=LANGUES["fr"])
    scholar, doublons = charger_scholar(cle, requete)
    fichier_controles = dossier / "controles.json"
    controles = json.loads(fichier_controles.read_text(encoding="utf-8")) if fichier_controles.exists() else {}
    controles["_scholar"] = {"requete": requete, "publications_uniques": len(scholar), "doublons_ignores": doublons}
    demande = lambda n: DEMANDES[n].format(sujet=sujet, domaine=libelle)
    print(f"\n===== {libelle} : {sujet} (mode {mode}) =====", file=sys.stderr)
    passages = passages_cours(cle, sujet, scholar, mode, dossier) if {1, 3, 4} & set(tests) else []
    for n in sorted(tests):
        if n == 1:
            nom = f"t1_cours_{mode}"
            texte = produire_cours(dossier, mode, demande(1), passages, regles, pause)
            controles[nom] = controler(texte, passages, SECTIONS_T1)
        elif n == 2:
            nom = "t2_recherche"
            if mode != "systeme":
                continue
            sources = [passage_scholar(r) for r in scholar[:8]]
            if cle in CORPUS_DOMAINES:
                sources += passages_corpus(sujet, 6)
            if not sources:
                (dossier / f"{nom}.md").write_text("NON TESTÉ : aucune publication Scholar collectée pour la requête "
                                                   f"« {requete} » et aucun corpus interne pour ce domaine.\n", encoding="utf-8")
                controles[nom] = {"non_teste": "aucune source"}
            else:
                (dossier / "contexte_recherche.json").write_text(json.dumps(sources, ensure_ascii=False, indent=1), encoding="utf-8")
                texte = produire(dossier, nom, demande(2), sources, regles, pause)
                controles[nom] = controler(texte, sources)
        elif n == 3:
            nom = f"t3_cas_{mode}"
            texte = produire(dossier, nom, demande(3), passages, regles, pause)
            controles[nom] = controler(texte, passages)
        elif n == 4:
            cours = dossier / f"t1_cours_{mode}.md"
            if not cours.exists():
                raise SystemExit("Le test 4 s'appuie sur le cours : lance d'abord le test 1 pour ce domaine.")
            nom = f"t4_evaluation_{mode}"
            texte = produire(dossier, nom, demande(4), passages, regles, pause,
                             extra=f"COURS DÉJÀ RÉDIGÉ :\n\n{cours.read_text(encoding='utf-8')}\n\n")
            controles[nom] = controler(texte, passages)
        fichier_controles.write_text(json.dumps(controles, ensure_ascii=False, indent=1), encoding="utf-8")


def lister():
    print(f"{'clé':24} {'sujet':62} Scholar  tests faits")
    for cle, (libelle, sujet, requete) in DOMAINES.items():
        scholar, _ = charger_scholar(cle, requete)
        faits = "".join(str(i) if list((DOSSIER / cle).glob(f"t{i}_*.md")) else "." for i in (1, 2, 3, 4))
        print(f"{cle:24} {sujet[:60]:62} {len(scholar):>3}      {faits}")
    print("\nCollecte Scholar d'un domaine (consomme du crédit Apify) :")
    print('  python collecteur_scholar.py --domain <clé> --query "<requête>" --num 8 --pages 1')
    for cle, (_, _, requete) in DOMAINES.items():
        print(f'  {cle:24} --query "{requete}"')


if __name__ == "__main__":
    parseur = argparse.ArgumentParser(description="Campagne de tests d'Elite AI")
    parseur.add_argument("--liste", action="store_true")
    parseur.add_argument("--domaine", help="clé du domaine ou 'tous'")
    parseur.add_argument("--tests", default="1,2,3,4")
    parseur.add_argument("--mode", choices=("systeme", "seul"), default="systeme",
                         help="seul = témoin : Gemini sans aucune source")
    parseur.add_argument("--pause", type=int, default=15, help="secondes entre deux appels Gemini")
    args = parseur.parse_args()
    figer_demandes()
    if args.liste or not args.domaine:
        lister()
        raise SystemExit
    choisis = list(DOMAINES) if args.domaine == "tous" else [args.domaine]
    if any(c not in DOMAINES for c in choisis):
        raise SystemExit(f"Domaine inconnu. Clés valides : {', '.join(DOMAINES)}")
    for cle in choisis:
        lancer(cle, [int(t) for t in args.tests.split(",")], args.mode, args.pause)
    print(f"\nRésultats : {DOSSIER}", file=sys.stderr)
