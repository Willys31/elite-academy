import Link from "next/link";
import type { ReactNode } from "react";
import { ChampFlottant, ListeFlottante, ZoneFlottante } from "@/components/public/ChampFlottant";
import { AuthForm } from "@/components/ui/AuthForm";
import { Alert } from "@/components/ui";
import { EcranTitre, LienSobre, Panneau, SectionTitre } from "@/components/app";
import { Repli } from "@/components/mobile";
import { creerSession } from "@/app/(app)/sessions/actions";
import {
  etiquettePortee,
  PORTEE_DESCRIPTIONS,
  PORTEE_LABELS,
  PORTEES,
  recommandationPortee,
  type Portee,
} from "@/lib/partage/visibilite";
import { MODE_DESCRIPTIONS, MODE_LABELS, MODES_SESSION, modeAvecVisio, type ModeSession } from "@/lib/sessions/visio";

/**
 * Affichage de l'écran Sessions, séparé de la lecture des données.
 *
 * Ordre de lecture : la session en cours (et son code, la seule chose
 * qu'on donne aux participants), puis de quoi en créer une, puis la
 * liste. Le formulaire est replié : on crée une session de temps en
 * temps, on consulte la liste tous les jours.
 */
export interface SessionListee {
  id: string;
  titre: string;
  code: string;
  statut: "scheduled" | "open" | "closed" | string;
  debut: string | null;
  fin: string | null;
  lieu: string | null;
  mode: ModeSession | string | null;
  portee: Portee;
  formation: string | null;
  organisation: string | null;
  /** Fiche de pilotage pour l'animateur, écran de participation sinon. */
  lien: string;
}

export interface DonneesSessions {
  animateur: boolean;
  sessions: SessionListee[];
  filtrePortee: Portee | null;
  supprimee: boolean;
  /** Formulaire déplié d'emblée (lien « Nouvelle session »). */
  nouvelle: boolean;
  organisations: Array<{ id: string; name: string }>;
  formations: Array<{ id: string; title: string }>;
  meetAuto: boolean;
}

