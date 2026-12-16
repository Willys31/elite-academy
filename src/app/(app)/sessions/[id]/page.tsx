import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import QRCode from "qrcode";
import { createClient } from "@/lib/supabase/server";
import { getCurrentUser } from "@/lib/auth/profile";
import {
  agregerResultats,
  SESSION_STATUS_LABELS,
} from "@/lib/sessions/sessions";
import {
  cloturerSession,
  definirVisio,
  lancerActivite,
  supprimerSession,
  synchroniserPresenceVisio,
} from "@/app/(app)/sessions/actions";
import { meetConfigure } from "@/lib/sessions/meet";
import { MODE_DESCRIPTIONS, MODE_LABELS, MODES_SESSION, modeAvecVisio, type ModeSession } from "@/lib/sessions/visio";
import { SessionRealtimeRefresh } from "@/components/sessions/SessionRealtimeRefresh";
import { AuthForm } from "@/components/ui/AuthForm";
import { DangerForm } from "@/components/ui/DangerForm";
import { Onglets } from "@/components/mobile";
import { Alert, Badge, EmptyState, Panneau, PrimaryLink, Retour, SecondaryLink } from "@/components/ui";

export const metadata: Metadata = { title: "Session en direct" };

const heure = (iso: string) =>
  new Date(iso).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });

/**
 * Écran formateur de session en direct (UX/UI §4.4).
 *
 * On l'utilise debout devant la salle : ce qui se lit d'un coup d'œil
 * (code, présents, réponses) tient dans un seul bandeau en tête. Le reste
 * passe en onglets sur téléphone — Activités, Présents, Réglages — et en
 * deux colonnes sur grand écran. Une seule action est mise en avant à la
 * fois : la prochaine activité à lancer. Le rafraîchissement est
 * déclenché par Supabase Realtime (SessionRealtimeRefresh).
 */
