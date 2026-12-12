// Schnelltest Paket 7 „Feedback aus dem Livetest 09.–11.12.“
//
//   npm run test:unit
//
// Namen, Adressen und Kennungen sind erfunden.

import { detectMoovinMail, moovinMailHint, pastAppointment, terminAusAuszug, berlinTime } from "../src/lib/inbound/moovin-mail";
import { evaluateSignals, type EvaluateInput } from "../src/lib/signals";
import { quoteBlock } from "../src/lib/quote";
import { applyZusage } from "../src/lib/zusagen";
import { SYSTEM_PROMPT } from "../src/lib/ai/prompt";

let ok = 0;
const failed: string[] = [];
function check(name: string, fn: () => void) {
  try { fn(); ok++; console.log(`  ✓ ${name}`); } catch (e) { failed.push(name); console.log(`  ✗ ${name}\n      ${(e as Error).message}`); }
}
function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(msg);
}

const EINLADUNG = "Einladung zum Besichtigungstermin\nLiebe Erika Muster,\n\nes ist soweit: Wir laden Sie herzlich zum Besichtigungstermin für die Wohnung in die/den Musterweg, 12345 Musterstadt ein!\n\nDie Details:\n   - Wann: 10. Dezember 2026 um 16:00 Uhr\n   - Weitere Informationen direkt nach Ihrer Rückmeldung\n\nTermin absagen Termin zusagen\nWir freuen uns auf Sie!\n\nIhr moovin Team";
const gmail = (own: string, moovin: string) => `${own}\r\n\r\nAm Di., 8. Dez. 2026 um 21:46 Uhr schrieb moovin Team (NoReply) <\r\nno-reply@moovin.de>:\r\n\r\n${moovin.split("\n").map((l) => `> ${l}`).join("\r\n")}\r\n`;

console.log("Vergangener Termin");

check("Datum aus dem Auszug (Monatsname und Ziffern), Berliner Zeit inkl. Sommerzeit", () => {
  assert(terminAusAuszug("Wann: 10. Dezember 2026 um 16:00 Uhr")?.toISOString() === "2026-12-10T15:00:00.000Z", "Winterzeit");
  assert(terminAusAuszug("Wann: 03.07.2026 um 9:30 Uhr")?.toISOString() === "2026-07-03T07:30:00.000Z", "Sommerzeit");
  assert(terminAusAuszug("Wann: Mittwoch, 10. Dezember 2026 um 16:00 Uhr")?.toISOString() === "2026-12-10T15:00:00.000Z", "mit Wochentag");
  assert(terminAusAuszug("Wo: Musterweg 6") === null, "ohne Datum");
  assert(berlinTime(2026, 3, 29, 12, 0).toISOString() === "2026-03-29T10:00:00.000Z", "Umstellungstag");
});

check("Einladung mit vergangenem Termin: keine Bitte um Absage, Fabians Formulierung im Hinweis", () => {
  const m = detectMoovinMail("Re: Rückmeldung erforderlich: Ihr Besichtigungstermin", gmail("Ich habe es leider nicht geschafft.", EINLADUNG));
  assert(m?.key === "einladung", JSON.stringify(m));
  const after = new Date("2026-12-11T09:00:00Z");
  assert(pastAppointment(m, after) !== null, "nicht als vergangen erkannt");
  const h = moovinMailHint(m, false, after);
  assert(/liegt vor „Heute“, ist also vorbei/.test(h) && /NICHT um eine Absage/.test(h), h);
  assert(/Wir versuchen, Sie bei einem kommenden Termin zu berücksichtigen\. Eine Einladung erhalten Sie dann wieder per Mail\./.test(h), h);
  assert(!/Zu- oder Absage wie gehabt über den Link/.test(h), "Rat zur Absage steht trotzdem drin");
});

check("Einladung mit künftigem Termin: Hinweis wie bisher", () => {
  const m = detectMoovinMail("Re: Rückmeldung erforderlich: Ihr Besichtigungstermin", gmail("Ich komme gern.", EINLADUNG))!;
  const before = new Date("2026-12-09T09:00:00Z");
  assert(pastAppointment(m, before) === null, "fälschlich vergangen");
  const h = moovinMailHint(m, false, before);
  assert(/Zu- oder Absage wie gehabt über den Link/.test(h) && !/ist also vorbei/.test(h), h);
});

console.log("Prompt");

check("Verschieben: neuer Satz statt „nicht zusagen“ + „nicht garantieren“", () => {
  assert(SYSTEM_PROMPT.includes("Zum aktuellen Zeitpunkt können wir noch keinen neuen Termin abstimmen. Sie werden per Mail informiert, sobald es neue Besichtigungen gibt."), "Satz fehlt");
  assert(SYSTEM_PROMPT.includes("Leider können wir keinen früheren Termin anbieten."), "früherer Termin");
  assert(!/Wir können leider nicht garantieren, dass es weitere Termine gibt|Weitere Termine können wir leider nicht garantieren|Einen Termin am <Wunschtag> können wir nicht zusagen/.test(SYSTEM_PROMPT), "alte Formulierung steht noch im Prompt");
});