export function VueSessions({
  animateur,
  sessions,
  filtrePortee,
  supprimee,
  nouvelle,
  organisations,
  formations,
  meetAuto,
}: DonneesSessions) {
  const listees = sessions.filter((s) => !filtrePortee || s.portee === filtrePortee);
  const ouvertes = listees.filter((s) => s.statut === "open");
  const aVenir = listees
    .filter((s) => s.statut === "scheduled")
    .sort((a, b) => (a.debut ?? "9999").localeCompare(b.debut ?? "9999"));
  const cloturees = listees.filter((s) => s.statut === "closed");
  const vedette = ouvertes[0] ?? null;
  const autresOuvertes = ouvertes.slice(1);
  // Le filtre n'a de sens que si plusieurs niveaux de partage coexistent.
  const porteesPresentes = new Set(sessions.map((s) => s.portee));
  const filtreUtile = porteesPresentes.size > 1 || filtrePortee !== null;
  // Le nom de l'organisation n'aide que si la liste en mêle plusieurs.
  // Sans aucune session, le formulaire est la seule chose à faire : il est ouvert.
  const formOuvert = nouvelle || sessions.length === 0;
  const avecOrg = new Set(sessions.map((s) => s.organisation)).size > 1;

  return (
    <div>
      <EcranTitre
        intro={
          animateur
            ? "Les participants entrent le code depuis leur téléphone ; leurs réponses arrivent en direct."
            : "Les sessions ouvertes de votre organisation, ou rejoignez avec un code."
        }
        action={<LienSobre href="/rejoindre">Rejoindre avec un code</LienSobre>}
      >
        Sessions
      </EcranTitre>

      {supprimee ? (
        <div className="mb-6">
          <Alert kind="success">Session supprimée. Les résultats de QCM des apprenants sont conservés.</Alert>
        </div>
      ) : null}

      {/* ---------- La session du moment ---------- */}
      <Panneau ton="encre">
        {vedette ? (
          <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-5">
            <div className="min-w-0 max-w-xl">
              <p className="text-sm text-white/65">
                En cours{ouvertes.length > 1 ? ` · ${ouvertes.length} sessions ouvertes` : ""}
              </p>
              <p className="mt-1 text-2xl font-semibold leading-tight tracking-[-0.02em] text-white">{vedette.titre}</p>
              <p className="mt-2 text-sm text-white/65">{meta(vedette) || "Sans horaire ni lieu"}</p>
            </div>
            <div className="flex flex-wrap items-end gap-x-8 gap-y-4">
              <div className="flex flex-col-reverse">
                <p className="text-xs text-white/60">{animateur ? "Code à donner" : "Code de la session"}</p>
                <p className="font-mono text-4xl font-semibold tracking-[0.18em] text-white">{vedette.code}</p>
              </div>
              <BoutonEncre href={vedette.lien}>{animateur ? "Piloter la session" : "Rejoindre"}</BoutonEncre>
            </div>
          </div>
        ) : (
          <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-5">
            <div className="min-w-0 max-w-xl">
              <p className="text-sm text-white/65">
                {aVenir[0] ? `Prochaine session · ${dateCourte(aVenir[0].debut) ?? "date à fixer"}` : "Aucune session en cours"}
              </p>
              <p className="mt-1 text-2xl font-semibold leading-tight tracking-[-0.02em] text-white">
                {aVenir[0]
                  ? aVenir[0].titre
                  : animateur
                    ? "Préparez votre prochain atelier"
                    : "Rien d'ouvert pour l'instant"}
              </p>
              <p className="mt-2 text-sm text-white/65">
                {aVenir[0]
                  ? "Ouvrez-la le jour J : son code s'affichera ici."
                  : animateur
                    ? "Les participants la rejoignent avec un code ou un QR code, sans compte à créer."
                    : "Votre formateur vous donnera un code le jour de l'atelier."}
              </p>
            </div>
            {aVenir[0] && animateur ? (
              <BoutonEncre href={aVenir[0].lien}>Ouvrir la fiche</BoutonEncre>
            ) : animateur ? (
              formOuvert ? null : <BoutonEncre href="/sessions?nouvelle=1#nouvelle">Nouvelle session</BoutonEncre>
            ) : (
              <BoutonEncre href="/rejoindre">Rejoindre avec un code</BoutonEncre>
            )}
          </div>
        )}
      </Panneau>

      {/* ---------- Créer une session : replié par défaut ---------- */}
      {animateur ? (
        <details
          id="nouvelle"
          open={formOuvert}
          className="group/n mt-4 scroll-mt-24 rounded-xl border border-sand-200 bg-white shadow-surface"
        >
          <summary className="flex min-h-14 cursor-pointer list-none items-center gap-3 px-5 py-3 [&::-webkit-details-marker]:hidden">
            <span
              aria-hidden
              className="grid size-8 shrink-0 place-items-center rounded-full bg-brand-600 text-lg leading-none text-white transition-transform duration-200 group-open/n:rotate-45"
            >
              +
            </span>
            <span className="min-w-0">
              <span className="block font-medium text-ink-900">Nouvelle session</span>
              <span className="block text-xs text-slate-500">Un titre suffit ; le reste se règle aussi après.</span>
            </span>
          </summary>
          <div className="border-t border-sand-100 px-5 py-5">
            <FormulaireSession organisations={organisations} formations={formations} meetAuto={meetAuto} />
          </div>
        </details>
      ) : null}

      {/* ---------- Liste ---------- */}
      <div className="mt-8 space-y-8">
        {filtreUtile ? (
          <nav aria-label="Filtrer par niveau de partage" className="-mx-4 overflow-x-auto px-4 [scrollbar-width:none] sm:mx-0 sm:px-0">
            <div className="flex w-max gap-2">
              {[null, ...PORTEES].map((p) => {
                const actif = p === filtrePortee;
                return (
                  <Link
                    key={p ?? "toutes"}
                    href={p ? `/sessions?portee=${p}` : "/sessions"}
                    aria-current={actif ? "page" : undefined}
                    className={`inline-flex min-h-10 items-center rounded-full px-4 text-sm font-medium transition-colors duration-150 ${
                      actif ? "bg-ink-900 text-white" : "bg-white text-slate-600 ring-1 ring-sand-200 hover:text-ink-900"
                    }`}
                  >
                    {p ? PORTEE_LABELS[p] : "Toutes"}
                  </Link>
                );
              })}
            </div>
          </nav>
        ) : null}

        {listees.length === 0 ? (
          <p className="text-sm text-slate-500">
            {filtrePortee
              ? "Aucune session avec ce niveau de partage."
              : animateur
                ? "Vos sessions apparaîtront ici dès la première créée."
                : "Les sessions ouvertes de votre organisation apparaîtront ici."}
          </p>
        ) : null}

        {autresOuvertes.length > 0 ? (
          <section>
            <SectionTitre compte={autresOuvertes.length}>Aussi en cours</SectionTitre>
            <ListeSessions sessions={autresOuvertes} avecOrg={avecOrg} />
          </section>
        ) : null}

        {aVenir.length > 0 ? (
          <section>
            <SectionTitre compte={aVenir.length}>À venir</SectionTitre>
            <ListeSessions sessions={aVenir} avecOrg={avecOrg} />
          </section>
        ) : null}

        {cloturees.length > 0 ? (
          <Repli titre="Sessions clôturées" compte={cloturees.length}>
            <div className="-mx-4 -my-3">
              <ListeSessions sessions={cloturees} avecOrg={avecOrg} nue />
            </div>
          </Repli>
        ) : null}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------
   Formulaire : l'essentiel à plat, les réglages rares repliés
   ------------------------------------------------------------------ */

function FormulaireSession({
  organisations,
  formations,
  meetAuto,
}: {
  organisations: Array<{ id: string; name: string }>;
  formations: Array<{ id: string; title: string }>;
  meetAuto: boolean;
}) {
  return (
    <AuthForm action={creerSession} submitLabel="Créer et ouvrir la session" pendingLabel="Création…">
      <div className="grid gap-4 lg:grid-cols-2">
        <div className={organisations.length > 1 ? "lg:col-span-2" : ""}>
          <ChampFlottant
            label="Titre"
            aide="Ex. : Atelier gestion des conflits, groupe A"
            icone="crayon"
            id="title"
            name="title"
            required
          />
        </div>
        {organisations.length > 1 ? (
          <ListeFlottante label="Organisation" icone="organisation" id="organization_id" name="organization_id" required>
            {organisations.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name}
              </option>
            ))}
          </ListeFlottante>
        ) : (
          <input type="hidden" name="organization_id" value={organisations[0]?.id ?? ""} />
        )}
        <div>
          <ListeFlottante
            label="Formation liée"
            aide="pour lancer ses QCM en direct"
            icone="formation"
            id="course_id"
            name="course_id"
            defaultValue=""
          >
            <option value="">Aucune</option>
            {formations.map((f) => (
              <option key={f.id} value={f.id}>
                {f.title}
              </option>
            ))}
          </ListeFlottante>
        </div>
        <ChampFlottant label="Début" aide="facultatif" icone="horloge" id="starts_at" name="starts_at" type="datetime-local" />
        <ChampFlottant label="Fin prévue" aide="facultatif" icone="horloge" id="ends_at" name="ends_at" type="datetime-local" />
        <p className="-mt-2 text-xs text-slate-500 lg:col-span-2">Début et fin servent à calculer ponctualité et présence à la clôture.</p>

      <fieldset>
        <legend className="mb-2 text-sm font-medium text-ink-900">Mode</legend>
        <div className="grid grid-cols-3 gap-1 rounded-xl bg-sand-100 p-1">
          {MODES_SESSION.map((m) => (
            <label
              key={m}
              title={MODE_DESCRIPTIONS[m]}
              className="flex min-h-10 cursor-pointer items-center justify-center rounded-lg text-sm font-medium text-slate-600 transition-colors has-checked:bg-white has-checked:text-ink-900 has-checked:shadow-sm has-focus-visible:ring-2 has-focus-visible:ring-brand-600"
            >
              <input type="radio" name="mode" value={m} defaultChecked={m === "onsite"} className="sr-only" />
              {MODE_LABELS[m]}
            </label>
          ))}
        </div>
        <p className="mt-1.5 text-xs text-slate-500">Modifiable jusqu&apos;à la clôture, si le cours passe en visio le jour même.</p>
      </fieldset>

      <div className="lg:pt-7">
        <ChampFlottant label="Lieu" aide="facultatif" icone="lieu" id="location" name="location" />
      </div>
      </div>

      <Repli titre="Partage, visio et enregistrement">
        <div className="space-y-4 py-1">
          <fieldset>
            <legend className="mb-2 text-sm font-medium text-ink-900">Qui peut la voir et la rejoindre ?</legend>
            <div className="grid gap-2 lg:grid-cols-2">
              {PORTEES.map((p) => (
                <label
                  key={p}
                  className="flex cursor-pointer gap-3 rounded-lg border border-sand-200 px-3.5 py-2.5 text-sm has-checked:border-brand-600 has-checked:bg-brand-50"
                >
                  <input type="radio" name="portee" value={p} defaultChecked={p === "organization"} className="mt-0.5 size-4 accent-brand-700" />
                  <span>
                    <span className="font-medium text-ink-900">{PORTEE_LABELS[p]}</span>
                    <span className="block text-xs leading-relaxed text-slate-500">
                      {PORTEE_DESCRIPTIONS[p]} {recommandationPortee(p)}
                    </span>
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
          <div>
            <ChampFlottant label="Lien Google Meet" aide="visio ou hybride" icone="lien" id="meet_link" name="meet_link" />
            <p className="mt-1.5 text-xs text-slate-500">
              {meetAuto
                ? "Laissez vide : la salle Meet est créée et la présence à distance reprise à la clôture."
                : "Collez le lien d'une réunion Google Meet."}
            </p>
          </div>
          <ZoneFlottante label="Description" aide="facultatif" id="description" name="description" rows={2} maxLength={500} />
          <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm text-ink-900">
            <input type="checkbox" name="recording_enabled" className="size-4 accent-brand-700" />
            Enregistrer et transcrire (consentement demandé aux participants)
          </label>
          <ChampFlottant label="Identifiant de réunion tl;dv" aide="facultatif" icone="lien" id="tldv_meeting_id" name="tldv_meeting_id" />
        </div>
      </Repli>
    </AuthForm>
  );
}

/* ------------------------------------------------------------------
   Liste
   ------------------------------------------------------------------ */

function ListeSessions({
  sessions,
  avecOrg,
  nue = false,
}: {
  sessions: SessionListee[];
  avecOrg: boolean;
  nue?: boolean;
}) {
  const liste = (
    <ul className="divide-y divide-sand-100">
      {sessions.map((s) => {
        const portee = etiquettePortee(s.portee);
        const ouverte = s.statut === "open";
        const second = [
          portee.libelle,
          s.mode && modeAvecVisio(s.mode) ? MODE_LABELS[s.mode as ModeSession] : null,
          avecOrg ? s.organisation : null,
        ]
          .filter(Boolean)
          .join(" · ");
        return (
          <li key={s.id}>
            <Link
              href={s.lien}
              className="flex items-center gap-4 px-5 py-3.5 transition-colors duration-150 hover:bg-sand-50 focus-visible:bg-sand-50 focus-visible:outline-none"
            >
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium text-ink-900">{s.titre}</p>
                <p className="mt-0.5 truncate text-xs text-slate-500">{meta(s) || second}</p>
                {meta(s) ? <p className="truncate text-xs text-slate-400">{second}</p> : null}
              </div>
              {ouverte ? (
                <span className="shrink-0 font-mono text-sm font-semibold tracking-[0.14em] text-ink-900">{s.code}</span>
              ) : null}
              <svg aria-hidden viewBox="0 0 20 20" className="size-4 shrink-0 text-slate-400">
                <path d="M8 5l5 5-5 5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </Link>
          </li>
        );
      })}
    </ul>
  );
  return nue ? liste : <Panneau flush>{liste}</Panneau>;
}

/* ------------------------------------------------------------------
   Utilitaires
   ------------------------------------------------------------------ */

function dateCourte(iso: string | null): string | null {
  if (!iso) return null;
  return new Date(iso).toLocaleString("fr-FR", { weekday: "short", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });
}

/** Date, formation et lieu, sur une ligne. */
function meta(s: SessionListee): string {
  const horaire = s.debut
    ? dateCourte(s.debut) +
      (s.fin ? ` → ${new Date(s.fin).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}` : "")
    : null;
  return [horaire, s.formation, s.lieu].filter(Boolean).join(" · ");
}

function BoutonEncre({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link
      href={href}
      className="inline-flex min-h-12 shrink-0 items-center justify-center rounded-full bg-brand-600 px-7 text-sm font-semibold text-white transition-colors hover:bg-brand-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-ink-950"
    >
      {children}
    </Link>
  );
}
