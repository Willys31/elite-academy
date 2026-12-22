"""Mode A (formation.py) : chaque domaine doit produire cours, 2 exercices corrigés, QCM et étude de cas.

Gemini et la recherche documentaire sont simulés : aucun appel réseau.
    venv\\Scripts\\python.exe -m unittest tests.test_formation
"""
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import formation
import generer_cours
from corpus import DOMAIN_NAMES

PLAN = {
    "titre": "Formation test", "description": "Description.", "objectifs_pedagogiques": ["Objectif"],
    "competences_visees": ["Compétence"], "prerequis": [], "public_cible": "Agents", "niveau": "moyen",
    "duree": "1 jour", "methodes_pedagogiques": ["Atelier"],
    "modules": [{"titre": "Module un", "lecons": [{"titre": "Accueillir le client", "objectif": "Accueillir"},
                                                  {"titre": "Traiter une réclamation", "objectif": "Traiter"}]}],
}
COURS = "## Introduction\n\n" + "Contenu du cours, expliqué pas à pas. " * 20
QCM = {"questions": [{"question": f"Question {i} ?", "options": ["a", "b", "c", "d"], "bonne_reponse": i % 4,
                      "explication": "Parce que.", "competence": "Compétence", "difficulte": 2}
                     for i in range(6)]}
TRAVAUX = f"""## Exercice 1 : calcul
Énoncé un.
### Corrigé de l'exercice 1
Réponse un.
## Exercice 2 : mise en situation
Énoncé deux.
### Corrigé de l'exercice 2
Réponse deux.
## QCM
```json
{json.dumps(QCM, ensure_ascii=False)}
```
## Étude de cas professionnelle
Cas fictif : contexte chiffré.
### Corrigé argumenté de l'étude de cas
Analyse.
## Compétences évaluées
| Compétence | Mesure |
"""
TRAVAUX_SANS_CAS = TRAVAUX.split("## Étude de cas")[0] + "Fin.\n" * 60


def faux_gemini(reponses_travaux=None):
    reponses_travaux = iter(reponses_travaux or [])

    def appeler(prompt, consignes, temperature=0.4, **_):
        if "PLAN d'une formation" in consignes:
            return json.dumps(PLAN, ensure_ascii=False)
        if "les travaux d'UNE seule leçon" in consignes:
            return next(reponses_travaux, TRAVAUX)
        return COURS
    return appeler


