"""API HTTP minimale pour les recherches et productions pédagogiques Elite AI.

Lancement depuis la racine du projet :
    python -m uvicorn api:app --host 127.0.0.1 --port 8000

Les domaines sont exposés par GET /domains. POST /ask et POST /generate
utilisent le RAG vérifié quand il existe; sinon, `modele_seul` (activé par
défaut) produit une réponse explicitement avertie, sans source inventée.
Passe `modele_seul: false` pour exiger des sources vérifiées.
"""

from pathlib import Path
import re
from typing import Literal

from fastapi import BackgroundTasks, FastAPI, File, Form, HTTPException, Request, UploadFile
from fastapi.responses import FileResponse, JSONResponse, RedirectResponse
from fastapi.middleware.cors import CORSMiddleware
from google.genai import errors as gemini_errors
from pydantic import BaseModel, Field
from tempfile import NamedTemporaryFile

import config
from corpus import DOMAIN_NAMES, normaliser_domaine, rechercher
from generer_cours import (
    appeler_gemini,
    generer_cours,
    generer_travail,
    passages_du_cours,
    repondre_question,
)
from ingestion_elite_ai_v2 import extract_pdf
from formation import generer_formation as _generer_formation
from formation_pdf import generer_formation_pdf as _generer_formation_pdf
import json as _json
import threading as _threading

