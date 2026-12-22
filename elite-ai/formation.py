"""Mode A : conception d'une formation complète à partir du formulaire professeur.

    python formation.py "Besoin de formation" --domaine vente [--langue fr] [--modele-seul] [--pause 12]

Déroulé : 1 appel Gemini pour le plan (fiche + modules + leçons), puis pour CHAQUE leçon
un appel « cours » et un appel « travaux » (2 exercices corrigés, QCM expliqué, étude de cas
corrigée, compétences évaluées). Les travaux sont vérifiés (2 exercices, QCM JSON, étude de cas et
leurs corrigés) et régénérés s'il manque une pièce ; ce qui reste incomplet est noté dans statut.json.
Domaines : tous ceux de corpus.DOMAIN_NAMES ; sans source vérifiée, --modele-seul est obligatoire.
Chaque pièce est sauvegardée dès qu'elle est produite et
reprise telle quelle en cas de panne : relancer la même commande reprend où ça s'est arrêté.
Résultats : data/<domaine>/formations/<slug>/ (plan.json, statut.json, lecons/, formation_complete.md).
"""
import argparse
import json
import re
import sys
import time
import unicodedata
from datetime import datetime
from pathlib import Path

from corpus import DOMAIN_NAMES, normaliser_domaine, rechercher
from generer_cours import (LANGUES, NIVEAUX, REGLES, AVERTISSEMENT_MODELE_SEUL, CONSIGNE_MODELE_SEUL,
                           appeler_gemini, construire_contexte, nom_fichier, partie, section_sources)

ROOT = Path(__file__).resolve().parent
ESSAIS_PAR_PARTIE = 3   # nouvelles générations si une partie revient incomplète
QCM_MIN_QUESTIONS = 5   # la consigne en demande 6 ; en dessous de 5, la leçon est régénérée

CONSIGNE_PLAN = """Tu conçois le PLAN d'une formation professionnelle complète, rien d'autre.
Réponds UNIQUEMENT par un objet JSON valide (aucun texte autour, pas de bloc de code), de la forme :
{"titre": str, "description": str (5 à 8 phrases), "objectifs_pedagogiques": [str, mesurables],
 "competences_visees": [str], "prerequis": [str], "public_cible": str, "niveau": str, "duree": str,
 "methodes_pedagogiques": [str], "modules": [{"titre": str, "lecons": [{"titre": str, "objectif": str}]}]}
Règles : la progression va du fondamental vers l'application ; une leçon = UNE technique ou UNE notion
précise (jamais un fourre-tout) ; le nombre de modules et de leçons découle de la durée souhaitée
(environ 3 à 4 leçons par demi-journée) ; les intitulés parlent le langage du métier ; tout est rédigé
en {langue}. N'invente aucune référence scientifique."""

CONSIGNE_LECON_COURS = """PARTIE À RÉDIGER : le cours d'UNE seule leçon (pas de la formation entière).
La leçon est un chapitre complet et dense : introduction brève (pourquoi cette leçon) ; la notion ou la
technique expliquée à fond (définition, principe, raisonnement) ; démarche pas à pas ; au moins un
exemple appliqué et chiffré OU un dialogue réaliste de terrain, cohérent avec le secteur et le public du
formulaire ; erreurs fréquentes et freins avec leur correction ; synthèse en 3 à 5 points. La longueur
vient du contenu utile, jamais du remplissage. N'empiète ni sur les autres leçons ni sur les exercices."""

CONSIGNE_LECON_TRAVAUX = """PARTIE À RÉDIGER : les travaux d'UNE seule leçon, d'après son cours fourni.
{niveau}
Structure obligatoire, titres « ## » :
## Exercice 1 puis ## Exercice 2 : deux exercices de formes DIFFÉRENTES (calcul, mise en situation,
analyse, production…), chacun suivi de « Corrigé » détaillé qui montre la démarche.
## QCM : UNIQUEMENT un bloc de code ```json contenant {"questions": [...]} — 6 questions a 4 options,
une seule bonne réponse, dont 2 en mise en situation. Chaque question : {"question": str,
"options": [str, str, str, str], "bonne_reponse": int (index 0 a 3), "explication": str (pourquoi la bonne
réponse est juste ET pourquoi chaque mauvaise est fausse), "competence": str, "difficulte": int (1 a 5)}.
Aucune mention de la bonne réponse en dehors des champs JSON.
## Étude de cas professionnelle : contexte chiffré réaliste (étiquette « Cas fictif » si inventé,
réalité africaine ou ivoirienne quand c'est pertinent), travail à faire, puis « Corrigé argumenté ».
## Compétences évaluées : tableau compétence → exercice ou question qui la mesure.
Format impératif des corrigés, pour pouvoir les séparer des énoncés : chaque corrigé commence par un titre
markdown contenant le mot « Corrigé » (par exemple « ### Corrigé de l'exercice 1 ») ; ne signale JAMAIS une
bonne réponse dans l'énoncé lui-même (ni [Bonne réponse] ni astérisque dans les options du QCM) ; pas de
corrigé en bloc de citation « > »."""


