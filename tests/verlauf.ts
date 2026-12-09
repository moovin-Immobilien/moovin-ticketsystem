// Schnelltest: Verlauf außerhalb des Tickets und „Ich kümmere mich“ / „In moovin erledigt“ (Livetest 09.12.2026).
//
//   npm run test:unit
//
// Alle Namen, Adressen und Texte sind erfunden (Regel 11 in CLAUDE.md); die Mailformate folgen echten Mailprogrammen.

import { splitQuote, quotedMailOf, zitatHint, fruehereTicketsHint, folgemailHint, objektLink } from "../src/lib/inbound/zitat";
import { stripQuoted } from "../src/lib/inbound/parse";
import { applyZusage, sentences, zusage, ZUSAGEN } from "../src/lib/zusagen";

let ok = 0;
const failed: string[] = [];
function check(name: string, fn: () => void) {
  try { fn(); ok++; console.log(`  ✓ ${name}`); } catch (e) { failed.push(name); console.log(`  ✗ ${name}\n      ${(e as Error).message}`); }
}
function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(msg);
}
const q = (text: string, level = 1) => text.split("\n").map((l) => `${">".repeat(level)} ${l}`.trimEnd()).join("\n");
const SENDER = { senderEmail: "max.muster@example.org", senderName: "Max Muster", known: [] as string[] };

console.log("Zitierte Mail, die nicht im Ticket steht");

check("Antwort aus dem alten Postfach (Zoho Desk, Gmail-Kopf umbrochen) → Rolle moovin, Auszug ohne Adressen und Links", () => {
  const body = [
    "Ich warte noch auf Ihre Antwort, bitte melden Sie sich.", "", "Viele Grüße", "Max Muster", "",
    "On Wed, 2 Dec 2026, 21:09 Erika Beispiel, <", "support@beispiel.zohodesk.com> wrote:", "",
    q("Hallo Herr Muster,\n\nvielen Dank für Ihre Unterlagen. Wir prüfen sie und melden uns bis Freitag.\nDetails: https://app.example.org/r/x?token=abc123\nTelefon 040 1234 5678\n\nViele Grüße\nErika Beispiel\n\n---- an Mi, 02 Dez 2026 18:45:41 +0100 * Max Muster <max.muster@example.org> * hat geschrieben ----\n\nHier meine Unterlagen."),
  ].join("\n");
  const z = quotedMailOf(body, SENDER);
  assert(z, "keine zitierte Mail erkannt");
  assert(z.rolle === "moovin", `Rolle ${z.rolle}`);
  assert(/prüfen sie und melden uns bis Freitag/.test(z.auszug), `Auszug: ${z.auszug}`);
  assert(!/https?:|token|@|1234 5678|Hier meine Unterlagen/.test(z.auszug), `Auszug enthält Link, Adresse, Telefon oder die ältere Mail: ${z.auszug}`);
  assert(!/@/.test(z.kopf) && /2 Dec 2026/.test(z.kopf), `Kopf: ${z.kopf}`);
  assert(stripQuoted(body).startsWith("Ich warte noch"), "stripQuoted verändert");
});

check("Eigene frühere Mail an das alte Postfach (Apple Mail, Kopf im Zitat) → Rolle absender", () => {
  const body = [
    "Wann kann ich mit dem Mietvertrag rechnen?", "", "Mit freundlichen Grüßen", "Max Muster", "",
    "> ", "> Am 07.12.2026 um 12:52 schrieb max.muster@example.org:", "> ", "",
    `> ${String.fromCharCode(0xfeff)}`, "> Guten Tag,", "> ", "> ich hatte heute telefonisch Kontakt. Mir wurde gesagt, dass ein Apartment für mich reserviert", "> ist und ein Formular kommt.", "> ",
  ].join("\n");
  const z = quotedMailOf(body, SENDER);
  assert(z?.rolle === "absender", `Rolle ${z?.rolle}`);
  assert(/Apartment für mich reserviert/.test(z.auszug), `Auszug: ${z.auszug}`);
  assert(/zitierte_mail/.test(zitatHint(z)) && /statt erneut danach zu fragen/.test(zitatHint(z)), "Hinweis ohne Regel für eigene Mails");
});