check("Rückzug, SCHUFA, Exposé, Datenschutz, Dank", () => {
  for (const s of ["Sie haben kein Interesse mehr an der Wohnung?", "Bewerbung zurückziehen", "Meine Bewerbungen", "Schauen Sie gerne nach weiteren passenden Wohnungen: https://www.moovin.de/mieten",
    "SCHUFA-BonitätsCheck", "Datenkopie", "Alle weiteren Themen klären wir gerne persönlich im Anschluss an die Besichtigung.", "Wir löschen Ihren Account.", "Nichts Ungefragtes",
    "Bei einem künftigen Besichtigungstermin versuchen wir Sie gerne zu berücksichtigen."]) assert(SYSTEM_PROMPT.includes(s), `fehlt: ${s}`);
  assert(!SYSTEM_PROMPT.includes("Sie haben zwei Möglichkeiten, Ihre Daten löschen zu lassen"), "altes Datenschutz-Beispiel");
  assert(!SYSTEM_PROMPT.includes("Wir freuen uns, dass wir Ihnen weiterhelfen konnten."), "Dank-Beispiel mit vollem Entwurf");
});

check("„Ich kümmere mich – neuer Termin“ streicht auch den neuen Unsicherheits-Satz", () => {
  const draft = "Guten Tag,\n\nvielen Dank für Ihre Nachricht.\n\nWenn der Termin für Sie nicht passt, sagen Sie ihn bitte über den Link in Ihrer Einladungsmail ab. Zum aktuellen Zeitpunkt können wir noch keinen neuen Termin abstimmen. Sie werden per Mail informiert, sobald es neue Besichtigungen gibt.\n\nViele Grüße\nIhr moovin Vermietungsteam";
  const t = applyZusage(draft, "neuer_termin", "de");
  assert(!/Zum aktuellen Zeitpunkt|Sie werden per Mail informiert/.test(t) && /Wir lassen Ihnen einen neuen Termin zukommen\./.test(t), t);
});

console.log("Stufe 1 schärfen");

const base: EvaluateInput = { raw: [], intent: "sonstiges", attachments: [], ctx: null, moovinOn: false, unansweredInbound: 1, actionCount: 0 };
const ev = (p: Partial<EvaluateInput>) => evaluateSignals({ ...base, ...p });

check("Anhänge ohne erkanntes Objekt: Hinweis statt Abschluss-Chance (T-426, T-468)", () => {
  const r = ev({ intent: "unterlagen_nachreichen", attachments: [{ filename: "scan.jpg" }], objectKnown: false });
  assert(r.priority === 3 && r.signals[0].stage === 3 && /ohne erkanntes Objekt/.test(r.signals[0].why), JSON.stringify(r));
  assert(ev({ intent: "unterlagen_nachreichen", attachments: [{ filename: "scan.jpg" }], objectKnown: true }).priority === 1, "mit Objekt");
});

check("Nicht zuständig / intern / Spam: nie Stufe 1 (T-520, T-518)", () => {
  const r = ev({ intent: "nicht_zustaendig", attachments: [{ filename: "lebenslauf.pdf" }], objectKnown: true });
  assert(r.priority === 3 && r.signals.every((s) => s.stage !== 1), JSON.stringify(r));
  assert(ev({ intent: "nicht_zustaendig", raw: [{ type: "vertragsphase", evidence: "Mietvertrag unterschrieben" }] }).priority === 3, "Vertragsphase bei Bestandsmieterin");
  assert(ev({ intent: "intern_system", raw: [{ type: "zusage_nach_besichtigung", evidence: "x" }] }).priority === 3, "intern");
  assert(ev({ intent: "interesse_bestaetigen", raw: [{ type: "zusage_nach_besichtigung", evidence: "nach der Besichtigung" }] }).priority === 1, "echte Chance bleibt");
});

check("Dank auf die Zusage-Mail (T-471): keine Chance, kein Handlungsbedarf", () => {
  const r = ev({ raw: [{ type: "vertragsphase", evidence: "Zusage – Danke" }, { type: "kein_handlungsbedarf", evidence: "Danke schön" }] });
  assert(r.priority === 4, JSON.stringify(r));
});

console.log("Datenschutz: Anfrage als Verlauf in der Kopie");

check("Zitierte Anfrage: Absender, Datum, Betreff, Text; HTML escaped", () => {
  const q = quoteBlock({ fromName: "Erika Muster", fromEmail: "erika@example.org", date: "2026-12-11T09:15:00Z", subject: "Daten löschen", text: "Bitte löschen Sie <alles>.\nDanke" }, "de");
  assert(q.text.startsWith("-------- Ursprüngliche Nachricht --------\nVon: Erika Muster <erika@example.org>\nDatum: Freitag, 11. Dezember 2026 um 10:15"), q.text);
  assert(q.text.includes("Betreff: Daten löschen") && q.text.endsWith("> Bitte löschen Sie <alles>.\n> Danke"), q.text);
  assert(q.html.includes("&lt;alles&gt;") && !q.html.includes("<alles>") && q.html.includes("Erika Muster &lt;erika@example.org&gt;"), q.html);
  const en = quoteBlock({ fromEmail: "a@example.org", date: new Date("2026-12-11T09:15:00Z"), subject: null, text: "Delete" }, "en");
  assert(en.text.includes("Subject: (no subject)") && en.text.includes("From: a@example.org"), en.text);
});

console.log(`\n${ok} bestanden, ${failed.length} fehlgeschlagen`);
if (failed.length) process.exit(1);
