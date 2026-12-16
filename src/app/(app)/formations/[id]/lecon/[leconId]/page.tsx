import type { Metadata } from "next";
import Link from "next/link";
import { Retour } from "@/components/nav/Retour";
import { notFound, redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getCurrentUser } from "@/lib/auth/profile";
import { donneAcces } from "@/lib/courses/inscriptions";
import { estTestDePositionnement } from "@/lib/courses/positionnement";
import { estActiviteRedigee, TYPE_ACTIVITE_REDIGEE_LABELS } from "@/lib/courses/activites-redigees";
import { marquerLeconTerminee } from "@/app/(app)/formations/actions";
import { obtenirUrlLecture, type UrlLecture } from "@/lib/stockage/fournisseur";
import { formaterTaille, nomSur } from "@/lib/stockage/limites";
import { libelleIntervalle, type Intervalle } from "@/lib/import/decoupage";
import { iaConfiguree, modeSimulation } from "@/lib/ai/client";
import { MAX_AIDES_PAR_JOUR } from "@/lib/tutorat/blocage";
import { generationsDuJour } from "@/lib/tutorat/moteur";
import { TYPE_AIDE_PASSAGE } from "@/lib/tutorat/passage";
import { ExpliquerPassage } from "@/components/tutorat/ExpliquerPassage";
import { AuthForm } from "@/components/ui/AuthForm";
import { Badge, Card, PageTitle } from "@/components/ui";
import { Icone } from "@/components/icons";

export const metadata: Metadata = { title: "Leçon" };

/** Nom du format d'un support, pour la carte-lien. */
function libelleFormat(mime: string): string {
  if (mime === "application/pdf") return "PDF";
  if (mime.includes("wordprocessingml") || mime === "application/msword") return "Word";
  if (mime.includes("presentationml") || mime === "application/vnd.ms-powerpoint") return "PowerPoint";
  if (mime.includes("spreadsheetml")) return "Excel";
  if (mime.startsWith("image/")) return "Image";
  if (mime.startsWith("text/")) return "Texte";
  return "Document";
}

/**
 * Lecteur de leçon (UX/UI §3.4) : contenu, activités (QCM),
 * marquage terminé, navigation précédent/suivant. Depuis le lot 28, le
 * texte est rendu par `ExpliquerPassage` : l'apprenant sélectionne un
 * mot ou une expression et le tuteur l'explique dans le sens de la leçon.
 */
