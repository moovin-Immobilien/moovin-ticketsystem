"use server";
// Rückmeldung zur KI-Antwort (Livetest 09.12.2026): Freitext + Art, je Ticket und Entwurf. Ausgewertet wird gesammelt (ticket.draft_feedback).
import { revalidatePath } from "next/cache";
import { sql } from "@/lib/db";
import { requireAgent, canSeeTicket } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { FEEDBACK_KINDS } from "./feedback-kinds";

export async function draftFeedbackAction(ticketId: number, draftId: number | null, form: FormData) {
  const agent = await requireAgent();
  const [t] = await sql`select assignee_email, due_at, status from ticket.tickets where id = ${ticketId}`;
  if (!t || !(await canSeeTicket(agent, t as never))) throw new Error("Kein Zugriff");
  const body = String(form.get("body") ?? "").trim().slice(0, 4000);
  if (!body) return;
  const raw = String(form.get("kind") ?? "sonstiges");
  const kind = FEEDBACK_KINDS.some((k) => k.key === raw) ? raw : "sonstiges";
  // Entwurf muss zum Ticket gehören (sonst ohne Bezug speichern)
  const [d] = draftId ? await sql`select id from ticket.drafts where id = ${draftId} and ticket_id = ${ticketId}` : [];
  await sql`insert into ticket.draft_feedback (ticket_id, draft_id, kind, body, agent_email)
            values (${ticketId}, ${d?.id ?? null}, ${kind}, ${body}, ${agent.email})`;
  await audit(`am:${agent.email}`, "ticket", { event: "ki_feedback", kind, draftId: d?.id ?? null }, ticketId);
  revalidatePath(`/tickets/${ticketId}`);
}
