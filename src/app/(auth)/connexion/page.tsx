import type { Metadata } from "next";
import { seConnecter } from "@/app/(auth)/actions";
import { AuthForm } from "@/components/ui/AuthForm";
import { Alert } from "@/components/ui";
import {
  PaperCard,
  PublicHeading,
  ChampFlottant,
  QuietLink,
} from "@/components/public";

export const metadata: Metadata = { title: "Connexion" };

export default async function ConnexionPage({
  searchParams,
}: {
  searchParams: Promise<{ suivant?: string; erreur?: string; inscription?: string; compte?: string }>;
}) {
  const params = await searchParams;

  return (
    <PaperCard crowned>
      <PublicHeading>Se connecter</PublicHeading>

      {params.inscription === "ok" ? (
        <div className="mb-4">
          <Alert kind="success">
            Votre compte est créé. Validez votre adresse avec le lien reçu par
            e-mail, puis connectez-vous ici.
          </Alert>
        </div>
      ) : null}

      {params.compte === "existe" ? (
        <div className="mb-4">
          <Alert kind="info">Ce compte existe déjà. Connectez-vous.</Alert>
        </div>
      ) : null}

      {params.erreur === "lien-invalide" ? (
        <div className="mb-4">
          <Alert kind="error">
            Le lien utilisé est invalide ou a expiré. Demandez un nouveau lien
            depuis « Mot de passe oublié ».
          </Alert>
        </div>
      ) : null}

      <AuthForm
        action={seConnecter}
        submitLabel="Se connecter"
        pendingLabel="Connexion en cours…"
      >
        <input type="hidden" name="suivant" value={params.suivant ?? ""} />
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
          {/* Le lien d'oubli vit juste sous le champ : c'est là que
              l'utilisateur bloqué le cherche, pas en bas de la carte. */}
          <ChampFlottant
            id="password"
            name="password"
            type="password"
            autoComplete="current-password"
            required
            label="Mot de passe"
          />
          <p className="mt-1.5 text-right">
            <QuietLink href="/mot-de-passe-oublie" className="text-xs">
              Mot de passe oublié ?
            </QuietLink>
          </p>
        </div>
      </AuthForm>

      <p className="mt-6 border-t border-sand-200 pt-5 text-sm text-slate-600 lg:mt-4 lg:pt-3 lg:text-center ecran-bas:mt-4 ecran-bas:pt-3">
        Pas encore de compte ? <QuietLink href="/inscription">En créer un</QuietLink>
      </p>
    </PaperCard>
  );
}
