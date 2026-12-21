"""Branchement d'Elite Academy sur l'API : jeton d'accès, identifiant imposé, reprise, export structuré.

Gemini est simulé : aucun appel réseau.
    venv\\Scripts\\python.exe -m unittest tests.test_integration_site
"""
import json
import os
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from fastapi.testclient import TestClient

import api
import formation
import generer_cours
from importer_supabase import exercices_et_cas
from tests.test_formation import TRAVAUX, faux_gemini


class ExercicesEtCasTests(unittest.TestCase):
    def test_un_enonce_ne_contient_jamais_son_corrige(self):
        exercices, cas = exercices_et_cas(TRAVAUX)
        self.assertEqual([e["titre"] for e in exercices], ["Exercice 1 : calcul", "Exercice 2 : mise en situation"])
        self.assertEqual(exercices[0]["enonce"], "Énoncé un.")
        self.assertEqual(exercices[0]["corrige"], "Réponse un.")
        self.assertEqual(exercices[1]["enonce"], "Énoncé deux.")
        self.assertEqual(exercices[1]["corrige"], "Réponse deux.")
        self.assertEqual(cas["enonce"], "Cas fictif : contexte chiffré.")
        self.assertEqual(cas["corrige"], "Analyse.")
        for bloc in (*exercices, cas):
            self.assertNotIn("orrig", bloc["enonce"])
            self.assertNotIn("json", bloc["enonce"])

    def test_exercice_intitule_etude_de_cas_reste_un_exercice(self):
        texte = ("## Exercice 1 : Étude de cas sur les homonymies\nÉnoncé A.\n### Consignes\nFaire ceci.\n"
                 "### Corrigé\nRéponse A.\n## Exercice 2 : calcul\nÉnoncé B.\n### Corrigé de l'exercice 2\nRéponse B.\n"
                 "## Étude de cas professionnelle : le groupe\nLe cas.\n### Corrigé argumenté de l'étude de cas\nLa solution.\n"
                 "## Compétences évaluées\nTableau.\n")
        exercices, cas = exercices_et_cas(texte)
        self.assertEqual(len(exercices), 2)
        self.assertIn("### Consignes", exercices[0]["enonce"])  # sous-titre interne gardé dans l'énoncé
        self.assertIn("Faire ceci.", exercices[0]["enonce"])
        self.assertEqual(exercices[0]["corrige"], "Réponse A.")  # « Corrigé » sans numéro : dernier énoncé
        self.assertEqual(cas["titre"], "Étude de cas professionnelle : le groupe")
        self.assertEqual(cas["enonce"], "Le cas.")
        self.assertEqual(cas["corrige"], "La solution.")
        self.assertNotIn("Tableau", cas["corrige"])


