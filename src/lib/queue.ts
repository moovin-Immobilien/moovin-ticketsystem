import "server-only";
import { sql } from "./db";
import { testSql } from "./auth";

/**
 * „Vorheriges / Nächstes Ticket“ im Ticket: Die Liste ergibt sich aus dem Ticket selbst –
 * ohne AM → Allgemeiner Eingang, sonst „Zu erledigen“ des zuständigen AM (gleiche Reihenfolge wie dort).
 * Steht das Ticket nicht (mehr) in der Liste, z. B. direkt nach dem Senden, führt „Nächstes“ zum ersten offenen Ticket.
 */
export type Neighbors = { label: string; prev: number | null; next: number | null; pos: number | null; total: number };

export async function ticketNeighbors(t: { id: number; assignee_email: string | null; assignee_name: string | null }, showTests: boolean): Promise<Neighbors> {
  const tests = testSql(showTests);
  const rows = t.assignee_email
    ? await sql`select t.id from ticket.tickets t where t.assignee_email = ${t.assignee_email} and t.status in ('neu','in_bearbeitung','entwurf') and ${tests}
        order by case when t.priority = 1 then 0 when t.priority = 2 then 1 when t.priority = 4 then 4 when t.due_at < now() then 2 else 3 end,
                 t.due_at asc nulls last, t.created_at`
    : await sql`select t.id from ticket.tickets t where t.assignee_email is null and t.status not in ('beantwortet','geschlossen') and t.merged_into is null and ${tests}
        order by case when t.due_at < now() then 0 else 1 end, t.due_at nulls last, t.created_at`;
  const ids = rows.map((r) => Number(r.id));
  const label = t.assignee_email ? `Zu erledigen · ${t.assignee_name ?? t.assignee_email}` : "Allgemeiner Eingang";
  const i = ids.indexOf(Number(t.id));
  if (i === -1) return { label, prev: null, next: ids[0] ?? null, pos: null, total: ids.length };
  return { label, prev: i > 0 ? ids[i - 1] : null, next: i < ids.length - 1 ? ids[i + 1] : null, pos: i + 1, total: ids.length };
}
