"""Génère une formation (Mode A) dans chaque domaine, puis met à jour le jeu de données de fine-tuning.

    python generer_tous_domaines.py --dry-run               ce qui serait lancé, et en quel mode
    python generer_tous_domaines.py                         tous les domaines (besoins par défaut ci-dessous)
    python generer_tous_domaines.py --domaine hotellerie --domaine sante
    python generer_tous_domaines.py --duree "une demi-journée"   formations courtes (moins d'appels Gemini)

Un domaine sans source vérifiée passe automatiquement en mode « modèle seul » (contenu marqué à
vérifier). Chaque formation reprend où elle s'était arrêtée : relancer la commande ne refait rien
de ce qui est déjà produit. Un domaine en échec n'arrête pas les autres.
"""
import argparse
import json
import sys
import traceback

import dataset
from corpus import DOMAIN_NAMES, rechercher
from formation import generer_formation
from generer_cours import QuotaJournalierEpuise

# Un besoin de terrain par domaine : modifiables librement (ou --besoin pour un seul domaine).
BESOINS = {
    "administration_publique": ("Améliorer l'accueil et le traitement des demandes des usagers dans un service public",
                                "agents d'accueil et chefs de bureau d'une administration ivoirienne"),
    "banque": ("Accueillir et conseiller les clients particuliers en agence bancaire",
               "conseillers clientèle débutants en agence"),
    "education": ("Concevoir et animer une séance de formation active pour adultes",
                  "formateurs et enseignants du technique et de la formation professionnelle"),
    "entrepreneuriat": ("Construire le business plan simplifié d'une micro-entreprise",
                        "porteurs de projet et jeunes entrepreneurs"),
    "hotellerie": ("Réussir l'accueil, l'enregistrement et le départ des clients à la réception d'un hôtel",
                   "réceptionnistes et agents de réservation"),
    "luxe": ("Offrir une expérience client d'excellence dans une boutique de luxe",
             "conseillers de vente en boutique haut de gamme"),
    "marketing": ("Construire et piloter un plan de marketing digital pour une PME",
                  "responsables marketing et chefs d'entreprise de PME"),
    "restauration": ("Appliquer les règles d'hygiène et de sécurité alimentaire en restaurant",
                     "cuisiniers, commis et serveurs"),
    "sante": ("Améliorer l'accueil et la communication avec les patients dans un centre de santé",
              "personnel d'accueil et soignants d'un centre de santé"),
    "telecommunications": ("Gérer la relation client et les réclamations chez un opérateur télécom",
                           "conseillers de centre d'appels et de boutique opérateur"),
    "vente": ("Mener un entretien de vente de la découverte du besoin à la conclusion",
              "commerciaux terrain et vendeurs en magasin"),
}


def a_des_sources(besoin, domaine):
    return bool(rechercher(besoin, limite=1, semantique=False, domaine=domaine))


def main():
    parseur = argparse.ArgumentParser(description="Une formation par domaine, puis mise à jour du jeu de données")
    parseur.add_argument("--domaine", action="append", choices=sorted(DOMAIN_NAMES),
                         help="domaine à traiter (répétable) ; par défaut tous")
    parseur.add_argument("--besoin", help="besoin de formation (seulement avec un --domaine unique)")
    parseur.add_argument("--duree", default="une journée")
    parseur.add_argument("--niveau", choices=("debutant", "moyen", "expert"), default="moyen")
    parseur.add_argument("--pause", type=int, default=20,
                         help="secondes entre deux appels Gemini (20 conviennent à une clé gratuite)")
    parseur.add_argument("--dry-run", action="store_true")
    args = parseur.parse_args()
    domaines = args.domaine or sorted(DOMAIN_NAMES)
    if args.besoin and len(domaines) != 1:
        raise SystemExit("--besoin s'utilise avec un seul --domaine.")

    bilan = {}
    for domaine in domaines:
        besoin, public = BESOINS[domaine]
        besoin = args.besoin or besoin
        modele_seul = not a_des_sources(besoin, domaine)
        mode = "modèle seul (à vérifier)" if modele_seul else "avec sources vérifiées"
        print(f"\n=== {domaine} : « {besoin} » — {mode}", file=sys.stderr)
        if args.dry_run:
            bilan[domaine] = mode
            continue
        brief = {"organisation": "", "besoin_de_formation": besoin, "public_cible": public,
                 "secteur": domaine.replace("_", " "), "duree_souhaitee": args.duree,
                 "niveau_vise": args.niveau, "notions_obligatoires": "", "contexte_particulier": "Côte d'Ivoire"}
        try:
            dossier = generer_formation(besoin, domaine, "fr", args.niveau, modele_seul, args.pause, brief)
            statut = json.loads((dossier / "statut.json").read_text(encoding="utf-8"))
            etat = "terminé" if statut.get("complet", True) else "terminé avec leçons incomplètes"
            bilan[domaine] = f"{etat} ({mode}) : {dossier}"
        except QuotaJournalierEpuise as erreur:
            bilan[domaine] = f"ARRÊT : {erreur}"
            for reste in domaines[domaines.index(domaine) + 1:]:
                bilan[reste] = "non lancé (quota du jour épuisé)"
            break
        except (Exception, SystemExit) as erreur:  # SystemExit : Gemini surchargé, à relancer plus tard
            traceback.print_exc() if not isinstance(erreur, SystemExit) else None
            bilan[domaine] = f"ÉCHEC : {erreur}"

    print("\n--- Bilan ---")
    for domaine, etat in bilan.items():
        print(f"{domaine:25} {etat}")
    if not args.dry_run:
        print("\n--- Jeu de données de fine-tuning ---")
        dataset.stats(dataset.construire())


if __name__ == "__main__":
    main()
