// Schnelltest: automatische moovin-Mails erkennen, auf die ein Bewerber antwortet (Livetest 08.12.2026, T-297).
//
//   npm run test:unit
//
// Die Texte unten folgen dem Wortlaut der moovin-Vorlagen; Namen, Adressen und Kennungen sind erfunden.

import { detectMoovinMail, moovinMailOf, moovinMailHint } from "../src/lib/inbound/moovin-mail";
import { stripQuoted } from "../src/lib/inbound/parse";

let ok = 0;
const failed: string[] = [];
function check(name: string, fn: () => void) {
  try { fn(); ok++; console.log(`  ✓ ${name}`); } catch (e) { failed.push(name); console.log(`  ✗ ${name}\n      ${(e as Error).message}`); }
}
function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(msg);
}
/** Zitat wie in Gmail: jede Zeile mit „> “, bei rund 72 Zeichen an Leerzeichen neu umbrochen */
function quote(text: string): string {
  const out: string[] = [];
  for (const line of text.split("\n")) {
    let cur = "";
    for (const word of line.split(" ")) {
      if (cur && cur.length + word.length + 1 > 72) { out.push(cur); cur = word; } else cur = cur ? `${cur} ${word}` : word;
    }
    out.push(cur);
  }
  return out.map((l) => `> ${l}`.trimEnd()).join("\r\n");
}
const FOOT = "\n\nIhr moovin Team\n\nP.S. Sie haben Fragen zum Prozess? Hier finden Sie Antworten <https://help.moovin.example/portal/de>.\n[image: moovin Immobilien GmbH]\nmoovin Immobilien GmbH, Sternstraße 121, 20357 Hamburg\nSie erhalten diese E-Mail, da Sie sich bei moovin auf eine Wohnung/ ein Haus zur Miete beworben haben.";

const DOKUMENTE = "[image: moovin Immobilien GmbH]\nJetzt Dokumente hochladen\nLieber Max Muster,\n\nvielen Dank für Ihr Interesse an der Immobilie in der/dem Musterweg, 12345 Musterstadt <https://app.moovin.example/r/properties/MV-AAA001>. Ihr Profil wurde freigeschaltet und die Prüfung Ihrer Bewerbung durch unsere Mitarbeiter hat begonnen!\n\nSo erhöhen Sie jetzt Ihre Chance: Bitte vervollständigen Sie Ihr Profil durch den Upload der benötigten Dokumente.\nJetzt Dokumente hochladen <https://app.moovin.example/r/user/profile#document>\n\nIhr Fahrplan zur Traumwohnung:\n\n   1. Dokumente vervollständigen: Laden Sie erforderliche Unterlagen <https://app.moovin.example/r/user/profile#document> direkt online hoch.\n   2. Besichtigung: Nach interner Prüfung Ihrer Bewerbung erhalten Sie eine Einladung oder eine verbindliche Absage von uns.\n   3. Bonitätsnachweis: Erforderlich für den Mietvertrag.\n\nWir drücken Ihnen die Daumen!" + FOOT;
const EINLADUNG = "[image: moovin Immobilien GmbH]\nEinladung zum Besichtigungstermin\nLiebe Erika Muster,\n\nes ist soweit: Wir laden Sie herzlich zum Besichtigungstermin für die Wohnung in die/den Musterweg, 12345 Musterstadt <https://app.moovin.example/r/properties/MV-AAA001> ein!\n\nDie Details:\n   - Wann: 10. Dezember 2026 um 16:00 Uhr\n   - Weitere Informationen direkt nach Ihrer Rückmeldung\n\nDamit wir den Termin verbindlich für Sie reservieren können, geben Sie uns bitte kurz Bescheid:\nTermin absagen <https://app.moovin.example/r/applications/invites/?t=GEHEIM123&reply=REJECT> Termin zusagen <https://app.moovin.example/r/applications/invites/?t=GEHEIM123&reply=ACCEPT>\nWichtiger Hinweis: Ihre Bestätigung ist Voraussetzung für die Teilnahme.\n\nWir freuen uns auf Sie!" + FOOT;
const ERINNERUNG = "Wir freuen uns auf Sie!\nHallo Erika Muster,\n\nnur eine kurze Erinnerung: Ihr Besichtigungstermin in der/den Musterweg, 12345 Musterstadt steht kurz bevor.\n\nDie Details:\n   - Wann: 08. Dezember 2026 um 16:00 Uhr\n   - Wo: Musterweg 6, 12345 Musterstadt\n   - Treffpunkt: Vor dem Hauseingang\n   - Ihr Ansprechpartner: Herr Beispiel\n   - Kontakt: +4940123456789\n   - Doch verhindert? Sie können den Termin hier direkt absagen <https://app.moovin.example/r/applications/invites/?t=GEHEIM123&reply=REJECT>." + FOOT;
const FEHLEND = "*Von:* moovin Team (NoReply) <no-reply@moovin.de>\n*An:* max.muster@example.org\n*Betreff:* Dringend: Fehlende Dokumente hochladen\n\n**************************************\nDringend: Fehlende Dokumente hochladen\n**************************************\n\nLieber Max Muster,\n\nIhr zuständiger Account Manager hat Ihre Dokumente geprüft und festgestellt, dass noch einige Unterlagen fehlen oder korrigiert werden müssen. Damit wir Ihre Bewerbung abschließen und Sie dem Vermieter vorschlagen können, benötigen wir die folgenden Dokumente* von Ihnen.\n\n* Jobcenter-Kostenübernahme\n\nFehlende Dokumente hochladen ( https://app.moovin.example/r/user/profile#document )\n\nWichtig : Vergessen Sie nicht, Ihre hochgeladenen Dokumente unter „Zusammenfassung“ erneut zu bestätigen." + FOOT;
const ZUSAGE = "Zusage: Willkommen in Ihrer Traumwohnung!\nLiebe Erika Muster,\n\nherzlichen Glückwunsch – Sie sind der neue Mieter der Wohnung mit folgender Adresse: Musterweg 6, 12345 Musterstadt.\n\nSo geht’s weiter: In Kürze erhalten Sie Ihren Mietvertrag. Sollten Sie noch offene Fragen haben, hilft ihr zuständiger Account Manager Frau Beispiel Ihnen gerne per E-Mail <beispiel+1@moovin.example> oder telefonisch: +4915501234567 weiter.\n\nViele Grüße" + FOOT;
const gmail = (own: string, moovin: string) => `${own}\r\n\r\nAm Di., 8. Dez. 2026 um 21:46 Uhr schrieb moovin Team (NoReply) <\r\nno-reply@moovin.de>:\r\n\r\n${quote(moovin)}\r\n`;

