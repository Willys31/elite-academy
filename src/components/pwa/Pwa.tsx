"use client";

/**
 * Application installable (PWA), côté navigateur.
 *
 * - `EnregistrementPwa` (dans le layout racine) enregistre le service
 *   worker et garde l'invitation d'installation du navigateur, qui n'est
 *   émise qu'une fois, au chargement : un bouton monté plus tard doit
 *   pouvoir la retrouver.
 * - `BoutonInstaller` propose l'installation là où elle est possible :
 *     · Chrome, Edge, Android : la fenêtre d'installation du navigateur ;
 *     · iPhone et iPad (Safari n'a pas de fenêtre) : les deux gestes à faire ;
 *     · ailleurs, ou si l'application est déjà ouverte en mode installé : rien.
 */

import { useEffect, useId, useState, useSyncExternalStore } from "react";
import { Icone } from "@/components/icons";

type InvitationInstallation = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};

/* ---- petite mémoire partagée de l'invitation ---- */
let invitation: InvitationInstallation | null = null;
const abonnes = new Set<() => void>();
const prevenir = () => abonnes.forEach((f) => f());
function sAbonner(f: () => void) {
  abonnes.add(f);
  return () => abonnes.delete(f);
}

export function EnregistrementPwa() {
  useEffect(() => {
    const surInvitation = (e: Event) => {
      // On garde l'invitation pour notre bouton, au lieu du bandeau du navigateur.
      e.preventDefault();
      invitation = e as InvitationInstallation;
      prevenir();
    };
    const surInstallee = () => {
      invitation = null;
      prevenir();
    };
    window.addEventListener("beforeinstallprompt", surInvitation);
    window.addEventListener("appinstalled", surInstallee);

    // En développement, un service worker garderait d'anciens fichiers et
    // fausserait le rechargement à chaud : on ne l'enregistre qu'en production.
    if ("serviceWorker" in navigator) {
      if (process.env.NODE_ENV === "production") {
        navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" }).catch(() => {
          /* sans service worker, le site fonctionne normalement */
        });
      } else {
        navigator.serviceWorker.getRegistrations().then((rs) => rs.forEach((r) => r.unregister()));
      }
    }
    return () => {
      window.removeEventListener("beforeinstallprompt", surInvitation);
      window.removeEventListener("appinstalled", surInstallee);
    };
  }, []);
  return null;
}

type Mode = "invitation" | "ios" | null;

function useModeInstallation(): Mode {
  const aInvitation = useSyncExternalStore(
    sAbonner,
    () => invitation !== null,
    () => false,
  );
  const [ios, setIos] = useState(false);
  const [installee, setInstallee] = useState(false);
  useEffect(() => {
    const nav = navigator as Navigator & { standalone?: boolean };
    const autonome = window.matchMedia("(display-mode: standalone)").matches || nav.standalone === true;
    setInstallee(autonome);
    // iPadOS se présente comme un Mac : on le reconnaît à l'écran tactile.
    const appareilIos =
      /iPhone|iPad|iPod/.test(nav.userAgent) || (nav.platform === "MacIntel" && nav.maxTouchPoints > 1);
    setIos(appareilIos && !autonome);
  }, []);
  if (installee) return null;
  if (aInvitation) return "invitation";
  if (ios) return "ios";
  return null;
}

export function BoutonInstaller({ className = "" }: { className?: string }) {
  const mode = useModeInstallation();
  const [aide, setAide] = useState(false);
  const idAide = useId();

  if (!mode) return null;

  const installer = async () => {
    if (mode === "ios") {
      setAide((a) => !a);
      return;
    }
    const inv = invitation;
    if (!inv) return;
    await inv.prompt();
    await inv.userChoice.catch(() => null);
    // Une invitation ne sert qu'une fois.
    invitation = null;
    prevenir();
  };

  return (
    <div className={className}>
      <button
        type="button"
        onClick={installer}
        aria-expanded={mode === "ios" ? aide : undefined}
        aria-controls={mode === "ios" ? idAide : undefined}
        className="flex min-h-11 w-full items-center gap-3 rounded-xl border border-sand-200 bg-white px-3 text-left text-sm font-medium text-ink-900 transition-colors duration-150 hover:bg-sand-100"
      >
        <span aria-hidden className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-brand-50 text-gold-600">
          <Icone nom="telecharger" className="size-4" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block">Installer l&apos;application</span>
          <span className="block text-xs font-normal text-slate-500">
            {mode === "ios" ? "Sur votre écran d'accueil" : "Ouverture en un geste, plein écran"}
          </span>
        </span>
      </button>
      {mode === "ios" && aide ? (
        <ol
          id={idAide}
          className="mt-2 space-y-2 rounded-xl border border-sand-200 bg-white p-3 text-[13px] leading-snug text-ink-900"
        >
          <li className="flex gap-2.5">
            <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-ink-900 text-[11px] font-semibold text-white">
              1
            </span>
            <span>
              Touchez <strong className="font-semibold">Partager</strong>
              <PictoPartager /> dans la barre de Safari.
            </span>
          </li>
          <li className="flex gap-2.5">
            <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-ink-900 text-[11px] font-semibold text-white">
              2
            </span>
            <span>
              Choisissez <strong className="font-semibold">Sur l&apos;écran d&apos;accueil</strong>, puis{" "}
              <strong className="font-semibold">Ajouter</strong>.
            </span>
          </li>
        </ol>
      ) : null}
    </div>
  );
}

/* Le pictogramme « Partager » d'iOS, pour qu'on le reconnaisse. */
function PictoPartager() {
  return (
    <svg
      aria-hidden
      viewBox="0 0 24 24"
      width="15"
      height="15"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="mx-1 inline-block -translate-y-0.5 text-[#0a84ff]"
    >
      <path d="M12 3v12M8 7l4-4 4 4" />
      <path d="M6 11H5a1 1 0 0 0-1 1v8a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-8a1 1 0 0 0-1-1h-1" />
    </svg>
  );
}