def _extraire_json(texte):
    texte = texte.strip()
    texte = re.sub(r"^```(?:json)?\s*|\s*```$", "", texte)
    debut, fin = texte.find("{"), texte.rfind("}")
    if debut < 0 or fin <= debut:
        raise ValueError("Le plan renvoyé par Gemini n'est pas un JSON exploitable.")
    return json.loads(texte[debut:fin + 1])


def _brief_texte(brief):
    return "\n".join(f"{cle.replace('_', ' ').upper()} : {valeur}"
                     for cle, valeur in brief.items() if valeur)


def _statut(dossier, **valeurs):
    fichier = dossier / "statut.json"
    etat = json.loads(fichier.read_text(encoding="utf-8")) if fichier.exists() else {}
    etat.update(valeurs, mis_a_jour=datetime.now().isoformat(timespec="seconds"))
    fichier.write_text(json.dumps(etat, ensure_ascii=False, indent=1), encoding="utf-8")
    return etat


def plan_de_formation(dossier, brief, langue, contexte):
    fichier = dossier / "plan.json"
    if fichier.exists():
        return json.loads(fichier.read_text(encoding="utf-8"))
    prompt = (f"FORMULAIRE DU PROFESSEUR :\n{_brief_texte(brief)}\n\n"
              + (f"EXTRAITS DU CORPUS INTERNE (pour situer le niveau et le vocabulaire) :\n{contexte}\n\n"
                 if contexte else "")
              + "Conçois le plan de la formation.")
    consigne = CONSIGNE_PLAN.replace("{langue}", LANGUES[langue])
    for essai in range(1, ESSAIS_PAR_PARTIE + 1):
        texte = appeler_gemini(prompt, consigne, temperature=0.5, json_strict=True)
        try:
            plan = _extraire_json(texte)
            if plan.get("modules") and all(m.get("lecons") for m in plan["modules"]):
                break
            probleme = "plan sans modules ou module sans leçon"
        except ValueError as erreur:  # json.JSONDecodeError en est une
            probleme = f"JSON invalide ({erreur})"
        print(f"plan : {probleme}, essai {essai}/{ESSAIS_PAR_PARTIE}.", file=sys.stderr)
        if essai == ESSAIS_PAR_PARTIE:
            raise ValueError(f"Plan inexploitable après {ESSAIS_PAR_PARTIE} essais : {probleme}. Relance la commande.")
    fichier.write_text(json.dumps(plan, ensure_ascii=False, indent=1), encoding="utf-8")
    return plan


def passages_lecon(dossier, nom, sujet, domaine, modele_seul, limite=8):
    """Sources propres à la leçon, figées pour que les renvois [S#] restent stables."""
    fichier = dossier / f"{nom}_sources.json"
    if fichier.exists():
        gardes = json.loads(fichier.read_text(encoding="utf-8"))
        if gardes or modele_seul:  # une liste vide d'un essai précédent est recherchée à nouveau
            return gardes
    passages = [] if modele_seul else rechercher(sujet, limite=limite, max_par_document=3, domaine=domaine)
    gardes = [{c: p.get(c) for c in ("document", "section", "texte", "attribution", "licence", "url")}
              for p in passages]
    fichier.write_text(json.dumps(gardes, ensure_ascii=False, indent=1), encoding="utf-8")
    return gardes


def extraire_qcm(texte):
    """Récupère le bloc JSON du QCM des travaux ; None si introuvable ou invalide."""
    bloc = re.search(r"```json\s*(\{.*?\})\s*```", texte, re.S)
    if not bloc:
        return None
    try:
        questions = json.loads(bloc.group(1)).get("questions") or []
    except json.JSONDecodeError:
        return None
    valides = [q for q in questions
               if isinstance(q.get("options"), list) and len(q["options"]) == 4
               and isinstance(q.get("bonne_reponse"), int) and 0 <= q["bonne_reponse"] <= 3
               and q.get("question") and q.get("explication")]
    return valides or None


