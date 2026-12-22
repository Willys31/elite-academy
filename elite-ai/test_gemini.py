
from google import genai

from config import (
    GEMINI_API_KEY,
    GEMINI_MODEL,
    verifier_configuration_gemini,
)


def tester_gemini():
    """Teste la connexion et la génération avec Gemini."""

    if not verifier_configuration_gemini():
        raise SystemExit(1)

    client = genai.Client(api_key=GEMINI_API_KEY)

    reponse = client.models.generate_content(
        model=GEMINI_MODEL,
        contents="Réponds simplement : Elite AI est opérationnel."
    )

    if not reponse.text:
        raise RuntimeError("Gemini a répondu sans texte.")

    print(f"\nRéponse de {GEMINI_MODEL} :")
    print(reponse.text)


if __name__ == "__main__":
    tester_gemini()
