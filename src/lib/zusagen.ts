/**
 * „Ich kümmere mich“ / „In moovin erledigt“ per Klick (Livetest 09.12.2026, Entscheidung Fabian).
 *
 * Der KI-Entwurf bleibt eine Wegweisung in die Selbstbedienung (Link in der Einladungsmail, Login, Exposé). Will der AM sich
 * selbst kümmern oder hat er es schon in moovin erledigt, wählt er die passende Variante: Die Sätze, die den Absender in die
 * Selbstbedienung schicken oder etwas ausschließen („können wir nicht zusagen“), fallen weg, ein fester Satz kommt hinzu.
 * Kein zweiter KI-Aufruf. Beim Senden entsteht bei „Ich kümmere mich“ eine Aufgabe für den AM, bei „In moovin erledigt“ eine Notiz.
 *
 * Reine Funktionen (auch im Browser) – geprüft in `tests/verlauf.ts`.
 */

export type ZusageKey = "weitergeleitet" | "neuer_termin" | "rueckruf" | "termin_abgesagt" | "termin_bestaetigt" | "unterlagen_abgelegt" | "bewerbung_storniert";
export type ZusageGruppe = "kuemmern" | "erledigt";

type Zusage = {
  key: ZusageKey;
  gruppe: ZusageGruppe;
  label: string;
  satz: { de: string; en: string };
  /** „Ich kümmere mich“: Text der Aufgabe für den AM */
  aufgabe?: string;
  /** „In moovin erledigt“: Text der Notiz am Ticket */
  notiz?: string;
  /** Vorgeschlagene Aktion, die damit erledigt ist (Häkchen wird abgewählt) */
  aktion?: string;
  /** Zusätzlich zu streichende Sätze */
  weg?: RegExp[];
};