def _sans_accents(texte):
    texte = unicodedata.normalize("NFD", texte.lower())
    return "".join(c for c in texte if unicodedata.category(c) != "Mn")


def verifier_travaux(texte):
    """Pièces manquantes des travaux d'une leçon (liste vide si tout y est)."""
    titres = [_sans_accents(ligne) for ligne in texte.splitlines() if re.match(r"^\s*#{1,6}\s", ligne)]
    manque = []
    for numero in (1, 2):
        if not any(re.search(rf"exercice\s*{numero}\b", t) and "corrige" not in t for t in titres):
            manque.append(f"Exercice {numero}")
    cas = next((i for i, t in enumerate(titres) if "etude de cas" in t and "corrige" not in t), None)
    if cas is None:
        manque.append("Étude de cas")
    elif not any("corrige" in t for t in titres[cas + 1:]):
        manque.append("Corrigé de l'étude de cas")
    if sum("corrige" in t for t in titres) < 3:
        manque.append("titres « Corrigé » des exercices et de l'étude de cas")
    questions = extraire_qcm(texte) or []
    if len(questions) < QCM_MIN_QUESTIONS:
        manque.append(f"QCM en bloc ```json (au moins {QCM_MIN_QUESTIONS} questions valides, "
                      f"{len(questions)} trouvée(s))")
    return manque


def _produire(dossier_lecons, nom, prompt, consignes, verifier, pause):
    """Génère une partie, la vérifie et la régénère tant qu'elle est incomplète.

    Renvoie (texte, manque) ; `manque` n'est non vide que si tous les essais ont échoué."""
    fichier = dossier_lecons / f"{nom}.md"
    manque = []
    for essai in range(1, ESSAIS_PAR_PARTIE + 1):
        neuf = not (fichier.exists() and fichier.stat().st_size > 200)
        rappel = ("" if not manque else "\n\nATTENTION : la version précédente était incomplète ("
                  + " ; ".join(manque) + "). Respecte toute la structure demandée.")
        texte = partie(dossier_lecons, nom, prompt + rappel, consignes)
        if neuf:
            time.sleep(pause)
        manque = verifier(texte)
        if not manque:
            return texte, []
        print(f"{nom} : incomplet ({' ; '.join(manque)}), essai {essai}/{ESSAIS_PAR_PARTIE}.", file=sys.stderr)
        if essai < ESSAIS_PAR_PARTIE:
            fichier.unlink()
    return texte, manque


def rendre_qcm(questions):
    """Deux rendus : énoncé seul, et corrigé groupé (que version_apprenant sait retirer)."""
    enonce, corrige = ["## QCM", ""], ["### Corrigé du QCM", ""]
    for i, q in enumerate(questions, 1):
        enonce.append("**" + str(i) + ". " + q["question"] + "**")
        enonce += [lettre + ") " + texte for lettre, texte in zip("ABCD", q["options"])] + [""]
        corrige.append("**" + str(i) + ".** Bonne réponse : **" + "ABCD"[q["bonne_reponse"]] + "** — " + q["explication"])
        corrige.append("*Compétence : " + str(q.get("competence", "")) + " · Difficulté : " + str(q.get("difficulte", "")) + "/5*")
        corrige.append("")
    return "\n".join(enonce), "\n".join(corrige)


