/**
 * Écran d'attente de l'espace connecté.
 *
 * Affiché dès le clic, pendant que le serveur prépare la page : le cadre
 * (menu, barre du bas) reste en place et seule la zone de contenu montre
 * cette silhouette. Sans lui, un clic semblait ne rien faire tant que la
 * page entière n'était pas prête. Next.js précharge aussi ce squelette
 * avec les liens visibles : il apparaît instantanément.
 */
export default function Chargement() {
  return (
    <div role="status" aria-live="polite" className="animate-pulse motion-reduce:animate-none">
      <span className="sr-only">Chargement de la page…</span>

      {/* Retour, surtitre, titre, phrase de cadrage */}
      <div aria-hidden>
        <div className="size-11 rounded-full bg-sand-200" />
        <div className="mt-6 h-3 w-28 rounded bg-brand-100" />
        <div className="mt-3 h-9 w-2/3 max-w-sm rounded-lg bg-sand-200" />
        <div className="mt-4 h-4 w-full max-w-xl rounded bg-sand-100" />
        <div className="mt-2 h-4 w-4/5 max-w-lg rounded bg-sand-100" />
      </div>

      {/* Tuiles de chiffres */}
      <div aria-hidden className="mt-8 grid grid-cols-2 gap-4 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="h-24 rounded-xl border border-sand-200 bg-white p-4">
            <div className="h-3 w-16 rounded bg-sand-200" />
            <div className="mt-3 h-6 w-10 rounded bg-sand-200" />
          </div>
        ))}
      </div>

      {/* Panneaux */}
      <div aria-hidden className="mt-6 grid gap-4 lg:grid-cols-2">
        {[0, 1].map((i) => (
          <div key={i} className="rounded-xl border border-sand-200 bg-white p-5">
            <div className="h-5 w-40 rounded bg-sand-200" />
            <div className="mt-4 h-3 w-full rounded bg-sand-100" />
            <div className="mt-2 h-3 w-5/6 rounded bg-sand-100" />
            <div className="mt-2 h-3 w-2/3 rounded bg-sand-100" />
          </div>
        ))}
      </div>
    </div>
  );
}