// Sätze, die in die Selbstbedienung schicken oder etwas ausschließen – passen nicht mehr, wenn wir uns kümmern
const WEGWEISUNG: RegExp[] = [
  /\bLink (in|aus) (Ihrer|der|dieser) (Einladungsmail|Einladung|E-Mail)/i,
  /^Nur so wird/i,
  /\b(können|könnten) wir\b[^.!?]*\bnicht (zusagen|garantieren|versichern|zusenden|anbieten)/i,
  /\bnicht garantier(en|t)\b/i,
  /\bkeinen (neuen|früheren) Termin (abstimmen|anbieten)\b/i,
  /^Sie werden per Mail informiert, sobald es neue Besichtigungen gibt/i,
  /\b(künftigen|etwaigen) (Terminen|Folgeterminen)\b/i,
  /^Falls Sie das bereits getan haben/i,
  /\bkeine (verlässliche )?Auskunft geben\b/i,
  /^Wenn Sie eine konkrete Frage haben/i,
  /\blink in your invitation\b/i,
  /^Only this way\b/i,
  /\b(cannot|can't|can not) (promise|guarantee|confirm|offer)\b/i,
  /\bfuture (appointments|viewings)\b/i,
  /\bcannot arrange a new appointment\b/i,
  /^You will be informed by email as soon as there are new viewings/i,
  /^If you have already done (so|this)/i,
];

export const ZUSAGEN: Zusage[] = [
  {
    key: "weitergeleitet", gruppe: "kuemmern", label: "Anliegen intern weitergeleitet",
    satz: { de: "Ich habe Ihr Anliegen intern weitergeleitet.", en: "I have forwarded your request internally." },
    aufgabe: "Anliegen klären – in der Antwort „intern weitergeleitet“ zugesagt",
    weg: [/\bin den moovin Mails verlinkt\b/i, /\bfinden Sie im (Exposé|Inserat)/i, /\blinked in the moovin emails\b/i],
  },
  {
    key: "neuer_termin", gruppe: "kuemmern", label: "Neuen Termin schicken",
    satz: { de: "Wir lassen Ihnen einen neuen Termin zukommen.", en: "We will send you a new appointment." },
    aufgabe: "Neuen Besichtigungstermin schicken – in der Antwort zugesagt",
  },
  {
    key: "rueckruf", gruppe: "kuemmern", label: "Rückruf",
    satz: { de: "Wir rufen Sie zurück.", en: "We will call you back." },
    aufgabe: "Rückruf – in der Antwort zugesagt",
    weg: [/\bRückruf\b/i, /\bcall(back| you back)\b/i, /\bin den moovin Mails verlinkt\b/i, /\bfinden Sie im (Exposé|Inserat)/i],
  },
  {
    key: "termin_abgesagt", gruppe: "erledigt", label: "Termin in moovin abgesagt",
    satz: { de: "Wir haben den Termin für Sie abgesagt.", en: "We have cancelled the appointment for you." },
    notiz: "In moovin erledigt (laut Antwort): Termin abgesagt.", aktion: "termin_absagen",
  },
  {
    key: "termin_bestaetigt", gruppe: "erledigt", label: "Teilnahme in moovin bestätigt",
    satz: { de: "Wir haben Ihre Teilnahme am Termin für Sie bestätigt.", en: "We have confirmed your attendance for you." },
    notiz: "In moovin erledigt (laut Antwort): Teilnahme am Termin bestätigt.", aktion: "termin_bestaetigen",
    weg: [/^Sollte es danach weiterhin nicht funktionieren/i, /^If it still does not work/i],
  },
  {
    key: "unterlagen_abgelegt", gruppe: "erledigt", label: "Unterlagen im Profil abgelegt",
    satz: { de: "Wir haben Ihre Unterlagen in Ihrem moovin Profil abgelegt.", en: "We have added your documents to your moovin profile." },
    notiz: "In moovin erledigt (laut Antwort): Unterlagen im Profil abgelegt.", aktion: "dokumente_ablegen",
    weg: [/\bBitte laden Sie Ihre Unterlagen\b/i, /\bplease upload your documents\b/i],
  },
  {
    key: "bewerbung_storniert", gruppe: "erledigt", label: "Bewerbung in moovin storniert",
    satz: { de: "Wir haben Ihre Bewerbung storniert.", en: "We have withdrawn your application." },
    notiz: "In moovin erledigt (laut Antwort): Bewerbung storniert.", aktion: "interesse_setzen",
    weg: [/„Nein, kein Interesse“|"Nein, kein Interesse"/i, /\bRückzug\b/i, /\bwithdrawal\b/i],
  },
];

export function zusage(key: string): Zusage | null {
  return ZUSAGEN.find((z) => z.key === key) ?? null;
}

const CLOSING = /^(Viele Grüße|Mit freundlichen Grüßen|Freundliche Grüße|Beste Grüße|Kind regards|Best regards|Regards)\b/i;
const SALUTATION = /^(Guten Tag|Hallo|Sehr geehrte|Liebe|Dear|Hello|Hi)\b[^\n]*,\s*$/i;
// Abkürzungen und Ordnungszahlen, nach denen kein Satz endet („z. B.“, „11. Dezember“, „Str. 3“)
const NO_END = /(^|[\s(])(z|B|bzw|ca|Nr|Str|Prof|Dr|St|ggf|inkl|evtl|u|a|d|h|vgl|Tel|Mo|Di|Mi|Do|Fr|Sa|So|\d{1,2})$/;

/**
 * Sätze einer Zeile, jeweils mit dem folgenden Leerraum – aneinandergehängt ergeben sie wieder genau die Zeile.
 * Satzende ist nur Satzzeichen + Leerraum; Links, Mailadressen und Daten („10.12.2026“) bleiben deshalb ganz.
 */
export function sentences(line: string): string[] {
  const out: string[] = [];
  let start = 0;
  for (const m of line.matchAll(/[.!?]+["“”»)]*\s+/g)) {
    const end = (m.index ?? 0) + m[0].length;
    const before = line.slice(start, m.index ?? 0);
    if (m[0].startsWith(".") && NO_END.test(before)) continue;
    out.push(line.slice(start, end));
    start = end;
  }
  if (start < line.length) out.push(line.slice(start));
  return out;
}

/** Sprache des Entwurfs an Anrede und Gruß (englische Entwürfe: „Dear …“/„Hello,“ und „Kind regards“) */
export function draftLanguage(text: string): "de" | "en" {
  return /^\s*(Dear|Hello|Hi)\b/i.test(text) || /\n(Kind|Best) regards\b/i.test(text) ? "en" : "de";
}

/** Text mit gewählter Variante: Wegweisung raus, fester Satz als eigener Absatz nach dem ersten Absatz */
export function applyZusage(text: string, key: ZusageKey, lang?: string | null): string {
  const z = zusage(key);
  if (!z) return text;
  const en = (lang ?? draftLanguage(text)).toLowerCase().startsWith("en");
  const drop = [...WEGWEISUNG, ...(z.weg ?? [])];
  const paras = text.replace(/\r\n/g, "\n").split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
  const head: string[] = [];
  const tail: string[] = [];
  let body = paras;
  if (body.length && SALUTATION.test(body[0].split("\n")[0]) && !body[0].includes("\n")) { head.push(body[0]); body = body.slice(1); }
  const closeAt = body.findIndex((p) => CLOSING.test(p));
  if (closeAt >= 0) { tail.push(...body.slice(closeAt)); body = body.slice(0, closeAt); }
  const kept = body
    .map((p) => p.split("\n").map((line) => sentences(line).filter((s) => !drop.some((re) => re.test(s.trim()))).join("").trim()).filter(Boolean).join("\n"))
    .filter((p) => p.trim());
  const satz = en ? z.satz.en : z.satz.de;
  const at = kept.length ? 1 : 0;
  const out = [...head, ...kept.slice(0, at), satz, ...kept.slice(at), ...tail];
  return out.join("\n\n");
}
