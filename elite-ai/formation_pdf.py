"""Mode B : formation complète à partir d'un PDF importé par le formateur.

    python formation_pdf.py chemin/vers/document.pdf --domaine banque [--langue fr] [--niveau moyen] [--pause 12]

Déroulé : extraction du texte page par page (pypdf, figée dans document.json), 1 appel Gemini pour
le plan — fidèle au contenu réel du document, chaque leçon reliée à ses pages — puis pour CHAQUE
leçon un appel « cours » (citations [PAGE n] obligatoires, compléments hors document marqués
« Complément du modèle (à vérifier) ») et un appel « travaux » identique au Mode A (2 exercices
corrigés, QCM JSON 6 questions, étude de cas corrigée) avec les mêmes vérifications et
régénérations. Les résultats ont exactement la même structure que le Mode A
(plan.json, statut.json, lecons/, formation.json, formation_complete.md, formation_apprenant.md) :
l'export PDF (exporter_pdf.py) et l'import Elite Academy s'appliquent tels quels, et un PDF exporté
du Mode A peut être réimporté ici — le contenu généré ressert.
Chaque pièce est sauvegardée dès qu'elle est produite : relancer la même commande reprend où ça
s'est arrêté.
"""
import argparse
import json
import re
import shutil
import sys
from pathlib import Path

from corpus import DOMAIN_NAMES, normaliser_domaine
from formation import (CONSIGNE_LECON_TRAVAUX, ESSAIS_PAR_PARTIE, _brief_texte, _extraire_json,
                       _produire, _statut, assembler, extraire_qcm, verifier_travaux)
from generer_cours import LANGUES, NIVEAUX, REGLES, appeler_gemini, nom_fichier
from ingestion_elite_ai_v2 import extract_pdf

ROOT = Path(__file__).resolve().parent
MAX_CAR_PAGE_PLAN = 900      # extrait par page envoyé pour concevoir le plan
MAX_CAR_PAGE_LECON = 4500    # texte par page envoyé pour rédiger une leçon
MAX_PAGES_LECON = 12         # pages de contexte maximum par leçon

CONSIGNE_PLAN_PDF = """Tu conçois le PLAN d'une formation professionnelle complète à partir du DOCUMENT fourni, rien d'autre.
Réponds UNIQUEMENT par un objet JSON valide (aucun texte autour, pas de bloc de code), de la forme :
{"titre": str, "description": str (5 à 8 phrases), "objectifs_pedagogiques": [str, mesurables],
 "competences_visees": [str], "prerequis": [str], "public_cible": str, "niveau": str, "duree": str,
 "methodes_pedagogiques": [str],
 "modules": [{"titre": str, "lecons": [{"titre": str, "objectif": str, "pages": [int]}]}]}
Règles : le plan suit le CONTENU RÉEL du document (sa progression, ses chapitres), sans inventer de
thème absent du document ; "pages" liste les numéros des pages du document que la leçon couvre
(obligatoire, jamais vide) ; une leçon = UNE notion ou UNE technique précise ; les intitulés parlent
le langage du métier ; tout est rédigé en {langue}. N'invente aucune référence scientifique."""

CONSIGNE_LECON_COURS_PDF = """PARTIE À RÉDIGER : le cours d'UNE seule leçon (pas de la formation entière), FIDÈLE au document fourni.
La leçon est un chapitre complet et dense : introduction brève (pourquoi cette leçon) ; la notion ou
la technique expliquée à fond d'après le document (définition, principe, raisonnement) ; démarche pas
à pas ; au moins un exemple appliqué et chiffré OU un dialogue réaliste de terrain, repris du document
quand il en contient ; erreurs fréquentes et freins avec leur correction ; synthèse en 3 à 5 points.
Chaque information tirée du document est citée sous la forme [PAGE n] — au moins 3 citations dans la
leçon, uniquement vers les pages fournies. Tout apport qui ne vient PAS du document commence par
« Complément du modèle (à vérifier) : ». N'invente ni citation ni numéro de page. N'empiète ni sur
les autres leçons ni sur les exercices. La longueur vient du contenu utile, jamais du remplissage."""


def extraire_document(source, dossier):
    """Extraction figée du PDF (document.json) ; relue telle quelle aux reprises."""
    fichier = dossier / "document.json"
    if fichier.exists():
        return json.loads(fichier.read_text(encoding="utf-8"))
    pages = extract_pdf(Path(source))
    if not pages:
        raise ValueError("Le PDF ne contient aucun texte extractible (PDF scanné ?) : OCR nécessaire "
                         "avant import.")
    document = {"fichier": Path(source).name,
                "titre": next((l.strip() for p in pages for l in p["text"].splitlines() if l.strip()),
                              Path(source).stem)[:180],
                "nb_pages": max(p["location_number"] for p in pages),
                "pages": [{"page": p["location_number"], "texte": p["text"]} for p in pages]}
    fichier.write_text(json.dumps(document, ensure_ascii=False, indent=1), encoding="utf-8")
    return document


