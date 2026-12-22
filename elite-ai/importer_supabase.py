"""Importe une formation générée (data/<domaine>/formations/<id>/) dans Elite Academy (Supabase), en brouillon.

    python importer_supabase.py --domaine sante
    python importer_supabase.py --domaine sante --formation <slug>   (si plusieurs formations dans le domaine)

Prérequis dans .env (jamais dans le chat) :
    SUPABASE_URL=https://xxxx.supabase.co
    SUPABASE_ANON_KEY=eyJ...
    ELITE_ACADEMY_EMAIL=ton.email@...      (compte admin ou concepteur de l'app)
    ELITE_ACADEMY_PASSWORD=...

Le script reproduit les écritures de l'assistant intégré de l'app (courses -> course_versions ->
modules -> lessons -> activities -> questions), tout en statut « draft » : rien n'est visible des
apprenants avant ta validation dans l'interface. Les corrigés vont dans questions.expected_answer,
jamais dans le contenu (même règle que l'app). Rejouable : si le slug existe déjà, il est suffixé.
"""
import argparse
import json
import os
import re
import sys
import unicodedata
from pathlib import Path

import requests
from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parent
load_dotenv(ROOT / ".env")
URL = (os.getenv("SUPABASE_URL") or "").rstrip("/")
CLE = os.getenv("SUPABASE_ANON_KEY") or ""
EMAIL = os.getenv("ELITE_ACADEMY_EMAIL") or ""
MDP = os.getenv("ELITE_ACADEMY_PASSWORD") or ""
VERSION_PROMPT = "elite-ai-import-1"


def mourir(message):
    raise SystemExit(f"ERREUR : {message}")


class Supabase:
    def __init__(self):
        if not (URL and CLE and EMAIL and MDP):
            mourir("renseigne SUPABASE_URL, SUPABASE_ANON_KEY, ELITE_ACADEMY_EMAIL et ELITE_ACADEMY_PASSWORD dans .env")
        reponse = requests.post(f"{URL}/auth/v1/token?grant_type=password",
                                headers={"apikey": CLE}, json={"email": EMAIL, "password": MDP}, timeout=30)
        if reponse.status_code != 200:
            mourir(f"connexion refusée ({reponse.status_code}) : {reponse.text[:200]}")
        donnees = reponse.json()
        self.uid = donnees["user"]["id"]
        self.entetes = {"apikey": CLE, "Authorization": f"Bearer {donnees['access_token']}",
                        "Content-Type": "application/json", "Prefer": "return=representation"}

    def inserer(self, table, valeurs):
        r = requests.post(f"{URL}/rest/v1/{table}", headers=self.entetes, json=valeurs, timeout=30)
        if r.status_code not in (200, 201):
            mourir(f"insertion {table} refusée ({r.status_code}) : {r.text[:300]}")
        corps = r.json()
        return corps[0] if isinstance(corps, list) and corps else corps

    def lire(self, table, filtre):
        r = requests.get(f"{URL}/rest/v1/{table}?{filtre}", headers=self.entetes, timeout=30)
        if r.status_code != 200:
            mourir(f"lecture {table} ({r.status_code}) : {r.text[:200]}")
        return r.json()

    def modifier(self, table, filtre, valeurs):
        r = requests.patch(f"{URL}/rest/v1/{table}?{filtre}", headers=self.entetes, json=valeurs, timeout=30)
        if r.status_code not in (200, 204):
            mourir(f"mise à jour {table} ({r.status_code}) : {r.text[:200]}")


def sections(texte, niveau=2):
    """Découpe un markdown en sections du niveau donné : [(titre, corps), ...]."""
    motif = re.compile(rf"^#{{{niveau}}}\s+(.+)$", re.M)
    coupes = [(m.group(1).strip(), m.start(), m.end()) for m in motif.finditer(texte)]
    return [(t, texte[fin:(coupes[i + 1][1] if i + 1 < len(coupes) else len(texte))].strip())
            for i, (t, debut, fin) in enumerate(coupes)]


def _sans_accents(texte):
    return "".join(c for c in unicodedata.normalize("NFD", texte) if unicodedata.category(c) != "Mn")


