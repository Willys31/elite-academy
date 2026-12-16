"use client";

import { useActionState, useCallback, useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import {
  dateRelative,
  libelleType,
  tronquer,
  type NotificationResume,
} from "@/lib/notifications/notifications";
import { marquerLue, toutMarquerLu } from "@/app/(app)/notifications/actions";
import type { ActionState } from "@/app/(app)/catalogue/actions";
import { Icone } from "@/components/icons";

/**
 * Cloche de notifications du cadre applicatif.
 *
 * Les données arrivent du serveur (`(app)/layout.tsx`), donc filtrées
 * par RLS. Le composant s'abonne au temps réel sur ses propres lignes et
 * redemande le cadre au serveur à chaque insertion : la pastille se met
 * à jour sans rechargement, sans jamais lire la base depuis le
 * navigateur (même mécanisme que `SessionRealtimeRefresh`).
 *
 * Le panneau reprend les règles du tiroir de navigation : fermeture à
 * la touche Échap, au clic extérieur et au changement de page.
 */
/**
 * Un seul canal temps réel par utilisateur, quel que soit le nombre de
 * cloches montées (barre latérale et en-tête mobile).
 *
 * Tenue en charge : une notification arrivée n'entraîne plus le rendu
 * complet de la page côté serveur (une dizaine de requêtes) : la ligne
 * reçue est ajoutée directement dans la cloche. Seule une reconnexion
 * réseau redemande la page, pour rattraper ce qui a pu être manqué.
 * Renvoie la fonction de désabonnement.
 */
type Abonne = { surNouvelle: (n: NotificationResume) => void; rafraichir: () => void };
const abonnes = new Set<Abonne>();
let canalPartage: { fermer: () => void; userId: string } | null = null;

function ecouterNotifications(userId: string, abonne: Abonne): () => void {
  abonnes.add(abonne);
  if (!canalPartage || canalPartage.userId !== userId) {
    canalPartage?.fermer();
    const supabase = createClient();
    const surInsertion = (charge: { new: Record<string, unknown> }) => {
      const l = charge.new;
      const n: NotificationResume = {
        id: String(l.id),
        type: String(l.type ?? ""),
        title: String(l.title ?? ""),
        body: (l.body as string | null) ?? null,
        href: (l.href as string | null) ?? null,
        read_at: (l.read_at as string | null) ?? null,
        created_at: String(l.created_at ?? new Date().toISOString()),
      };
      for (const a of abonnes) a.surNouvelle(n);
    };
    const surReconnexion = () => abonnes.values().next().value?.rafraichir();
    const canal = supabase
      .channel(`notifications-${userId}`)
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "notifications", filter: `user_id=eq.${userId}` },
        surInsertion
      )
      .subscribe();
    window.addEventListener("online", surReconnexion);
    canalPartage = {
      userId,
      fermer: () => {
        window.removeEventListener("online", surReconnexion);
        supabase.removeChannel(canal);
      },
    };
  }
  return () => {
    abonnes.delete(abonne);
    if (abonnes.size === 0 && canalPartage) {
      canalPartage.fermer();
      canalPartage = null;
    }
  };
}

