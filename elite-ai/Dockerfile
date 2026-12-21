# Elite AI — image du moteur (API FastAPI). Voir README.md, section « Hébergement ».
FROM python:3.13-slim

ENV PYTHONUNBUFFERED=1 \
    PYTHONIOENCODING=utf-8 \
    PIP_NO_CACHE_DIR=1 \
    HF_HOME=/app/data/.cache/huggingface

# Police Unicode pour l'export PDF (exporter_pdf.py cherche DejaVu sous Linux).
RUN apt-get update \
    && apt-get install -y --no-install-recommends fonts-dejavu-core \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# PyTorch en version processeur : sans cette ligne, pip télécharge la version carte graphique
# (plusieurs Go) dont un serveur sans GPU n'a pas l'usage.
COPY requirements.txt .
RUN pip install --index-url https://download.pytorch.org/whl/cpu torch \
    && pip install -r requirements.txt

COPY *.py sources_autorisees.csv ./

# Les formations générées et le corpus vivent dans /app/data : à monter en volume, sinon tout
# est perdu au redémarrage du conteneur.
VOLUME ["/app/data"]
EXPOSE 8000

# UN SEUL processus : le suivi des générations en cours est en mémoire. Plusieurs « workers »
# se marcheraient dessus (et multiplieraient les appels à Gemini).
CMD ["python", "-m", "uvicorn", "api:app", "--host", "0.0.0.0", "--port", "8000", "--workers", "1"]
