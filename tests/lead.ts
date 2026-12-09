// Schnelltest: allgemeine Kontaktadresse (anfrage@) und Eigentümer-/Geschäftsanfragen als Lead (09.12.2026).
//
//   npm run test:unit
//
// Alle Namen, Adressen und Texte sind erfunden (Regel 11 in CLAUDE.md).

import { receivedViaGeneral, kontaktadresseHint } from "../src/lib/inbound/kontaktadresse";
import { parseBrevo } from "../src/lib/inbound/parse";
import { evaluateSignals, AUTO_BLOCKING, SIGNAL_TYPES, SIGNAL_INFO } from "../src/lib/signals";

let ok = 0;
const failed: string[] = [];
function check(name: string, fn: () => void) {
  try { fn(); ok++; console.log(`  ✓ ${name}`); } catch (e) { failed.push(name); console.log(`  ✗ ${name}\n      ${(e as Error).message}`); }
}
function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(msg);
}
const GENERAL = "anfrage@moovin.de";
const base = { attachments: [], ctx: null, moovinOn: false, unansweredInbound: 1, actionCount: 0 };

console.log("Allgemeine Kontaktadresse");

check("anfrage@ im An-Kopf (mit Namen, Großschreibung, mehreren Empfängern) → erkannt", () => {
  assert(receivedViaGeneral("anfrage@moovin.de", GENERAL) === GENERAL, "einfach");
  assert(receivedViaGeneral('"moovin Anfrage" <Anfrage@Moovin.de>', GENERAL) === GENERAL, "mit Namen");
  assert(receivedViaGeneral("info@beispiel.de, anfrage@moovin.de", GENERAL) === GENERAL, "Liste");
});

check("mieter@, ähnliche Adressen oder leer → nicht erkannt", () => {
  assert(receivedViaGeneral("mieter@moovin.de", GENERAL) === null, "mieter@");
  assert(receivedViaGeneral("xanfrage@moovin.de", GENERAL) === null, "xanfrage@");
  assert(receivedViaGeneral("anfrage@moovin.de.example.org", GENERAL) === null, "fremde Domain");
  assert(receivedViaGeneral(null, GENERAL) === null && receivedViaGeneral("", GENERAL) === null, "leer");
});

check("Brevo: Empfangsadresse zuerst, anfrage@ aus dem An-Kopf bleibt erhalten (Google-Weiterleitung)", () => {
  const item = (to: string[], rcpt: string[]) => ({ From: { Address: "erika@example.org", Name: "Erika" }, To: to.map((Address) => ({ Address, Name: null })),
    Recipients: rcpt.map((Address) => ({ Address, Name: null })), Subject: "Test", RawTextBody: "Hallo", Headers: {} });
  const [a] = parseBrevo({ items: [item(["anfrage@moovin.de"], ["mieter@moovin-mail.com"])] as never });
  assert(a.to === "mieter@moovin-mail.com, anfrage@moovin.de", a.to);
  assert(receivedViaGeneral(a.to, GENERAL) === GENERAL, "nicht erkannt");
  const [b] = parseBrevo({ items: [item(["mieter@moovin.de"], ["mieter@moovin.de"])] as never });
  assert(b.to === "mieter@moovin.de", `doppelt: ${b.to}`);
});

check("Hinweis nennt die Adresse und den Vorrang des Inhalts", () => {
  const h = kontaktadresseHint(GENERAL);
  assert(h.includes(GENERAL) && /Inhalt der Mail/.test(h), h);
});

console.log("Signal eigentuemer_lead");

check("Lead aus der Mail → Stufe 2, bestätigt, Auto-Versand gesperrt, keine Abschluss-Chance", () => {
  const r = evaluateSignals({ ...base, raw: [{ type: "eigentuemer_lead", evidence: "Übernehmen Sie auch die Vermietung?" }], intent: "nicht_zustaendig" });
  const s = r.signals.find((x) => x.type === "eigentuemer_lead");
  assert(s && s.stage === 2 && s.confirmed, JSON.stringify(r.signals));
  assert(r.priority === 2, `Stufe ${r.priority}`);
  assert(r.autoBlocked, "Auto-Versand nicht gesperrt");
  assert(AUTO_BLOCKING.includes("eigentuemer_lead") && (SIGNAL_TYPES as readonly string[]).includes("eigentuemer_lead") && !!SIGNAL_INFO.eigentuemer_lead, "Listen");
});

check("Lead verdrängt „kein Handlungsbedarf“", () => {
  const r = evaluateSignals({ ...base, raw: [{ type: "eigentuemer_lead", evidence: "x" }, { type: "kein_handlungsbedarf", evidence: "Danke" }], intent: "nicht_zustaendig" });
  assert(!r.signals.some((x) => x.type === "kein_handlungsbedarf"), JSON.stringify(r.signals));
});

check("Spam und Systemmails werden nie zum Lead", () => {
  for (const intent of ["spam", "intern_system"]) {
    const r = evaluateSignals({ ...base, raw: [{ type: "eigentuemer_lead", evidence: "x" }], intent });
    assert(!r.signals.some((x) => x.type === "eigentuemer_lead"), intent);
  }
});

check("Abgeschaltet oder am Ticket verworfen → kein Lead", () => {
  const r1 = evaluateSignals({ ...base, raw: [{ type: "eigentuemer_lead", evidence: "x" }], intent: "nicht_zustaendig", disabled: ["eigentuemer_lead"] });
  const r2 = evaluateSignals({ ...base, raw: [{ type: "eigentuemer_lead", evidence: "x" }], intent: "nicht_zustaendig", rejected: ["eigentuemer_lead"] });
  assert(!r1.signals.length && !r2.signals.length, "Signal blieb");
});

console.log(`\n${ok} bestanden, ${failed.length} fehlgeschlagen`);
if (failed.length) process.exit(1);
