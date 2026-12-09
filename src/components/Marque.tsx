import Image from "next/image";

/**
 * Marque Elite Academy : un monogramme et le nom.
 *
 * Le monogramme est un « E » tracé d'un seul fil de soie torsadé, rendu dans
 * Blender (3d/fil-des-competences.blend, scène « Logo » ; rendu source dans
 * 3d/logo/). C'est le fil des compétences de la page d'accueil : la barre du
 * milieu est une boucle, comme un nœud. Le favicon (src/app/icon.png) en est
 * tiré. Aucun lien ici ; l'appelant l'enveloppe s'il doit être cliquable.
 */
export function Marque({
  className = "",
  texte = true,
  clair = false,
}: {
  className?: string;
  /** `false` n'affiche que le monogramme. */
  texte?: boolean;
  /** Version pour fond sombre. */
  clair?: boolean;
}) {
  return (
    <span className={`inline-flex items-center gap-2 ${className}`}>
      <Image
        src="/marque/e-fil.png"
        alt=""
        aria-hidden
        width={28}
        height={28}
        className="size-7 shrink-0 object-contain"
      />
      {texte ? (
        <span
          className={`whitespace-nowrap font-display text-[15px] font-medium uppercase tracking-[0.16em] ${
            clair ? "text-white" : "text-ink-950"
          }`}
        >
          Elite Academy
        </span>
      ) : null}
    </span>
  );
}
