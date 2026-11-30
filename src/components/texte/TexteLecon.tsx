import { decouperEnBlocs, type Segment } from "@/lib/texte/mise-en-forme";

/**
 * Texte d'une leçon ou d'une consigne, mis en forme pour la lecture :
 * intertitres, paragraphes courts et aérés, listes, termes en gras.
 * Un texte sans balisage est aéré automatiquement (paragraphes de deux à
 * quatre phrases). Composant sans état, utilisable côté serveur comme
 * dans un composant client (sélection d'un passage, lot 28).
 *
 * Typographie : 17 px, interligne 1,8, colonne de lecture limitée — ce
 * qui fait qu'un texte « donne envie de lire » (demande du 30/11/2026).
 */
export function TexteLecon({ texte, compact = false }: { texte: string; compact?: boolean }) {
  const blocs = decouperEnBlocs(texte);
  const taille = compact ? "text-[15px] leading-[1.7]" : "text-[17px] leading-[1.8]";
  const espace = compact ? "space-y-3" : "space-y-5";
  return (
    <div className={`${espace} ${taille} text-ink-900`}>
      {blocs.map((b, i) => {
        if (b.type === "titre") {
          return b.niveau === 2 ? (
            <h2 key={i} className={`${i > 0 ? "pt-3" : ""} text-lg font-semibold tracking-tight text-ink-900`}>
              {b.texte}
            </h2>
          ) : (
            <h3 key={i} className="text-base font-semibold text-ink-900">
              {b.texte}
            </h3>
          );
        }
        if (b.type === "liste") {
          const Liste = b.ordonnee ? "ol" : "ul";
          return (
            <Liste
              key={i}
              className={`${b.ordonnee ? "list-decimal" : "list-disc"} space-y-2 pl-6 marker:text-brand-700`}
            >
              {b.items.map((item, j) => (
                <li key={j} className="pl-1">
                  <Segments segments={item} />
                </li>
              ))}
            </Liste>
          );
        }
        return (
          <p key={i}>
            <Segments segments={b.segments} />
          </p>
        );
      })}
    </div>
  );
}

function Segments({ segments }: { segments: Segment[] }) {
  return (
    <>
      {segments.map((s, k) =>
        s.type === "fort" ? (
          <strong key={k} className="font-semibold text-ink-900">
            {s.texte}
          </strong>
        ) : (
          <span key={k}>{s.texte}</span>
        )
      )}
    </>
  );
}
