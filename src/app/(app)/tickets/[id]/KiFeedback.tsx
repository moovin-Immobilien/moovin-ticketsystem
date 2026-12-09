// Feld „Feedback zur KI-Antwort“ unter dem Entwurf (Livetest 09.12.2026). Server-Komponente: lädt die bisherigen
// Rückmeldungen zum Ticket selbst und speichert über ein normales Formular (kein JavaScript nötig).
import { sql } from "@/lib/db";
import { fmtLong } from "@/components/ui";
import { draftFeedbackAction } from "./feedback";
import { FEEDBACK_KINDS, feedbackLabel } from "./feedback-kinds";

export async function KiFeedback({ ticketId, draftId }: { ticketId: number; draftId: number | null }) {
  const rows = await sql<{ id: string; kind: string; body: string; agent_email: string; created_at: Date }[]>`
    select id, kind, body, agent_email, created_at from ticket.draft_feedback where ticket_id = ${ticketId} order by created_at asc`;
  return (
    <details className="rounded-lg border border-line bg-canvas px-3 py-2" open={rows.length > 0} data-testid="ki-feedback">
      <summary className="cursor-pointer text-sm font-medium text-navy">
        Feedback zur KI-Antwort{rows.length ? ` (${rows.length})` : ""}
      </summary>
      <div className="mt-2 space-y-2">
        {rows.map((r) => (
          <div key={r.id} className="text-sm bg-white rounded-lg border border-line px-3 py-2">
            <div className="text-xs text-muted">{feedbackLabel(r.kind)} · {r.agent_email.replace(/@.*/, "")} · {fmtLong(r.created_at)}</div>
            <p className="whitespace-pre-wrap">{r.body}</p>
          </div>
        ))}
        <form action={draftFeedbackAction.bind(null, ticketId, draftId)} className="space-y-2">
          <select name="kind" className="input text-sm" defaultValue="inhalt_falsch" aria-label="Art der Rückmeldung">
            {FEEDBACK_KINDS.map((k) => <option key={k.key} value={k.key}>{k.label}</option>)}
          </select>
          <textarea name="body" required maxLength={4000} placeholder="Was war falsch, was hätte die KI schreiben sollen?" className="input min-h-16 text-sm" data-testid="ki-feedback-text" />
          <button className="btn-ghost text-xs px-2.5 py-1" data-testid="ki-feedback-save">Feedback speichern</button>
        </form>
      </div>
    </details>
  );
}
