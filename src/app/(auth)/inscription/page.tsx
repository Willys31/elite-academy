import type { Metadata } from "next";
import { sInscrire } from "@/app/(auth)/actions";
import { AuthForm } from "@/components/ui/AuthForm";
import {
  PaperCard,
  PublicHeading,
  ChampFlottant,
  QuietLink,
} from "@/components/public";

export const metadata: Metadata = { title: "Créer un compte" };

export default function InscriptionPage() {
  return (
    <PaperCard crowned>
      <PublicHeading>Créer un compte</PublicHeading>

      <AuthForm
        action={sInscrire}
        submitLabel="Créer mon compte"
        pendingLabel="Création en cours…"
      >
        <div>
          <ChampFlottant
            id="full_name"
            icone="profil"
            name="full_name"
            type="text"
            autoComplete="name"
            required
            label="Nom complet"
          />
        </div>
        <div>
          <ChampFlottant
            id="email"
            name="email"
            type="email"
            autoComplete="email"
            required
            label="Adresse e-mail"
          />
        </div>
        <div>
          {/* La contrainte passe en indication sous le champ, reliée par
              aria-describedby : lue par les lecteurs d'écran sans
              allonger le libellé flottant. */}
          <ChampFlottant
            id="password"
            name="password"
            type="password"
            autoComplete="new-password"
            minLength={8}
            required
            label="Mot de passe"
            aide="8 caractères minimum"
          />
        </div>
        <div>
          <ChampFlottant
            id="confirm"
            name="confirm"
            type="password"
            autoComplete="new-password"
            minLength={8}
            required
            label="Confirmer le mot de passe"
          />
        </div>
      </AuthForm>

      <p className="mt-6 border-t border-sand-200 pt-5 text-sm text-slate-600 lg:mt-4 lg:pt-3 lg:text-center ecran-bas:mt-4 ecran-bas:pt-3">
        Déjà un compte ? <QuietLink href="/connexion">Se connecter</QuietLink>
      </p>
    </PaperCard>
  );
}
