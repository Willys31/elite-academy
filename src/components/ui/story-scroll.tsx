"use client";

/**
 * Récit au défilement : des panneaux plein écran qui se posent les uns sur
 * les autres. Chaque panneau entre incliné de 30° depuis son coin bas gauche
 * et se redresse ; le précédent reste épinglé dessous.
 *
 * Repris du composant « Story scroll » de 21st.dev
 * (https://21st.dev/@boudjadjasamira/components/story-scroll), adapté :
 *  - un <div> à la place de <main> : la page a déjà son <main> ;
 *  - l'animation ne tourne que si `media` est vrai (grand écran par défaut)
 *    et jamais quand le système demande de réduire les animations ; sinon
 *    les panneaux se suivent simplement.
 */

import React, { useRef } from "react";
import { gsap } from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { useGSAP } from "@gsap/react";

gsap.registerPlugin(ScrollTrigger, useGSAP);

function cx(...parts: Array<string | undefined | false | null>): string {
  return parts.filter(Boolean).join(" ");
}

export interface FlowSectionProps {
  className?: string;
  /** Classes du contenu (marges intérieures, disposition). */
  innerClassName?: string;
  style?: React.CSSProperties;
  children: React.ReactNode;
  "aria-label"?: string;
}

export const FlowSection: React.FC<FlowSectionProps> = ({
  className,
  innerClassName,
  style = {},
  children,
  "aria-label": ariaLabel,
}) => (
  <section
    data-flow-section
    aria-label={ariaLabel}
    className={cx("relative min-h-svh w-full overflow-hidden", className)}
  >
    <div
      data-flow-inner
      className={cx(
        "flow-art-container relative flex min-h-svh w-full flex-col will-change-transform",
        innerClassName ??
          "justify-between gap-6 px-[4vw] pt-[clamp(2rem,8vw,4vw)] pb-[4vw]",
      )}
      style={{ transformOrigin: "bottom left", ...style }}
    >
      {children}
    </div>
  </section>
);

export interface FlowArtProps {
  children: React.ReactNode;
  className?: string;
  "aria-label"?: string;
  /** Requête média sous laquelle l'animation tourne. */
  media?: string;
}

const FlowArt: React.FC<FlowArtProps> = ({
  children,
  className,
  "aria-label": ariaLabel = "Récit",
  media = "(min-width: 1024px)",
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const nombre = React.Children.count(children);

  useGSAP(
    () => {
      const mm = gsap.matchMedia();
      mm.add(`${media} and (prefers-reduced-motion: no-preference)`, () => {
        const racine = containerRef.current;
        if (!racine) return;
        const sections = Array.from(
          racine.querySelectorAll<HTMLElement>("[data-flow-section]"),
        );

        sections.forEach((section, i) => {
          gsap.set(section, { zIndex: i + 1 });
          const inner = section.querySelector<HTMLElement>(
            ".flow-art-container",
          );
          if (!inner) return;

          if (i > 0) {
            gsap.fromTo(
              inner,
              { rotation: 30, transformOrigin: "bottom left" },
              {
                rotation: 0,
                ease: "none",
                scrollTrigger: {
                  trigger: section,
                  start: "top bottom",
                  end: "top 25%",
                  scrub: true,
                },
              },
            );
          }

          if (i < sections.length - 1) {
            ScrollTrigger.create({
              trigger: section,
              start: "bottom bottom",
              end: "bottom top",
              pin: true,
              pinSpacing: false,
            });
          }
        });

        ScrollTrigger.refresh();
      });
      return () => mm.revert();
    },
    { scope: containerRef, dependencies: [nombre, media] },
  );

  return (
    <div
      ref={containerRef}
      role="group"
      aria-label={ariaLabel}
      className={cx("w-full overflow-x-clip", className)}
    >
      {children}
    </div>
  );
};

export default FlowArt;