console.log("Automatische moovin-Mail erkennen");
check("Fall T-297: Antwort auf „Jetzt Dokumente hochladen“ → beworben, in Prüfung, noch nicht besichtigt", () => {
  const body = gmail("Guten Tag,\r\nich möchte gerne in die Wohnung einziehen und benötige das Mietangebot.", DOKUMENTE);
  const m = detectMoovinMail("Re: Für eine zügige Prüfung: Jetzt Dokumente hochladen", body);
  assert(m?.key === "dokumente_pruefung" && m.applied, JSON.stringify(m));
  assert(/noch nicht/.test(m.stand) && /Einladung zur Besichtigung oder eine Absage/.test(m.stand), m.stand);
  assert(m.excerpt.startsWith("Ihr Profil wurde freigeschaltet") && m.excerpt.includes("eine Einladung oder eine verbindliche Absage"), m.excerpt);
  assert(!/Ihr moovin Team|Sternstraße|Max Muster/.test(m.excerpt), "Gruß, Fußzeile oder Anrede im Auszug");
  // genau dieses Zitat sieht die KI sonst nicht – stripQuoted entfernt es
  assert(!stripQuoted(body).includes("freigeschaltet"), "stripQuoted lässt das Zitat stehen");
});
check("Auszug ohne Links, Zu-/Absage-Kennungen, Mailadressen und Telefonnummern", () => {
  const e = detectMoovinMail("Re: Rückmeldung erforderlich: Ihr Besichtigungstermin", gmail("Ich komme gerne.", EINLADUNG));
  assert(e?.key === "einladung" && e.excerpt.includes("Wann: 10. Dezember 2026 um 16:00 Uhr"), JSON.stringify(e));
  const r = detectMoovinMail("Re: Erinnerung: Ihr Besichtigungstermin am 08. Dezember 2026", gmail("Wo genau treffen wir uns?", ERINNERUNG));
  const z = detectMoovinMail("Re: Zusage: Willkommen in Ihrer Traumwohnung!", gmail("Wann kommt der Vertrag?", ZUSAGE));
  assert(r?.key === "termin_erinnerung" && r.excerpt.includes("Treffpunkt: Vor dem Hauseingang") && z?.key === "zusage", JSON.stringify([r, z]));
  for (const x of [e, r, z]) assert(!/https?:|GEHEIM|invites|@|\+49|\d{9}/.test(x.excerpt), x.excerpt);
  // Link vom Mailprogramm mitten in der Kennung umbrochen: Es bleibt nichts Verwertbares übrig
  const broken = EINLADUNG.replace("?t=GEHEIM123&reply=REJECT>", "?t=GEH\nEIM123&reply=REJECT>").replace("invites/?t=GEHEIM123&reply=ACCEPT", "invites/\n?t=GEHEIM123&reply=ACCEPT");
  const b = detectMoovinMail("Re: Rückmeldung erforderlich: Ihr Besichtigungstermin", gmail("Ich komme gerne.", broken));
  assert(b?.key === "einladung" && !/EIM123|GEHEIM|reply=|invites|:\/\//.test(b.excerpt) && b.excerpt.includes("Wichtiger Hinweis"), String(b?.excerpt));
});
check("Zitat geht vor Betreff: eigener Betreff des Bewerbers, zitierte Einladung", () => {
  const m = detectMoovinMail("Mein ernsthaftes Interesse an der Wohnung", gmail("Ich habe großes Interesse an der Wohnung.", EINLADUNG));
  assert(m?.key === "einladung" && /noch nicht/.test(m.stand), JSON.stringify(m));
});
check("Nur am Betreff erkannt (Mailprogramm zitiert nicht): mit Re:/AW:/[Extern] und Ticket-Kennung", () => {
  const a = detectMoovinMail("AW: Terminabsage Ihrer Besichtigung [#T-123]", "Bitte keine Termine am Montag.");
  assert(a?.key === "termin_abgesagt" && a.excerpt === "" && /abgesagt/.test(a.stand), JSON.stringify(a));
  assert(detectMoovinMail("[Extern] Re: Möchten Sie die Wohnung anmieten?", "Ja, sehr gerne!")?.key === "anmieten_abfrage", "Tag vor dem Betreff");
  assert(detectMoovinMail("WG: AW: Bestätigung Ihres Besichtigungstermins", "Danke")?.key === "termin_bestaetigt", "mehrere Vorsätze");
});
check("Textformat ohne „>“ (Outlook): fehlende Unterlagen stehen im Auszug", () => {
  const m = detectMoovinMail("AW: Dringend: Fehlende Dokumente hochladen", `Was ist damit gemeint?\r\n\r\n${FEHLEND.replace(/\n/g, "\r\n")}`);
  assert(m?.key === "fehlende_dokumente" && m.excerpt.includes("Jobcenter-Kostenübernahme"), JSON.stringify(m));
  assert(!/@|\*{4}|https?:/.test(m.excerpt), m.excerpt);
});
check("Mehrere moovin-Mails im Zitat: die oberste (jüngste) zählt", () => {
  const m = detectMoovinMail("Re: Erinnerung: Ihr Besichtigungstermin", `Danke!\r\n\r\n${quote(ERINNERUNG)}\r\n>\r\n${quote(quote(EINLADUNG))}`);
  assert(m?.key === "termin_erinnerung", JSON.stringify(m?.key));
});
check("Suchagent belegt keine Bewerbung; unbekannte moovin-Mail wird trotzdem als Bezug erkannt", () => {
  const s = detectMoovinMail("Re: Neu: Immobilien, die Ihren Suchkriterien entsprechen", "Die Wohnung interessiert mich.");
  assert(s?.key === "suchagent" && !s.applied, JSON.stringify(s));
  assert(detectMoovinMail("AW: Neu: Ihr persönlicher Immobilien-Vorschlag", "Bitte um einen Termin.")?.key === "suchagent", "Immobilien-Vorschlag");
  const u = detectMoovinMail("Re: Ihr Termin", gmail("Danke für die Info.", "Wichtige Information\nLieber Max Muster,\n\nIhr Anliegen wurde bearbeitet." + FOOT));
  assert(u?.key === "unbekannt" && !u.applied && u.excerpt.includes("Ihr Anliegen wurde bearbeitet") && !/@|Max Muster/.test(u.excerpt), JSON.stringify(u));
  // zweite Fassung der Feedback-Mail (T-276): anderer Wortlaut, gleicher Betreff
  const f = detectMoovinMail("Re: Ihre Meinung zählt - Wie war Ihre Besichtigung mit moovin?", gmail("Die Wohnung fehlt in meinem Profil.", "Ihre Meinung zählt!\nLiebe Erika Muster,\n\nwir wollten kurz nachhaken: Wie hat Ihnen die Besichtigung in der Musterweg 6, 12345 Musterstadt gefallen?" + FOOT));
  assert(f?.key === "besichtigung_feedback" && /stattgefunden/.test(f.stand) && f.excerpt.startsWith("Wie hat Ihnen die Besichtigung"), JSON.stringify(f));
});
check("Kein Bezug bei normalen Mails – auch wenn unsere eigene Antwort mit dem Mailnamen zitiert wird", () => {
  assert(detectMoovinMail("Frage zur Wohnung Musterweg 6", "Ist die Wohnung noch frei?") === null, "normale Mail");
  assert(detectMoovinMail("Rechnung und Rückfrage", "Wann bekomme ich eine Rückmeldung?") === null, "Betreff beginnt mit „Re“");
  const own = "Ja, habe ich.\r\n\r\n> Haben Sie Ihr Interesse über den Button in der E-Mail „Möchten Sie die\r\n> Wohnung anmieten?“ bestätigt?\r\n> Ihr moovin Vermietungsteam";
  assert(detectMoovinMail("Re: Bewerbung Musterweg 6 [#T-9]", own) === null, "eigene Antwort im Zitat");
});

console.log("Bezug eines Tickets und Hinweis an die KI");
check("Folgemail ohne Zitat: Auszug aus der älteren Mail mit derselben Vorlage; andere Vorlage → jüngste Mail zählt", () => {
  const first = { subject: "Re: Rückmeldung erforderlich: Ihr Besichtigungstermin", body: gmail("Ich komme.", EINLADUNG) };
  const follow = { subject: "Re: Rückmeldung erforderlich: Ihr Besichtigungstermin [#T-5]", body: "Noch eine Frage: Gibt es Parkplätze?" };
  const m = moovinMailOf([follow, first]);
  assert(m?.key === "einladung" && m.excerpt.includes("Wann: 10. Dezember 2026"), JSON.stringify(m));
  const other = moovinMailOf([{ subject: "Re: Terminabsage Ihrer Besichtigung", body: "Schade." }, first]);
  assert(other?.key === "termin_abgesagt" && other.excerpt === "", JSON.stringify(other));
  assert(moovinMailOf([{ subject: "Frage", body: "Hallo" }, { subject: null, body: null }]) === null, "kein Bezug");
});
check("Hinweis: Stand, Regeln und Auszug als Daten; langer Auszug wird gekürzt", () => {
  const m = detectMoovinMail("Re: Für eine zügige Prüfung: Jetzt Dokumente hochladen", gmail("Hallo", DOKUMENTE));
  assert(m, "nicht erkannt");
  const off = moovinMailHint(m, false), on = moovinMailHint(m, true);
  assert(off.startsWith("Bezug (vom Server erkannt)") && off.includes("Jetzt Dokumente hochladen") && off.includes("Schreibe nie „Falls Sie sich noch nicht beworben haben“"), off);
  assert(off.includes("<moovin_mail>") && off.includes("geht den Regeln für „ohne Daten aus moovin“ vor") && on.includes("get_application_status"), "Auszug oder Vorrang-Regel fehlt");
  const s = detectMoovinMail("Re: Neu: Immobilien, die Ihren Suchkriterien entsprechen", "Hallo");
  assert(s && moovinMailHint(s, false).includes("belegt diese Mail nicht") && !moovinMailHint(s, false).includes("<moovin_mail>"), "Suchagent");
  const long = detectMoovinMail("x", gmail("Hallo", DOKUMENTE.replace("Wir drücken Ihnen die Daumen!", "Hinweis zur Bewerbung. ".repeat(120))));
  assert(long && long.excerpt.length <= 1203 && long.excerpt.endsWith(" …"), String(long?.excerpt.length));
});

console.log(`\n${ok} bestanden, ${failed.length} fehlgeschlagen`);
if (failed.length) process.exit(1);