def generer_formation(besoin, domaine, langue="fr", niveau="moyen", modele_seul=False,
                      pause=12, brief_complet=None, identifiant=None):
    domaine = normaliser_domaine(domaine)
    brief = dict(brief_complet or {})
    brief.setdefault("besoin_de_formation", besoin)
    identifiant = identifiant or nom_fichier(besoin)
    dossier = ROOT / "data" / domaine / "formations" / identifiant
    (dossier / "lecons").mkdir(parents=True, exist_ok=True)
    fichier_brief = dossier / "brief.json"  # entrée des exemples de fine-tuning (dataset.py)
    if not fichier_brief.exists():
        fichier_brief.write_text(json.dumps({**brief, "domaine": domaine, "langue": langue, "niveau": niveau},
                                            ensure_ascii=False, indent=1), encoding="utf-8")
    regles = REGLES.format(langue=LANGUES[langue]) + (CONSIGNE_MODELE_SEUL if modele_seul else "")
    _statut(dossier, etape="plan", domaine=domaine, besoin=besoin, modele_seul=modele_seul, termine=False)

    passages_plan = passages_lecon(dossier, "plan", besoin, domaine, modele_seul, limite=6)
    if not modele_seul and not passages_plan:
        raise ValueError(f"Aucune source vérifiée pour le domaine « {domaine} » : ingère d'abord des documents "
                         "sous licence vérifiée pour ce domaine, ou relance avec --modele-seul (contenu marqué "
                         "à vérifier).")
    plan = plan_de_formation(dossier, brief, langue, construire_contexte(passages_plan) if passages_plan else "")
    lecons = [(im, mod["titre"], il, lec) for im, mod in enumerate(plan["modules"], 1)
              for il, lec in enumerate(mod["lecons"], 1)]
    _statut(dossier, etape="lecons", lecons_total=len(lecons))

    consigne_niveau = NIVEAUX.get(niveau, NIVEAUX["moyen"])
    consigne_travaux = CONSIGNE_LECON_TRAVAUX.replace("{niveau}", consigne_niveau)
    dossier_lecons = dossier / "lecons"
    faites, anomalies = 0, {}
    for im, module, il, lecon in lecons:
        nom = f"m{im:02d}_l{il:02d}_{nom_fichier(lecon['titre'])[:40]}"
        passages = passages_lecon(dossier_lecons, nom, f"{lecon['titre']} {besoin}", domaine, modele_seul)
        contexte = construire_contexte(passages) if passages else "(aucune source interne : tout complément est à marquer)"
        entete = (f"FORMATION : {plan['titre']}\nMODULE : {module}\nLEÇON : {lecon['titre']}\n"
                  f"OBJECTIF DE LA LEÇON : {lecon.get('objectif', '')}\n\nFORMULAIRE DU PROFESSEUR :\n"
                  f"{_brief_texte(brief)}\n\nSOURCES :\n\n{contexte}\n\n")

        def verifier_cours(texte):
            if len(texte.strip()) < 200:
                return ["cours vide ou trop court"]
            try:
                section_sources(texte, passages)
            except RuntimeError:
                return ["renvoi [S#] sans source correspondante"]
            return []

        cours, manque_cours = _produire(dossier_lecons, f"{nom}_cours", entete + "Rédige la partie demandée.",
                                        regles + "\n\n" + CONSIGNE_LECON_COURS, verifier_cours, pause)
        if passages and not manque_cours and "## Sources et attributions" not in cours:
            cours += section_sources(cours, passages)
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

    assembler(dossier, plan, modele_seul=modele_seul)
    _statut(dossier, etape="termine", termine=True, complet=not anomalies)
    if anomalies:
        print(f"Attention : {len(anomalies)} leçon(s) restent incomplètes après {ESSAIS_PAR_PARTIE} essais "
              "(détail dans statut.json). Relance la même commande pour les régénérer.", file=sys.stderr)
    return dossier


def version_apprenant(texte):
    """Retire tous les corrigés : sections « Corrigé » et blocs *Corrigé :* des QCM.

    L'apprenant ne doit jamais voir les corrigés ; seuls le formateur et l'admin y accèdent."""
    lignes, garde = [], True
    niveau_coupe = None
    for ligne in texte.splitlines():
        entete = re.match(r"^\s*(?:>\s*)*(#{1,6})\s*(.*)", ligne)
        if entete:
            if niveau_coupe and len(entete.group(1)) <= niveau_coupe:
                niveau_coupe = None
            if re.search(r"corrig", entete.group(2), re.I) and niveau_coupe is None:
                niveau_coupe = len(entete.group(1))
            garde = niveau_coupe is None
        elif re.match(r"^\s*(?:[>*\-]\s*)*\**Corrig", ligne):
            garde = False  # bloc de corrigé QCM : coupé jusqu'à la prochaine question ou le prochain titre
        elif re.match(r"^\s*(?:[>*\-]\s*)*\*\*(?:\d+\.|Question)", ligne):
            garde = niveau_coupe is None
        lignes.append(ligne) if garde else None
    texte = re.sub(r"\s*[\[(]\s*[Bb]onne r[ée]ponse[^\])\n]*[\])]", "", "\n".join(lignes))
    return re.sub(r"\n{3,}", "\n\n", texte)