class FormationTousDomainesTests(unittest.TestCase):
    def generer(self, racine, domaine, appeler, modele_seul=True, passages=()):
        with (patch.object(formation, "ROOT", racine),
              patch.object(formation, "rechercher", return_value=list(passages)),
              patch.object(formation, "appeler_gemini", side_effect=appeler),
              patch.object(generer_cours, "appeler_gemini", side_effect=appeler)):
            return formation.generer_formation("Accueil et service client", domaine, pause=0,
                                               modele_seul=modele_seul)

    def test_chaque_domaine_produit_cours_exercices_qcm_et_etude_de_cas(self):
        with tempfile.TemporaryDirectory() as temporaire:
            racine = Path(temporaire)
            for domaine in sorted(DOMAIN_NAMES):
                with self.subTest(domaine=domaine):
                    dossier = self.generer(racine, domaine, faux_gemini())
                    self.assertEqual(dossier, racine / "data" / domaine / "formations" / "accueil_et_service_client")
                    statut = json.loads((dossier / "statut.json").read_text(encoding="utf-8"))
                    self.assertTrue(statut["termine"])
                    self.assertTrue(statut["complet"])
                    self.assertEqual(statut["anomalies"], {})

                    structure = json.loads((dossier / "formation.json").read_text(encoding="utf-8"))
                    self.assertEqual(len(structure["lecons"]), 2)
                    for lecon in structure["lecons"]:
                        self.assertEqual(len(lecon["qcm"]), 6)
                        travaux = (dossier / lecon["fichier_travaux"]).read_text(encoding="utf-8")
                        self.assertEqual(formation.verifier_travaux(travaux), [])
                        self.assertTrue((dossier / lecon["fichier_cours"]).is_file())

                    complet = (dossier / "formation_complete.md").read_text(encoding="utf-8")
                    for piece in ("Exercice 1", "Exercice 2", "## QCM", "Étude de cas", "Corrigé du QCM",
                                  "Bonne réponse", "Avertissement"):
                        self.assertIn(piece, complet)
                    self.assertNotIn("```json", complet)

                    apprenant = (dossier / "formation_apprenant.md").read_text(encoding="utf-8")
                    for piece in ("Exercice 1", "Exercice 2", "## QCM", "Étude de cas", "Question 5 ?"):
                        self.assertIn(piece, apprenant)
                    for corrige in ("Corrigé du QCM", "Bonne réponse", "Réponse un.", "Analyse."):
                        self.assertNotIn(corrige, apprenant)

    def test_travaux_incomplets_sont_regeneres(self):
        with tempfile.TemporaryDirectory() as temporaire:
            dossier = self.generer(Path(temporaire), "sante", faux_gemini([TRAVAUX_SANS_CAS]))
            statut = json.loads((dossier / "statut.json").read_text(encoding="utf-8"))
            self.assertTrue(statut["complet"])
            for fichier in (dossier / "lecons").glob("*_travaux.md"):
                self.assertEqual(formation.verifier_travaux(fichier.read_text(encoding="utf-8")), [])

    def test_echec_persistant_est_signale_sans_bloquer(self):
        with tempfile.TemporaryDirectory() as temporaire:
            dossier = self.generer(Path(temporaire), "banque",
                                   faux_gemini([TRAVAUX_SANS_CAS] * formation.ESSAIS_PAR_PARTIE))
            statut = json.loads((dossier / "statut.json").read_text(encoding="utf-8"))
            self.assertTrue(statut["termine"])
            self.assertFalse(statut["complet"])
            self.assertEqual(len(statut["anomalies"]), 1)
            self.assertIn("Étude de cas", next(iter(statut["anomalies"].values())))

    def test_plan_au_json_invalide_est_redemande(self):
        normal, plans = faux_gemini(), iter(['{"titre": "x", "modules": [{"titre": "m" "lecons": []}]}'])

        def appeler(prompt, consignes, temperature=0.4, json_strict=False):
            if "PLAN d'une formation" in consignes:
                self.assertTrue(json_strict)
                return next(plans, None) or normal(prompt, consignes)
            return normal(prompt, consignes)

        with tempfile.TemporaryDirectory() as temporaire:
            dossier = self.generer(Path(temporaire), "luxe", appeler)
            statut = json.loads((dossier / "statut.json").read_text(encoding="utf-8"))
            self.assertTrue(statut["complet"])
            self.assertEqual(json.loads((dossier / "plan.json").read_text(encoding="utf-8"))["titre"], "Formation test")

    def test_domaine_sans_source_exige_le_mode_modele_seul(self):
        with tempfile.TemporaryDirectory() as temporaire:
            with self.assertRaises(ValueError):
                self.generer(Path(temporaire), "hotellerie", faux_gemini(), modele_seul=False)

    def test_domaine_inconnu_refuse(self):
        with tempfile.TemporaryDirectory() as temporaire:
            with self.assertRaises(ValueError):
                self.generer(Path(temporaire), "astrologie", faux_gemini())

    def test_verifier_travaux_detecte_chaque_piece_manquante(self):
        self.assertEqual(formation.verifier_travaux(TRAVAUX), [])
        sans_qcm = TRAVAUX.replace("```json", "```text")
        self.assertTrue(any("QCM" in m for m in formation.verifier_travaux(sans_qcm)))
        sans_exercice_2 = TRAVAUX.replace("## Exercice 2 : mise en situation", "## Suite")
        self.assertIn("Exercice 2", formation.verifier_travaux(sans_exercice_2))