def exercices_et_cas(travaux):
    """Extrait du markdown des travaux : exercices (énoncé, corrigé) et étude de cas, hors QCM.

    Chaque titre (## à ####) ouvre un bloc qui s'arrête au titre suivant, quel que soit son niveau :
    un énoncé ne contient donc JAMAIS le corrigé qui le suit (l'apprenant ne voit que l'énoncé)."""
    travaux = re.sub(r"```json.*?```", "", travaux, flags=re.S)  # le QCM vient de _qcm.json
    titres_md = list(re.finditer(r"^#{2,4}[ \t]+(.+?)[ \t]*$", travaux, flags=re.M))
    enonces, corriges, titres = {}, {}, {}
    cas = {"titre": "", "enonce": "", "corrige": ""}
    cible = dernier = None  # (dictionnaire, clé) du bloc en cours ; dernier énoncé rencontré

    for i, m in enumerate(titres_md):
        titre = m.group(1).strip().strip("*").strip()
        fin = titres_md[i + 1].start() if i + 1 < len(titres_md) else len(travaux)
        corps = travaux[m.end():fin].strip()
        bas = _sans_accents(titre.lower())
        corrige = "corrig" in bas
        numero = re.search(r"exercice\s*(\d+)", bas)
        if numero:  # testé d'abord : « Exercice 1 : Étude de cas sur… » reste un exercice
            cible = (corriges if corrige else enonces, numero.group(1))
            if not corrige:
                titres[numero.group(1)] = titre
                dernier = cible
        elif "etude de cas" in bas or (corrige and "argument" in bas):
            cible = (cas, "corrige" if corrige else "enonce")
            if not corrige:
                cas["titre"] = titre
                dernier = cible
        elif corrige and dernier:  # « Corrigé » sans numéro : celui du dernier énoncé rencontré
            cible = (cas, "corrige") if dernier[0] is cas else (corriges, dernier[1])
        elif re.match(r"(qcm|quiz|competences|sources)\b", bas):
            cible = None
            continue
        elif cible:  # sous-titre interne (« Consignes », « Données »…) : reste dans le bloc en cours
            corps = (m.group(0).strip() + "\n\n" + corps).strip()
        if cible and corps:
            ou, cle = cible
            ou[cle] = (ou.get(cle, "") + "\n\n" + corps).strip()

    exercices = [{"titre": titres[n], "enonce": enonces[n], "corrige": corriges.get(n, "")}
                 for n in sorted(enonces, key=int) if enonces[n]]
    if not cas["enonce"]:
        return exercices, None
    return exercices, {"titre": cas["titre"] or "Étude de cas professionnelle",
                       "enonce": cas["enonce"], "corrige": cas["corrige"]}


def activite_redigee(sb, lesson_id, genre, titre, enonce, corrige, position, difficulte=2):
    activite = sb.inserer("activities", {
        "lesson_id": lesson_id, "type": genre, "title": titre,
        "instructions": enonce[:6000] or titre,
        "content": {"generated_by_ai": True, "prompt_version": VERSION_PROMPT,
                    "situation_type": "", "competency_refs": [], "media_brief": ""},
        "difficulty": difficulte, "position": position, "generated_by_ai": True, "status": "draft"})
    sb.inserer("questions", {
        "activity_id": activite["id"], "type": "open", "prompt": enonce[:6000] or titre, "options": [],
        "expected_answer": {"rubric": [], "expected_outcome": corrige,
                            "evaluation": "Corriger d'après le corrigé argumenté ci-dessus (généré par Elite AI, à valider)."},
        "explanation": None, "difficulty": difficulte, "position": 1})


