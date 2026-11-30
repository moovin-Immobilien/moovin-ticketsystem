import type { InboundMail } from "./parse";

/** Kolleginnen/Kollegen (keine reinen Systemadressen): Weiterleitungen an mieter@ werden ausgepackt. */
export const COLLEAGUE_SENDER = /@moovin\.de$/i;
const SYSTEM_LOCAL = /^(no-?reply|noreply|mailer-daemon|postmaster|bounce)/i;

const HEADER_LINE = /^\s*>?\s*\**\s*(Von|From|De)\s*\**\s*:\s*(.*)$/i;
const FOLLOW_LINE = /^\s*>?\s*\**\s*(Gesendet|Sent|Date|Datum|An|To|Cc|CC|Betreff|Subject|Envoyé|À|Objet|Antwort an|Reply-To)\s*\**\s*:/i;
const EMAIL = /([\w.+-]+@[\w-]+(?:\.[\w-]+)+)/;

export type Unwrapped = { fromEmail: string; fromName: string; subject: string; text: string; forwardedBy: string; /** Begleittext des Kollegen über dem zitierten Kopf */ note: string };

/**
 * Weitergeleitete Interessenten-Mail eines Kollegen (WG:/Fwd:) auspacken: Absender, Name, Betreff und Text der
 * Original-Mail werden aus dem zitierten Kopf („Von: Name <adresse>“) gelesen. Die Antwort geht dann an den Interessenten.
 * Liefert null, wenn der Absender kein Kollege ist oder kein weitergeleiteter Kopf mit externer Adresse gefunden wird.
 */
export function unwrapForward(mail: InboundMail): Unwrapped | null {
  if (!COLLEAGUE_SENDER.test(mail.fromEmail) || SYSTEM_LOCAL.test(mail.fromEmail)) return null;
  const lines = mail.text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(HEADER_LINE);
    if (!m) continue;
    const em = m[2].match(EMAIL);
    if (!em) continue;
    const fromEmail = em[1].toLowerCase();
    if (COLLEAGUE_SENDER.test(fromEmail)) continue; // Weiterleitung einer internen Mail → keine Interessenten-Mail
    const fromName = m[2].replace(EMAIL, "").replace(/mailto:|[<>"„“'\[\]()]/g, "").replace(/\s+/g, " ").trim();
    // Kopfblock überspringen (Gesendet/An/Betreff …) bis zur ersten Leerzeile bzw. ersten Nicht-Kopfzeile
    let j = i + 1;
    while (j < lines.length && (FOLLOW_LINE.test(lines[j]) || lines[j].trim() === "")) {
      if (lines[j].trim() === "" && !(j + 1 < lines.length && FOLLOW_LINE.test(lines[j + 1]))) { j++; break; }
      j++;
    }
    const text = lines.slice(j).join("\n").replace(/^(\s*>\s?)+/gm, "").trim();
    const subject = mail.subject.replace(/^\s*((wg|fwd?|tr|i)\s*:\s*)+/i, "").trim() || mail.subject;
    const note = lines.slice(0, i).join("\n").replace(/-{3,}.*-{3,}|_{5,}/g, "").trim();
    return { fromEmail, fromName, subject, text: text || mail.text, forwardedBy: mail.fromEmail, note };
  }
  return null;
}
