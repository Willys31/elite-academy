import type { MetadataRoute } from "next";

/**
 * Manifeste de l'application installable (PWA) : sur téléphone (Android,
 * iPhone via « Sur l'écran d'accueil ») comme sur ordinateur (Chrome, Edge).
 *
 * L'application s'ouvre sur /bienvenue : un écran d'ouverture (se
 * connecter, créer un compte) pour qui n'est pas connecté ; les autres
 * sont renvoyés tout de suite sur leur tableau de bord.
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "Elite Academy",
    short_name: "Elite Academy",
    description:
      "Formations professionnelles, tuteur, révisions et certificats vérifiables, d'Elite Experience.",
    lang: "fr",
    dir: "ltr",
    start_url: "/bienvenue",
    scope: "/",
    display: "standalone",
    orientation: "any",
    background_color: "#faf9f7",
    theme_color: "#faf9f7",
    categories: ["education", "productivity"],
    icons: [
      { src: "/pwa/icone-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/pwa/icone-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/pwa/icone-masquable-192.png", sizes: "192x192", type: "image/png", purpose: "maskable" },
      { src: "/pwa/icone-masquable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
    shortcuts: [
      { name: "Mes formations", url: "/formations", icons: [{ src: "/pwa/icone-192.png", sizes: "192x192" }] },
      { name: "Révision", url: "/revision", icons: [{ src: "/pwa/icone-192.png", sizes: "192x192" }] },
      { name: "Notifications", url: "/notifications", icons: [{ src: "/pwa/icone-192.png", sizes: "192x192" }] },
    ],
  };
}
