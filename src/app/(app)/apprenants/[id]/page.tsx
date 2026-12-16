import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getCurrentUser } from "@/lib/auth/profile";
import { encadreUneOrganisation } from "@/lib/auth/roles";
import { NIVEAU_CALCULE_LABELS } from "@/lib/courses/progression";
import { perimetreEncadrement } from "@/lib/apprenants/perimetre";
import { resumerApprenants } from "@/lib/apprenants/donnees";
import { avancement, joursDepuis, lienAppel, lienWhatsApp, tonGravite } from "@/lib/apprenants/suivi";
import { bandeDeBlocage, TYPE_BLOCAGE_LABELS, type TypeBlocage } from "@/lib/tutorat/blocage";
import { BASE_BOUTON, BOUTON_PRINCIPAL, BOUTON_SOBRE } from "@/components/ui";
import { Icone } from "@/components/icons";
import { Onglets } from "@/components/mobile";
import { CransMaitrise, EcranTitre, Etiquette, Jauge, Panneau, Retour, SectionTitre, Vide } from "@/components/app";

export const metadata: Metadata = { title: "Fiche apprenant" };

const STATUT_INSCRIPTION: Record<string, string> = {
  active: "En cours",
  completed: "Terminée",
  suspended: "Suspendue",
};

const STATUT_PRESENCE: Record<string, { libelle: string; ton: "succes" | "or" | "alerte" | "neutre" }> = {
  present: { libelle: "Présent", ton: "succes" },
  partial: { libelle: "Partiel", ton: "or" },
  late: { libelle: "En retard", ton: "or" },
  left_early: { libelle: "Parti en avance", ton: "or" },
  absent: { libelle: "Absent", ton: "alerte" },
};

const DATE = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short", year: "numeric" });
const formaterDate = (d: string | null) => (d ? DATE.format(new Date(d)) : "—");

/**
 * Fiche d'un apprenant, vue par son formateur : de quoi le joindre, ce
 * qui coince, puis le détail de sa progression (formations,
 * compétences, derniers résultats, séances).
 *
 * L'accès est vérifié deux fois : l'apprenant doit relever du
 * périmètre de l'encadrant (sinon 404, sans dire s'il existe), et la
 * RLS ne laisse lire que ce que l'encadrant a le droit de voir. Le
 * téléphone n'est lisible que via `encadre_apprenant` (migration 0027).
 */
