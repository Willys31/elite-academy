import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getCurrentUser } from "@/lib/auth/profile";
import {
  CERT_STATUS_LABELS,
  CERT_TYPE_LABELS,
} from "@/lib/certificats/certificats";
import { reclamerCompletion } from "@/app/(app)/certificats/actions";
import { AuthForm } from "@/components/ui/AuthForm";
import { EcranTitre, Etiquette, LienOr, Panneau, PanneauLien, Retour, SectionTitre, Vide } from "@/components/app";
import { Icone } from "@/components/icons";

export const metadata: Metadata = { title: "Mes certificats" };

export default async function MesCertificatsPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/connexion");

  const supabase = await createClient();
  const [{ data: certificats }, { data: terminees }] = await Promise.all([
    supabase
      .from("certificates")
      .select(
        "id, certificate_type, level, verification_code, issued_at, status, course:courses(title)"
      )
      .eq("user_id", user.id)
      .order("issued_at", { ascending: false }),
    supabase
      .from("enrollments")
      .select("course_id, course:courses(id, title)")
      .eq("user_id", user.id)
      .eq("status", "completed"),
  ]);

  // Formations terminées sans attestation de complétion : réclamables.
  const dejaAttestees = new Set(
    (certificats ?? [])
      .filter((c) => c.certificate_type === "completion")
      .map((c) => {
        const course = Array.isArray(c.course) ? c.course[0] : c.course;
        return course?.title;
      })
  );
  const reclamables = (terminees ?? []).filter((t) => {
    const course = Array.isArray(t.course) ? t.course[0] : t.course;
    return course && !dejaAttestees.has(course.title);
  });

  return (
    <div>
      <Retour href="/accueil" />
      <EcranTitre intro="Chaque certificat porte un code unique : toute personne à qui vous le donnez peut le vérifier en ligne, sans compte.">
        Mes certificats
      </EcranTitre>

      {/* ---------- À générer : l'encart sombre de l'écran ---------- */}
      {reclamables.length > 0 ? (
        <Panneau ton="encre" className="mb-8">
          <p className="text-sm text-white/65">
            {reclamables.length > 1 ? `${reclamables.length} attestations vous attendent` : "Votre attestation vous attend"}
          </p>
          <p className="mt-1 max-w-xl text-sm text-white/70">
            Formation terminée : générez l&apos;attestation de complétion, avec son propre code de vérification.
          </p>
          <ul className="mt-5 divide-y divide-white/10 border-t border-white/10">
            {reclamables.map((r) => {
              const course = Array.isArray(r.course) ? r.course[0] : r.course;
              if (!course) return null;
              return (
                <li key={r.course_id} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 py-4">
                  <span className="flex min-w-0 items-center gap-3">
                    <span aria-hidden className="flex size-10 shrink-0 items-center justify-center rounded-full bg-white/10 text-white">
                      <Icone nom="certificat" className="size-5" />
                    </span>
                    <span className="min-w-0 text-lg font-semibold leading-snug tracking-[-0.015em] text-white">{course.title}</span>
                  </span>
                  {/* Sur téléphone, le bouton prend toute la largeur. */}
                  <div className="w-full sm:w-auto">
                    <AuthForm action={reclamerCompletion} submitLabel="Générer mon attestation" pendingLabel="Génération…">
                      <input type="hidden" name="course_id" value={r.course_id} />
                    </AuthForm>
                  </div>
                </li>
              );
            })}
          </ul>
        </Panneau>
      ) : null}

      {/* ---------- Certificats obtenus ---------- */}
      {!certificats || certificats.length === 0 ? (
        reclamables.length > 0 ? null : (
        <Vide
          titre="Aucun certificat pour le moment"
          texte="Terminez une formation pour obtenir votre attestation de complétion. Les certificats de réussite, eux, sont délivrés par vos formateurs."
          action={<LienOr href="/formations">Voir mes formations</LienOr>}
        />
        )
      ) : (
        <section aria-labelledby="titre-obtenus">
        <SectionTitre compte={certificats.length}>
          <span id="titre-obtenus">Obtenus</span>
        </SectionTitre>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {certificats.map((c) => {
            const course = Array.isArray(c.course) ? c.course[0] : c.course;
            const revoque = c.status !== "valid";
            return (
              <PanneauLien
                key={c.id}
                href={`/certificats/${c.id}`}
                className={`flex h-full flex-col ${
                  revoque ? "opacity-70" : ""
                }`}
              >
                {/* Filet or en tête : la carte doit se lire comme un
                    document, pas comme une ligne de liste. */}
                <div className="flex items-start justify-between gap-3">
                  <p className="text-xs font-medium text-slate-400">
                    Elite Academy
                  </p>
                  <Etiquette ton={revoque ? "alerte" : "succes"}>
                    {CERT_STATUS_LABELS[c.status] ?? c.status}
                  </Etiquette>
                </div>

                <h3 className="mt-3 font-display text-base font-semibold text-brand-800">
                  {CERT_TYPE_LABELS[c.certificate_type] ?? c.certificate_type}
                </h3>
                <p className="mt-1 text-sm text-slate-600">{course?.title}</p>

                <div className="mt-auto pt-5">
                  <div className="h-px w-full bg-sand-200" />
                  <p className="mt-3 font-mono text-xs font-semibold tracking-[0.1em] text-slate-600">
                    {c.verification_code}
                  </p>
                  <p className="mt-1 text-xs text-slate-400">
                    Délivré le{" "}
                    {new Date(c.issued_at).toLocaleDateString("fr-FR", {
                      day: "numeric",
                      month: "long",
                      year: "numeric",
                    })}
                  </p>
                </div>
              </PanneauLien>
            );
          })}
        </div>
        </section>
      )}

      {/* Les deux sortes de documents, en une ligne chacune. */}
      <dl className="mt-10 grid gap-4 border-t border-sand-200 pt-6 text-sm sm:grid-cols-2">
        <div>
          <dt className="font-medium text-ink-900">Attestation de complétion</dt>
          <dd className="mt-1 text-slate-600">Vous la générez vous-même dès qu&apos;une formation est terminée.</dd>
        </div>
        <div>
          <dt className="font-medium text-ink-900">Certificat de réussite</dt>
          <dd className="mt-1 text-slate-600">Délivré par votre formateur, qui atteste votre niveau.</dd>
        </div>
      </dl>
    </div>
  );
}
