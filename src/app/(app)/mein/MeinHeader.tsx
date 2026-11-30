import { sql } from "@/lib/db";
import { showTestTickets, testSql, type Agent } from "@/lib/auth";
import { PageHeader } from "@/components/PageHeader";
import { SubTabs } from "@/components/SubTabs";

export const MEIN_TABS = ["todo", "chancen", "aufgaben", "wartet", "auto", "erledigt"] as const;
export type MeinTab = (typeof MEIN_TABS)[number];

// „Erledigt“: von mir beantwortete oder geschlossene Tickets der letzten 30 Tage (nicht automatisch beantwortete – die stehen unter „Automatisch erledigt“)
export const DONE_DAYS = 30;
export const doneByMe = (me: string) => sql`t.status in ('beantwortet','geschlossen') and t.merged_into is null and not t.auto_handled
  and (t.assignee_email = ${me} or exists (select 1 from ticket.messages m where m.ticket_id = t.id and m.direction = 'out' and m.sent_by = ${"am:" + me}))
  and greatest(t.updated_at, coalesce(t.closed_at, t.updated_at)) > now() - make_interval(days => ${DONE_DAYS})`;

/** Kopf von „Mein Bereich“ mit allen Reitern – auch auf der Unterseite „Abwesenheit“, damit man im selben Bereich bleibt. */
export async function MeinHeader({ agent, active }: { agent: Agent; active: MeinTab | "abwesenheit" }) {
  const me = agent.email;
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
    href: `/mein?tab=${key}`, label, count: Number(c[key]), active: active === key,
    testId: key === "chancen" ? "chancen" : `tab-${key}`, countTestId: `count-${key}`, tone,
  });
  return (
    <>
      <PageHeader title="Mein Bereich" sub={agent.name} />
      <SubTabs
        items={[
          tab("todo", "Zu erledigen"),
          tab("chancen", "▲ Chancen", "chance"),
          tab("aufgaben", "Offene Aufgaben"),
          tab("wartet", "Wartet auf Bewerber"),
          tab("auto", "Automatisch erledigt"),
          tab("erledigt", "Erledigt"),
        ]}
        right={{ href: "/abwesenheit", label: c.absent_until ? `Abwesenheit (bis ${c.absent_until.split("-").reverse().join(".")})` : "Abwesenheit", active: active === "abwesenheit", testId: "tab-abwesenheit" }}
      />
    </>
  );
}
