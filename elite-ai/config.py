
import os
from pathlib import Path

from dotenv import load_dotenv

# Charger les variables du fichier .env
ROOT_DIR = Path(__file__).resolve().parent
load_dotenv(ROOT_DIR / ".env")

# Récupérer et normaliser les identifiants API.
APIFY_TOKEN = (os.getenv("APIFY_TOKEN") or "").strip() or None
GEMINI_API_KEY = (os.getenv("GEMINI_API_KEY") or "").strip() or None
GEMINI_MODEL = (
    (os.getenv("GEMINI_MODEL") or "gemini-3.5-flash-lite").strip()
    or "gemini-3.5-flash-lite"
)
# Modèles essayés quand le principal est saturé (503) ou a atteint son quota (429) :
# chaque modèle a son propre quota, y compris sur l'offre gratuite.
GEMINI_MODELES_SECOURS = [
    m.strip() for m in (os.getenv("GEMINI_MODELES_SECOURS") or "gemini-3.1-flash-lite,gemini-3.5-flash").split(",")
    if m.strip()
]


def verifier_configuration_gemini():
    """Vérifie uniquement la configuration requise par Gemini."""
    if not GEMINI_API_KEY:
        print("ERREUR : GEMINI_API_KEY manquante dans .env.")
        return False

    if not GEMINI_MODEL:
        print("ERREUR : GEMINI_MODEL est vide.")
        return False

    print(f"Gemini : configuré ({GEMINI_MODEL})")
    return True


def verifier_configuration():
    """Vérifie la présence des clés nécessaires."""

    if not APIFY_TOKEN:
        print("ERREUR : APIFY_TOKEN manquant.")
        return False

    if not GEMINI_API_KEY:
        print("ERREUR : GEMINI_API_KEY manquant.")
        return False

    print("Configuration Elite AI : OK")
    print("Apify : configuré")
    print("Gemini : configuré")

    return True


if __name__ == "__main__":
    verifier_configuration()
