"""Mission 1 : validation de bout en bout de l'API et d'une vraie génération Gemini.

    1. Lancer l'API dans une première fenêtre :  python -m uvicorn api:app --port 8000
    2. Dans une seconde fenêtre :                python valider_api.py

Le script appelle l'API réelle (donc Gemini réellement), vérifie la réponse, la sauvegarde
sur disque, et écrit un rapport dans data/tests/validation_gemini.md. Aucun mock.
"""
import json
import sys
import time
from datetime import datetime
from pathlib import Path

import requests

import os
API = f"http://127.0.0.1:{os.environ.get('ELITE_PORT') or (len(__import__('sys').argv)>1 and __import__('sys').argv[1]) or 8000}"
RAPPORT = Path("data/tests/validation_gemini.md")
lignes = [f"# Validation Gemini de bout en bout — {datetime.now():%d/%m/%Y %H:%M}", ""]
echec = False


def etape(nom, ok, details=""):
    global echec
    etat = "OK" if ok else "ÉCHEC"
    if not ok:
        echec = True
    print(f"[{etat}] {nom}" + (f" — {details}" if details else ""))
    lignes.append(f"- **{etat}** — {nom}" + (f" : {details}" if details else ""))


try:
    sante = requests.get(f"{API}/health", timeout=10).json()
    etape("GET /health", True, json.dumps(sante, ensure_ascii=False)[:300])
except Exception as erreur:
    etape("GET /health", False, f"{erreur} — l'API tourne-t-elle ? (python -m uvicorn api:app --port 8000)")
    print("\n".join(lignes))
    sys.exit(1)

requete = {
    "domaine": "entrepreneuriat", "type": "cours", "langue": "fr", "passages": 6,
    "modele_seul": False,
    "sujet": "Valider une idée de commerce de quartier",
    "organisation": "Elite Academy", "public_cible": "porteurs de projet débutants",
    "secteur": "commerce de détail", "duree_souhaitee": "1 journée", "niveau_vise": "débutant",
}
debut = time.time()
try:
    reponse = requests.post(f"{API}/generate", json=requete, timeout=1500)
    duree = time.time() - debut
    corps = reponse.json()
    if reponse.status_code != 200:
        etape("POST /generate (vraie génération)", False, f"HTTP {reponse.status_code} : {str(corps)[:300]}")
    else:
        contenu = corps.get("contenu", "")
        mots = len(contenu.split())
        etape("POST /generate (vraie génération)", mots > 300,
              f"{mots} mots en {duree:.0f}s, mode={corps.get('mode')}, {len(corps.get('sources', []))} source(s)")
        etape("Qualité minimale (titres, renvois [S#])",
              contenu.count("#") >= 3 and "[S" in contenu,
              f"{contenu.count('#')} titres, renvois présents : {'[S' in contenu}")
        fichier = Path(corps.get("fichier", ""))
        etape("Sauvegarde du résultat", fichier.exists() and fichier.stat().st_size > 1000,
              str(fichier))
        lignes += ["", "## Extrait des 400 premiers caractères", "", "```", contenu[:400], "```"]
except requests.Timeout:
    etape("POST /generate", False, "délai de 25 min dépassé")
except Exception as erreur:
    etape("POST /generate", False, str(erreur)[:300])

lignes += ["", "## Gestion 429/503", "",
           "Vérifiée par lecture du code (`appeler_gemini` : 6 tentatives, pauses croissantes) et par "
           "l'historique réel de la campagne des 9-10/12 (reprises après 503 constatées). Un test provoqué "
           "de 429 n'est pas réalisable à la demande sur l'offre gratuite sans brûler le quota du jour."]
RAPPORT.parent.mkdir(parents=True, exist_ok=True)
RAPPORT.write_text("\n".join(lignes) + "\n", encoding="utf-8")
print(f"\nRapport écrit : {RAPPORT}")
sys.exit(1 if echec else 0)