check("Automatische moovin-Mail im Zitat → kein Zitat (läuft über den Bezug)", () => {
  const body = "Ich komme gerne.\n\nmoovin Team (NoReply) <no-reply@moovin.de> schrieb am Mo., 7. Dez. 2026,\n13:02:\n\n" + q("Einladung zum Besichtigungstermin\nLiebe Erika Muster,\n\nes ist soweit: Wir laden Sie herzlich zum Besichtigungstermin ein!");
  assert(quotedMailOf(body, SENDER) === null, "moovin-Mail als Zitat erkannt");
});

check("Unsere eigene Antwort aus dem Ticketsystem im Zitat → kein Zitat (steht im Verlauf)", () => {
  const body = "Ich habe den Termin schon bestätigt.\n\nmoovin Vermietung <mieter@moovin-mail.com> schrieb am Di., 8. Dez. 2026,\n11:36:\n\n" + q("Guten Tag Herr Muster,\n\nbitte bestätigen Sie Ihre Teilnahme über den Link in Ihrer Einladungsmail.");
  assert(quotedMailOf(body, SENDER) === null, "eigene Antwort als Zitat erkannt");
});

check("Zitat einer Mail, die schon im Ticket steht → kein Zitat", () => {
  const first = "Guten Tag,\n\nleider kann ich den Termin am Donnerstag nicht wahrnehmen, gibt es einen anderen?\n\nMax Muster";
  const body = `Hallo, ich warte noch auf Antwort.\n\nAm 09.12.2026 um 00:50 schrieb Max Muster <max.muster@example.org>:\n\n${q(first)}`;
  assert(quotedMailOf(body, { ...SENDER, known: [first] }) === null, "bekannte Mail erneut als Zitat");
  assert(quotedMailOf(body, SENDER)?.rolle === "absender", "ohne Ticket-Kenntnis nicht erkannt");
});

check("Mail ohne Zitat und Zitat nur aus einem Kopf → nichts", () => {
  assert(quotedMailOf("Ich möchte gerne einen Termin.", SENDER) === null, "Zitat ohne Zitat");
  assert(splitQuote("Nur Text\nohne Zitat") === null, "splitQuote ohne Zitat");
  const onlyHeader = "Danke.\n\nOn Tue 8. Dec 2026 at 16:08, Max Muster <max.muster@example.org> wrote:\n\n> On Wed 2. Dec 2026 at 08:53, Erika <erika@example.org>\n> wrote:\n>\n>> Älterer Text, der nicht zur obersten Mail gehört und lang genug ist.";
  assert(quotedMailOf(onlyHeader, SENDER) === null, "Kopf ohne Text als Zitat erkannt");
});

check("Outlook-Kopf („Von: … Gesendet: … Betreff:“) → Rolle moovin bei moovin-Adresse", () => {
  const body = "Gibt es schon Neuigkeiten?\n\nVon: Erika Beispiel <erika.beispiel@moovin.de>\nGesendet: Montag, 7. Dezember 2026 10:00\nAn: max.muster@example.org\nBetreff: Ihre Anfrage\n\nGuten Tag Herr Muster, ich kläre das mit dem Eigentümer und gebe Ihnen bis Mittwoch Bescheid.\n\nViele Grüße\nErika Beispiel";
  const z = quotedMailOf(body, SENDER);
  assert(z?.rolle === "moovin", `Rolle ${z?.rolle}`);
  assert(/kläre das mit dem Eigentümer/.test(z.auszug) && !/Betreff|Gesendet/.test(z.auszug), `Auszug: ${z.auszug}`);
});

console.log("Frühere Tickets, Folgemail, Inserat-Link");

