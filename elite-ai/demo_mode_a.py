"""Démonstration Mode A : « l'IA fait tout » — lance une formation complète et suit sa progression.

    1re fenêtre :  python -m uvicorn api:app --port 8000     (à relancer si l'API tournait déjà)
    2e fenêtre  :  python demo_mode_a.py

Compte 15 à 40 minutes selon Gemini (1 appel de plan + 2 appels par leçon, pauses comprises).
Fermer cette fenêtre n'arrête pas la génération : relancer le script reprend le suivi.
"""
import sys
import time

import requests

import os
API = f"http://127.0.0.1:{os.environ.get('ELITE_PORT') or (len(__import__('sys').argv)>1 and __import__('sys').argv[1]) or 8000}"
DEMANDE = {
    "domaine": "entrepreneuriat",
    "besoin_formation": "Créer et gérer un petit commerce de détail à Abidjan",
    "organisation": "Elite Academy",
    "public_cible": "Porteurs de projet débutants, sans formation en gestion",
    "secteur": "Commerce de détail",
    "duree_souhaitee": "2 jours",
    "niveau_vise": "Débutant",
    "notions_obligatoires": "étude de marché simple, fixation des prix, gestion de la caisse et des stocks",
    "contexte_particulier": "Réalités ivoiriennes : marché informel, mobile money, fournisseurs locaux",
    "niveau": "debutant",
    "modele_seul": False,
}

try:
    lancement = requests.post(f"{API}/generate-formation", json=DEMANDE, timeout=120).json()
except Exception as erreur:
    sys.exit(f"API injoignable ({erreur}). Lance d'abord : python -m uvicorn api:app --port 8000")
if "suivi" not in lancement:
    sys.exit(f"Lancement refusé : {lancement}")
print(f"Formation « {lancement['formation_id']} » : {lancement['etat']} (mode {lancement.get('mode', '?')})")

while True:
    time.sleep(30)
    etat = requests.get(f"{API}{lancement['suivi']}", timeout=30).json()
    if etat.get("etape") == "interrompu":
        print(f"\nINTERROMPU : {etat.get('erreur', '')}\nRelance ce script : la génération reprendra où elle en était.")
        sys.exit(1)
    if etat.get("termine"):
        print(f"\nTERMINÉ : {etat.get('fichier')}")
        break
    print(f"  {etat.get('etape','?')} — leçons {etat.get('lecons_faites', 0)}/{etat.get('lecons_total', '?')}"
          + (f" (dernière : {etat['derniere_lecon']})" if etat.get("derniere_lecon") else ""))
