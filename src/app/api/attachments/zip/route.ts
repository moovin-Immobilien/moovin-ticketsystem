import { NextRequest, NextResponse } from "next/server";
import { sql } from "@/lib/db";
import { currentAgent, canSeeTicket } from "@/lib/auth";
import { classifyAttachment, contentDisposition, downloadName } from "@/lib/attachments";
import { uniqueNames, zipSize, zipStream, ZIP_MAX_BYTES, ZIP_MAX_FILES, type ZipEntry } from "@/lib/zip";
import { audit } from "@/lib/audit";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

const text = (status: number, msg: string) =>
  new NextResponse(msg, { status, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } });

const positiveInt = (v: string | null) => (v !== null && /^[1-9]\d{0,14}$/.test(v) ? Number(v) : null);

/**
 * „Alle herunterladen“: alle Anhänge eines Tickets (?ticket=…) oder einer einzelnen Mail daraus (&message=…) als ein
 * ZIP-Archiv. Es gelten dieselben Regeln wie beim Einzel-Download: nur angemeldet, gesperrte Dateitypen bleiben
 * draußen, jeder Abruf steht im Audit-Log. Das Archiv wird gestreamt – es liegt immer nur eine Datei im Speicher.
 */
export async function GET(req: NextRequest) {
  const agent = await currentAgent();
  if (!agent) return text(401, "Bitte anmelden.");
  const ticketId = positiveInt(req.nextUrl.searchParams.get("ticket"));
  const messageParam = req.nextUrl.searchParams.get("message");
  const messageId = positiveInt(messageParam);
  if (!ticketId || (messageParam !== null && !messageId)) return text(404, "Nicht gefunden.");

  const [ticket] = await sql`select id, assignee_email, due_at, status from ticket.tickets where id = ${ticketId}`;
  if (!ticket || !(await canSeeTicket(agent, ticket as never))) return text(404, "Nicht gefunden.");

  const rows = await sql<{ id: string; filename: string; size: number; created_at: Date; head: Buffer | null }[]>`
    select a.id, a.filename, octet_length(a.content) as size, a.created_at, substring(a.content from 1 for 16) as head
    from ticket.attachments a join ticket.messages m on m.id = a.message_id
    where m.ticket_id = ${ticketId} and a.content is not null ${messageId ? sql`and m.id = ${messageId}` : sql``}
    order by m.created_at, a.id`;
  const files = rows.map((r) => ({ ...r, cls: classifyAttachment(r.filename, new Uint8Array(r.head ?? [])) }));
  const allowed = files.filter((f) => f.cls.kind !== "blocked");
  const blocked = files.filter((f) => f.cls.kind === "blocked");
  if (!allowed.length) return text(404, "Keine Anhänge zum Herunterladen.");

  const names = uniqueNames(allowed.map((f) => downloadName(f.filename, f.cls)));
  const entries: ZipEntry[] = allowed.map((f, i) => ({ name: names[i], size: Number(f.size), modified: f.created_at }));
  const total = zipSize(entries);
  if (entries.length > ZIP_MAX_FILES || total > ZIP_MAX_BYTES) return text(413, "Zu viele oder zu große Anhänge für ein Archiv – bitte einzeln herunterladen.");

  await audit(`am:${agent.email}`, "ticket", {
    event: "anhaenge_zip_heruntergeladen", anzahl: allowed.length, attachments: allowed.map((f) => Number(f.id)),
    ...(messageId ? { message: messageId } : {}), ...(blocked.length ? { gesperrt: blocked.map((f) => Number(f.id)) } : {}),
  }, ticketId);

  const parts = zipStream(entries, async (i) => {
    const [row] = await sql<{ content: Buffer | null }[]>`select content from ticket.attachments where id = ${allowed[i].id}`;
    if (!row?.content) throw new Error(`Anhang ${allowed[i].id} ist nicht mehr vorhanden`);
    return row.content;
  });
  const body = new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        const next = await parts.next();
        if (next.done) controller.close();
        else controller.enqueue(next.value);
      } catch (e) {
        console.error("Anhänge-Archiv abgebrochen", e);
        controller.error(e);
      }
    },
    async cancel() {
      await parts.return();
    },
  });

  return new NextResponse(body, {
    status: 200,
    headers: {
      "Content-Type": "application/zip",
      "Content-Length": String(total),
      "Content-Disposition": contentDisposition("attachment", `T-${ticketId}-Anhaenge.zip`),
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, no-store",
      "Cross-Origin-Resource-Policy": "same-origin",
      "Content-Security-Policy": "default-src 'none'; sandbox",
      "Referrer-Policy": "no-referrer",
    },
  });
}
