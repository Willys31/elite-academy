import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Sécurité : ne jamais exposer de secrets ici.
  // Seules les variables préfixées NEXT_PUBLIC_ sont visibles côté navigateur.
  poweredByHeader: false,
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
