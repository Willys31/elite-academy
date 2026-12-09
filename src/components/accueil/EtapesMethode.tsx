/**
 * « La compétence, en quatre étapes » racontée en quatre panneaux plein
 * écran qui se posent les uns sur les autres au défilement (grand écran).
 * Couleurs de la charte, une par étape : perle, orange, noir chaud, blanc.
 *
 * Tout ce qui est cité existe dans l'application : assistant de création,
 * import d'un document, QCM, exercices et cas pratiques, corrections des
 * formateurs, sessions en salle, tuteur, révision, certificat à QR code.
 */

import type { CSSProperties, ReactNode } from "react";
import FlowArt, { FlowSection } from "@/components/ui/story-scroll";

type Etape = {
  cle: string;
  verbe: string;
  titre: ReactNode;
  texte: string;
  points: Array<[string, string]>;
  fond: string;
  encre: string;
  accent: string;
  filet: string;
  photo?: { src: string; alt: string; position?: string };
};

const ETAPES: Etape[] = [
  {
    cle: "besoin",
    verbe: "Exprimer",
    titre: (
      <>
        Exprimez
        <br />
        un <em>besoin</em>
      </>
    ),
    texte:
      "En une phrase, ce que vos équipes doivent savoir faire. La plateforme part de là.",
    points: [
      [
        "Une phrase suffit",
        "L'assistant propose un parcours complet à partir de votre demande.",
      ],
      [
        "Ou un document",
        "Un support existant devient cours, QCM et exercices.",
      ],
      [
        "Métier et transversal",
        "Gestes du métier comme savoir-être : tout se mesure.",
      ],
    ],
    fond: "var(--perle)",
    encre: "var(--encre)",
    accent: "var(--orange)",
    filet: "rgb(17 17 17 / 0.14)",
  },
  {
    cle: "parcours",
    verbe: "Valider",
    titre: (
      <>
        Validez
        <br />
        le <em>parcours</em>
      </>
    ),
    texte:
      "Modules, leçons et quiz se composent ; vos experts relisent et ajustent avant d'ouvrir.",
    points: [
      [
        "Des activités variées",
        "QCM, exercices d'application et cas pratiques.",
      ],
      [
        "Vos experts gardent la main",
        "Chaque contenu se relit et se modifie avant publication.",
      ],
      [
        "Une compétence par activité",
        "Chaque exercice dit précisément ce qu'il mesure.",
      ],
    ],
    fond: "var(--orange)",
    encre: "#ffffff",
    accent: "var(--noir)",
    filet: "rgb(255 255 255 / 0.3)",
  },
  {
    cle: "formez",
    verbe: "Former",
    titre: (
      <>
        <em>Formez</em>,
        <br />
        partout
      </>
    ),
    texte:
      "En ligne, en salle, ou les deux. Le tuteur accompagne chacun, à toute heure.",
    points: [
      ["En salle", "Le formateur anime, les apprenants répondent en direct."],
      ["En ligne", "Un tuteur répond aux questions, de jour comme de nuit."],
      [
        "Révision ciblée",
        "Chacun retravaille d'abord ce qu'il maîtrise le moins.",
      ],
    ],
    fond: "var(--noir)",
    encre: "#ffffff",
    accent: "var(--orange)",
    filet: "rgb(255 255 255 / 0.16)",
    photo: {
      src: "/landing/photos/animer-1400.webp",
      alt: "Des apprenants attentifs pendant une session de formation en salle.",
      position: "50% 40%",
    },
  },
  {
    cle: "certifiez",
    verbe: "Certifier",
    titre: (
      <>
        <em>Certifiez</em>
        <br />
        les acquis
      </>
    ),
    texte:
      "Les compétences acquises sont prouvées, certificat à l'appui, niveau par niveau.",
    points: [
      ["Quatre niveaux", "De Fondamentaux à Elite, compétence par compétence."],
      [
        "Un code, un QR code",
        "Chaque certificat porte sa preuve d'authenticité.",
      ],
      [
        "Vérifiable par tous",
        "Un employeur le contrôle en ligne, sans créer de compte.",
      ],
    ],
    fond: "#ffffff",
    encre: "var(--encre)",
    accent: "var(--orange)",
    filet: "rgb(17 17 17 / 0.12)",
    photo: {
      src: "/landing/photos/certifier-1400.webp",
      alt: "Une diplômée souriante montre son diplôme.",
      position: "55% 35%",
    },
  },
];

export function EtapesMethode() {
  return (
    <FlowArt aria-label="Les quatre étapes">
      {ETAPES.map((e, i) => (
        <FlowSection
          key={e.cle}
          aria-label={`Étape ${i + 1} : ${e.verbe}`}
          style={{ backgroundColor: e.fond, color: e.encre }}
          innerClassName="justify-between gap-8 px-[5vw] pt-28 pb-[4vw]"
        >
          {/* Haut : numéro d'étape et compteur */}
          <div className="flex items-baseline justify-between text-[12px] font-medium tracking-[0.28em] uppercase">
            <span>
              <span style={{ color: e.accent }}>0{i + 1}</span>
              <span className="mx-3 opacity-40">—</span>
              {e.verbe}
            </span>
            <span className="opacity-50">0{i + 1} / 04</span>
          </div>

          {/* Centre : le titre en très grand, et la photo à droite s'il y en a une */}
          <div
            className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-[4vw] border-t pt-[2.5vw]"
            style={{ borderColor: e.filet }}
          >
            <h3
              className="font-display text-[clamp(4.5rem,9.5vw,11rem)] leading-[0.86] font-light tracking-[-0.02em] [&_em]:text-(--accent) [&_em]:italic"
              style={{ "--accent": e.accent } as CSSProperties}
            >
              {e.titre}
            </h3>
            {e.photo ? (
              <div className="relative aspect-4/5 w-[clamp(15rem,24vw,24rem)] overflow-hidden rounded-[1.5rem]">
                <img
                  src={e.photo.src}
                  alt={e.photo.alt}
                  loading="lazy"
                  decoding="async"
                  className="size-full object-cover"
                  style={{ objectPosition: e.photo.position }}
                />
              </div>
            ) : (
              <span
                aria-hidden
                className="font-display text-[clamp(10rem,22vw,22rem)] leading-[0.75] font-light lining-nums opacity-[0.12]"
              >
                0{i + 1}
              </span>
            )}
          </div>

          {/* Bas : la phrase de l'étape et trois points concrets */}
          <div
            className="grid grid-cols-[minmax(0,1.1fr)_minmax(0,2fr)] gap-[4vw] border-t pt-[2vw]"
            style={{ borderColor: e.filet }}
          >
            <p className="max-w-[28ch] font-display text-[clamp(1.375rem,2vw,2rem)] leading-snug font-light">
              {e.texte}
            </p>
            <ul className="grid grid-cols-3 gap-[2.5vw]">
              {e.points.map(([t, d]) => (
                <li key={t}>
                  <p
                    className="text-[13px] font-semibold tracking-[0.14em] uppercase"
                    style={{ color: e.accent }}
                  >
                    {t}
                  </p>
                  <p className="mt-2 text-[15px] leading-relaxed opacity-75">
                    {d}
                  </p>
                </li>
              ))}
            </ul>
          </div>
        </FlowSection>
      ))}
    </FlowArt>
  );
}
