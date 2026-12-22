
import json
from pathlib import Path

import numpy as np
import ftfy
from sentence_transformers import SentenceTransformer

BASE_DIR = Path(__file__).parent
INPUT_FILE = BASE_DIR / "data" / "processed" / "chunks.jsonl"
OUTPUT_FILE = BASE_DIR / "data" / "processed" / "embeddings.jsonl"

MODEL_NAME = "intfloat/multilingual-e5-small"
BATCH_SIZE = 16

def main():
    if not INPUT_FILE.exists():
        raise FileNotFoundError(f"Fichier introuvable : {INPUT_FILE}")

    print("Chargement des chunks...")

    chunks = []
    with INPUT_FILE.open("r", encoding="utf-8") as f:
        for line in f:
            if line.strip():
                chunks.append(json.loads(line))

    print(f"{len(chunks)} chunks chargés.")

    print("Chargement du modèle E5...")
    model = SentenceTransformer(MODEL_NAME)

    texts = [
        "passage: " + ftfy.fix_text(chunk["content"])
        for chunk in chunks
    ]

    print("Génération des embeddings...")

    vectors = model.encode(
        texts,
        batch_size=BATCH_SIZE,
        show_progress_bar=True,
        normalize_embeddings=True,
        convert_to_numpy=True
    )

    print("Enregistrement des résultats...")

    OUTPUT_FILE.parent.mkdir(parents=True, exist_ok=True)

    with OUTPUT_FILE.open("w", encoding="utf-8") as f:
        for chunk, vector, text in zip(chunks, vectors, texts):
            result = {
                "chunk_id": chunk["chunk_id"],
                "content": text.replace("passage: ", "", 1),
                "metadata": chunk["metadata"],
                "embedding": vector.astype(float).tolist()
            }
            f.write(json.dumps(result, ensure_ascii=False) + "\n")

    print("\n================================")
    print("GENERATION DES EMBEDDINGS TERMINEE")
    print("================================")
    print("Chunks :", len(chunks))
    print("Dimensions :", vectors.shape[1])
    print("Fichier :", OUTPUT_FILE)


if __name__ == "__main__":
    main()