class QuotaGeminiTests(unittest.TestCase):
    def setUp(self):
        self.modeles_utilises = []
        self.patches = [patch.object(generer_cours, "MODELES", ["principal"]),
                        patch.object(generer_cours, "_MODELES_EPUISES", set())]
        for p in self.patches:
            p.start()

    def tearDown(self):
        for p in self.patches:
            p.stop()

    def client_qui_echoue(self, erreurs):
        erreurs = iter(erreurs)
        utilises = self.modeles_utilises

        class Reponse:
            text = "Texte généré."

        class Modeles:
            def generate_content(self, model, **_):
                utilises.append(model)
                erreur = next(erreurs, None)
                if erreur:
                    raise erreur
                return Reponse()

        class Client:
            def __init__(self, **_):
                self.models = Modeles()
        return Client

    def test_limite_par_minute_attend_le_delai_indique(self):
        erreur = RuntimeError("429 RESOURCE_EXHAUSTED. {'quotaId': 'GenerateRequestsPerMinutePerProjectPerModel-FreeTier'}"
                              " {'@type': 'type.googleapis.com/google.rpc.RetryInfo', 'retryDelay': '38s'}")
        with (patch.object(generer_cours.genai, "Client", self.client_qui_echoue([erreur, erreur])),
              patch.object(generer_cours.time, "sleep") as attente):
            self.assertEqual(generer_cours.appeler_gemini("p", "c"), "Texte généré.")
        self.assertEqual([appel.args[0] for appel in attente.call_args_list], [43, 43])

    def test_quota_du_jour_arrete_sans_insister(self):
        erreur = RuntimeError("429 RESOURCE_EXHAUSTED. {'quotaId': 'GenerateRequestsPerDayPerProjectPerModel-FreeTier'}")
        with (patch.object(generer_cours.genai, "Client", self.client_qui_echoue([erreur])),
              patch.object(generer_cours.time, "sleep") as attente):
            with self.assertRaises(generer_cours.QuotaJournalierEpuise):
                generer_cours.appeler_gemini("p", "c")
        attente.assert_not_called()

    def test_appel_sans_reponse_est_retente(self):
        class ReadTimeout(Exception):
            pass

        with (patch.object(generer_cours.genai, "Client", self.client_qui_echoue([ReadTimeout("")])),
              patch.object(generer_cours.time, "sleep")):
            self.assertEqual(generer_cours.appeler_gemini("p", "c"), "Texte généré.")
        self.assertEqual(self.modeles_utilises, ["principal", "principal"])

    def test_modele_sature_bascule_sur_le_secours(self):
        sature = RuntimeError("503 UNAVAILABLE. This model is currently experiencing high demand.")
        jour = RuntimeError("429 RESOURCE_EXHAUSTED. {'quotaId': 'GenerateRequestsPerDayPerProjectPerModel-FreeTier'}")
        with (patch.object(generer_cours, "MODELES", ["principal", "secours"]),
              patch.object(generer_cours.genai, "Client", self.client_qui_echoue([sature, jour])),
              patch.object(generer_cours.time, "sleep") as attente):
            self.assertEqual(generer_cours.appeler_gemini("p", "c"), "Texte généré.")
            # principal saturé -> secours épuisé pour la journée -> retour au principal, qui répond
            self.assertEqual(self.modeles_utilises, ["principal", "secours", "principal"])
            self.assertEqual(generer_cours._MODELES_EPUISES, {"secours"})
        self.assertEqual([appel.args[0] for appel in attente.call_args_list], [5])

    def test_lanceur_s_arrete_au_quota_du_jour(self):
        import generer_tous_domaines
        quota = generer_cours.QuotaJournalierEpuise("quota du jour")
        with (patch.object(generer_tous_domaines, "generer_formation", side_effect=quota) as generer,
              patch.object(generer_tous_domaines, "a_des_sources", return_value=False),
              patch.object(generer_tous_domaines.dataset, "construire", return_value=[]),
              patch.object(generer_tous_domaines.dataset, "stats"),
              patch.object(generer_tous_domaines.sys, "argv", ["x", "--domaine", "banque", "--domaine", "sante"])):
            generer_tous_domaines.main()
        self.assertEqual(generer.call_count, 1)  # « sante » n'est pas lancé


if __name__ == "__main__":
    unittest.main()
