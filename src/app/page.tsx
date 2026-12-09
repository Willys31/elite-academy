import type { Metadata, Viewport } from "next";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/profile";
import { PageAccueil } from "@/components/accueil/PageAccueil";

/**
 * Page d'accueil publique, dans la charte du groupe Elite Experience
 * (eliteexperience-group.com). Voir components/accueil/PageAccueil.tsx.
 */

export const metadata: Metadata = {
  title: "Elite Academy — La formation professionnelle qui se prouve",
  description:
    "Concevez, diffusez et certifiez des formations professionnelles dans tous les domaines : management, santé, banque, restauration… En ligne, en salle, ou les deux. Certificats vérifiables en ligne.",
};

export const viewport: Viewport = { themeColor: "#ffffff" };

export default async function PageAccueilPublique() {
  const user = await getCurrentUser();
  if (user) redirect("/accueil");
  return <PageAccueil />;
}