check("Frühere Tickets: Wohnung, Zusammenfassung und letzte Antwort, gekürzt", () => {
  const h = fruehereTicketsHint([{ id: 278, status: "geschlossen", createdAt: new Date("2026-12-08T16:12:00Z"), subject: "Re: Bestätigung Ihres Besichtigungstermins",
    objectTitle: "Musterweg 14, 12345 Musterstadt", summary: "Möchte statt Musterweg lieber eine Wohnung im Beispielweg.", lastOut: "Guten Tag,\n\nvielen Dank. " + "x ".repeat(500), lastOutAt: new Date("2026-12-08T19:37:00Z") }]);
  assert(/T-278 · 08\.12\.2026 · geschlossen · Wohnung: Musterweg 14/.test(h), h);
  assert(/Unsere letzte Antwort \(08\.12\., 20:37 Uhr\)/.test(h), "Zeit der letzten Antwort fehlt (Berliner Zeit)");
  assert(h.length < 1400, `zu lang: ${h.length}`);
  assert(fruehereTicketsHint([]) === "", "leere Liste ergibt Text");
});

check("Folgemail nur mit eigener Antwort im Verlauf", () => {
  assert(folgemailHint([{ direction: "in", at: "2026-12-08T10:00:00Z" }]) === "", "ohne Antwort als Folgemail markiert");
  assert(/Folgemail: ja – moovin hat in diesem Ticket schon einmal geantwortet \(zuletzt 08\.12\., 12:00 Uhr/.test(folgemailHint([{ direction: "in", at: "2026-12-08T10:00:00Z" }, { direction: "out", at: "2026-12-08T11:00:00Z" }])), "Folgemail-Hinweis falsch");
});

check("Inserat-Link nur für moovin-IDs", () => {
  assert(objektLink("MV-ABC123") === "https://app.moovin.de/r/properties/MV-ABC123", "MV-ID");
  assert(objektLink(" mv-abc123 ") === "https://app.moovin.de/r/properties/MV-ABC123", "Kleinschreibung");
  assert(objektLink("CRM-4711") === null && objektLink(null) === null && objektLink("MV-../x") === null, "andere Kennungen");
});

console.log("Ich kümmere mich / In moovin erledigt");

const VERSCHIEBEN = "Guten Tag Frau Muster,\n\nvielen Dank für Ihre Nachricht und Ihr Interesse an der Wohnung Musterweg 64E, 12345 Musterstadt.\n\nWenn der Termin am 11. Dezember für Sie nicht passt, sagen Sie ihn bitte über den Link in Ihrer Einladungsmail ab. Nur so wird die Absage erfasst und wir können Sie bei künftigen Terminen berücksichtigen. Wir können leider nicht garantieren, dass es weitere Termine gibt. Einen Termin an einem der von Ihnen genannten Tage können wir nicht zusagen.\n\nAlle weiteren Schritte und den Stand Ihrer Bewerbung sehen Sie in Ihrem moovin Login unter https://app.moovin.de/r/login.\n\nViele Grüße\nIhr moovin Vermietungsteam";

check("Neuer Termin: Wegweisung raus, fester Satz nach dem Dank, Login und Gruß bleiben", () => {
  const t = applyZusage(VERSCHIEBEN, "neuer_termin", "de");
  assert(t === "Guten Tag Frau Muster,\n\nvielen Dank für Ihre Nachricht und Ihr Interesse an der Wohnung Musterweg 64E, 12345 Musterstadt.\n\nWir lassen Ihnen einen neuen Termin zukommen.\n\nAlle weiteren Schritte und den Stand Ihrer Bewerbung sehen Sie in Ihrem moovin Login unter https://app.moovin.de/r/login.\n\nViele Grüße\nIhr moovin Vermietungsteam", t);
});

check("Sätze: Datum, Abkürzung und Link bleiben ganz, Text unverändert", () => {
  const line = "Der Termin am 10.12.2026 um 9:00 Uhr ist z. B. am 11. Dezember. Details unter https://app.moovin.de/r/login. Danke!";
  const s = sentences(line);
  assert(s.length === 3, `Sätze: ${JSON.stringify(s)}`);
  assert(s.join("") === line, "Text verändert");
});

check("Unterlagen abgelegt: Upload-Bitte raus, Aktion „dokumente_ablegen“ abgewählt", () => {
  const draft = "Guten Tag Herr Muster,\n\nvielen Dank für Ihre Nachricht. Bitte laden Sie Ihre Unterlagen auch in Ihrem moovin Profil (https://app.moovin.de/r/login) hoch, damit wir diese direkt verarbeiten können.\n\nViele Grüße\nIhr moovin Vermietungsteam";
  const t = applyZusage(draft, "unterlagen_abgelegt", "de");
  assert(!/Bitte laden Sie/.test(t) && /Wir haben Ihre Unterlagen in Ihrem moovin Profil abgelegt\./.test(t), t);
  assert(/^Guten Tag Herr Muster,\n\nvielen Dank für Ihre Nachricht\.\n\nWir haben/.test(t), t);
  assert(zusage("unterlagen_abgelegt")?.aktion === "dokumente_ablegen", "Aktion");
});

check("Bewerbung storniert: Bitte um Absage und Rückzug-Satz raus", () => {
  const draft = "Guten Tag,\n\nvielen Dank für Ihre Nachricht zur Wohnung Musterweg 282a, 12345 Musterstadt. Schade, dass die Wohnung für Sie nicht in Frage kommt.\n\nBitte sagen Sie den Termin auch über den Link in Ihrer Einladungsmail ab – so wird der Platz direkt frei. Falls Sie das bereits getan haben, ist nichts weiter nötig.\n\nViele Grüße\nIhr moovin Vermietungsteam";
  const t = applyZusage(draft, "bewerbung_storniert", "de");
  assert(t === "Guten Tag,\n\nvielen Dank für Ihre Nachricht zur Wohnung Musterweg 282a, 12345 Musterstadt. Schade, dass die Wohnung für Sie nicht in Frage kommt.\n\nWir haben Ihre Bewerbung storniert.\n\nViele Grüße\nIhr moovin Vermietungsteam", t);
});

check("Rückruf und Weitergeleitet: Absage-Sätze und Exposé-Verweis raus", () => {
  const draft = "Guten Tag Herr Muster,\n\nvielen Dank für Ihre Nachricht und Ihr Interesse an der Wohnung Musterweg 8, 12345 Musterstadt.\n\nEinen Rückruf können wir Ihnen an dieser Stelle nicht zusagen. Alle Angaben zur Wohnung finden Sie im Exposé. Dieses ist in den moovin Mails verlinkt, alternativ finden Sie es unter https://www.moovin.de/mieten.\n\nWenn Sie eine konkrete Frage haben, antworten Sie uns gerne kurz mit Ihrem Anliegen.\n\nViele Grüße\nIhr moovin Vermietungsteam";
  const r = applyZusage(draft, "rueckruf", "de");
  assert(/Wir rufen Sie zurück\./.test(r) && !/Rückruf können wir|konkrete Frage/.test(r), r);
  const w = applyZusage(draft, "weitergeleitet", "de");
  assert(/Ich habe Ihr Anliegen intern weitergeleitet\./.test(w) && !/Exposé|moovin Mails verlinkt|Rückruf/.test(w), w);
});

check("Englischer Entwurf bekommt den englischen Satz (Sprache aus Anrede und Gruß)", () => {
  const draft = "Dear Mr Muster,\n\nthank you for your message.\n\nIf the appointment does not suit you, please cancel it via the link in your invitation email. We cannot guarantee further appointments.\n\nKind regards\nYour moovin letting team";
  const t = applyZusage(draft, "neuer_termin");
  assert(applyZusage(draft, "neuer_termin", "en") === t, "Sprache aus dem Entwurf weicht ab");
  assert(t === "Dear Mr Muster,\n\nthank you for your message.\n\nWe will send you a new appointment.\n\nKind regards\nYour moovin letting team", t);
});

check("Jede Variante hat Satz in beiden Sprachen und Aufgabe bzw. Notiz", () => {
  for (const z of ZUSAGEN) {
    assert(z.satz.de && z.satz.en, `${z.key}: Satz fehlt`);
    assert(z.gruppe === "kuemmern" ? !!z.aufgabe && !z.notiz : !!z.notiz && !z.aufgabe, `${z.key}: Aufgabe/Notiz passt nicht zur Gruppe`);
  }
  assert(applyZusage("Text", "unbekannt" as never, "de") === "Text", "unbekannte Variante verändert den Text");
});

console.log(`\n${ok} bestanden, ${failed.length} fehlgeschlagen`);
if (failed.length) process.exit(1);