def _contexte_pages(document, numeros=None, max_car=MAX_CAR_PAGE_LECON):
    pages = [p for p in document["pages"] if numeros is None or p["page"] in numeros]
    return "\n\n".join(f"[PAGE {p['page']}]\n{p['texte'][:max_car]}" for p in pages)


def plan_depuis_document(dossier, brief, langue, document):
    fichier = dossier / "plan.json"
    if fichier.exists():
        return json.loads(fichier.read_text(encoding="utf-8"))
    valides = {p["page"] for p in document["pages"]}
    prompt = (f"FORMULAIRE DU PROFESSEUR :\n{_brief_texte(brief)}\n\n"
              f"DOCUMENT IMPORTÉ : {document['titre']} ({document['nb_pages']} pages)\n"
              f"CONTENU PAR PAGE (extraits) :\n{_contexte_pages(document, max_car=MAX_CAR_PAGE_PLAN)}\n\n"
              "Conçois le plan de la formation à partir de ce document.")
    consigne = CONSIGNE_PLAN_PDF.replace("{langue}", LANGUES[langue])
    for essai in range(1, ESSAIS_PAR_PARTIE + 1):
        texte = appeler_gemini(prompt, consigne, temperature=0.4, json_strict=True)
        try:
            plan = _extraire_json(texte)
            if plan.get("modules") and all(m.get("lecons") for m in plan["modules"]):
                break
            probleme = "plan sans modules ou module sans leçon"
        except ValueError as erreur:
            probleme = f"JSON invalide ({erreur})"
        print(f"plan : {probleme}, essai {essai}/{ESSAIS_PAR_PARTIE}.", file=sys.stderr)
        if essai == ESSAIS_PAR_PARTIE:
            raise ValueError(f"Plan inexploitable après {ESSAIS_PAR_PARTIE} essais : {probleme}. "
                             "Relance la commande.")
    for module in plan["modules"]:  # pages hors document retirées ; leçon sans page -> tout le document
        for lecon in module["lecons"]:
            pages = [p for p in (lecon.get("pages") or []) if isinstance(p, int) and p in valides]
            lecon["pages"] = sorted(dict.fromkeys(pages))[:MAX_PAGES_LECON] or sorted(valides)[:MAX_PAGES_LECON]
    fichier.write_text(json.dumps(plan, ensure_ascii=False, indent=1), encoding="utf-8")
    return plan


def verifier_cours_pdf(texte, pages_valides):
    """Le cours doit citer [PAGE n] et seulement vers des pages réellement fournies."""
    if len(texte.strip()) < 200:
        return ["cours vide ou trop court"]
    citees = {int(n) for n in re.findall(r"\[PAGE\s+(\d+)\]", texte, re.I)}
    if not citees:
        return ["aucune citation [PAGE n] vers le document"]
    hors = sorted(citees - set(pages_valides))
    if hors:
        return [f"citation(s) vers des pages non fournies : {', '.join(map(str, hors))}"]
    return []


