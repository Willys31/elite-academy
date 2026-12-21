"""Jeu de données de fine-tuning : formations générées -> exemples relus -> fichiers d'entraînement.

    python dataset.py construire     exemples tirés de toutes les formations (tous domaines), « à valider »
    python dataset.py stats          nombre d'exemples par domaine et par statut
    python dataset.py valider [--domaine sante] [--type cours]
                                     relecture une à une : valider, corriger (Bloc-notes), rejeter
    python dataset.py exporter       train.jsonl / val.jsonl, exemples VALIDÉS seulement

Règles (data/finetuning/README.md) : aucune sortie de Gemini n'entre dans l'entraînement sans
validation humaine ; train et validation sont séparés par formation (pas de fuite) ; les
adresses e-mail et numéros de téléphone sont masqués à l'export.
Format d'export : une conversation par ligne {"messages": [system, user, assistant]}, accepté
par la plupart des outils d'entraînement ; on l'adaptera au modèle choisi pour l'hébergement.
"""
import argparse
import hashlib
import json
import os
import re
import subprocess
import sys
import tempfile
from collections import Counter
from pathlib import Path

from corpus import DOMAIN_NAMES
from generer_cours import construire_contexte, nom_fichier

ROOT = Path(__file__).resolve().parent
DOSSIER = ROOT / "data" / "finetuning"
EXEMPLES = DOSSIER / "exemples.jsonl"
STATUTS = ("a_valider", "valide", "rejete")
PART_VALIDATION = 0.1

SYSTEME = ("Tu es le concepteur pédagogique d'Elite Academy. Tu rédiges des supports de formation "
           "professionnelle rigoureux, adaptés au contexte africain et ivoirien quand c'est pertinent. "
           "Tu cites les sources fournies avec [S#], tu marques « Complément du modèle (à vérifier) » ce "
           "qui n'en vient pas, et tu n'inventes ni référence ni chiffre réel.")
INSTRUCTIONS = {
    "plan": "Conçois le plan complet de cette formation professionnelle. Réponds uniquement par un objet JSON.",
    "cours": "Rédige le cours de cette leçon, à partir des sources fournies.",
    "travaux": ("Rédige les travaux de cette leçon d'après son cours : deux exercices de formes différentes "
                "avec corrigés, un QCM de 6 questions en bloc JSON, une étude de cas professionnelle avec "
                "corrigé argumenté, et le tableau des compétences évaluées."),
}
FIN_SOURCES = "\n\n---\n\n## Sources et attributions"


def _lire_json(chemin, defaut=None):
    return json.loads(chemin.read_text(encoding="utf-8")) if chemin.exists() else defaut


def _empreinte(texte):
    return hashlib.sha256(texte.encode("utf-8")).hexdigest()


def _brief_texte(brief):
    return "\n".join(f"{cle.replace('_', ' ').upper()} : {valeur}" for cle, valeur in brief.items()
                     if valeur and cle not in ("langue", "niveau"))


def _sources(passages, modele_seul):
    vues, sources = set(), []
    for p in passages or []:
        reference = " — ".join(x for x in (p.get("document"), p.get("url")) if x)
        if reference and reference not in vues:
            vues.add(reference)
            sources.append({"reference": reference, "verified": not modele_seul})
    return sources


