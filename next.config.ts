import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Dossier de sortie : `.next` par défaut. NEXT_DIST_DIR permet de bâtir
  // une version de production à côté du serveur de développement, sans
  // qu'ils s'écrasent l'un l'autre (mesures de vitesse en local).
  distDir: process.env.NEXT_DIST_DIR || ".next",
  // Sécurité : ne jamais exposer de secrets ici.
  // Seules les variables préfixées NEXT_PUBLIC_ sont visibles côté navigateur.
  poweredByHeader: false,
  // En développement, un téléphone du même Wi-Fi ouvre le site par l'adresse
  // locale du PC : on l'autorise à charger les fichiers du serveur de dev.
  allowedDevOrigins: ["192.168.1.*"],
  // Application installable : le service worker doit toujours être relu
  // (sinon une nouvelle version tarde à arriver chez les utilisateurs) et
  // ne charger que des scripts du site.
  async headers() {
    return [
      {
        source: "/sw.js",
        headers: [
          { key: "Content-Type", value: "application/javascript; charset=utf-8" },
          { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
          { key: "Content-Security-Policy", value: "default-src 'self'; script-src 'self'" },
        ],
      },
    ];
  },
  // Analyseurs de documents chargés par Node au runtime, jamais bundlés :
  // pdf-parse embarque un worker pdfjs minifié que webpack casse
  // (« Object.defineProperty called on non-object »). Depuis sa version 2,
  // pdf-parse ne contient plus pdfjs : il dépend de `pdfjs-dist` et du
  // binaire natif `@napi-rs/canvas`, qui doivent rester externes eux aussi.
  serverExternalPackages: ["pdf-parse", "pdfjs-dist", "@napi-rs/canvas", "mammoth"],
  // Corollaire de la ligne précédente : « non bundlé » signifie « chargé
  // depuis node_modules à l'exécution ». L'analyse automatique des
  // fichiers tracés ne suit pas jusqu'au bout ces paquets (pdf-parse
  // charge son worker pdfjs par un chemin calculé, le binaire canvas est
  // choisi selon la plateforme), et ils manquaient à l'exécution en
  // production : « L'analyseur de documents n'a pas pu être chargé »
  // (constaté le 29/11/2026 sur un PDF). On force donc leur inclusion
  // dans les fonctions des deux routes qui les utilisent.
  outputFileTracingIncludes: {
    "/catalogue/importer": [
      "./node_modules/pdf-parse/**/*",
      "./node_modules/pdfjs-dist/**/*",
      "./node_modules/@napi-rs/**/*",
      "./node_modules/mammoth/**/*",
    ],
    "/catalogue/[id]/modifier": [
      "./node_modules/pdf-parse/**/*",
      "./node_modules/pdfjs-dist/**/*",
      "./node_modules/@napi-rs/**/*",
      "./node_modules/mammoth/**/*",
    ],
  },
  // En développement, Tailwind 4 fait surveiller tout le dossier du projet,
  // sans tenir compte du .gitignore. Les journaux écrits en continu par les
  // outils locaux (captures Playwright) relançaient alors la compilation
  // en boucle : chaque reconstruction écrivait une ligne de journal, qui
  // déclenchait la reconstruction suivante.
  webpack: (config, { dev }) => {
    if (dev) {
      config.watchOptions = {
        ...config.watchOptions,
        ignored: [
          "**/node_modules/**",
          "**/.git/**",
          "**/.next/**",
          "**/.playwright-mcp/**",
          // Rendus Blender et séquence d'images de la page d'accueil : des
          // centaines de fichiers binaires, écrits en continu pendant un rendu.
          "**/3d/**",
          "**/public/landing/**",
        ],
      };
    }
    return config;
  },
  experimental: {
    serverActions: {
      // Depuis le lot 20, les supports de cours (jusqu'à 5 Go) vont
      // directement du navigateur vers Storage : aucune action serveur
      // ne reçoit plus de gros fichier. Seule l'importation d'une
      // transcription de réunion (.txt/.vtt/.srt, 5 Mo max côté
      // application) passe encore par un formulaire ; la limite est
      // posée juste sous le plafond de 4,5 Mo des fonctions Vercel.
      bodySizeLimit: "4mb",
    },
  },
};

export default nextConfig;