def generer_formation_pdf(source, domaine, langue="fr", niveau="moyen", pause=12,
                          brief_complet=None, identifiant=None):
    domaine = normaliser_domaine(domaine)
    source = Path(source)
    if not source.exists():
        raise ValueError(f"PDF introuvable : {source}")
    identifiant = identifiant or nom_fichier(source.stem)
    dossier = ROOT / "data" / domaine / "formations" / identifiant
    (dossier / "lecons").mkdir(parents=True, exist_ok=True)
    copie = dossier / "source.pdf"
    if not copie.exists():
        shutil.copyfile(source, copie)

    document = extraire_document(copie, dossier)
    brief = dict(brief_complet or {})
    brief.setdefault("besoin_de_formation", f"Formation construite sur le document « {document['titre']} »")
    fichier_brief = dossier / "brief.json"
    if not fichier_brief.exists():
        fichier_brief.write_text(json.dumps({**brief, "domaine": domaine, "langue": langue,
                                             "niveau": niveau, "mode": "pdf_import",
                                             "document": document["fichier"]},
                                            ensure_ascii=False, indent=1), encoding="utf-8")
    _statut(dossier, etape="plan", domaine=domaine, mode="pdf_import", document=document["fichier"],
            besoin=brief["besoin_de_formation"], termine=False)

    plan = plan_depuis_document(dossier, brief, langue, document)
    lecons = [(im, mod["titre"], il, lec) for im, mod in enumerate(plan["modules"], 1)
              for il, lec in enumerate(mod["lecons"], 1)]
    _statut(dossier, etape="lecons", lecons_total=len(lecons))

    regles = REGLES.format(langue=LANGUES[langue])
    consigne_travaux = CONSIGNE_LECON_TRAVAUX.replace("{niveau}", NIVEAUX.get(niveau, NIVEAUX["moyen"]))
    dossier_lecons = dossier / "lecons"
    faites, anomalies = 0, {}
    for im, module, il, lecon in lecons:
        nom = f"m{im:02d}_l{il:02d}_{nom_fichier(lecon['titre'])[:40]}"
        pages = lecon.get("pages") or [p["page"] for p in document["pages"]][:MAX_PAGES_LECON]
        entete = (f"FORMATION : {plan['titre']}\nMODULE : {module}\nLEÇON : {lecon['titre']}\n"
                  f"OBJECTIF DE LA LEÇON : {lecon.get('objectif', '')}\n\n"
                  f"FORMULAIRE DU PROFESSEUR :\n{_brief_texte(brief)}\n\n"
                  f"DOCUMENT SOURCE : {document['titre']} — pages fournies : "
                  f"{', '.join(map(str, pages))}\n\n{_contexte_pages(document, set(pages))}\n\n")

        cours, manque_cours = _produire(dossier_lecons, f"{nom}_cours",
                                        entete + "Rédige la partie demandée.",
                                        regles + "\n\n" + CONSIGNE_LECON_COURS_PDF,
                                        lambda texte, p=pages: verifier_cours_pdf(texte, p), pause)
        if not manque_cours and "## Source documentaire" not in cours:
            cours += (f"\n\n## Source documentaire\n\n- {document['fichier']} — pages "
                      f"{', '.join(map(str, pages))} (citations [PAGE n] dans le cours). "
                      "Contenu à valider par un spécialiste avant publication.\n")
            (dossier_lecons / f"{nom}_cours.md").write_text(cours, encoding="utf-8")

        travaux, manque_travaux = _produire(
            dossier_lecons, f"{nom}_travaux",
            entete + "COURS DE LA LEÇON DÉJÀ RÉDIGÉ :\n\n" + cours + "\n\nRédige la partie demandée.",
            regles + "\n\n" + consigne_travaux, verifier_travaux, pause)
        questions = extraire_qcm(travaux)
        if questions:
            (dossier_lecons / (nom + "_qcm.json")).write_text(
                json.dumps({"lecon": lecon["titre"], "questions": questions},
                           ensure_ascii=False, indent=1), encoding="utf-8")
        if manque_cours or manque_travaux:
            anomalies[nom] = manque_cours + manque_travaux
        faites += 1
        _statut(dossier, lecons_faites=faites, derniere_lecon=lecon["titre"], anomalies=anomalies)

    assembler(dossier, plan)
    _statut(dossier, etape="termine", termine=True, complet=not anomalies)
    if anomalies:
        print(f"Attention : {len(anomalies)} leçon(s) restent incomplètes après {ESSAIS_PAR_PARTIE} "
              "essais (détail dans statut.json). Relance la même commande pour les régénérer.",
              file=sys.stderr)
    return dossier


if __name__ == "__main__":
    parseur = argparse.ArgumentParser(description="Mode B : formation complète depuis un PDF importé")
    parseur.add_argument("pdf", help="chemin du PDF à importer")
    parseur.add_argument("--domaine", required=True, choices=sorted(DOMAIN_NAMES))
    parseur.add_argument("--langue", choices=("fr", "en"), default="fr")
    parseur.add_argument("--niveau", choices=("debutant", "moyen", "expert"), default="moyen")
    parseur.add_argument("--pause", type=int, default=12)
    parseur.add_argument("--organisation", default="")
    parseur.add_argument("--public", default="")
    parseur.add_argument("--secteur", default="")
    parseur.add_argument("--duree", default="")
    parseur.add_argument("--contexte", default="")
    args = parseur.parse_args()
    brief = {"organisation": args.organisation, "public_cible": args.public, "secteur": args.secteur,
             "duree_souhaitee": args.duree, "niveau_vise": args.niveau,
             "contexte_particulier": args.contexte}
    try:
        dossier = generer_formation_pdf(args.pdf, args.domaine, args.langue, args.niveau,
                                        args.pause, brief)
    except ValueError as erreur:
        raise SystemExit(str(erreur))
    print(f"\nFormation complète : {dossier / 'formation_complete.md'}", file=sys.stderr)
