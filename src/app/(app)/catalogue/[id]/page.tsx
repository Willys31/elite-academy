import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getCurrentUser } from "@/lib/auth/profile";
import {
  canEditCourse,
  CONTEXT_LABELS,
  FORMAT_LABELS,
  LEVEL_LABELS,
  STATUS_LABELS,
  TON_STATUT,
  type CourseStatus,
} from "@/lib/courses/statuts";
import { decouperPresentation, dureeLisible, titreModule } from "@/lib/courses/presentation";
import { sInscrireFormation } from "@/app/(app)/formations/actions";
import { donneAcces } from "@/lib/courses/inscriptions";
import { AuthForm } from "@/components/ui/AuthForm";
import { Onglets, Repli, TexteRepliable } from "@/components/mobile";
import { Badge, EmptyState, Panneau, PageTitle, PrimaryLink, Retour, SecondaryLink } from "@/components/ui";

export const metadata: Metadata = { title: "Fiche formation" };

/**
 * Fiche formation (consultation), UX/UI §3.3.
 *
 * L'écran sert une décision : s'inscrire ou non. Le bloc d'inscription,
 * avec les repères qui comptent (durée, modules, leçons, format), vient
 * donc juste sous le titre sur téléphone et reste en vue à droite sur
 * grand écran. Le reste passe en onglets sur téléphone : présentation,
 * programme (modules repliables), compétences. Les notes d'import, des
 * remarques de conception, ne sont montrées qu'à l'encadrement.
 */