def importer(sb, dossier, domaine):
    plan = json.loads((dossier / "plan.json").read_text(encoding="utf-8"))
    adhesions = sb.lire("organization_members", f"user_id=eq.{sb.uid}&select=organization_id,role")
    if not adhesions:
        mourir("ce compte n'appartient à aucune organisation dans l'app")
    organisation = adhesions[0]["organization_id"]

    base = re.sub(r"[^a-z0-9]+", "-", plan["titre"].lower()).strip("-")[:60] or "formation"
    slug = base
    i = 1
    while sb.lire("courses", f"organization_id=eq.{organisation}&slug=eq.{slug}&select=id"):
        i += 1
        slug = f"{base}-{i}"

    description = plan.get("description", "")
    if plan.get("objectifs_pedagogiques"):
        description += "\n\nObjectifs pédagogiques :\n" + "\n".join(f"- {o}" for o in plan["objectifs_pedagogiques"])
    cours = sb.inserer("courses", {
        "organization_id": organisation, "owner_id": sb.uid, "title": plan["titre"], "slug": slug,
        "description": description, "target_audience": plan.get("public_cible") or None,
        "prerequisites": "\n".join(plan.get("prerequis") or []) or None,
        "context_type": "generic", "sector": domaine, "format": "online", "status": "draft"})
    version = sb.inserer("course_versions", {
        "course_id": cours["id"], "version_number": 1,
        "change_summary": f"Importée depuis Elite AI ({VERSION_PROMPT})", "created_by": sb.uid, "status": "draft"})
    sb.modifier("courses", f"id=eq.{cours['id']}", {"current_version_id": version["id"]})

    lecons_importees = 0
    for im, module in enumerate(plan["modules"], 1):
        module_cree = sb.inserer("modules", {
            "course_version_id": version["id"], "title": module["titre"],
            "description": None, "position": im, "status": "draft"})
        for il, lecon in enumerate(module["lecons"], 1):
            slug_lecon = re.sub(r"[^a-z0-9]+", "_",
                                __import__("unicodedata").normalize("NFD", lecon["titre"].lower())
                                .encode("ascii", "ignore").decode()).strip("_")[:40]
            nom = f"m{im:02d}_l{il:02d}_{slug_lecon}"
            fichier_cours = dossier / "lecons" / f"{nom}_cours.md"
            if not fichier_cours.exists():
                candidats = list((dossier / "lecons").glob(f"m{im:02d}_l{il:02d}_*_cours.md"))
                if not candidats:
                    print(f"  ! leçon absente sur disque : {lecon['titre']}", file=sys.stderr)
                    continue
                fichier_cours = candidats[0]
                nom = fichier_cours.name[:-len("_cours.md")]
            texte = fichier_cours.read_text(encoding="utf-8")
            lecon_creee = sb.inserer("lessons", {
                "module_id": module_cree["id"], "title": lecon["titre"],
                "content": {"type": "text", "text": texte, "generated_by_ai": True,
                            "prompt_version": VERSION_PROMPT},
                "position": il, "status": "draft"})
            position = 0
            fichier_qcm = dossier / "lecons" / f"{nom}_qcm.json"
            if fichier_qcm.exists():
                questions = json.loads(fichier_qcm.read_text(encoding="utf-8"))["questions"]
                position += 1
                activite = sb.inserer("activities", {
                    "lesson_id": lecon_creee["id"], "type": "quiz", "title": f"Quiz — {lecon['titre']}",
                    "instructions": "Cochez la seule bonne réponse à chaque question.",
                    "content": {"generated_by_ai": True, "prompt_version": VERSION_PROMPT},
                    "difficulty": max(1, min(5, round(sum(q.get("difficulte", 2) for q in questions) / len(questions)))),
                    "position": position, "generated_by_ai": True, "status": "draft"})
                sb.inserer("questions", [{
                    "activity_id": activite["id"], "type": "qcm", "prompt": q["question"],
                    "options": q["options"], "expected_answer": {"index": q["bonne_reponse"]},
                    "explanation": q.get("explication"), "difficulty": q.get("difficulte", 2),
                    "position": n} for n, q in enumerate(questions, 1)])
            fichier_travaux = dossier / "lecons" / f"{nom}_travaux.md"
            if fichier_travaux.exists():
                exercices, cas = exercices_et_cas(fichier_travaux.read_text(encoding="utf-8"))
                for exercice in exercices:
                    position += 1
                    activite_redigee(sb, lecon_creee["id"], "exercise", exercice["titre"],
                                     exercice["enonce"], exercice["corrige"], position)
                if cas:
                    position += 1
                    activite_redigee(sb, lecon_creee["id"], "case_study", cas["titre"],
                                     cas["enonce"], cas["corrige"], position)
            lecons_importees += 1
            print(f"  {module['titre']} / {lecon['titre']} : importée")
    print(f"\nFormation « {plan['titre']} » importée en BROUILLON : {lecons_importees} leçons, slug {slug}.")
    print("Ouvre le catalogue de l'app pour la relire, la corriger et la faire passer en revue/publication.")


if __name__ == "__main__":
    parseur = argparse.ArgumentParser(description="Import d'une formation Elite AI dans Elite Academy (Supabase)")
    parseur.add_argument("--domaine", required=True)
    parseur.add_argument("--formation", help="slug du dossier si le domaine en contient plusieurs")
    args = parseur.parse_args()
    racine = ROOT / "data" / args.domaine / "formations"
    dossiers = sorted(d for d in racine.iterdir() if (d / "plan.json").exists()) if racine.exists() else []
    if not dossiers:
        mourir(f"aucune formation avec plan.json dans {racine}")
    if args.formation:
        dossiers = [d for d in dossiers if d.name == args.formation] or mourir(f"dossier {args.formation} introuvable")
    if len(dossiers) > 1:
        mourir("plusieurs formations dans ce domaine : précise --formation parmi : "
               + ", ".join(d.name for d in dossiers))
    importer(Supabase(), dossiers[0], args.domaine)