export default async function LeconPage({
  params,
}: {
  params: Promise<{ id: string; leconId: string }>;
}) {
  const { id, leconId } = await params;
  const user = await getCurrentUser();
  if (!user) redirect("/connexion");

  const supabase = await createClient();

  /* Tenue en charge : toutes les lectures qui ne dépendent que des
     identifiants partent ensemble (un seul aller-retour vers la base au
     lieu de sept). Rien n'est affiché avant les contrôles ci-dessous, et
     la RLS filtre chaque lecture : lire avant de vérifier l'inscription
     ne révèle rien. */
  // Tuteur (lot 28) : explications déjà demandées sur cette leçon (RLS :
  // les siennes) et quota du jour, commun aux aides du tuteur.
  const tuteurDisponible = iaConfiguree("tuteur") || modeSimulation();
  const [
    { data: formation },
    { data: inscription },
    { data: lecon },
    { data: activites },
    { data: progres },
    { data: explications },
    aidesDuJour,
  ] = await Promise.all([
    supabase.from("courses").select("id, title, current_version_id").eq("id", id).maybeSingle(),
    // Une inscription retirée ou suspendue existe toujours en base :
    // c'est son statut, pas sa présence, qui ouvre le contenu.
    supabase
      .from("enrollments")
      .select("id, status")
      .eq("course_id", id)
      .eq("user_id", user.id)
      .maybeSingle(),
    supabase
      .from("lessons")
      .select("id, title, content, estimated_minutes, module_id, position")
      .eq("id", leconId)
      .maybeSingle(),
    supabase
      .from("activities")
      .select("id, type, title, difficulty, content")
      .eq("lesson_id", leconId)
      .order("position"),
    supabase
      .from("progress_records")
      .select("id")
      .eq("user_id", user.id)
      .eq("lesson_id", leconId)
      .maybeSingle(),
    supabase
      .from("tutor_help_events")
      .select("id, passage, response_text, created_at")
      .eq("user_id", user.id)
      .eq("lesson_id", leconId)
      .eq("help_type", TYPE_AIDE_PASSAGE)
      .order("created_at", { ascending: false })
      .limit(10),
    tuteurDisponible ? generationsDuJour(user.id, ["tutor_help"]) : Promise.resolve(0),
  ]);
  if (!formation) notFound();
  if (!inscription || !donneAcces(inscription.status)) {
    redirect(`/catalogue/${formation.id}`);
  }
  if (!lecon) notFound();

  const contenu = (lecon.content ?? {}) as { text?: string };
  const terminee = Boolean(progres);

  // Supports de la leçon : URL signées (1 h), accès contrôlé par
  // les politiques Storage de l'organisation. `obtenirUrlLecture`
  // isole le fournisseur (Supabase aujourd'hui, Cloudflare Stream
  // plus tard) : la page ne connaît qu'un type d'URL.
  // Activités praticables : QCM et, depuis le lot 26, activités rédigées
  // (exercice, étude de cas, simulation), dans l'ordre de la leçon.
  const quizzes = (activites ?? []).filter((a) => a.type === "quiz" || estActiviteRedigee(a.type));
  const fichiers = (activites ?? []).filter((a) => a.type === "file");
  const idsSources = fichiers
    .map((a) => (a.content as { source_id?: string } | null)?.source_id)
    .filter((id): id is string => Boolean(id));
  // Navigation précédent / suivant (ensemble ordonné des leçons) et
  // fiches des supports : indépendantes, elles partent ensemble.
  const [{ data: modules }, { data: sourcesSupports }] = await Promise.all([
    formation.current_version_id
      ? supabase
          .from("modules")
          .select("id, position, lessons(id, title, position)")
          .eq("course_version_id", formation.current_version_id)
          .order("position")
      : Promise.resolve({ data: [] as Array<{ id: string; position: number; lessons: Array<{ id: string; title: string; position: number }> }> }),
    idsSources.length
      ? supabase
          .from("sources")
          .select("id, file_path, mime_type, size_bytes, storage_provider, provider_ref")
          .in("id", idsSources)
      : Promise.resolve({ data: [] as Array<{
          id: string;
          file_path: string;
          mime_type: string;
          size_bytes: number | null;
          storage_provider: string | null;
          provider_ref: string | null;
        }> }),
  ]);
  const ordonnees = (modules ?? []).flatMap((m) =>
    [...(m.lessons ?? [])].sort((a, b) => a.position - b.position)
  );
  const index = ordonnees.findIndex((l) => l.id === lecon.id);
  const precedente = index > 0 ? ordonnees[index - 1] : null;
  const suivante = index >= 0 && index < ordonnees.length - 1 ? ordonnees[index + 1] : null;
  const sourceParId = new Map((sourcesSupports ?? []).map((s) => [s.id, s]));

  const supports = await Promise.all(
    fichiers.map(async (a) => {
      const c = (a.content ?? {}) as {
        file_path?: string;
        mime_type?: string;
        source_id?: string;
        range?: Intervalle;
      };
      const source = c.source_id ? sourceParId.get(c.source_id) : undefined;
      const chemin = source?.file_path ?? c.file_path;
      if (!chemin) return null;
      const lecture = await obtenirUrlLecture(supabase, {
        file_path: chemin,
        mime_type: source?.mime_type ?? c.mime_type ?? "application/octet-stream",
        storage_provider: source?.storage_provider,
        provider_ref: source?.provider_ref,
      }, { nomTelechargement: nomSur(chemin.slice(chemin.lastIndexOf("/") + 1).replace(/^[0-9a-f-]{36}-/, "")) });
      if (!lecture) return null;
      return {
        id: a.id,
        titre: a.title,
        lecture,
        mime: source?.mime_type ?? c.mime_type ?? "application/octet-stream",
        taille: source?.size_bytes ? Number(source.size_bytes) : null,
        range: c.range ?? null,
      };
    })
  ).then((liste) => liste.filter(Boolean) as Array<{
    id: string;
    titre: string;
    lecture: UrlLecture;
    mime: string;
    taille: number | null;
    range: Intervalle | null;
  }>);

  /* Ordre de lecture voulu (30/11/2026) : le cours, ses activités, ses
     supports, puis le tuteur. Les deux sections sont glissées dans le
     composant du texte, qui place le tuteur après elles. */
  const complements = (
    <>
      {quizzes.length > 0 ? (
        <section aria-label="Activités" className="mt-6">
          <h2 className="mb-3 text-lg font-semibold">Activités de la leçon</h2>
          <div className="space-y-2">
            {quizzes.map((a) => (
              <Link
                key={a.id}
                href={`/formations/${formation.id}/activite/${a.id}`}
                className="flex items-center justify-between rounded-lg border border-slate-200 bg-white px-4 py-3 text-sm transition hover:border-brand-300"
              >
                <span>
                  {estActiviteRedigee(a.type)
                    ? `✍️ ${TYPE_ACTIVITE_REDIGEE_LABELS[a.type]} — `
                    : estTestDePositionnement(a.content)
                      ? "🧭 Test de positionnement — "
                      : "📝 QCM — "}
                  {a.title}
                </span>
                <span className="text-xs text-slate-400">
                  {estTestDePositionnement(a.content) ? "Sans XP" : `Difficulté ${a.difficulty}/5`}
                </span>
              </Link>
            ))}
          </div>
        </section>
      ) : null}

      {supports.length > 0 ? (
        <section aria-label="Supports de cours" className="mt-8">
          <h2 className="text-lg font-semibold">Supports de la leçon</h2>
          <p className="mb-3 mt-1 text-sm text-slate-500">
            Chaque document s&apos;ouvre dans un nouvel onglet, où vous pouvez le lire et le télécharger.
          </p>
          <div className="space-y-3">
            {supports.map((s) => {
              /* Vidéos, audios et images se lisent sur place ; les documents
                 (PDF, Word, PowerPoint, extraits) sont des cartes-liens
                 (demande du 30/11/2026). */
              const media = s.mime.startsWith("video/") || s.mime.startsWith("audio/") || s.mime.startsWith("image/");
              if (s.lecture.type === "iframe" || s.lecture.type === "hls") {
                return (
                  <Card key={s.id} flush className="overflow-hidden">
                    <p className="border-b border-slate-100 px-4 py-2.5 text-sm font-medium">🎬 {s.titre}</p>
                    <iframe
                      src={s.lecture.url}
                      title={s.titre}
                      allow="accelerometer; gyroscope; autoplay; encrypted-media; picture-in-picture; fullscreen"
                      allowFullScreen
                      className="aspect-video w-full bg-black"
                    />
                  </Card>
                );
              }
              if (media) {
                return (
                  <Card key={s.id} flush className="overflow-hidden">
                    <div className="flex items-center justify-between gap-2 border-b border-slate-100 px-4 py-2.5">
                      <p className="truncate text-sm font-medium">{s.titre}</p>
                      <a href={s.lecture.urlTelechargement} className="shrink-0 text-sm text-brand-600 hover:underline">
                        Télécharger{s.taille ? ` (${formaterTaille(s.taille)})` : ""}
                      </a>
                    </div>
                    {s.mime.startsWith("image/") ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={s.lecture.url} alt={s.titre} className="w-full" />
                    ) : s.mime.startsWith("video/") ? (
                      /* `preload="metadata"` : le navigateur ne lit que l'en-tête
                         puis avance par requêtes Range ; une vidéo de plusieurs
                         Go ne se télécharge pas entière à l'ouverture. */
                      <video src={s.lecture.url} controls preload="metadata" playsInline className="aspect-video w-full bg-black" />
                    ) : (
                      <audio src={s.lecture.url} controls preload="metadata" className="w-full px-4 py-3" />
                    )}
                  </Card>
                );
              }
              const details = [
                libelleFormat(s.mime),
                s.range ? libelleIntervalle(s.range) : null,
                s.taille ? formaterTaille(s.taille) : null,
              ].filter(Boolean);
              return (
                <div
                  key={s.id}
                  className="flex flex-col gap-3 rounded-xl border border-sand-200 bg-white px-4 py-3 sm:flex-row sm:items-center"
                >
                  <a
                    href={s.lecture.url}
                    target="_blank"
                    rel="noreferrer"
                    className="group flex min-w-0 flex-1 items-center gap-3"
                  >
                    <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-brand-50 text-brand-700">
                      <Icone nom="document" className="size-5" />
                    </span>
                    <span className="min-w-0">
                      <span className="block truncate font-medium text-ink-900 group-hover:underline">{s.titre}</span>
                      <span className="block text-xs text-slate-500">{details.join(" · ")}</span>
                    </span>
                  </a>
                  <span className="flex shrink-0 items-center gap-2 text-sm">
                    <a
                      href={s.lecture.url}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex min-h-10 items-center rounded-lg bg-brand-700 px-3.5 font-medium text-white hover:bg-brand-800"
                    >
                      Lire
                    </a>
                    <a
                      href={s.lecture.urlTelechargement}
                      className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-sand-300 bg-white px-3.5 font-medium text-ink-900 hover:bg-sand-50"
                    >
                      <Icone nom="telecharger" className="size-4" />
                      Télécharger
                    </a>
                  </span>
                </div>
              );
            })}
          </div>
        </section>
      ) : null}
    </>
  );

  return (
    <div className="mx-auto max-w-3xl">
      <Retour href={`/formations/${formation.id}`} historique={false}>
        {formation.title}
      </Retour>
      <PageTitle action={terminee ? <Badge>Terminée</Badge> : undefined}>
        {lecon.title}
      </PageTitle>

      {contenu.text ? (
        <ExpliquerPassage
          lessonId={lecon.id}
          texte={contenu.text}
          disponible={tuteurDisponible}
          restantes={Math.max(0, MAX_AIDES_PAR_JOUR - aidesDuJour)}
          precedentes={(explications ?? []).map((e) => ({
            id: e.id as string,
            passage: (e.passage as string | null) ?? null,
            texte: (e.response_text as string | null) ?? null,
            date: e.created_at as string,
          }))}
          entre={complements}
        />
      ) : (
        <>
          <Card>
            <p className="text-sm text-slate-500">
              Cette leçon n&apos;a pas encore de contenu rédigé.
            </p>
          </Card>
          {complements}
        </>
      )}



      <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
        {precedente ? (
          <Link
            href={`/formations/${formation.id}/lecon/${precedente.id}`}
            className="inline-flex min-h-11 items-center rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            ← Précédente
          </Link>
        ) : (
          <span />
        )}

        {!terminee ? (
          <AuthForm
            action={marquerLeconTerminee}
            submitLabel="Marquer comme terminée"
            pendingLabel="Enregistrement…"
          >
            <input type="hidden" name="course_id" value={formation.id} />
            <input type="hidden" name="lesson_id" value={lecon.id} />
          </AuthForm>
        ) : null}

        {suivante ? (
          <Link
            href={`/formations/${formation.id}/lecon/${suivante.id}`}
            className="inline-flex min-h-11 items-center rounded-lg bg-brand-600 px-4 py-2 text-sm font-medium text-white hover:bg-brand-700"
          >
            Suivante →
          </Link>
        ) : (
          <Link
            href={`/formations/${formation.id}`}
            className="inline-flex min-h-11 items-center rounded-lg bg-brand-600 px-4 py-2 text-sm font-medium text-white hover:bg-brand-700"
          >
            Retour au sommaire
          </Link>
        )}
      </div>
    </div>
  );
}
