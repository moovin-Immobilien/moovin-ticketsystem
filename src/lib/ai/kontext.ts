import "server-only";
import { sql } from "../db";
import { crmObject } from "../crm/objects";
import { quotedMailOf, objektLink, type Zitat, type FrueheresTicket } from "../inbound/zitat";
import type { AgentInput } from "./types";

/**
 * Verlauf, der nicht im Ticket-Verlauf steht (Livetest 09.12.2026): zitierte Mail aus dem alten Postfach oder von Kollegen,
 * frühere Tickets derselben Absenderadresse und der direkte Link zum Inserat. Schlägt etwas fehl, läuft die Analyse ohne weiter.
 */
export type Kontext = {
  zitat: Zitat | null;
  fruehere: FrueheresTicket[];
  /** Link zum Inserat des erkannten bzw. zugeordneten Objekts (nur moovin-IDs von Objekten in Vermarktung) */
  inserat: { objectId: string; title: string | null; url: string } | null;
};

const EMPTY: Kontext = { zitat: null, fruehere: [], inserat: null };

export async function kontextFor(i: AgentInput): Promise<Kontext> {
  try {
    const [t] = await sql<{ sender_name: string | null; is_test: boolean; object_id: string | null; object_title: string | null }[]>`
      select sender_name, is_test, object_id, object_title from ticket.tickets where id = ${i.ticketId}`;
    if (!t) return EMPTY;
    const msgs = await sql<{ direction: string; body_text: string | null }[]>`
      select direction, body_text from ticket.messages where ticket_id = ${i.ticketId} order by created_at desc, id desc`;
    const newest = msgs.find((m) => m.direction === "in");
    const zitat = newest ? quotedMailOf(newest.body_text ?? "", {
      senderEmail: i.senderEmail, senderName: i.senderName || t.sender_name,
      known: msgs.filter((m) => m !== newest).map((m) => m.body_text ?? ""),
    }) : null;

    // Frühere Tickets derselben Adresse (ohne zusammengeführte, Testtickets nur unter Testtickets)
    const rows = await sql<{ id: string; status: string; created_at: Date; subject: string | null; object_title: string | null; summary: string | null; last_out: string | null; last_out_at: Date | null }[]>`
      select t.id, t.status, t.created_at, t.subject, t.object_title, t.summary, o.body_text as last_out, o.created_at as last_out_at
      from ticket.tickets t
      left join lateral (select body_text, created_at from ticket.messages m where m.ticket_id = t.id and m.direction = 'out'
                         order by m.created_at desc limit 1) o on true
      where t.sender_email = ${i.senderEmail} and t.id <> ${i.ticketId} and t.merged_into is null and t.is_test = ${!!t.is_test}
        and coalesce(t.last_inbound_at, t.created_at) > now() - interval '30 days'
      order by t.created_at desc limit 3`;
    const fruehere: FrueheresTicket[] = rows.map((r) => ({
      id: Number(r.id), status: r.status, createdAt: new Date(r.created_at), subject: r.subject, objectTitle: r.object_title,
      summary: r.summary, lastOut: r.last_out, lastOutAt: r.last_out_at ? new Date(r.last_out_at) : null,
    }));

    // Inserat-Link: erkanntes Objekt, sonst das am Ticket zugeordnete – nur wenn es laut CRM in Vermarktung ist
    let inserat: Kontext["inserat"] = null;
    const objectId = i.crmObject?.object_id ?? t.object_id;
    const url = objektLink(objectId);
    if (url && objectId) {
      const o = await crmObject(objectId);
      if (o?.live && o.active !== false) inserat = { objectId, title: i.crmObject?.title ?? o.title ?? t.object_title, url };
    }
    return { zitat, fruehere, inserat };
  } catch (e) {
    console.error("Kontext für die KI nicht ermittelt", e);
    return EMPTY;
  }
}