def exemples_formation(dossier):
    """Exemples (plan, puis cours et travaux de chaque leçon) d'une formation terminée."""
    statut, plan = _lire_json(dossier / "statut.json", {}), _lire_json(dossier / "plan.json")
    if not plan or not statut.get("termine"):
        return []
    domaine = statut.get("domaine") or dossier.parents[1].name
    if domaine not in DOMAIN_NAMES:
        return []
    modele_seul = bool(statut.get("modele_seul"))
    brief = _lire_json(dossier / "brief.json") or {"besoin_de_formation": statut.get("besoin", ""), "domaine": domaine}
    groupe = f"{domaine}/{dossier.name}"
    commun = {"domain": domaine, "groupe": groupe, "modele_seul": modele_seul, "validation_status": "a_valider"}

    passages_plan = _lire_json(dossier / "plan_sources.json", [])
    entree_plan = f"FORMULAIRE DU PROFESSEUR :\n{_brief_texte(brief)}"
    if passages_plan:
        entree_plan += f"\n\nEXTRAITS DU CORPUS INTERNE :\n{construire_contexte(passages_plan)}"
    sortie_plan = json.dumps(plan, ensure_ascii=False, indent=1)
    exemples = [{"id": f"{groupe}/plan", "type": "plan", "instruction": INSTRUCTIONS["plan"], "input": entree_plan,
                 "output": sortie_plan, "sources": _sources(passages_plan, modele_seul), **commun}]

    for im, module in enumerate(plan.get("modules", []), 1):
        for il, lecon in enumerate(module.get("lecons", []), 1):
            nom = f"m{im:02d}_l{il:02d}_{nom_fichier(lecon['titre'])[:40]}"
            lecons = dossier / "lecons"
            cours_md, travaux_md = lecons / f"{nom}_cours.md", lecons / f"{nom}_travaux.md"
            if not cours_md.exists():
                continue
            passages = _lire_json(lecons / f"{nom}_sources.json", [])
            contexte = construire_contexte(passages) if passages else "(aucune source interne : tout complément est à marquer)"
            entete = (f"FORMATION : {plan.get('titre', '')}\nMODULE : {module.get('titre', '')}\n"
                      f"LEÇON : {lecon['titre']}\nOBJECTIF DE LA LEÇON : {lecon.get('objectif', '')}\n\n"
                      f"FORMULAIRE DU PROFESSEUR :\n{_brief_texte(brief)}\n\nSOURCES :\n\n{contexte}")
            cours = cours_md.read_text(encoding="utf-8")
            cours_seul = cours.split(FIN_SOURCES)[0].strip()  # la liste des sources est écrite par le code
            sources = _sources(passages, modele_seul)
            exemples.append({"id": f"{groupe}/{nom}/cours", "type": "cours", "instruction": INSTRUCTIONS["cours"],
                             "input": entete, "output": cours_seul, "sources": sources, **commun})
            if travaux_md.exists():
                exemples.append({"id": f"{groupe}/{nom}/travaux", "type": "travaux",
                                 "instruction": INSTRUCTIONS["travaux"],
                                 "input": entete + "\n\nCOURS DE LA LEÇON :\n\n" + cours_seul,
                                 "output": travaux_md.read_text(encoding="utf-8").strip(),
                                 "sources": sources, **commun})
    for exemple in exemples:
        exemple["empreinte"] = _empreinte(exemple["output"])
    return exemples


def charger():
    if not EXEMPLES.exists():
        return []
    return [json.loads(l) for l in EXEMPLES.read_text(encoding="utf-8").splitlines() if l.strip()]


def sauver(exemples):
    DOSSIER.mkdir(parents=True, exist_ok=True)
    temporaire = EXEMPLES.with_suffix(".tmp")
    temporaire.write_text("".join(json.dumps(e, ensure_ascii=False) + "\n" for e in exemples), encoding="utf-8")
    temporaire.replace(EXEMPLES)


def construire():
    """Reconstruit la liste ; un exemple déjà relu garde son statut tant que sa sortie générée n'a pas changé."""
    anciens = {e["id"]: e for e in charger() if e.get("id")}
    nouveaux, gardes, remis = [], 0, 0
    for dossier in sorted((ROOT / "data").glob("*/formations/*")):
        for exemple in exemples_formation(dossier):
            ancien = anciens.get(exemple["id"])
            if ancien and ancien.get("empreinte") == exemple["empreinte"]:
                nouveaux.append(ancien)
                gardes += ancien["validation_status"] != "a_valider"
            else:
                remis += bool(ancien) and ancien.get("validation_status") != "a_valider"
                nouveaux.append(exemple)
    sauver(nouveaux)
    print(f"{len(nouveaux)} exemple(s) dans {EXEMPLES.relative_to(ROOT)} ; {gardes} déjà relu(s) conservé(s)"
          + (f" ; {remis} remis à valider (sortie régénérée)" if remis else "") + ".")
    return nouveaux


def stats(exemples=None):
    exemples = charger() if exemples is None else exemples
    compte = Counter((e["domain"], e["validation_status"]) for e in exemples)
    print(f"{'domaine':25}" + "".join(f"{s:>11}" for s in STATUTS) + f"{'total':>8}")
    for domaine in sorted(DOMAIN_NAMES):
        ligne = [compte[(domaine, s)] for s in STATUTS]
        print(f"{domaine:25}" + "".join(f"{n:>11}" for n in ligne) + f"{sum(ligne):>8}")
    print(f"{'TOTAL':25}" + "".join(f"{sum(compte[(d, s)] for d in DOMAIN_NAMES):>11}" for s in STATUTS)
          + f"{len(exemples):>8}")


