// Schnelltest: Antwort auf die Absage-Mail und „etwas anderes gefunden“ (Livetest T-338, 09.12.2026).
//
//   npm run test:unit
//
// Namen und Adressen sind erfunden (Regel 11 in CLAUDE.md).

import { detectMoovinMail, moovinMailHint } from "../src/lib/inbound/moovin-mail";

let ok = 0;
const failed: string[] = [];
function check(name: string, fn: () => void) {
  try { fn(); ok++; console.log(`  ✓ ${name}`); } catch (e) { failed.push(name); console.log(`  ✗ ${name}\n      ${(e as Error).message}`); }
}
function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(msg);
}

const ABSAGE = [
  "Hab schon etwas anderes gefunden, danke",
  "",
  "moovin Team (NoReply) <no-reply@moovin.de> schrieb am Mi., 9. Dez. 2026:",
  "",
  "> Dieses Mal hat es leider nicht geklappt!",
  "> Lieber Max Muster,",
  ">",
  "> leider müssen wir Ihnen mitteilen, dass sich der Vermieter der Wohnung Musterweg 1, 12345 Musterstadt für einen anderen",
  "> Mieter entschieden hat. Sollte das Inserat noch online sein, wird dies in Kürze gelöscht.",
  ">",
  "> Viel Erfolg bei der weiteren Wohnungssuche,",
  "> Ihr moovin Team",
].join("\n");

console.log("Absage und Rückzug");

check("Absage am Zitat erkannt: Bewerbung beendet, Auszug ohne Anrede", () => {
  const m = detectMoovinMail("Re: Dieses Mal hat es leider nicht geklappt!", ABSAGE);
  assert(m?.key === "absage" && m.applied && /beendet/.test(m.stand), JSON.stringify(m));
  assert(/anderen Mieter entschieden/.test(m.excerpt) && !/Max Muster/.test(m.excerpt), m.excerpt);
});

check("Absage nur am Betreff erkannt (mit AW: und Ticket-Kennung)", () => {
  assert(detectMoovinMail("AW: Dieses Mal hat es leider nicht geklappt! [#T-1]", "Danke")?.key === "absage", "Betreff");
});

check("Hinweis: „etwas anderes gefunden“ ist ein Rückzug, nie kein_handlungsbedarf; Absage-Bewerbung nicht zurückziehen lassen", () => {
  const m = detectMoovinMail("Re: Dieses Mal hat es leider nicht geklappt!", ABSAGE);
  assert(m, "nicht erkannt");
  const h = moovinMailHint(m, false);
  assert(/etwas anderes gefunden.*intent rueckzug/.test(h) && /nie kein_handlungsbedarf, nie ein leerer Entwurf/.test(h), h);
  assert(/nicht um den Rückzug dieser Bewerbung bitten/.test(h) && /weitere Wohnungen beworben/.test(h), h);
});

check("Rückzug-Regel gilt für jede moovin-Mail (z. B. Einladung)", () => {
  const e = detectMoovinMail("Re: Rückmeldung erforderlich: Ihr Besichtigungstermin", "Danke, ich habe schon etwas gefunden.");
  assert(e?.key === "einladung" && /etwas anderes gefunden.*intent rueckzug/.test(moovinMailHint(e, false)), JSON.stringify(e));
});

console.log(`\n${ok} bestanden, ${failed.length} fehlgeschlagen`);
if (failed.length) process.exit(1);