export default async function SessionDirectePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const user = await getCurrentUser();
  if (!user) redirect("/connexion");

  const supabase = await createClient();
  const { data: session } = await supabase
    .from("live_sessions")
    .select(
      "id, title, session_code, status, current_activity_id, trainer_id, course_id, organization_id, starts_at, ends_at, location, recording_enabled, mode, meet_uri, meet_space_name, visio_synced_at, course:courses(title, current_version_id)"
    )
    .eq("id", id)
    .maybeSingle();
  if (!session) notFound();

  // L'écran d'animation est réservé à l'encadrement ; un participant
  // est redirigé vers son écran.
  const { data: encadrement } = await supabase.rpc("oversees_session", {
    sid: session.id,
  });
  if (!encadrement) redirect(`/sessions/${session.id}/participer`);

  const course = Array.isArray(session.course) ? session.course[0] : session.course;

  // QCM disponibles de la formation liée.
  let activites: Array<{ id: string; title: string; lecon: string }> = [];
  if (course?.current_version_id) {
    const { data: modules } = await supabase
      .from("modules")
      .select("id, lessons(id, title, activities(id, title, type))")
      .eq("course_version_id", course.current_version_id);
    activites = (modules ?? []).flatMap((m) =>
      (m.lessons ?? []).flatMap((l) =>
        (l.activities ?? [])
          .filter((a) => a.type === "quiz")
          .map((a) => ({ id: a.id, title: a.title, lecon: l.title }))
      )
    );
  }

  const [{ data: participants }, { data: tentatives }] = await Promise.all([
    supabase
      .from("session_participants")
      /* `profiles!session_participants_user_id_fkey` : depuis le lot 17,
         `validated_by` est une seconde clé vers `profiles` ; sans la
         nommer, PostgREST refuse l'embed (PGRST201) et la liste des
         présents restait vide. `channel` : canal du participant (lot 19). */
      .select("id, joined_at, left_at, recording_consent, channel, profile:profiles!session_participants_user_id_fkey(full_name, email)")
      .eq("session_id", session.id)
      .order("joined_at"),
    session.current_activity_id
      ? supabase
          .from("attempts")
          .select("user_id, score")
          .eq("activity_id", session.current_activity_id)
          .eq("session_id", session.id)
      : Promise.resolve({ data: [] }),
  ]);

  const stats = agregerResultats(
    (tentatives ?? []).map((t) => ({
      userId: t.user_id,
      score: t.score === null ? null : Number(t.score),
    }))
  );

  // Lien de participation encodé dans le QR code.
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  const proto = h.get("x-forwarded-proto") ?? "http";
  const urlRejoindre = `${proto}://${host}/rejoindre?code=${session.session_code}`;
  const qrDataUrl = await QRCode.toDataURL(urlRejoindre, { width: 240, margin: 1 });

  const presents = participants ?? [];
  const nbPresents = presents.length;
  const nbDansLaSalle = presents.filter((p) => !p.left_at).length;
  const indexEnCours = activites.findIndex((a) => a.id === session.current_activity_id);
  const activiteEnCours = indexEnCours >= 0 ? activites[indexEnCours] : undefined;
  // La suite logique du programme : l'activité après celle en cours, ou la
  // première. C'est le seul bouton plein de la liste.
  const indexSuivante = indexEnCours + 1 < activites.length ? indexEnCours + 1 : -1;
  const ouverte = session.status === "open";
  const mode = (session.mode as ModeSession) ?? "onsite";
  const avecVisio = modeAvecVisio(mode);
  const nbDistance = presents.filter((p) => p.channel === "remote").length;
  const meetAuto = meetConfigure();

  const meta = [
    course?.title ?? null,
    session.location,
    session.starts_at
      ? `${new Date(session.starts_at).toLocaleString("fr-FR", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" })}${
          session.ends_at ? ` → ${heure(session.ends_at)}` : ""
        }`
      : null,
  ].filter(Boolean);

  /* ---------------- Bandeau : ce qui se lit d'un coup d'œil ---------------- */
  const bandeau = (
    <Panneau ton="encre" className="mb-6">
      {ouverte ? (
        <div className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <p className="text-sm text-white/65">Code pour rejoindre</p>
            <p className="mt-1 font-mono text-[2.5rem] font-bold leading-none tracking-[0.18em] text-white sm:text-5xl">
              {session.session_code}
            </p>
            <p className="mt-2 hidden break-all text-xs text-white/50 sm:block">{urlRejoindre}</p>
            <details className="group mt-3 sm:hidden">
              <summary className="inline-flex min-h-10 cursor-pointer list-none items-center gap-2 rounded-lg bg-white/10 px-3.5 text-sm font-medium text-white [&::-webkit-details-marker]:hidden">
                <span className="group-open:hidden">Afficher le QR code</span>
                <span className="hidden group-open:inline">Masquer le QR code</span>
              </summary>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={qrDataUrl}
                alt={`QR code pour rejoindre la session ${session.session_code}`}
                className="mt-3 size-48 rounded-lg bg-white p-2"
              />
            </details>
          </div>

          <div className="flex items-center gap-5">
            <dl className="grid grid-cols-2 gap-x-6 gap-y-1 sm:grid-cols-1 sm:gap-y-4">
              <div>
                <dt className="text-sm text-white/65">Présents</dt>
                <dd className="text-2xl font-semibold tabular-nums text-white">
                  {nbDansLaSalle}
                  {nbPresents !== nbDansLaSalle ? (
                    <span className="ml-1 text-sm font-normal text-white/50">/ {nbPresents} venus</span>
                  ) : null}
                </dd>
              </div>
              <div>
                <dt className="text-sm text-white/65">Réponses</dt>
                <dd className="text-2xl font-semibold tabular-nums text-white">
                  {activiteEnCours ? (
                    <>
                      {stats.nbRepondants}
                      <span className="text-sm font-normal text-white/50"> / {nbPresents}</span>
                    </>
                  ) : (
                    <span className="text-base font-normal text-white/50">aucune activité</span>
                  )}
                </dd>
              </div>
            </dl>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={qrDataUrl}
              alt={`QR code pour rejoindre la session ${session.session_code}`}
              className="hidden size-36 shrink-0 rounded-lg bg-white p-2 sm:block lg:size-40"
            />
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-sm text-white/65">Session clôturée</p>
            <p className="mt-1 text-2xl font-semibold text-white">
              {nbPresents} présent{nbPresents > 1 ? "s" : ""}
            </p>
            <p className="mt-1 text-sm text-white/65">Présences, ponctualité et résultats sont conservés.</p>
          </div>
          <PrimaryLink href={`/sessions/${session.id}/bilan`}>Voir le bilan</PrimaryLink>
        </div>
      )}
    </Panneau>
  );

  /* ---------------- Onglet Activités ---------------- */
  const resultatsEnDirect = activiteEnCours ? (
    <Panneau className="mb-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm text-slate-500">En cours</p>
          <h2 className="mt-0.5 font-semibold text-ink-900">{activiteEnCours.title}</h2>
        </div>
        <Badge ton="or">En direct</Badge>
      </div>
      <p className="mt-3 text-sm text-slate-600">
        <span className="font-semibold tabular-nums text-ink-900">{stats.nbRepondants}</span> sur{" "}
        <span className="tabular-nums">{nbPresents}</span> ont répondu
        {stats.moyenne !== null ? (
          <>
            {" "}· moyenne <span className="font-semibold tabular-nums text-ink-900">{stats.moyenne} %</span>
          </>
        ) : null}
      </p>
      <ul className="mt-3 space-y-1.5" aria-label="Répartition des scores">
        {stats.repartition.map((r) => (
          <li key={r.tranche} className="flex items-center gap-3 text-xs text-slate-500">
            <span className="w-16 shrink-0 tabular-nums">{r.tranche}</span>
            <span className="h-2.5 flex-1 overflow-hidden rounded-full bg-sand-100">
              <span
                className="block h-full rounded-full bg-brand-500"
                style={{
                  width: `${stats.nbReponses === 0 || r.nombre === 0 ? 0 : Math.max(4, (r.nombre / stats.nbReponses) * 100)}%`,
                }}
              />
            </span>
            <span className="w-5 text-right tabular-nums">{r.nombre}</span>
          </li>
        ))}
      </ul>
    </Panneau>
  ) : null;

  const listeActivites = !session.course_id ? (
    <Alert kind="info">
      Cette session n&apos;est liée à aucune formation : liez une formation publiée à la création pour lancer
      ses QCM.
    </Alert>
  ) : activites.length === 0 ? (
    <EmptyState title="Aucun QCM disponible" hint="La formation liée ne contient pas encore de QCM." />
  ) : !ouverte ? (
    <p className="text-sm text-slate-500">Session clôturée : les activités ne peuvent plus être lancées.</p>
  ) : (
    <Panneau flush>
      <div className="flex items-baseline justify-between gap-3 px-5 pt-4 sm:px-6">
        <h2 className="font-semibold text-ink-900">Activités du programme</h2>
        <span className="text-xs tabular-nums text-slate-500">{activites.length} QCM</span>
      </div>
      <ol className="mt-2 divide-y divide-sand-100">
        {activites.map((a, i) => {
          const enCours = i === indexEnCours;
          const suivante = i === indexSuivante;
          return (
            <li
              key={a.id}
              className={`flex items-center gap-3 px-5 py-3 sm:px-6 ${enCours ? "bg-brand-50" : ""}`}
            >
              <span
                aria-hidden
                className={`flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold tabular-nums ${
                  enCours ? "bg-brand-600 text-white" : "bg-sand-100 text-slate-600"
                }`}
              >
                {i + 1}
              </span>
              <div className="min-w-0 flex-1">
                <p className="line-clamp-2 text-sm font-medium text-ink-900">{a.title}</p>
                <p className="truncate text-xs text-slate-500">
                  {enCours ? <span className="font-medium text-brand-700">En cours · </span> : null}
                  {a.lecon}
                </p>
              </div>
              <AuthForm
                action={lancerActivite}
                compact
                confort
                ton={suivante ? "or" : "sobre"}
                submitLabel={enCours ? "Relancer" : "Lancer"}
                pendingLabel="…"
                titre={`${enCours ? "Relancer" : "Lancer"} : ${a.title}`}
              >
                <input type="hidden" name="session_id" value={session.id} />
                <input type="hidden" name="activity_id" value={a.id} />
                <input type="hidden" name="activity_title" value={a.title} />
              </AuthForm>
            </li>
          );
        })}
      </ol>
    </Panneau>
  );

  const cloture = ouverte ? (
    <Panneau className="mt-4">
      <h2 className="font-semibold text-ink-900">Terminer la séance</h2>
      <p className="mt-1 mb-4 text-sm leading-relaxed text-slate-600">
        La clôture arrête les activités, calcule présences, ponctualité et points de chaque participant.
        Elle est définitive.
      </p>
      <AuthForm action={cloturerSession} ton="sobre" submitLabel="Clôturer la session" pendingLabel="Clôture…">
        <input type="hidden" name="session_id" value={session.id} />
      </AuthForm>
    </Panneau>
  ) : null;

  /* ---------------- Onglet Présents ---------------- */
  const listePresents = (
    <Panneau flush>
      <div className="flex items-baseline justify-between gap-3 px-5 pt-4 sm:px-6">
        <h2 className="font-semibold text-ink-900">Présents</h2>
        {avecVisio ? (
          <span className="text-xs text-slate-500">
            {nbDistance} à distance · {nbPresents - nbDistance} sur place
          </span>
        ) : null}
      </div>
      {nbPresents === 0 ? (
        <p className="px-5 pt-2 pb-5 text-sm text-slate-500 sm:px-6">
          Personne pour le moment : la liste se met à jour dès qu&apos;un participant saisit le code.
        </p>
      ) : (
        <ul className="mt-2 max-h-[28rem] divide-y divide-sand-100 overflow-y-auto overscroll-contain">
          {presents.map((p) => {
            const profil = Array.isArray(p.profile) ? p.profile[0] : p.profile;
            const details = [
              p.left_at ? `parti à ${heure(p.left_at as string)}` : ouverte ? "dans la salle" : null,
              avecVisio ? (p.channel === "remote" ? "en visio" : "sur place") : null,
              session.recording_enabled && !p.recording_consent ? "sans enregistrement" : null,
            ].filter(Boolean);
            return (
              <li key={p.id} className="flex items-center justify-between gap-3 px-5 py-2.5 text-sm sm:px-6">
                <span className="min-w-0">
                  <span className="block truncate font-medium text-ink-900">{profil?.full_name || profil?.email}</span>
                  <span className="block text-xs text-slate-500">{details.join(" · ")}</span>
                </span>
                <span className="shrink-0 text-xs tabular-nums text-slate-500">{heure(p.joined_at)}</span>
              </li>
            );
          })}
        </ul>
      )}
    </Panneau>
  );

  /* ---------------- Onglet Réglages ---------------- */
  const reglages = (
    <div className="space-y-4">
      <Panneau>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="font-semibold text-ink-900">Visio Google Meet</h2>
            <p className="mt-1 text-sm text-slate-600">
              {avecVisio
                ? session.meet_uri
                  ? `${MODE_DESCRIPTIONS[mode]} ${nbDistance} participant${nbDistance > 1 ? "s" : ""} à distance.`
                  : "Aucune salle Meet pour l'instant : créez-la ou collez un lien ci-dessous."
                : "Session en présentiel. Passez-la en visio ou en hybride si le cours se fait à distance."}
            </p>
          </div>
          {avecVisio && session.meet_uri ? (
            <a
              href={session.meet_uri as string}
              target="_blank"
              rel="noopener"
              className="inline-flex min-h-11 items-center rounded-lg bg-brand-700 px-5 py-2 text-sm font-semibold text-white hover:bg-brand-800"
            >
              Ouvrir la visio
            </a>
          ) : null}
        </div>
        {avecVisio && session.meet_uri ? (
          <p className="mt-2 break-all text-xs text-slate-500">
            {session.meet_uri as string} ·{" "}
            {session.meet_space_name
              ? "salle créée par la plateforme : présence reprise de Meet à la clôture"
              : "lien collé à la main : présence non reprise de Meet"}
          </p>
        ) : null}

        {ouverte ? (
          <div className="mt-4 border-t border-sand-100 pt-4">
            <AuthForm action={definirVisio} submitLabel="Enregistrer le mode" pendingLabel="Enregistrement…" ton="sobre">
              <input type="hidden" name="session_id" value={session.id} />
              <fieldset>
                <legend className="mb-1.5 text-sm font-medium text-ink-900">Mode de la session</legend>
                <div className="grid gap-2">
                  {MODES_SESSION.map((m) => (
                    <label key={m} className="flex cursor-pointer gap-3 rounded-lg border border-sand-200 px-3.5 py-2.5 text-sm has-checked:border-brand-600 has-checked:bg-brand-50">
                      <input type="radio" name="mode" value={m} defaultChecked={m === mode} className="mt-0.5 size-4 accent-brand-700" />
                      <span>
                        <span className="font-medium text-ink-900">{MODE_LABELS[m]}</span>
                        <span className="block text-xs leading-relaxed text-slate-500">{MODE_DESCRIPTIONS[m]}</span>
                      </span>
                    </label>
                  ))}
                </div>
              </fieldset>
              <div>
                <label htmlFor="meet_link" className="mb-1.5 block text-sm font-medium text-ink-900">
                  Lien Google Meet <span className="font-normal text-slate-500">(facultatif)</span>
                </label>
                <input
                  id="meet_link"
                  name="meet_link"
                  placeholder="https://meet.google.com/abc-defg-hij"
                  className="block min-h-11 w-full rounded-lg border border-sand-300 bg-white px-3.5 py-2.5 text-base text-ink-900 outline-none focus:border-brand-600 focus:ring-4 focus:ring-brand-600/15 sm:text-sm"
                />
                <p className="mt-1.5 text-xs text-slate-500">
                  {meetAuto
                    ? "Laissez vide : la plateforme crée la salle Meet et reprend la présence à la clôture."
                    : "La création automatique n'est pas configurée : collez le lien d'une réunion Meet."}
                </p>
              </div>
            </AuthForm>
          </div>
        ) : null}

        {session.meet_space_name && meetAuto && !ouverte ? (
          <div className="mt-4 border-t border-sand-100 pt-4">
            <p className="mb-3 text-sm text-slate-600">
              {session.visio_synced_at
                ? `Présence reprise de Meet le ${new Date(session.visio_synced_at as string).toLocaleString("fr-FR", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" })}.`
                : "La présence n'a pas encore été reprise de Meet."}{" "}
              Meet publie la liste des participants quelques minutes après la fin de la réunion : relancez si des
              participants à distance apparaissent absents.
            </p>
            <AuthForm action={synchroniserPresenceVisio} submitLabel="Reprendre la présence Meet" pendingLabel="Lecture de Meet…" ton="sobre">
              <input type="hidden" name="session_id" value={session.id} />
            </AuthForm>
          </div>
        ) : null}
      </Panneau>

      <Panneau>
        <h2 className="font-semibold text-ink-900">Supprimer la session</h2>
        <p className="mt-1 mb-4 text-sm leading-relaxed text-slate-600">
          Efface la session, la liste des présents et le journal d&apos;événements. Les réponses aux QCM restent
          acquises aux apprenants.
        </p>
        <DangerForm
          action={supprimerSession}
          label="Supprimer la session"
          confirmLabel="Oui, supprimer définitivement"
          pendingLabel="Suppression…"
          question={`Supprimer définitivement « ${session.title} » et ses ${nbPresents} présence(s) ?`}
          bloc
        >
          <input type="hidden" name="session_id" value={session.id} />
        </DangerForm>
      </Panneau>
    </div>
  );

  return (
    <div>
      <SessionRealtimeRefresh sessionId={session.id} vue="animation" />

      <Retour href="/sessions" ton="sobre" />
      <div className="mb-5 flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold tracking-[-0.025em] text-ink-900 sm:text-[1.75rem]">
            {session.title}
          </h1>
          <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1.5 text-sm text-slate-500">
            <Badge ton={ouverte ? "succes" : undefined}>{SESSION_STATUS_LABELS[session.status]}</Badge>
            <Badge ton={avecVisio ? "or" : undefined}>{MODE_LABELS[mode]}</Badge>
            {session.recording_enabled ? <Badge ton="or">Enregistrée</Badge> : null}
            {meta.length > 0 ? <span className="min-w-0 truncate">{meta.join(" · ")}</span> : null}
          </div>
        </div>
        {ouverte ? (
          <SecondaryLink href={`/sessions/${session.id}/bilan`}>Transcription et bilan</SecondaryLink>
        ) : null}
      </div>

      {bandeau}

      <Onglets
        libelle="Rubriques de la session"
        colonnes="lg:grid lg:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)] lg:gap-6"
        espaceColonne="lg:space-y-6"
        onglets={[
          {
            id: "activites",
            libelle: "Activités",
            compte: activites.length || undefined,
            colonne: 0,
            contenu: (
              <>
                {resultatsEnDirect}
                {listeActivites}
                {cloture}
              </>
            ),
          },
          { id: "presents", libelle: "Présents", compte: nbPresents, colonne: 1, contenu: listePresents },
          { id: "reglages", libelle: "Réglages", colonne: 1, contenu: reglages },
        ]}
      />
    </div>
  );
}
