/**
 * Verlauf unter einer Antwort: die eingehende Mail des Absenders als Zitat (Paket 7, Datenschutz/Löschanfragen).
 * Die Antwort auf eine Löschanfrage geht in Kopie an das Datenschutzteam; damit es ohne Ticketsystem löschen kann,
 * steht die Anfrage (Absender, Datum, Betreff, Text) unter der Signatur – wie beim Antworten in einem Mailprogramm.
 * Reine Funktionen (ohne Server) – geprüft in `tests/paket7.ts`.
 */

export type QuotedMail = { fromName?: string | null; fromEmail: string; date: Date | string; subject?: string | null; text?: string | null };

const MAX = 20_000;
const L = {
  de: { head: "-------- Ursprüngliche Nachricht --------", from: "Von", date: "Datum", subject: "Betreff", none: "(ohne Betreff)" },
  en: { head: "-------- Original message --------", from: "From", date: "Date", subject: "Subject", none: "(no subject)" },
} as const;

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function fmtDate(d: Date | string, lang: "de" | "en") {
  return new Intl.DateTimeFormat(lang === "de" ? "de-DE" : "en-GB", { timeZone: "Europe/Berlin", dateStyle: "full", timeStyle: "short" }).format(new Date(d));
}

/** Zitierte Mail als Text- und HTML-Block (wird unter Antwort und Signatur angehängt). */
export function quoteBlock(q: QuotedMail, lang: "de" | "en"): { text: string; html: string } {
  const t = L[lang];
  const from = q.fromName ? `${q.fromName} <${q.fromEmail}>` : q.fromEmail;
  let body = (q.text ?? "").replace(/\r\n/g, "\n").trim();
  if (body.length > MAX) body = `${body.slice(0, MAX)} …`;
  const head = [t.head, `${t.from}: ${from}`, `${t.date}: ${fmtDate(q.date, lang)}`, `${t.subject}: ${q.subject || t.none}`];
  const text = [...head, "", ...body.split("\n").map((l) => (l ? `> ${l}` : ">"))].join("\n");
  const html = `<div style="font-family:Arial,Helvetica,sans-serif;font-size:13px;line-height:18px;color:#444;margin-top:24px">
${head.map(esc).join("<br>")}
<blockquote style="margin:8px 0 0;padding-left:10px;border-left:2px solid #ccc;color:#444">${esc(body).replace(/\n/g, "<br>")}</blockquote></div>`;
  return { text, html };
}
