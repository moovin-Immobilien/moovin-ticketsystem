import { sql } from "@/lib/db";
import { showTestTickets, testSql, type Agent } from "@/lib/auth";
import { PageHeader } from "@/components/PageHeader";
import { SubTabs } from "@/components/SubTabs";
import { ColleaguePicker } from "@/components/ColleaguePicker";
import Link from "next/link";

export type Owner = { email: string; name: string };

/** Wessen Bereich wird angezeigt? `?am=` mit der Adresse einer aktiven Kollegin/eines aktiven Kollegen, sonst der eigene. */
export async function resolveOwner(agent: Agent, am: unknown): Promise<Owner> {
  const email = typeof am === "string" ? am.trim().toLowerCase() : "";
  if (!email || email === agent.email) return { email: agent.email, name: agent.name };
  const [o] = await sql`select email, name from ticket.agents where email = ${email} and active`;
  return o ? { email: String(o.email), name: String(o.name) } : { email: agent.email, name: agent.name };
}

export const MEIN_TABS = ["todo", "chancen", "aufgaben", "wartet", "auto", "erledigt"] as const;
export type MeinTab = (typeof MEIN_TABS)[number];

// „Erledigt“: von mir beantwortete oder geschlossene Tickets der letzten 30 Tage (nicht automatisch beantwortete – die stehen unter „Automatisch erledigt“)
export const DONE_DAYS = 30;
export const doneByMe = (me: string) => sql`t.status in ('beantwortet','geschlossen') and t.merged_into is null and not t.auto_handled
  and (t.assignee_email = ${me} or exists (select 1 from ticket.messages m where m.ticket_id = t.id and m.direction = 'out' and m.sent_by = ${"am:" + me}))
  and greatest(t.updated_at, coalesce(t.closed_at, t.updated_at)) > now() - make_interval(days => ${DONE_DAYS})`;

/**
 * Kopf von „Mein Bereich“ mit allen Reitern – auch auf der Unterseite „Abwesenheit“, damit man im selben Bereich bleibt.
 * Mit `owner` zeigt er den Bereich einer Kollegin/eines Kollegen (Vertretung, Unterstützung); Aktionen laufen unter dem eigenen Namen.
 */
export async function MeinHeader({ agent, active, owner }: { agent: Agent; active: MeinTab | "abwesenheit"; owner?: Owner }) {
  const me = owner?.email ?? agent.email;
  const foreign = me !== agent.email;
  const agents = (await sql`select email, name from ticket.agents where active order by name`).map((a) => ({ email: String(a.email), name: String(a.name) }));
  const amParam = foreign ? `&am=${encodeURIComponent(me)}` : "";
  // Testtickets: für AMs standardmäßig ausgeblendet (Schalter „TEST ein/aus“), Admins sehen sie
  const tests = testSql(await showTestTickets(agent));
  const [c] = await sql`
    select
      (select count(*) from ticket.tickets t where t.assignee_email = ${me} and t.status in ('neu','in_bearbeitung','entwurf') and ${tests}) as todo,
      (select count(*) from ticket.tasks k join ticket.tickets t on t.id = k.ticket_id where k.assignee_email = ${me} and k.status = 'offen' and ${tests}) as aufgaben,
      (select count(*) from ticket.tickets t where t.assignee_email = ${me} and t.status = 'wartet' and ${tests}) as wartet,
      (select count(*) from ticket.tickets t where t.assignee_email = ${me} and t.auto_handled and t.reviewed_at is null and t.merged_into is null and ${tests}) as auto,
      (select count(*) from ticket.tickets t where ${doneByMe(me)} and ${tests}) as erledigt,
      (select count(*) from ticket.tickets t where t.assignee_email = ${me} and t.status in ('neu','in_bearbeitung','entwurf') and t.priority = 1 and ${tests})
        + (select count(*) from ticket.tasks k join ticket.tickets t on t.id = k.ticket_id where k.assignee_email = ${me} and k.status = 'offen' and k.priority = 1 and ${tests}) as chancen,
      (select absent_until::text from ticket.agents where email = ${me} and absent_until >= current_date) as absent_until`;

  const tab = (key: MeinTab, label: string, tone?: "chance") => ({
    href: `/mein?tab=${key}${amParam}`, label, count: Number(c[key]), active: active === key,
    testId: key === "chancen" ? "chancen" : `tab-${key}`, countTestId: `count-${key}`, tone,
  });
  return (
    <>
      <PageHeader title="Mein Bereich" sub={foreign ? `Ansicht: ${owner!.name}` : agent.name}>
        <ColleaguePicker current={me} me={agent.email} agents={agents} tab={active === "abwesenheit" ? "todo" : active} />
      </PageHeader>
      {foreign && (
        <p className="rounded-lg bg-sky-50 px-3 py-2 text-sm text-sky-900" data-testid="colleague-banner">
          Du siehst den Bereich von <b>{owner!.name}</b> – z. B. als Vertretung oder zur Unterstützung. Was du hier freigibst oder abhakst, läuft unter deinem Namen.{" "}
          <Link href={`/mein?tab=${active === "abwesenheit" ? "todo" : active}`} className="underline">Zurück zu meinem Bereich</Link>
        </p>
      )}
      <SubTabs
        items={[
          tab("todo", "Zu erledigen"),
          tab("chancen", "▲ Chancen", "chance"),
          tab("aufgaben", "Offene Aufgaben"),
          tab("wartet", "Wartet auf Bewerber"),
          tab("auto", "Automatisch erledigt"),
          tab("erledigt", "Erledigt"),
        ]}
        right={foreign ? undefined : { href: "/abwesenheit", label: c.absent_until ? `Abwesenheit (bis ${c.absent_until.split("-").reverse().join(".")})` : "Abwesenheit", active: active === "abwesenheit", testId: "tab-abwesenheit" }}
      />
    </>
  );
}