class ApiIntegrationSiteTests(unittest.TestCase):
    def setUp(self):
        self.temporaire = tempfile.TemporaryDirectory()
        self.racine = Path(self.temporaire.name)
        self.addCleanup(self.temporaire.cleanup)
        rustine = patch.object(
            api, "_dossier_formation",
            lambda domaine, identifiant: self.racine / "data" / domaine / "formations" / api._identifiant(identifiant))
        rustine.start()
        self.addCleanup(rustine.stop)
        os.environ.pop("ELITE_AI_API_TOKEN", None)
        api._FORMATIONS_EN_COURS.clear()

    def generer(self, identifiant="demande-1"):
        appeler = faux_gemini()
        with (patch.object(formation, "ROOT", self.racine),
              patch.object(formation, "rechercher", return_value=[]),
              patch.object(formation, "appeler_gemini", side_effect=appeler),
              patch.object(generer_cours, "appeler_gemini", side_effect=appeler)):
            return formation.generer_formation("Accueil et service client", "banque", pause=0,
                                               modele_seul=True, identifiant=identifiant)

    def test_jeton_exige_quand_il_est_configure(self):
        with patch.dict(os.environ, {"ELITE_AI_API_TOKEN": "secret-de-test"}):
            with TestClient(api.app) as client:
                self.assertEqual(client.get("/health").status_code, 200)  # supervision : ouvert
                self.assertEqual(client.get("/domains").status_code, 401)
                self.assertEqual(client.get("/domains", headers={"Authorization": "Bearer faux"}).status_code, 401)
                self.assertEqual(client.get("/domains", headers={"Authorization": "secret-de-test"}).status_code, 401)
                accepte = client.get("/domains", headers={"Authorization": "Bearer secret-de-test"})
        self.assertEqual(accepte.status_code, 200)

    def test_sans_jeton_configure_l_api_locale_reste_ouverte(self):
        with TestClient(api.app) as client:
            self.assertEqual(client.get("/domains").status_code, 200)

    def test_identifiant_dangereux_refuse(self):
        with TestClient(api.app) as client:
            for mauvais in ("%2e%2e", "a.b", "a b", "x" * 121):
                with self.subTest(identifiant=mauvais):
                    self.assertEqual(client.get(f"/formation/banque/{mauvais}/export").status_code, 422)
            lancement = client.post("/generate-formation", json={
                "domaine": "banque", "besoin_formation": "Accueil", "formation_id": "../ailleurs"})
        self.assertEqual(lancement.status_code, 422)

    def test_mode_a_utilise_l_identifiant_impose_et_garde_la_demande(self):
        with patch.object(api, "_tache_formation") as tache:
            with TestClient(api.app) as client:
                reponse = client.post("/generate-formation", json={
                    "domaine": "banque", "besoin_formation": "Accueil et service client",
                    "public_cible": "Conseillers", "formation_id": "accueil-ab12cd34"})
        self.assertEqual(reponse.status_code, 200)
        self.assertEqual(reponse.json()["formation_id"], "accueil-ab12cd34")
        self.assertEqual(tache.call_args.args[-1], "accueil-ab12cd34")
        demande = json.loads((self.racine / "data/banque/formations/accueil-ab12cd34/demande.json")
                             .read_text(encoding="utf-8"))
        self.assertEqual(demande["mode"], "formulaire")
        self.assertEqual(demande["besoin"], "Accueil et service client")
        self.assertEqual(demande["brief"]["public_cible"], "Conseillers")

    def test_mode_b_utilise_l_identifiant_impose_et_garde_la_demande(self):
        with patch.object(api, "_tache_formation_pdf") as tache:
            with TestClient(api.app) as client:
                reponse = client.post(
                    "/import-pdf",
                    files={"file": ("Mon cours.pdf", b"%PDF-1.4 contenu", "application/pdf")},
                    data={"domaine": "banque", "formation_id": "mon-cours-ef56"})
                refuse = client.post(
                    "/import-pdf", files={"file": ("x.pdf", b"pas un pdf", "application/pdf")},
                    data={"domaine": "banque", "formation_id": "autre"})
        self.assertEqual(reponse.status_code, 200)
        self.assertEqual(reponse.json()["formation_id"], "mon-cours-ef56")
        dossier = self.racine / "data/banque/formations/mon-cours-ef56"
        self.assertTrue((dossier / "source.pdf").exists())
        self.assertEqual(json.loads((dossier / "demande.json").read_text(encoding="utf-8"))["mode"], "pdf_import")
        self.assertEqual(tache.call_args.args[-1], "mon-cours-ef56")
        self.assertEqual(refuse.status_code, 400)

    def test_export_separe_les_enonces_des_corriges(self):
        self.generer("demande-1")
        with TestClient(api.app) as client:
            statut = client.get("/formation/banque/demande-1").json()
            export = client.get("/formation/banque/demande-1/export")
        self.assertTrue(statut["termine"])
        self.assertFalse(statut["en_cours"])
        self.assertEqual(export.status_code, 200)
        corps = export.json()
        self.assertTrue(corps["complet"])
        self.assertTrue(corps["modele_seul"])
        self.assertEqual(corps["formation"]["titre"], "Formation test")
        self.assertEqual([m["titre"] for m in corps["modules"]], ["Module un"])
        lecons = corps["modules"][0]["lecons"]
        self.assertEqual([l["titre"] for l in lecons], ["Accueillir le client", "Traiter une réclamation"])
        for lecon in lecons:
            self.assertIn("Contenu du cours", lecon["cours"])
            self.assertEqual(len(lecon["qcm"]), 6)
            self.assertEqual(len(lecon["exercices"]), 2)
            for bloc in (*lecon["exercices"], lecon["etude_de_cas"]):
                self.assertTrue(bloc["enonce"])
                self.assertTrue(bloc["corrige"])
                self.assertNotIn("orrig", bloc["enonce"])

    def test_export_refuse_une_formation_inconnue_ou_inachevee(self):
        dossier = self.racine / "data/banque/formations/en-route"
        dossier.mkdir(parents=True)
        (dossier / "statut.json").write_text(json.dumps({"etape": "lecons", "termine": False}), encoding="utf-8")
        with TestClient(api.app) as client:
            self.assertEqual(client.get("/formation/banque/inconnue/export").status_code, 404)
            self.assertEqual(client.get("/formation/banque/en-route/export").status_code, 409)

    def test_reprendre_relance_une_formation_interrompue(self):
        dossier = self.racine / "data/banque/formations/coupee"
        dossier.mkdir(parents=True)
        (dossier / "statut.json").write_text(json.dumps({"etape": "interrompu", "termine": False}), encoding="utf-8")
        (dossier / "demande.json").write_text(json.dumps({
            "mode": "formulaire", "besoin": "Accueil", "langue": "fr", "niveau": "moyen",
            "modele_seul": True, "brief": {"public_cible": "Agents"}}), encoding="utf-8")
        with patch.object(api, "_tache_formation") as tache:
            with TestClient(api.app) as client:
                inconnue = client.post("/formation/banque/inconnue/reprendre")
                relance = client.post("/formation/banque/coupee/reprendre")
        self.assertEqual(inconnue.status_code, 404)
        self.assertEqual(relance.json()["etat"], "relancee")
        self.assertEqual(tache.call_args.args,
                         ("Accueil", "banque", "fr", "moyen", True, {"public_cible": "Agents"}, "coupee"))

    def test_reprendre_ne_relance_pas_une_formation_terminee_ou_en_cours(self):
        self.generer("finie")
        (self.racine / "data/banque/formations/finie/demande.json").write_text(
            json.dumps({"mode": "formulaire", "besoin": "Accueil"}), encoding="utf-8")
        dossier = self.racine / "data/banque/formations/active"
        dossier.mkdir(parents=True)
        (dossier / "demande.json").write_text(json.dumps({"mode": "formulaire", "besoin": "Accueil"}), encoding="utf-8")
        api._FORMATIONS_EN_COURS.add(("banque", "active"))
        with patch.object(api, "_tache_formation") as tache:
            with TestClient(api.app) as client:
                finie = client.post("/formation/banque/finie/reprendre").json()
                active = client.post("/formation/banque/active/reprendre").json()
        self.assertEqual(finie["etat"], "terminee")
        self.assertEqual(active["etat"], "deja_en_cours")
        tache.assert_not_called()

    def test_reprendre_un_import_pdf_reutilise_le_document_depose(self):
        dossier = self.racine / "data/banque/formations/pdf-coupe"
        dossier.mkdir(parents=True)
        (dossier / "source.pdf").write_bytes(b"%PDF-1.4")
        (dossier / "demande.json").write_text(json.dumps({
            "mode": "pdf_import", "langue": "fr", "niveau": "expert", "brief": {}}), encoding="utf-8")
        with patch.object(api, "_tache_formation_pdf") as tache:
            with TestClient(api.app) as client:
                relance = client.post("/formation/banque/pdf-coupe/reprendre")
        self.assertEqual(relance.json()["etat"], "relancee")
        self.assertEqual(tache.call_args.args[0], dossier / "source.pdf")
        self.assertEqual(tache.call_args.args[3], "expert")


if __name__ == "__main__":
    unittest.main()