def assembler(dossier, plan, modele_seul=False):
    morceaux = [AVERTISSEMENT_MODELE_SEUL.strip(), ""] if modele_seul else []
    morceaux += [f"# {plan['titre']}", "", plan.get("description", ""), "", "## Fiche de formation", ""]
    for cle, titre in (("objectifs_pedagogiques", "Objectifs pédagogiques"), ("competences_visees", "Compétences visées"),
                       ("prerequis", "Prérequis"), ("methodes_pedagogiques", "Méthodes pédagogiques")):
        valeurs = plan.get(cle) or []
        morceaux += [f"### {titre}"] + [f"- {v}" for v in valeurs] + [""]
    morceaux += [f"**Public cible :** {plan.get('public_cible', '')} — **Niveau :** {plan.get('niveau', '')} — "
                 f"**Durée :** {plan.get('duree', '')}", ""]
    for im, mod in enumerate(plan["modules"], 1):
        morceaux += [f"\n# Module {im} : {mod['titre']}", ""]
        for il, lec in enumerate(mod["lecons"], 1):
            nom = f"m{im:02d}_l{il:02d}_{nom_fichier(lec['titre'])[:40]}"
            morceaux.append(f"\n## Leçon {im}.{il} : {lec['titre']}\n")
            for genre, titre in (("cours", ""), ("travaux", f"\n### Travaux de la leçon {im}.{il}\n")):
                fichier = dossier / "lecons" / f"{nom}_{genre}.md"
                if not fichier.exists():
                    morceaux.append(f"*(partie « {genre} » non générée)*")
                    continue
                texte = fichier.read_text(encoding="utf-8")
                if genre == "travaux":
                    qcm = dossier / "lecons" / (nom + "_qcm.json")
                    if qcm.exists():
                        questions = json.loads(qcm.read_text(encoding="utf-8"))["questions"]
                        enonce, corrige = rendre_qcm(questions)
                        bloc = re.compile(r"(?:#+\s*QCM\s*\n+)?```json\s*\{.*?\}\s*```", re.S)
                        texte = bloc.sub(lambda _: enonce + "\n\n" + corrige, texte, count=1)
                morceaux += [titre, texte]
    complet = "\n".join(morceaux)
    sortie = dossier / "formation_complete.md"
    sortie.write_text(complet, encoding="utf-8")
    structure = {"formation": plan, "lecons": []}
    for im, mod in enumerate(plan["modules"], 1):
        for il, lec in enumerate(mod["lecons"], 1):
            nom = f"m{im:02d}_l{il:02d}_" + nom_fichier(lec["titre"])[:40]
            qcm = dossier / "lecons" / (nom + "_qcm.json")
            structure["lecons"].append({
                "module": mod["titre"], "lecon": lec["titre"], "objectif": lec.get("objectif", ""),
                "fichier_cours": "lecons/" + nom + "_cours.md",
                "fichier_travaux": "lecons/" + nom + "_travaux.md",
                "qcm": json.loads(qcm.read_text(encoding="utf-8"))["questions"] if qcm.exists() else None})
    (dossier / "formation.json").write_text(json.dumps(structure, ensure_ascii=False, indent=1), encoding="utf-8")
    apprenant = dossier / "formation_apprenant.md"
    apprenant.write_text(
        "> VERSION APPRENANT — sans corrigés. La version avec corrigés (formation_complete.md) est "
        "réservée au formateur et à l'administrateur.\n\n" + version_apprenant(complet), encoding="utf-8")
    return sortie


if __name__ == "__main__":
    parseur = argparse.ArgumentParser(description="Mode A : formation complète depuis le formulaire")
    parseur.add_argument("besoin")
    parseur.add_argument("--domaine", required=True, choices=sorted(DOMAIN_NAMES))
    parseur.add_argument("--langue", choices=("fr", "en"), default="fr")
    parseur.add_argument("--niveau", choices=("debutant", "moyen", "expert"), default="moyen")
    parseur.add_argument("--modele-seul", action="store_true", help="sans corpus (tout est marqué à vérifier)")
    parseur.add_argument("--pause", type=int, default=12)
    parseur.add_argument("--organisation", default="")
    parseur.add_argument("--public", default="")
    parseur.add_argument("--secteur", default="")
    parseur.add_argument("--duree", default="")
    parseur.add_argument("--notions", default="")
    parseur.add_argument("--contexte", default="")
    args = parseur.parse_args()
    brief = {"organisation": args.organisation, "besoin_de_formation": args.besoin,
             "public_cible": args.public, "secteur": args.secteur, "duree_souhaitee": args.duree,
             "niveau_vise": args.niveau, "notions_obligatoires": args.notions,
             "contexte_particulier": args.contexte}
    try:
        dossier = generer_formation(args.besoin, args.domaine, args.langue, args.niveau,
                                    args.modele_seul, args.pause, brief)
    except ValueError as erreur:
        raise SystemExit(str(erreur))
    print(f"\nFormation complète : {dossier / 'formation_complete.md'}", file=sys.stderr)