export default async function FicheApprenantPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user) redirect("/connexion");
  if (!encadreUneOrganisation(user.memberships)) notFound();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();

  const supabase = await createClient();
  const perimetre = await perimetreEncadrement(supabase, user, id);
  if (!perimetre.apprenants.includes(id)) notFound();

  const idsFormations = [...new Set(perimetre.inscriptions.map((i) => i.course_id))];
  const idsSessions = [...new Set(perimetre.participations.map((p) => p.session_id))];

  const [[resume], { data: profil }, contact, { data: competences }, { data: tentatives }, { data: seances }] =
    await Promise.all([
      resumerApprenants(supabase, perimetre),
      supabase.from("profiles").select("full_name, email, created_at").eq("id", id).maybeSingle(),
      supabase.from("profile_contacts").select("phone").eq("user_id", id).maybeSingle(),
      idsFormations.length > 0
        ? supabase
            .from("progress_records")
            .select("course_id, mastery_level, score, updated_at, competency:competencies(id, name, domain)")
            .eq("user_id", id)
            .in("course_id", idsFormations)
            .not("competency_id", "is", null)
            .order("score", { ascending: true, nullsFirst: true })
        : Promise.resolve({ data: [] as Array<Record<string, unknown>> }),
      supabase
        .from("attempts")
        .select("id, score, status, submitted_at, activity:activities(title)")
        .eq("user_id", id)
        .not("submitted_at", "is", null)
        .order("submitted_at", { ascending: false })
        .limit(12),
      idsSessions.length > 0
        ? supabase
            .from("session_participants")
            .select("presence_status, joined_at, session:live_sessions(id, title, starts_at, status)")
            .eq("user_id", id)
            .in("session_id", idsSessions)
        : Promise.resolve({ data: [] as Array<Record<string, unknown>> }),
    ]);

  if (!resume) notFound();
  // Table absente (migration 0027 non appliquée) : la fiche reste utilisable.
  const telephone = contact.error ? null : ((contact.data?.phone as string | null) ?? null);
  const appel = lienAppel(telephone);
  const whatsapp = lienWhatsApp(telephone);
  const nom = (profil?.full_name as string) || resume.nom;
  const email = (profil?.email as string) || resume.email;
  const ecart = joursDepuis(resume.donnees.derniereActivite);

  const titresFormations = new Map([...perimetre.formations.values()].map((f) => [f.id, f.titre]));
  const listeCompetences = (competences ?? []).map((c) => {
    const comp = Array.isArray(c.competency) ? c.competency[0] : c.competency;
    return {
      cle: `${c.course_id}-${(comp as { id?: string } | null)?.id ?? ""}`,
      nom: ((comp as { name?: string } | null)?.name as string) ?? "Compétence",
      formation: titresFormations.get(c.course_id as string) ?? "",
      niveau: (c.mastery_level as string | null) ?? null,
      score: c.score === null || c.score === undefined ? null : Number(c.score),
    };
  });
  const listeSeances = (seances ?? [])
    .map((p) => {
      const s = Array.isArray(p.session) ? p.session[0] : p.session;
      return {
        id: (s as { id?: string } | null)?.id ?? "",
        titre: ((s as { title?: string } | null)?.title as string) ?? "Séance",
        date: ((s as { starts_at?: string } | null)?.starts_at as string) ?? (p.joined_at as string) ?? null,
        presence: (p.presence_status as string | null) ?? null,
      };
    })
    .sort((a, b) => (b.date ?? "").localeCompare(a.date ?? ""));

  return (
    <div className="max-w-5xl">
      <Retour href="/apprenants" historique={false}>
        Mes apprenants
      </Retour>
      <EcranTitre
        eyebrow="Fiche apprenant"
        intro={`Inscrit sur la plateforme depuis le ${formaterDate((profil?.created_at as string) ?? null)} · ${
          ecart === null ? "aucune activité enregistrée" : ecart === 0 ? "actif aujourd'hui" : `dernière activité il y a ${ecart} jour${ecart > 1 ? "s" : ""}`
        }.`}
      >
        {nom}
      </EcranTitre>

      <div className="grid gap-6 lg:grid-cols-[1fr_1.4fr]">
        {/* ---------- Joindre ---------- */}
        <Panneau>
          <SectionTitre>Joindre l&apos;apprenant</SectionTitre>
          <dl className="space-y-2 text-sm">
            <div className="flex flex-wrap gap-x-2">
              <dt className="text-slate-500">Téléphone :</dt>
              <dd className="font-medium text-ink-900 tabular-nums">{telephone ?? "non renseigné"}</dd>
            </div>
            <div className="flex flex-wrap gap-x-2">
              <dt className="text-slate-500">E-mail :</dt>
              <dd className="break-all font-medium text-ink-900">{email || "—"}</dd>
            </div>
          </dl>
          <div className="mt-4 flex flex-wrap gap-2">
            {appel ? (
              <a href={appel} className={`${BASE_BOUTON} ${BOUTON_PRINCIPAL}`}>
                <Icone nom="telephone" className="size-4" />
                Appeler
              </a>
            ) : null}
            {whatsapp ? (
              <a href={whatsapp} target="_blank" rel="noopener noreferrer" className={`${BASE_BOUTON} ${BOUTON_SOBRE}`}>
                WhatsApp
              </a>
            ) : null}
            {email ? (
              <a href={`mailto:${email}`} className={`${BASE_BOUTON} ${BOUTON_SOBRE}`}>
                <Icone nom="courriel" className="size-4" />
                E-mail
              </a>
            ) : null}
          </div>
          {!telephone ? (
            <p className="mt-3 text-xs leading-relaxed text-slate-500">
              L&apos;apprenant n&apos;a pas encore indiqué son numéro. Il peut l&apos;ajouter dans
              « Mon profil » ; seuls ses formateurs et responsables le voient.
            </p>
          ) : null}
        </Panneau>

        {/* ---------- Ce qui coince ---------- */}
        <Panneau ton={resume.signaux.some((s) => s.gravite === 3) ? "or" : "papier"}>
          <SectionTitre>Ce qui coince</SectionTitre>
          {resume.signaux.length === 0 ? (
            <p className="text-sm leading-relaxed text-slate-600">
              Rien à signaler : l&apos;apprenant avance régulièrement et ses résultats sont corrects.
            </p>
          ) : (
            <ul className="space-y-3">
              {resume.signaux.map((s) => (
                <li key={s.cle} className="flex items-start gap-3">
                  <Etiquette ton={tonGravite(s.gravite)}>{s.titre}</Etiquette>
                  <p className="min-w-0 text-sm leading-relaxed text-slate-700">{s.detail}</p>
                </li>
              ))}
            </ul>
          )}
          {resume.donnees.blocages.length > 0 ? (
            <div className="mt-5 border-t border-sand-200 pt-4">
              <p className="micro-titre">À aborder pendant l&apos;appel</p>
              <ul className="mt-3 space-y-3">
                {resume.donnees.blocages.map((b) => (
                  <li key={b.competence} className="text-sm">
                    <p className="font-medium text-ink-900">
                      {b.competence}{" "}
                      <span className="font-normal text-slate-500">· {bandeDeBlocage(b.score).libelle.toLowerCase()}</span>
                    </p>
                    {b.types.length > 0 ? (
                      <p className="mt-0.5 text-slate-600">
                        Nature du blocage :{" "}
                        {b.types.map((t) => TYPE_BLOCAGE_LABELS[t as TypeBlocage] ?? t).join(", ").toLowerCase()}.
                      </p>
                    ) : null}
                    <p className="mt-0.5 text-slate-600">{bandeDeBlocage(b.score).action}</p>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </Panneau>
      </div>

      <Onglets
        className="mt-6 lg:mt-8"
        libelle="Progression de l'apprenant"
        partout
        onglets={[
          {
            id: "formations",
            libelle: "Formations",
            compte: resume.donnees.inscriptions.length,
            contenu:
              resume.donnees.inscriptions.length === 0 ? (
                <Vide titre="Aucune formation" texte="Cet apprenant vous est rattaché par une séance, sans inscription à l'une de vos formations." />
              ) : (
                <Panneau flush>
                  <ul className="divide-y divide-sand-200">
                    {resume.donnees.inscriptions.map((i) => {
                      const pct = avancement(i);
                      return (
                        <li key={i.courseId} className="px-5 py-4">
                          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
                            <p className="font-medium text-ink-900">{i.titre}</p>
                            <Etiquette ton={i.statut === "completed" ? "succes" : i.statut === "suspended" ? "alerte" : "neutre"}>
                              {STATUT_INSCRIPTION[i.statut] ?? i.statut}
                            </Etiquette>
                          </div>
                          <div className="mt-3 max-w-md">
                            <Jauge
                              pourcent={pct}
                              libelle={`${i.leconsTerminees} leçon${i.leconsTerminees > 1 ? "s" : ""} terminée${i.leconsTerminees > 1 ? "s" : ""} sur ${i.totalLecons} · ${pct} % · inscrit le ${formaterDate(i.inscritLe)}`}
                            />
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                </Panneau>
              ),
          },
          {
            id: "competences",
            libelle: "Compétences",
            compte: listeCompetences.length,
            contenu:
              listeCompetences.length === 0 ? (
                <Vide titre="Aucune compétence évaluée" texte="Les niveaux apparaissent dès que l'apprenant répond aux QCM et activités de ses formations." />
              ) : (
                <Panneau flush>
                  <ul className="divide-y divide-sand-200">
                    {listeCompetences.map((c) => (
                      <li key={c.cle} className="flex items-center justify-between gap-4 px-5 py-3">
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium text-ink-900">{c.nom}</p>
                          <p className="truncate text-xs text-slate-500">
                            {c.formation}
                            {c.niveau ? ` · ${NIVEAU_CALCULE_LABELS[c.niveau as keyof typeof NIVEAU_CALCULE_LABELS] ?? c.niveau}` : " · en cours d'acquisition"}
                          </p>
                        </div>
                        <div className="flex shrink-0 items-center gap-3">
                          {c.score !== null ? (
                            <span className={`text-sm font-semibold tabular-nums ${c.score < 50 ? "text-red-700" : "text-ink-900"}`}>
                              {Math.round(c.score)} %
                            </span>
                          ) : null}
                          <CransMaitrise niveau={c.niveau} />
                        </div>
                      </li>
                    ))}
                  </ul>
                </Panneau>
              ),
          },
          {
            id: "resultats",
            libelle: "Derniers résultats",
            compte: (tentatives ?? []).length,
            contenu:
              (tentatives ?? []).length === 0 ? (
                <Vide titre="Aucun résultat" texte="L'apprenant n'a encore envoyé aucune réponse." />
              ) : (
                <Panneau flush>
                  <ul className="divide-y divide-sand-200">
                    {(tentatives ?? []).map((t) => {
                      const act = Array.isArray(t.activity) ? t.activity[0] : t.activity;
                      const score = t.score === null ? null : Number(t.score);
                      return (
                        <li key={t.id as string} className="flex items-center justify-between gap-4 px-5 py-3">
                          <div className="min-w-0">
                            <p className="truncate text-sm font-medium text-ink-900">{(act?.title as string) ?? "Activité"}</p>
                            <p className="text-xs text-slate-500">{formaterDate(t.submitted_at as string)}</p>
                          </div>
                          {t.status === "pending_review" ? (
                            <Etiquette>À corriger</Etiquette>
                          ) : score !== null ? (
                            <Etiquette ton={score < 50 ? "alerte" : score < 75 ? "neutre" : "succes"}>{Math.round(score)} %</Etiquette>
                          ) : (
                            <Etiquette>Sans note</Etiquette>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                </Panneau>
              ),
          },
          {
            id: "seances",
            libelle: "Séances",
            compte: listeSeances.length,
            contenu:
              listeSeances.length === 0 ? (
                <Vide titre="Aucune séance" texte="L'apprenant n'a rejoint aucune de vos séances en direct." />
              ) : (
                <Panneau flush>
                  <ul className="divide-y divide-sand-200">
                    {listeSeances.map((s) => {
                      const statut = s.presence ? STATUT_PRESENCE[s.presence] : null;
                      return (
                        <li key={s.id} className="flex items-center justify-between gap-4 px-5 py-3">
                          <div className="min-w-0">
                            <p className="truncate text-sm font-medium text-ink-900">{s.titre}</p>
                            <p className="text-xs text-slate-500">{formaterDate(s.date)}</p>
                          </div>
                          <Etiquette ton={statut?.ton ?? "neutre"}>{statut?.libelle ?? "En cours"}</Etiquette>
                        </li>
                      );
                    })}
                  </ul>
                </Panneau>
              ),
          },
        ]}
      />
    </div>
  );
}