app = FastAPI(title="Elite AI", version="1.0.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:3000",
        "http://127.0.0.1:3000",
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "http://localhost:4200",
        "http://127.0.0.1:4200",
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/", include_in_schema=False)
def root():
    return RedirectResponse(url="/docs")


class AskRequest(BaseModel):
    question: str = Field(min_length=3, max_length=4000)
    domaine: str
    limite: int = Field(default=5, ge=1, le=20)
    semantique: bool = True
    modele_seul: bool = True


class ProductionRequest(BaseModel):
    sujet: str = Field(default="", max_length=500)
    domaine: str
    mode: Literal["autonome", "document"] = "autonome"
    type: Literal["cours", "exercices", "evaluation"] = "cours"
    niveau: Literal["debutant", "moyen", "expert"] = "moyen"
    langue: Literal["fr", "en"] = "fr"
    passages: int = Field(default=16, ge=1, le=30)
    modele_seul: bool = True
    organisation: str = Field(default="", max_length=300)
    besoin_formation: str = Field(default="", max_length=2000)
    public_cible: str = Field(default="", max_length=500)
    secteur: str = Field(default="", max_length=300)
    duree_souhaitee: str = Field(default="", max_length=100)
    niveau_vise: str = Field(default="", max_length=100)
    notions_obligatoires: str = Field(default="", max_length=1000)
    contexte_particulier: str = Field(default="", max_length=1000)


MAX_UPLOAD_BYTES = 25 * 1024 * 1024


@app.exception_handler(gemini_errors.APIError)
async def gemini_api_error_handler(_request: Request, exc: gemini_errors.APIError):
    status = 503 if exc.code in (429, 503) else 502
    return JSONResponse(
        status_code=status,
        content={
            "detail": f"Gemini indisponible (erreur {exc.code}). Réessayez plus tard."
        },
    )


@app.exception_handler(RuntimeError)
async def generation_error_handler(_request: Request, exc: RuntimeError):
    return JSONResponse(status_code=502, content={"detail": str(exc)})


def _domaine(value):
    try:
        return normaliser_domaine(value)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


def _sources(passages):
    return [
        {
            "id": f"S{index}",
            "document": passage["document"],
            "auteur": passage.get("auteur", ""),
            "section": passage.get("section", ""),
            "domaine": passage.get("domaine", ""),
            "url": passage.get("url", ""),
            "source_page": passage.get("source_page", ""),
            "fichier": passage.get("fichier", ""),
            "licence": passage.get("licence", ""),
            "attribution": passage.get("attribution", ""),
            "verifie": passage.get("verifie", False),
            "provenance": passage.get("provenance", []),
        }
        for index, passage in enumerate(passages, 1)
    ]


@app.get("/health")
def health():
    return {
        "status": "ok",
        "gemini_configured": bool(config.GEMINI_API_KEY),
        "gemini_model": config.GEMINI_MODEL,
    }


@app.get("/domains")
def domains():
    return {
        "domaines": sorted(DOMAIN_NAMES),
        "repli_modele_seul": True,
    }


def _analyze_pdf_bytes(filename: str, content: bytes):
    import re

    if not content.startswith(b"%PDF-"):
        raise HTTPException(status_code=400, detail="Le fichier fourni n'est pas un PDF valide.")
    if len(content) > MAX_UPLOAD_BYTES:
        raise HTTPException(status_code=413, detail="Le PDF dépasse la taille maximale de 25 Mo.")

    temporary = NamedTemporaryFile(suffix=".pdf", delete=False)
    try:
        temporary.write(content)
        temporary.close()
        pages = extract_pdf(Path(temporary.name))
    finally:
        try:
            Path(temporary.name).unlink(missing_ok=True)
        except OSError:
            pass

    if not pages:
        return {
            "document_id": filename,
            "title": filename,
            "format": "pdf",
            "pages": [],
            "chapters": [],
            "subchapters": [],
            "concepts": [],
            "anomalies": ["Le PDF ne contient aucun texte extractible : OCR nécessaire ou PDF scanné."],
            "needs_ocr": True,
            "status": "needs_ocr",
            "text": "",
        }

    page_text = [
        {"page": page["location_number"], "text": page["text"]}
        for page in pages
    ]
    full_text = "\n\n".join(page["text"] for page in page_text)
    lines = [line.strip() for line in full_text.splitlines() if line.strip()]
    title = lines[0][:180] if lines else filename

    heading_pattern = re.compile(
        r"^(?:(?:chapitre|chapter)\s*[ivxlcdm0-9]+|[ivxlcdm]+\.?|[0-9]+(?:\.[0-9]+)*[.)]?\s+)",
        re.I,
    )
    headings = []
    for line in lines:
        if heading_pattern.match(line) and 3 <= len(line) <= 180:
            headings.append(line)

    chapters = []
    subchapters = []
    for heading in dict.fromkeys(headings):
        if re.match(r"^(?:chapitre|chapter|[ivxlcdm]+\.?)", heading, re.I) or re.match(r"^[0-9]+(?:[.)]|\s)", heading):
            if re.match(r"^[0-9]+\.", heading) and heading.count(".") > 1:
                subchapters.append(heading)
            else:
                chapters.append(heading)
        elif re.match(r"^[0-9]+\.[0-9]+", heading):
            subchapters.append(heading)

    words = re.findall(r"[A-Za-zÀ-ÿ]{5,}", full_text)
    frequent = {}
    for word in words:
        normalized = word.casefold()
        frequent[normalized] = frequent.get(normalized, 0) + 1
    concepts = sorted(
        (word for word, count in frequent.items() if count >= 3),
        key=lambda word: (-frequent[word], word),
    )[:20]

    anomalies = []
    empty_pages = [page["page"] for page in page_text if len(page["text"].strip()) < 20]
    if empty_pages:
        anomalies.append(f"Pages illisibles ou quasi vides : {', '.join(map(str, empty_pages))}.")
    repeated = {}
    for page in page_text:
        for paragraph in re.split(r"\n{2,}", page["text"]):
            paragraph = re.sub(r"\s+", " ", paragraph).strip()
            if len(paragraph) >= 80:
                repeated[paragraph] = repeated.get(paragraph, 0) + 1
    repeats = sum(1 for count in repeated.values() if count > 1)
    if repeats:
        anomalies.append(f"{repeats} passage(s) répété(s) détecté(s).")

    for heading in headings:
        if re.search(r"\b(formule|annexe|tableau)\b", heading, re.I):
            anomalies.append(f"Élément annoncé dans le titre mais à vérifier : « {heading} ».")

    return {
        "document_id": filename,
        "title": title,
        "format": "pdf",
        "pages": page_text,
        "chapters": chapters or list(dict.fromkeys(headings)),
        "subchapters": subchapters,
        "concepts": concepts,
        "anomalies": anomalies,
        "needs_ocr": False,
        "status": "analyzed",
        "text": full_text[:500000],
    }


@app.post("/analyze-document")
@app.post("/analyze-pdf")
@app.post("/documents/analyze")
async def analyze_document(file: UploadFile = File(...)):
    content = await file.read(MAX_UPLOAD_BYTES + 1)
    return _analyze_pdf_bytes(file.filename or "document.pdf", content)


@app.post("/generate-from-document")
@app.post("/generate-from-pdf")
async def generate_from_document(
    file: UploadFile = File(...),
    domaine: str = "entrepreneuriat",
    langue: Literal["fr", "en"] = "fr",
    niveau: Literal["debutant", "moyen", "expert"] = "moyen",
):
    domaine_normalise = _domaine(domaine)
    content = await file.read(MAX_UPLOAD_BYTES + 1)
    analysis = _analyze_pdf_bytes(file.filename or "document.pdf", content)
    if analysis["needs_ocr"]:
        raise HTTPException(
            status_code=422,
            detail="PDF scanné ou illisible : extraction du texte impossible sans OCR.",
        )

    page_context = "\n\n".join(
        f"[PAGE {page['page']}]\n{page['text'][:5000]}"
        for page in analysis["pages"]
    )
    language_name = "français" if langue == "fr" else "anglais"
    prompt = (
        f"DOCUMENT SOURCE : {analysis['title']}\n"
        f"DOMAINE : {domaine_normalise}\nNIVEAU : {niveau}\n"
        f"ANOMALIES DOCUMENTAIRES : {analysis['anomalies']}\n\n"
        f"CONTENU PAR PAGE :\n{page_context}\n\n"
        "Produis une fiche de formation fidèle au document, avec titre, présentation, domaine, "
        "public cible, niveau, durée, objectifs, compétences, prérequis, méthodes pédagogiques, "
        "modules, leçons, deux exercices corrigés par leçon, un QCM corrigé par leçon et une "
        "étude de cas corrigée par leçon. Cite les informations du document sous la forme "
        "[PAGE n]. N'ajoute aucun complément comme fait établi; les compléments IA doivent être "
        "explicites comme « Complément IA (à vérifier) ». Signale les sections absentes ou incomplètes."
    )
    from generer_cours import REGLES

    consignes = REGLES.format(langue=language_name) + (
        "\nRespecte strictement les limites du document. Chaque leçon doit être reliée à ses pages."
    )
    texte = appeler_gemini(prompt, consignes, temperature=0.3)

    output_dir = Path("data") / domaine_normalise / "cours"
    output_dir.mkdir(parents=True, exist_ok=True)
    safe_name = re.sub(r"[^a-z0-9]+", "_", analysis["title"].casefold()).strip("_")[:60] or "formation"
    output = output_dir / f"{safe_name}_document_{langue}.md"
    output.write_text(
        f"# {analysis['title']} — Formation générée à partir du PDF\n\n"
        f"> Document source : {file.filename}. Statut de vérification : à valider par un professeur.\n"
        f"> Anomalies détectées : {'; '.join(analysis['anomalies']) or 'aucune détectée'}\n\n"
        + texte
        + "\n\n## Références documentaires\n\n"
        + "\n".join(
            f"- [PAGE {page['page']}] {file.filename}"
            for page in analysis["pages"]
        ),
        encoding="utf-8",
    )
    return {
        "mode": "document",
        "domaine": domaine_normalise,
        "document": analysis,
        "contenu": output.read_text(encoding="utf-8"),
        "sources": [
            {
                "id": f"P{page['page']}",
                "document": file.filename,
                "source_page": str(page["page"]),
                "domaine": domaine_normalise,
                "verifie": False,
                "type": "pdf_importe",
            }
            for page in analysis["pages"]
        ],
        "avertissements": (
            ["Document importé : contenu à valider par un professeur."]
            + ([item for item in analysis["anomalies"]])
        ),
        "fichier": str(output),
    }


@app.post("/ask")
def ask(request: AskRequest):
    domaine = _domaine(request.domaine)
    try:
        path, answer, passages = repondre_question(
            request.question,
            domaine=domaine,
            nb_passages=request.limite,
            semantique=request.semantique,
            autoriser_sans_source=request.modele_seul,
        )
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except SystemExit as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    return {
        "question": request.question,
        "domaine": domaine,
        "reponse": answer,
        "sources": _sources(passages),
        "mode": "modele_seul" if not passages else "rag",
        "avertissements": (
            ["Aucune source interne vérifiée pour ce domaine; réponse à valider par un spécialiste."]
            if not passages else []
        ),
        "fichier": str(path),
    }


@app.post("/generate")
def generate(request: ProductionRequest):
    domaine = _domaine(request.domaine)
    sujet = (request.sujet or request.besoin_formation).strip()
    if len(sujet) < 3:
        raise HTTPException(
            status_code=422,
            detail="Précise « sujet » ou « besoin_formation » (au moins 3 caractères).",
        )
    contexte_formation = "\n".join(
        ligne for ligne in (
            f"ORGANISATION : {request.organisation}" if request.organisation else "",
            f"BESOIN DE FORMATION : {request.besoin_formation}" if request.besoin_formation else "",
            f"PUBLIC CIBLE : {request.public_cible}" if request.public_cible else "",
            f"SECTEUR : {request.secteur}" if request.secteur else "",
            f"DURÉE SOUHAITÉE : {request.duree_souhaitee}" if request.duree_souhaitee else "",
            f"NIVEAU VISÉ : {request.niveau_vise}" if request.niveau_vise else "",
            f"NOTIONS OBLIGATOIRES : {request.notions_obligatoires}" if request.notions_obligatoires else "",
            f"CONTEXTE PARTICULIER : {request.contexte_particulier}" if request.contexte_particulier else "",
        ) if ligne
    )
    disponibles = rechercher(
        sujet, limite=1, semantique=False, domaine=domaine
    )
    if not disponibles and not request.modele_seul:
        raise HTTPException(
            status_code=422,
            detail=f"Aucune source vérifiée disponible pour le domaine « {domaine} ».",
        )
    try:
        if request.type == "cours":
            path = generer_cours(
                sujet,
                request.langue,
                request.passages,
                domaine,
                request.modele_seul,
                contexte_formation,
            )
        else:
            path = generer_travail(
                sujet,
                request.type,
                request.niveau,
                request.langue,
                request.passages,
                domaine,
                request.modele_seul,
                contexte_formation,
            )
    except SystemExit as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc

    sources = passages_du_cours(
        sujet, request.langue, request.passages, domaine, request.modele_seul
    )
    return {
        "type": request.type,
        "sujet": sujet,
        "domaine": domaine,
        "contenu": Path(path).read_text(encoding="utf-8"),
        "sources": _sources(sources),
        "mode": "modele_seul" if not sources else "rag",
        "avertissements": (
            ["Aucune source interne vérifiée pour ce domaine; production à valider par un spécialiste."]
            if not sources else []
        ),
        "fichier": str(path),
    }


# --- Mode A : formation complète (orchestrateur formation.py) ---------------

_FORMATIONS_EN_COURS = set()
_FORMATIONS_VERROU = _threading.Lock()


def _dossier_formation(domaine: str, formation_id: str) -> Path:
    return Path("data") / domaine / "formations" / formation_id


def _tache_formation(besoin, domaine, langue, niveau, modele_seul, brief, formation_id):
    try:
        _generer_formation(besoin, domaine, langue, niveau, modele_seul,
                           brief_complet=brief, identifiant=formation_id)
    except BaseException as exc:  # SystemExit (Gemini surchargé) compris : l'état doit le dire
        statut = _dossier_formation(domaine, formation_id) / "statut.json"
        etat = _json.loads(statut.read_text(encoding="utf-8")) if statut.exists() else {}
        etat.update(etape="interrompu", termine=False, erreur=str(exc)[:500])
        statut.parent.mkdir(parents=True, exist_ok=True)
        statut.write_text(_json.dumps(etat, ensure_ascii=False, indent=1), encoding="utf-8")
    finally:
        with _FORMATIONS_VERROU:
            _FORMATIONS_EN_COURS.discard((domaine, formation_id))


@app.post("/generate-formation")
def generate_formation(request: ProductionRequest, background_tasks: BackgroundTasks):
    """Mode A complet : fiche + modules + leçons (cours, exercices, QCM, étude de cas, corrigés).

    La génération prend de longues minutes : elle part en tâche de fond et répond tout de suite.
    Suivi : GET /formation/{domaine}/{formation_id}. Relancer le même appel reprend où c'était."""
    domaine = _domaine(request.domaine)
    besoin = (request.besoin_formation or request.sujet).strip()
    if len(besoin) < 3:
        raise HTTPException(status_code=422, detail="Précise « besoin_formation » (au moins 3 caractères).")
    if not request.modele_seul and not rechercher(besoin, limite=1, semantique=False, domaine=domaine):
        raise HTTPException(status_code=422,
                            detail=f"Aucune source vérifiée pour « {domaine} » : passe modele_seul à true "
                                   "ou choisis un domaine couvert par le corpus.")
    from generer_cours import nom_fichier
    formation_id = nom_fichier(besoin)
    with _FORMATIONS_VERROU:
        if (domaine, formation_id) in _FORMATIONS_EN_COURS:
            return {"formation_id": formation_id, "domaine": domaine, "etat": "deja_en_cours",
                    "suivi": f"/formation/{domaine}/{formation_id}"}
        _FORMATIONS_EN_COURS.add((domaine, formation_id))
    brief = {"organisation": request.organisation, "besoin_de_formation": besoin,
             "public_cible": request.public_cible, "secteur": request.secteur,
             "duree_souhaitee": request.duree_souhaitee, "niveau_vise": request.niveau_vise,
             "notions_obligatoires": request.notions_obligatoires,
             "contexte_particulier": request.contexte_particulier}
    background_tasks.add_task(_tache_formation, besoin, domaine, request.langue,
                              request.niveau, request.modele_seul, brief, formation_id)
    return {"formation_id": formation_id, "domaine": domaine, "etat": "lancee",
            "suivi": f"/formation/{domaine}/{formation_id}",
            "mode": "modele_seul" if request.modele_seul else "rag"}


@app.get("/formation/{domaine}/{formation_id}")
def formation_statut(domaine: str, formation_id: str, contenu: bool = False,
                     version: Literal["formateur", "apprenant"] = "formateur"):
    """État d'une formation ; `?contenu=true` renvoie aussi le markdown complet une fois terminé."""
    dossier = _dossier_formation(_domaine(domaine), formation_id)
    statut = dossier / "statut.json"
    if not statut.exists():
        raise HTTPException(status_code=404, detail="Formation inconnue : lance d'abord POST /generate-formation.")
    etat = _json.loads(statut.read_text(encoding="utf-8"))
    reponse = {"formation_id": formation_id, "domaine": domaine, **etat}
    complet = dossier / "formation_complete.md"
    apprenant = dossier / "formation_apprenant.md"
    if complet.exists():
        # formation_complete.md (corrigés inclus) est réservé au formateur/admin ;
        # l'application apprenant ne doit servir que formation_apprenant.md.
        reponse["fichier_formateur"] = str(complet)
        reponse["fichier"] = str(complet)
        if apprenant.exists():
            reponse["fichier_apprenant"] = str(apprenant)
        structure = dossier / "formation.json"
        if structure.exists():
            reponse["fichier_structure"] = str(structure)
        if contenu:
            cible = apprenant if version == "apprenant" and apprenant.exists() else complet
            reponse["version_contenu"] = "apprenant" if cible == apprenant else "formateur"
            reponse["contenu"] = cible.read_text(encoding="utf-8")
    plan = dossier / "plan.json"
    if plan.exists():
        reponse["plan"] = _json.loads(plan.read_text(encoding="utf-8"))
    return reponse


# --- Mode B : formation complète depuis un PDF importé (orchestrateur formation_pdf.py) ------


def _tache_formation_pdf(pdf_path, domaine, langue, niveau, brief, formation_id):
    try:
        _generer_formation_pdf(pdf_path, domaine, langue, niveau,
                               brief_complet=brief, identifiant=formation_id)
    except BaseException as exc:  # SystemExit (Gemini surchargé) compris : l'état doit le dire
        statut = _dossier_formation(domaine, formation_id) / "statut.json"
        etat = _json.loads(statut.read_text(encoding="utf-8")) if statut.exists() else {}
        etat.update(etape="interrompu", termine=False, erreur=str(exc)[:500])
        statut.parent.mkdir(parents=True, exist_ok=True)
        statut.write_text(_json.dumps(etat, ensure_ascii=False, indent=1), encoding="utf-8")
    finally:
        with _FORMATIONS_VERROU:
            _FORMATIONS_EN_COURS.discard((domaine, formation_id))


@app.post("/import-pdf")
@app.post("/generate-formation-from-pdf")
async def import_pdf(
    background_tasks: BackgroundTasks,
    file: UploadFile = File(...),
    domaine: str = Form(...),
    langue: Literal["fr", "en"] = Form("fr"),
    niveau: Literal["debutant", "moyen", "expert"] = Form("moyen"),
    organisation: str = Form(""),
    public_cible: str = Form(""),
    secteur: str = Form(""),
    duree_souhaitee: str = Form(""),
    contexte_particulier: str = Form(""),
):
    """Mode B complet : le formateur importe un PDF (le sien, ou un PDF exporté du Mode A) et
    obtient une formation structurée comme le Mode A, fidèle au document, citée [PAGE n].

    La génération prend de longues minutes : elle part en tâche de fond et répond tout de suite.
    Suivi : GET /formation/{domaine}/{formation_id}. Relancer le même appel reprend où c'était."""
    domaine_normalise = _domaine(domaine)
    content = await file.read(MAX_UPLOAD_BYTES + 1)
    if not content.startswith(b"%PDF-"):
        raise HTTPException(status_code=400, detail="Le fichier fourni n'est pas un PDF valide.")
    if len(content) > MAX_UPLOAD_BYTES:
        raise HTTPException(status_code=413, detail="Le PDF dépasse la taille maximale de 25 Mo.")
    from generer_cours import nom_fichier
    nom_source = Path(file.filename or "document.pdf").stem
    formation_id = nom_fichier(nom_source) or "document_importe"
    with _FORMATIONS_VERROU:
        if (domaine_normalise, formation_id) in _FORMATIONS_EN_COURS:
            return {"formation_id": formation_id, "domaine": domaine_normalise, "etat": "deja_en_cours",
                    "suivi": f"/formation/{domaine_normalise}/{formation_id}"}
        _FORMATIONS_EN_COURS.add((domaine_normalise, formation_id))
    dossier = _dossier_formation(domaine_normalise, formation_id)
    dossier.mkdir(parents=True, exist_ok=True)
    source = dossier / "source.pdf"
    if not source.exists():  # relance du même import : le PDF déjà déposé fait foi
        source.write_bytes(content)
    brief = {"organisation": organisation, "public_cible": public_cible, "secteur": secteur,
             "duree_souhaitee": duree_souhaitee, "niveau_vise": niveau,
             "contexte_particulier": contexte_particulier}
    background_tasks.add_task(_tache_formation_pdf, source, domaine_normalise, langue,
                              niveau, brief, formation_id)
    return {"formation_id": formation_id, "domaine": domaine_normalise, "etat": "lancee",
            "mode": "pdf_import", "document": file.filename,
            "suivi": f"/formation/{domaine_normalise}/{formation_id}"}


@app.get("/formation/{domaine}/{formation_id}/pdf")
def formation_pdf_export(domaine: str, formation_id: str,
                         version: Literal["formateur", "apprenant"] = "formateur"):
    """Export PDF d'une formation générée (Mode A ou Mode B), prêt à garder, distribuer…
    ou réimporter par POST /import-pdf. `version=apprenant` : sans les corrigés."""
    dossier = _dossier_formation(_domaine(domaine), formation_id)
    markdown = dossier / ("formation_apprenant.md" if version == "apprenant" else "formation_complete.md")
    if not markdown.exists():
        raise HTTPException(status_code=404,
                            detail="Formation absente ou pas encore terminée : vérifie "
                                   f"GET /formation/{domaine}/{formation_id}.")
    cible = dossier / f"formation_{version}.pdf"
    if not cible.exists() or cible.stat().st_mtime < markdown.stat().st_mtime:
        try:
            from exporter_pdf import exporter_pdf
            exporter_pdf(markdown.read_text(encoding="utf-8"), cible,
                         titre_document=f"{formation_id} ({version})")
        except ImportError:
            raise HTTPException(status_code=503,
                                detail="Export PDF indisponible : installe fpdf2 (pip install fpdf2).")
        except RuntimeError as erreur:  # police Unicode introuvable
            raise HTTPException(status_code=503, detail=str(erreur))
    return FileResponse(cible, media_type="application/pdf",
                        filename=f"{formation_id}_{version}.pdf")
