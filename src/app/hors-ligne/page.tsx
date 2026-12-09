import type { Metadata } from "next";

/**
 * Page affichée par l'application installée quand une page ne peut pas
 * être chargée faute de réseau (voir public/sw.js).
 *
 * Elle est mise en cache à l'installation, seule et sans ses feuilles de
 * style : tout son style est donc écrit ici, en ligne, pour qu'elle reste
 * lisible même si rien d'autre n'est disponible hors ligne.
 */
export const metadata: Metadata = {
  title: "Hors ligne",
  robots: { index: false },
};

export const dynamic = "force-static";

const s = {
  page: {
    minHeight: "100dvh",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    padding: "max(1.5rem, env(safe-area-inset-top)) 1.5rem max(1.5rem, env(safe-area-inset-bottom))",
    background: "#faf9f7",
    color: "#111111",
    fontFamily: "ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif",
  },
  carte: {
    width: "100%",
    maxWidth: "26rem",
    textAlign: "center" as const,
  },
  icone: { width: 72, height: 72, borderRadius: 18, margin: "0 auto 1.75rem", display: "block" },
  titre: { margin: 0, fontSize: "1.625rem", fontWeight: 600, letterSpacing: "-0.01em", lineHeight: 1.25 },
  texte: { margin: "0.875rem 0 0", fontSize: "1rem", lineHeight: 1.6, color: "#66615c" },
  bouton: {
    marginTop: "2rem",
    minHeight: 48,
    padding: "0 1.5rem",
    border: 0,
    borderRadius: 12,
    background: "#c84a1c",
    color: "#fff",
    fontSize: "1rem",
    fontWeight: 600,
    fontFamily: "inherit",
    cursor: "pointer",
  },
};

export default function PageHorsLigne() {
  return (
    <main style={s.page}>
      <div style={s.carte}>
        {/* eslint-disable-next-line @next/next/no-img-element -- l'image vient du cache du service worker */}
        <img src="/pwa/icone-192.png" alt="" style={s.icone} />
        <h1 style={s.titre}>Vous êtes hors ligne</h1>
        <p style={s.texte}>
          Elite Academy a besoin d&apos;une connexion pour afficher vos formations.
          Vérifiez le Wi-Fi ou les données mobiles, puis réessayez.
        </p>
        <button type="button" id="reessayer" style={s.bouton}>
          Réessayer
        </button>
      </div>
      {/* Pas de JavaScript de l'application ici : il pourrait manquer hors ligne. */}
      <script
        dangerouslySetInnerHTML={{
          __html:
            "document.getElementById('reessayer').onclick=function(){location.reload()};window.addEventListener('online',function(){location.reload()});",
        }}
      />
    </main>
  );
}