def _corriger_dans_bloc_notes(texte):
    with tempfile.NamedTemporaryFile("w", suffix=".md", delete=False, encoding="utf-8") as f:
        f.write(texte)
        chemin = f.name
    try:
        subprocess.run(["notepad.exe" if os.name == "nt" else os.environ.get("EDITOR", "nano"), chemin], check=False)
        return Path(chemin).read_text(encoding="utf-8").strip()
    finally:
        os.unlink(chemin)


def valider(domaine=None, genre=None):
    if not sys.stdin.isatty():
        raise SystemExit("La relecture est interactive : lance-la dans un terminal.")
    exemples = charger()
    a_voir = [e for e in exemples if e["validation_status"] == "a_valider"
              and (not domaine or e["domain"] == domaine) and (not genre or e.get("type") == genre)]
    print(f"{len(a_voir)} exemple(s) à relire.")
    for numero, exemple in enumerate(a_voir, 1):
        print("\n" + "=" * 90)
        print(f"[{numero}/{len(a_voir)}] {exemple['id']}" + ("  (SANS SOURCE VÉRIFIÉE)" if exemple.get("modele_seul") else ""))
        print(f"INSTRUCTION : {exemple['instruction']}\n--- ENTRÉE (début) ---\n{exemple['input'][:800]}")
        print(f"--- SORTIE ---\n{exemple['output']}\n" + "=" * 90)
        while True:
            choix = input("[v]alider  [c]orriger puis valider  [r]ejeter  [p]asser  [q]uitter : ").strip().lower()
            if choix in ("v", "c", "r", "p", "q"):
                break
        if choix == "q":
            break
        if choix == "p":
            continue
        if choix == "c":
            exemple["output"] = _corriger_dans_bloc_notes(exemple["output"])
        exemple["validation_status"] = "rejete" if choix == "r" else "valide"
        commentaire = input("Commentaire (facultatif) : ").strip()
        if commentaire:
            exemple["commentaire"] = commentaire
        sauver(exemples)  # sauvegarde après chaque décision : rien n'est perdu si on quitte
    stats(exemples)


def masquer(texte):
    texte = re.sub(r"[\w.+-]+@[\w-]+\.[\w.-]+", "[email]", texte)
    return re.sub(r"(?<!\w)\+\d{3}[\s.-]?(?:\d[\s.-]?){8,10}\d", "[téléphone]", texte)


def exporter():
    valides = [e for e in charger() if e["validation_status"] == "valide"]
    if not valides:
        raise SystemExit("Aucun exemple validé : lance d'abord « python dataset.py valider ».")
    groupes = sorted({e["groupe"] for e in valides}, key=lambda g: _empreinte(g))
    nb_val = max(1, round(len(groupes) * PART_VALIDATION)) if len(groupes) > 1 else 0
    groupes_val = set(groupes[:nb_val])
    sorties = {"train": [], "val": []}
    for e in valides:
        utilisateur = f"{e['instruction']}\n\n{e['input']}".strip()
        ligne = {"messages": [{"role": "system", "content": SYSTEME},
                              {"role": "user", "content": masquer(utilisateur)},
                              {"role": "assistant", "content": masquer(e["output"])}],
                 "domain": e["domain"], "type": e.get("type", ""), "id": e.get("id", "")}
        sorties["val" if e["groupe"] in groupes_val else "train"].append(ligne)
    for nom, lignes in sorties.items():
        (DOSSIER / f"{nom}.jsonl").write_text("".join(json.dumps(l, ensure_ascii=False) + "\n" for l in lignes),
                                              encoding="utf-8")
    print(f"train.jsonl : {len(sorties['train'])} exemple(s) ; val.jsonl : {len(sorties['val'])} exemple(s) "
          f"({len(groupes)} formation(s), {nb_val} réservée(s) à la validation).")
    if not sorties["val"]:
        print("Une seule formation validée : il en faut au moins deux pour un jeu de validation séparé.")
    return sorties


if __name__ == "__main__":
    parseur = argparse.ArgumentParser(description="Jeu de données de fine-tuning Elite AI")
    parseur.add_argument("commande", choices=("construire", "stats", "valider", "exporter"))
    parseur.add_argument("--domaine", choices=sorted(DOMAIN_NAMES))
    parseur.add_argument("--type", choices=sorted(INSTRUCTIONS))
    args = parseur.parse_args()
    if args.commande == "construire":
        stats(construire())
    elif args.commande == "stats":
        stats()
    elif args.commande == "valider":
        valider(args.domaine, args.type)
    else:
        exporter()