export function ClocheNotifications({
  userId,
  nonLues: nonLuesServeur,
  recentes: recentesServeur,
  clair = false,
  rond = false,
}: {
  userId: string;
  nonLues: number;
  recentes: NotificationResume[];
  /** Sur un fond orange (bandeau du téléphone) : icône blanche. */
  clair?: boolean;
  /** En-tête de l'ordinateur : bouton rond sur fond gris clair. */
  rond?: boolean;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const [ouvert, setOuvert] = useState(false);
  const racineRef = useRef<HTMLDivElement>(null);
  const fermer = useCallback(() => setOuvert(false), []);
  /* La cloche est montée deux fois (barre latérale et en-tête mobile,
     une seule visible à la fois) : chaque instance a son identifiant
     de panneau ; le canal temps réel, lui, est partagé (voir
     `ecouterNotifications`). */
  const idPanneau = useId();

  const [, actionToutLu, enCours] = useActionState<ActionState, FormData>(
    toutMarquerLu,
    {}
  );

  useEffect(() => {
    setOuvert(false);
  }, [pathname]);

  useEffect(() => {
    if (!ouvert) return;
    const surTouche = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOuvert(false);
    };
    const surClic = (e: MouseEvent) => {
      if (racineRef.current && !racineRef.current.contains(e.target as Node)) {
        setOuvert(false);
      }
    };
    document.addEventListener("keydown", surTouche);
    document.addEventListener("mousedown", surClic);
    return () => {
      document.removeEventListener("keydown", surTouche);
      document.removeEventListener("mousedown", surClic);
    };
  }, [ouvert]);

  /* Notifications reçues en direct depuis le dernier rendu serveur.
     Dès que le serveur renvoie des données fraîches (navigation,
     « tout marquer lu »), elles les remplacent. */
  const [recues, setRecues] = useState<NotificationResume[]>([]);
  useEffect(() => {
    setRecues([]);
  }, [nonLuesServeur, recentesServeur]);
  useEffect(
    () =>
      ecouterNotifications(userId, {
        surNouvelle: (n) => setRecues((avant) => (avant.some((x) => x.id === n.id) ? avant : [n, ...avant])),
        rafraichir: () => router.refresh(),
      }),
    [userId, router]
  );
  const nouvelles = recues.filter((n) => !recentesServeur.some((x) => x.id === n.id));
  const nonLues = nonLuesServeur + nouvelles.filter((n) => n.read_at === null).length;
  const recentes = [...nouvelles, ...recentesServeur].slice(0, Math.max(recentesServeur.length, 8));

  const libellePastille =
    nonLues === 0
      ? "Notifications"
      : `Notifications : ${nonLues} non lue${nonLues > 1 ? "s" : ""}`;

  return (
    <div ref={racineRef} className="relative">
      <button
        type="button"
        onClick={() => setOuvert((v) => !v)}
        aria-expanded={ouvert}
        aria-controls={idPanneau}
        aria-label={libellePastille}
        title={libellePastille}
        className={`relative inline-flex items-center justify-center transition-colors duration-150 ${
          rond
            ? "size-12 rounded-full bg-sand-100 text-ink-900 hover:bg-sand-200"
            : clair
              ? "size-11 rounded-lg text-white hover:bg-white/15"
              : "size-11 rounded-lg text-slate-500 hover:bg-sand-100 hover:text-ink-900 lg:size-10"
        }`}
      >
        <Icone nom="cloche" className="size-5" />
        {nonLues > 0 ? (
          <span
            aria-hidden
            className={`absolute right-1.5 top-1.5 flex min-w-[18px] items-center justify-center rounded-full px-1 text-[10px] font-semibold leading-[18px] ring-2 ${
              clair ? "bg-white text-brand-700 ring-brand-600" : "bg-brand-700 text-white ring-white"
            }`}
          >
            {nonLues > 99 ? "99+" : nonLues}
          </span>
        ) : null}
      </button>

      {ouvert ? (
        <div
          id={idPanneau}
          role="dialog"
          aria-label="Dernières notifications"
          className="absolute z-50 mt-2 w-[min(22rem,calc(100vw-2rem))] overflow-hidden rounded-xl border border-sand-200 bg-white shadow-[0_12px_40px_-12px_rgba(28,20,40,0.3)] right-0 top-full"
        >
          <div className="flex items-center justify-between gap-3 border-b border-sand-200 px-4 py-2.5">
            <p className="text-sm font-semibold text-ink-900">Notifications</p>
            {nonLues > 0 ? (
              <form action={actionToutLu}>
                <button
                  type="submit"
                  disabled={enCours}
                  className="rounded-md px-2 py-1 text-xs font-medium text-brand-700 transition-colors duration-150 hover:bg-brand-50 disabled:opacity-55"
                >
                  Tout marquer lu
                </button>
              </form>
            ) : null}
          </div>

          {recentes.length === 0 ? (
            <p className="px-4 py-8 text-center text-sm text-slate-500">
              Aucune notification pour le moment.
            </p>
          ) : (
            <ul className="max-h-[60vh] divide-y divide-sand-100 overflow-y-auto">
              {recentes.map((n) => (
                <li key={n.id}>
                  <LigneNotification notification={n} onNavigue={fermer} />
                </li>
              ))}
            </ul>
          )}

          <div className="border-t border-sand-200 px-4 py-2.5">
            <Link
              href="/notifications"
              onClick={fermer}
              className="text-sm font-medium text-brand-700 hover:text-brand-800"
            >
              Toutes les notifications
            </Link>
          </div>
        </div>
      ) : null}
    </div>
  );
}

/**
 * Une ligne : cliquer marque comme lue puis suit le lien. Le marquage
 * part en action serveur sans bloquer la navigation.
 */
function LigneNotification({
  notification,
  onNavigue,
}: {
  notification: NotificationResume;
  onNavigue: () => void;
}) {
  const [, action] = useActionState<ActionState, FormData>(marquerLue, {});
  const formulaireRef = useRef<HTMLFormElement>(null);
  const nonLue = notification.read_at === null;
  const contenu = (
    <>
      <span
        aria-hidden
        className={`mt-1.5 size-2 shrink-0 rounded-full ${nonLue ? "bg-brand-600" : "bg-transparent"}`}
      />
      <span className="min-w-0 flex-1">
        <span className="block text-[11px] font-medium text-slate-500">
          {libelleType(notification.type)} · {dateRelative(notification.created_at)}
        </span>
        <span
          className={`block text-sm leading-snug ${nonLue ? "font-medium text-ink-900" : "text-slate-700"}`}
        >
          {notification.title}
        </span>
        {notification.body ? (
          <span className="block text-xs leading-relaxed text-slate-500">
            {tronquer(notification.body, 110)}
          </span>
        ) : null}
      </span>
    </>
  );

  const classes =
    "flex w-full gap-3 px-4 py-3 text-left transition-colors duration-150 hover:bg-sand-50";

  if (notification.href) {
    return (
      <form ref={formulaireRef} action={action}>
        <input type="hidden" name="notification_id" value={notification.id} />
        <Link
          href={notification.href}
          onClick={() => {
            if (nonLue) formulaireRef.current?.requestSubmit();
            onNavigue();
          }}
          className={classes}
        >
          {contenu}
        </Link>
      </form>
    );
  }

  return (
    <form action={action}>
      <input type="hidden" name="notification_id" value={notification.id} />
      <button type="submit" disabled={!nonLue} className={classes}>
        {contenu}
      </button>
    </form>
  );
}