export default async function FicheFormationPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const user = await getCurrentUser();
  if (!user) redirect("/connexion");

  const supabase = await createClient();
  const { data: formation } = await supabase
    .from("courses")
    .select(
      `id, title, description, status, sector, format, duration_minutes,
       context_type, target_audience, prerequisites, organization_id,
       current_version_id, owner_id, organization:organizations(name)`
    )
    .eq("id", id)
    .maybeSingle();

  if (!formation) notFound();

  const { data: inscription } = await supabase
    .from("enrollments")
    .select("id, status")
    .eq("course_id", formation.id)
    .eq("user_id", user.id)
    .maybeSingle();

  const [{ data: competences }, { data: modules }] = await Promise.all([
    supabase
      .from("course_competencies")
      .select("target_level, competency:competencies(name, domain)")
      .eq("course_id", formation.id),
    formation.current_version_id
      ? supabase
          .from("modules")
          .select("id, title, description, position, lessons(id, title, position, estimated_minutes)")
          .eq("course_version_id", formation.current_version_id)
          .order("position")
      : Promise.resolve({ data: [] }),
  ]);

  const org = Array.isArray(formation.organization)
    ? formation.organization[0]
    : formation.organization;
  const peutModifier = canEditCourse(
    user.memberships,
    formation.organization_id,
    formation.owner_id,
    user.id
  );
  const encadre =
    peutModifier ||
    user.memberships.some(
      (m) =>
        m.organization_id === formation.organization_id &&
        m.status === "active" &&
        (m.role === "trainer" || m.role === "manager")
    );

  const presentation = decouperPresentation(formation.description);
  const listeModules = modules ?? [];
  const nbLecons = listeModules.reduce((n, m) => n + (m.lessons?.length ?? 0), 0);
  const listeCompetences = competences ?? [];
  const duree = dureeLisible(formation.duration_minutes);
  const inscrit = Boolean(inscription && donneAcces(inscription.status));

  /* ---------------- Décision : inscription et repères ---------------- */
  const reperes = [
    duree ? { libelle: "Durée", valeur: duree } : null,
    listeModules.length > 0 ? { libelle: "Modules", valeur: String(listeModules.length) } : null,
    nbLecons > 0 ? { libelle: "Leçons", valeur: String(nbLecons) } : null,
    formation.format ? { libelle: "Format", valeur: FORMAT_LABELS[formation.format] ?? formation.format } : null,
  ].filter((r): r is { libelle: string; valeur: string } => r !== null);

  const decision = (
    <Panneau className="lg:sticky lg:top-6">
      {reperes.length > 0 ? (
        <dl className="mb-5 grid grid-cols-2 gap-x-4 gap-y-3">
          {reperes.map((r) => (
            <div key={r.libelle} className="min-w-0">
              <dt className="text-xs text-slate-500">{r.libelle}</dt>
              <dd className="truncate text-[15px] font-semibold tabular-nums text-ink-900">{r.valeur}</dd>
            </div>
          ))}
        </dl>
      ) : null}

      {inscrit ? (
        <div>
          <p className="mb-3 text-sm text-slate-600">Vous êtes inscrit à cette formation.</p>
          <PrimaryLink href={`/formations/${formation.id}`} className="w-full">
            Continuer la formation
          </PrimaryLink>
        </div>
      ) : inscription?.status === "suspended" ? (
        <p className="text-sm leading-relaxed text-slate-600">
          Votre inscription a été suspendue par l&apos;encadrement. Contactez votre responsable pour la
          réactiver.
        </p>
      ) : formation.status === "published" ? (
        <div>
          {inscription?.status === "withdrawn" ? (
            <p className="mb-3 text-sm leading-relaxed text-slate-600">
              Vous vous étiez désinscrit. Votre progression est conservée : vous reprendrez là où vous vous étiez
              arrêté.
            </p>
          ) : null}
          <AuthForm
            action={sInscrireFormation}
            submitLabel={inscription?.status === "withdrawn" ? "Se réinscrire" : "S'inscrire à la formation"}
            pendingLabel="Inscription…"
          >
            <input type="hidden" name="course_id" value={formation.id} />
          </AuthForm>
        </div>
      ) : (
        <p className="text-sm text-slate-500">L&apos;inscription sera possible une fois la formation publiée.</p>
      )}
    </Panneau>
  );

  /* ---------------- Onglet Présentation ---------------- */
  const ongletPresentation = (
    <div className="space-y-4">
      {presentation.intro.length > 0 ? (
        <Panneau>
          <h2 className="mb-2 font-semibold text-ink-900">Présentation</h2>
          <TexteRepliable className="whitespace-pre-line">{presentation.intro.join("\n\n")}</TexteRepliable>
        </Panneau>
      ) : null}

      {presentation.objectifs.length > 0 ? (
        <Panneau>
          <h2 className="mb-3 font-semibold text-ink-900">Ce que vous saurez faire</h2>
          <ul className="space-y-2.5">
            {presentation.objectifs.map((o, i) => (
              <li key={i} className="flex gap-3 text-sm leading-relaxed text-slate-700">
                <svg
                  aria-hidden
                  viewBox="0 0 20 20"
                  className="mt-0.5 size-4 shrink-0 text-brand-600"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="m4.5 10.5 3.5 3.5 7.5-8" />
                </svg>
                <span>{o}</span>
              </li>
            ))}
          </ul>
        </Panneau>
      ) : null}

      {formation.target_audience || formation.prerequisites ? (
        <Panneau>
          <dl className="grid gap-4 sm:grid-cols-2">
            {formation.target_audience ? (
              <div>
                <dt className="font-semibold text-ink-900">Pour qui</dt>
                <dd className="mt-1 text-sm leading-relaxed text-slate-700">{formation.target_audience}</dd>
              </div>
            ) : null}
            {formation.prerequisites ? (
              <div>
                <dt className="font-semibold text-ink-900">Prérequis</dt>
                <dd className="mt-1 text-sm leading-relaxed text-slate-700">{formation.prerequisites}</dd>
              </div>
            ) : null}
          </dl>
        </Panneau>
      ) : null}

      {encadre && presentation.notesImport.length > 0 ? (
        <Repli titre="Notes d'import · visibles par l'encadrement" compte={presentation.notesImport.length}>
          <ul className="list-disc space-y-1.5 pl-4 text-sm leading-relaxed text-slate-600">
            {presentation.notesImport.map((n, i) => (
              <li key={i}>{n}</li>
            ))}
          </ul>
        </Repli>
      ) : null}

      {presentation.intro.length === 0 && presentation.objectifs.length === 0 && !formation.target_audience && !formation.prerequisites ? (
        <EmptyState title="Présentation à venir" hint="Cette formation n'a pas encore de description." />
      ) : null}
    </div>
  );

  /* ---------------- Onglet Programme ---------------- */
  const ongletProgramme =
    listeModules.length === 0 ? (
      <EmptyState
        title="Programme en cours de construction"
        hint="Les modules de cette formation ne sont pas encore renseignés."
      />
    ) : (
      <div className="space-y-3">
        <h2 className="hidden font-semibold text-ink-900 lg:block">Programme</h2>
        {listeModules.map((m, i) => {
          const lecons = [...(m.lessons ?? [])].sort((a, b) => a.position - b.position);
          return (
            <Repli key={m.id} titre={`${i + 1}. ${titreModule(m.title)}`} compte={lecons.length} ouvert={i === 0}>
              {m.description ? <p className="mb-3 text-sm leading-relaxed text-slate-600">{m.description}</p> : null}
              {lecons.length > 0 ? (
                <ol className="divide-y divide-sand-100">
                  {lecons.map((l, j) => (
                    <li key={l.id} className="flex items-baseline justify-between gap-3 py-2 text-sm">
                      <span className="min-w-0 text-ink-900">
                        <span className="mr-2 text-xs tabular-nums text-slate-400">
                          {i + 1}.{j + 1}
                        </span>
                        {l.title}
                      </span>
                      {l.estimated_minutes ? (
                        <span className="shrink-0 text-xs tabular-nums text-slate-500">{l.estimated_minutes} min</span>
                      ) : null}
                    </li>
                  ))}
                </ol>
              ) : (
                <p className="text-sm text-slate-500">Leçons à venir.</p>
              )}
            </Repli>
          );
        })}
      </div>
    );

  /* ---------------- Onglet Compétences ---------------- */
  const ongletCompetences = (
    <Panneau>
      <h2 className="mb-3 font-semibold text-ink-900">Compétences visées</h2>
      {listeCompetences.length === 0 ? (
        <p className="text-sm text-slate-500">Pas encore renseignées.</p>
      ) : (
        <ul className="divide-y divide-sand-100">
          {listeCompetences.map((c, i) => {
            const comp = Array.isArray(c.competency) ? c.competency[0] : c.competency;
            return (
              <li key={i} className="flex items-start justify-between gap-3 py-2.5 text-sm first:pt-0 last:pb-0">
                <span className="min-w-0">
                  <span className="block font-medium text-ink-900">{comp?.name}</span>
                  {comp?.domain ? <span className="block text-xs text-slate-500">{comp.domain}</span> : null}
                </span>
                <Badge>{LEVEL_LABELS[c.target_level] ?? c.target_level}</Badge>
              </li>
            );
          })}
        </ul>
      )}
    </Panneau>
  );

  return (
    <div>
      <Retour href="/catalogue" ton="sobre" />
      <PageTitle
        action={
          encadre ? (
            <div className="flex flex-wrap gap-2">
              <SecondaryLink href={`/catalogue/${formation.id}/certificats`}>Certificats</SecondaryLink>
              {peutModifier ? (
                <SecondaryLink href={`/catalogue/${formation.id}/modifier`}>Modifier</SecondaryLink>
              ) : null}
            </div>
          ) : undefined
        }
      >
        {formation.title}
      </PageTitle>

      <div className="-mt-4 mb-6 flex flex-wrap items-center gap-x-2 gap-y-1.5 text-sm text-slate-500">
        <Badge ton={TON_STATUT[formation.status as CourseStatus]}>
          {STATUS_LABELS[formation.status as CourseStatus]}
        </Badge>
        <span>
          {[org?.name, CONTEXT_LABELS[formation.context_type] ?? formation.context_type, formation.sector]
            .filter(Boolean)
            .join(" · ")}
        </span>
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)] lg:items-start">
        <aside className="min-w-0 lg:col-start-2 lg:row-start-1">{decision}</aside>
        <div className="min-w-0 lg:col-start-1 lg:row-start-1">
          <Onglets
            libelle="Rubriques de la formation"
            espaceColonne="lg:space-y-8"
            onglets={[
              { id: "presentation", libelle: "Présentation", contenu: ongletPresentation },
              {
                id: "programme",
                libelle: "Programme",
                compte: listeModules.length || undefined,
                contenu: ongletProgramme,
              },
              {
                id: "competences",
                libelle: "Compétences",
                compte: listeCompetences.length || undefined,
                contenu: ongletCompetences,
              },
            ]}
          />
        </div>
      </div>
    </div>
  );
}
