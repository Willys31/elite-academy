import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getCurrentUser } from "@/lib/auth/profile";
import { activeMemberships, isEliteAdmin } from "@/lib/auth/roles";
import { porteeValide, type Portee } from "@/lib/partage/visibilite";
import { meetConfigure } from "@/lib/sessions/meet";
import { Retour } from "@/components/app";
import { VueSessions, type SessionListee } from "./VueSessions";

export const metadata: Metadata = { title: "Sessions" };

/** Une relation Supabase arrive en objet ou en tableau selon la requête. */
function un<T>(v: T | T[] | null | undefined): T | null {
  return Array.isArray(v) ? (v[0] ?? null) : (v ?? null);
}

export default async function SessionsPage({
  searchParams,
}: {
  searchParams: Promise<{ supprimee?: string; portee?: string; nouvelle?: string }>;
}) {
  const user = await getCurrentUser();
  if (!user) redirect("/connexion");
  const params = await searchParams;
  const filtrePortee = porteeValide(params.portee) ? (params.portee as Portee) : null;

  const actives = activeMemberships(user.memberships);
  const elite = isEliteAdmin(user.memberships);
  let orgsAnimation = actives
    .filter((m) => ["admin", "designer", "trainer"].includes(m.role))
    .map((m) => ({ id: m.organization_id, name: m.organization?.name ?? "Organisation" }));

  const supabase = await createClient();
  if (elite) {
    const { data } = await supabase.from("organizations").select("id, name").order("name");
    orgsAnimation = data ?? orgsAnimation;
  }
  const animateur = orgsAnimation.length > 0;

  const [{ data: sessions }, { data: formations }] = await Promise.all([
    supabase
      .from("live_sessions")
      .select(
        "id, title, session_code, status, starts_at, ends_at, location, mode, visibility_scope, created_at, trainer_id, course:courses(title), organization:organizations(name)"
      )
      .order("created_at", { ascending: false })
      .limit(50),
    animateur
      ? supabase.from("courses").select("id, title, organization_id").eq("status", "published").order("title")
      : Promise.resolve({ data: [] as Array<{ id: string; title: string }> }),
  ]);

  const listees: SessionListee[] = (sessions ?? []).map((s) => {
    const estAnimateur = s.trainer_id === user.id || animateur;
    return {
      id: s.id as string,
      titre: s.title as string,
      code: s.session_code as string,
      statut: s.status as string,
      debut: (s.starts_at as string | null) ?? null,
      fin: (s.ends_at as string | null) ?? null,
      lieu: (s.location as string | null) ?? null,
      mode: (s.mode as string | null) ?? null,
      portee: ((s.visibility_scope as Portee | null) ?? "organization") as Portee,
      formation: (un(s.course as { title?: string } | { title?: string }[] | null)?.title as string | undefined) ?? null,
      organisation: (un(s.organization as { name?: string } | { name?: string }[] | null)?.name as string | undefined) ?? null,
      lien: estAnimateur ? `/sessions/${s.id}` : `/sessions/${s.id}/participer`,
    };
  });

  return (
    <div>
      <Retour href="/accueil" />
      <VueSessions
        animateur={animateur}
        sessions={listees}
        filtrePortee={filtrePortee}
        supprimee={Boolean(params.supprimee)}
        nouvelle={params.nouvelle === "1"}
        organisations={orgsAnimation}
        formations={(formations ?? []).map((f) => ({ id: f.id as string, title: f.title as string }))}
        meetAuto={meetConfigure()}
      />
    </div>
  );
}
