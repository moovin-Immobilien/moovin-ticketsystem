// Schnelltest der reinen Bausteine – ohne Server, ohne Datenbank, ohne Kosten (läuft in Sekunden).
//
//   npm run test:unit
//
// Prüft die Regeln, die beim Livetest am 08.12.2026 (T-227) nachgeschärft wurden: welche Brevo-Anhänge als Unterlagen
// übernommen werden, wann eine Mail einen Anhang ankündigt und wie Adressen mit Tippfehlern einem Objekt zugeordnet werden.
// Die Oberfläche und die Abläufe mit Datenbank prüft weiterhin `npm run test:e2e`.

import { parseBrevo, announcesAttachment } from "../src/lib/inbound/parse";
import { addressKey, normalizeAddress, matchObjects, matchWithInactive, type CrmObject } from "../src/lib/crm/match";

let ok = 0;
const failed: string[] = [];
function check(name: string, fn: () => void) {
  try { fn(); ok++; console.log(`  ✓ ${name}`); } catch (e) { failed.push(name); console.log(`  ✗ ${name}\n      ${(e as Error).message}`); }
}
function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(msg);
}

// ---------- Brevo-Anhänge ----------
type Att = { Name: string; ContentType: string; ContentLength: number; ContentID?: string };
const item = (html: string | null, atts: Att[]) => ({
  MessageId: "m@mail.example", From: { Address: "a@example.org", Name: "A" }, Recipients: [{ Address: "mieter@reply.moovin.de", Name: null }],
  Subject: "S", RawTextBody: "T", RawHtmlBody: html, Headers: {}, Attachments: atts.map((a, i) => ({ ...a, DownloadToken: `t${i}` })),
});

console.log("Brevo-Anhänge");
check("Gmail: Bild und PDF mit Content-ID, im HTML nicht eingebunden → beide bleiben Unterlagen", () => {
  const [m] = parseBrevo({ items: [item("<div>Hiermit sende ich den Kontoauszug</div>", [
    { Name: "Kontoauszug.jpg", ContentType: "image/jpeg", ContentLength: 2_400_000, ContentID: "<f_abc123>" },
    { Name: "Schufa.pdf", ContentType: "application/pdf", ContentLength: 90_000, ContentID: "<f_abc124>" }])] });
  assert(m.attachments.length === 2 && !m.inlineSkipped, JSON.stringify(m));
  assert(m.attachments[0].downloadToken === "t0" && m.attachments[0].contentBase64 === "", "Token für das Nachladen fehlt");
});
check("Signatur-Logo (klein, per cid eingebunden) entfällt und wird protokolliert; Bild ohne Content-ID bleibt", () => {
  const [m] = parseBrevo({ items: [item('<p>Gruß</p><img src="cid:Logo@Firma">', [
    { Name: "logo.png", ContentType: "image/png", ContentLength: 8_000, ContentID: "<logo@firma>" },
    { Name: "Ausweis.png", ContentType: "image/png", ContentLength: 8_000 }])] });
  assert(m.attachments.length === 1 && m.attachments[0].filename === "Ausweis.png", JSON.stringify(m.attachments));
  assert(m.inlineSkipped?.length === 1 && m.inlineSkipped[0].contentType === "image/png" && m.inlineSkipped[0].size === 8_000, JSON.stringify(m.inlineSkipped));
});
check("In den Text eingefügtes Foto (groß, per cid eingebunden) bleibt Unterlage", () => {
  const [m] = parseBrevo({ items: [item('<img src="cid:ii_foto1">', [{ Name: "IMG_1.jpg", ContentType: "image/jpeg", ContentLength: 900_000, ContentID: "ii_foto1" }])] });
  assert(m.attachments.length === 1 && !m.inlineSkipped, JSON.stringify(m));
});
check("Ohne HTML-Teil bleibt jedes Bild; fehlende Größe gilt nicht als klein", () => {
  const [n] = parseBrevo({ items: [item(null, [{ Name: "logo.png", ContentType: "image/png", ContentLength: 8_000, ContentID: "<logo@firma>" }])] });
  const [u] = parseBrevo({ items: [item('<img src="cid:x1">', [{ Name: "x.png", ContentType: "image/png", ContentLength: undefined as unknown as number, ContentID: "x1" }])] });
  assert(n.attachments.length === 1 && u.attachments.length === 1, JSON.stringify([n.attachments, u.attachments]));
});
check("URL-kodierte Content-ID wird erkannt; ungültige %-Folge im HTML bricht nichts", () => {
  const [e] = parseBrevo({ items: [item('<img src="cid:image001.png%4001DB.ABCD">', [{ Name: "image001.png", ContentType: "image/png", ContentLength: 5_000, ContentID: "<image001.png@01DB.ABCD>" }])] });
  const [p] = parseBrevo({ items: [item('<p>100% sicher %ZZ</p><img src="cid:l1">', [{ Name: "l.png", ContentType: "image/png", ContentLength: 5_000, ContentID: "l1" }])] });
  assert(e.attachments.length === 0 && e.inlineSkipped?.length === 1 && p.attachments.length === 0, JSON.stringify([e, p]));
});
check("Eingebettetes PDF ist nie ein Logo", () => {
  const [m] = parseBrevo({ items: [item('<a href="cid:doc1">Vertrag</a>', [{ Name: "Vertrag.pdf", ContentType: "application/pdf", ContentLength: 4_000, ContentID: "doc1" }])] });
  assert(m.attachments.length === 1, JSON.stringify(m));
});

console.log("Angekündigter Anhang");
check("Ankündigungen werden erkannt (Fall T-227 und übliche Formulierungen)", () => {
  for (const t of ["ich habe vergessen, den Kontoauszug mit anzuhängen. Hiermit sende ich Ihnen den aktuellen Kontoauszug zu.",
    "Anbei meine Unterlagen.", "Im Anhang finden Sie die Gehaltsnachweise", "Die SCHUFA habe ich beigefügt.", "Unterlagen siehe Anlage",
    "Please find my payslips attached.", "I have enclosed the documents"]) assert(announcesAttachment(t), t);
});
check("Mails ohne Ankündigung lösen keinen Hinweis aus", () => {
  for (const t of ["Ist die Wohnung noch frei?", "Ich möchte den Termin am Freitag absagen.", "Wann bekomme ich eine Rückmeldung zu meiner Bewerbung?",
    "Can I bring my partner to the viewing?"]) assert(!announcesAttachment(t), t);
});

// ---------- Objekt-Erkennung ----------
const o = (id: string, street: string, zip: string, am: string, live = true): CrmObject =>
  ({ object_id: id, title: `${street}, ${zip}`, street, zip, match_key: addressKey(street), am_email: am, am_name: am, live });
const objs = [o("MV-BBB002", "Georg-Schumann-Straße 288", "04159", "m@x", false), o("MV-BBB001", "Georg-Schumann-Straße 288", "04159", "m@x"),
  o("MV-BBB003", "Bergmannstraße 5", "10961", "a@x"), o("MV-BBB004", "Bergmennstraße 5", "10961", "b@x"), o("MV-BBB005", "Ringweg 1", "20095", "d@x"),
  o("MV-BBB006", "Ulmenstraße 12", "24103", "u@x"), o("MV-BBB007", "Kirschbergstraße 22a", "04159", "k@x")];

console.log("Objekt-Erkennung mit Tippfehlern");
check("Fall T-227: „Georg schumman Str 288“ → Georg-Schumann-Straße 288, AM eindeutig, Objekt in Vermarktung", () => {
  const t = matchObjects("Mit freundlichen Grüßen\nMax Muster\nWohnung Georg schumman Str 288", objs);
  assert(t.how === "adresse_unscharf" && t.amEmail === "m@x" && t.object?.object_id === "MV-BBB001", JSON.stringify(t));
});
check("„Strase“ und zusammengeschriebene Namen zählen nicht als Tippfehler im Namen", () => {
  assert(matchObjects("Georg-Schumann-Strase 288", objs).amEmail === "m@x", "Strase");
  assert(matchObjects("Georgschumannstr. 288 in Leipzig", objs).amEmail === "m@x", "zusammengeschrieben");
  assert(matchObjects("Kirschbergstrase 22 a", objs).amEmail === "k@x", "Strase mit Hausnummer-Buchstabe");
});
check("Exakte Schreibweise bleibt „adresse“; bei mehreren Objekten an der Adresse gewinnt das in Vermarktung", () => {
  const e = matchObjects("Georg-Schumann-Str. 288", objs);
  assert(e.how === "adresse" && e.amEmail === "m@x" && e.object?.object_id === "MV-BBB001", JSON.stringify(e));
});
check("Hausnummer muss exakt stimmen", () => {
  assert(matchObjects("Georg schumman Str 28", objs).how === null && matchObjects("Georg schumman Str 2888", objs).how === null, "Hausnummer");
});
check("Zwei Adressen gleich nah → kein Treffer (lieber Eingang ohne AM als falscher AM)", () => {
  assert(matchObjects("Bergmonnstr. 5", objs).how === null, JSON.stringify(matchObjects("Bergmonnstr. 5", objs)));
});
check("Kurze Straßennamen nur exakt (Ulmer Str. ist nicht Ulmenstr.)", () => {
  assert(matchObjects("Rinkweg 1", objs).how === null && matchObjects("Ulmer Str. 12", objs).how === null, "kurz");
});
check("Anfangsbuchstabe muss stimmen; ein fehlender Buchstabe im langen Namen ist erlaubt", () => {
  assert(matchObjects("Hirschbergstr. 22a", objs).how === null, "Hirschberg ≠ Kirschberg");
  assert(matchObjects("Kirchbergstr. 22a", objs).amEmail === "k@x", "Kirchberg → Kirschberg");
});
check("PLZ direkt hinter der Hausnummer muss zum Objekt passen", () => {
  assert(matchObjects("Kirchbergstr. 22a, 04159 Leipzig", objs).amEmail === "k@x", "PLZ passt");
  assert(matchObjects("Kirchbergstr. 22a, 80331 München", objs).how === null, "andere Stadt");
});
check("Anderer Straßenname mit gleicher Hausnummer ist kein Treffer", () => {
  assert(matchObjects("Ich wohne in der Schumannstr. 288 und suche eine Wohnung", objs).how === null, "Schumannstr.");
});

console.log("Adress-Normalisierung");
check("Straße/Str., Bindestriche, Umlaute, Akzente, Hausnummer mit Buchstabe", () => {
  assert(addressKey("Konsul-Schmidt-Straße 54") === addressKey("Konsul Schmidt Str. 54"), String(addressKey("Konsul-Schmidt-Straße 54")));
  assert(addressKey("Rheinstraße 25a") === "rheinstr 25a" && normalizeAddress("Rheinstr. 25 a") === "rheinstr 25a", normalizeAddress("Rheinstr. 25 a"));
  assert(addressKey("Renée-Sintenis-Straße 3") === "renee sintenisstr 3", String(addressKey("Renée-Sintenis-Straße 3")));
  assert(addressKey("Müllerstraße 7") === "muellerstr 7" && addressKey("Mastbrooker Weg") === null, "Umlaut / ohne Hausnummer");
});

console.log("Objekt-Erkennung wie bisher");
const base = [o("MV-AAA001", "Hauptstraße 4", "10115", "a@x"), o("MV-AAA002", "Hauptstraße 4", "80331", "b@x"), o("MV-AAA003", "Hauptstraße 49", "10115", "c@x"),
  o("MV-AAA004", "Ringweg 1", "20095", "d@x"), o("MV-AAA005", "Ringweg 1", "20095", "e@x", false)];
check("moovin-ID, PLZ entscheidet, Hausnummer exakt, Vermarktung hat Vorrang, kein Fehltreffer", () => {
  assert(matchObjects("Frage zu MV-AAA003", base).amEmail === "c@x", "ID");
  assert(matchObjects("Wohnung Hauptstr. 4, 10115 Berlin", base).amEmail === "a@x", "PLZ");
  assert(matchObjects("Wohnung Hauptstr. 4", base).amEmail === null, "ohne PLZ nicht eindeutig");
  assert(matchObjects("Hauptstraße 49 in Berlin", base).object?.object_id === "MV-AAA003", "Hausnummer 49 ≠ 4");
  assert(matchObjects("Ringweg 1", base).amEmail === "d@x", "Vermarktung hat Vorrang");
  assert(matchObjects("Ich suche eine Wohnung in Hamburg", base).how === null, "Fehltreffer");
});

console.log("Objekt nicht mehr aktiv im CRM (T-276)");
const closed = [o("MV-RYY754", "Am Hohen Kreuz 9", "93426", "u@x", false)];
const t276 = "I visit the apartment number 10 2nd floor but it was not in my profile.\n> Wie hat Ihnen die Besichtigung in der Am Hohen\n> Kreuz 9, 93426 Roding ( https://app.moovin.de/r/properties/MV-RYY754 ) gefallen?";
check("moovin-ID eines nicht mehr aktiven Objekts (z. B. Abschluss verloren) → AM laut CRM", () => {
  const m = matchWithInactive(t276, base, closed);
  assert(m.how === "moovin_id" && m.amEmail === "u@x" && m.object?.object_id === "MV-RYY754", JSON.stringify(m));
});
check("Nur die Adresse eines nicht mehr aktiven Objekts → kein Treffer; aktive Objekte haben Vorrang", () => {
  assert(matchWithInactive("Wohnung Am Hohen Kreuz 9, 93426 Roding", base, closed).how === null, "Adresse");
  assert(matchWithInactive("Frage zu MV-AAA003 und MV-RYY754", base, closed).amEmail === "c@x", "aktiv zuerst");
});

console.log(`\n${ok} bestanden, ${failed.length} fehlgeschlagen`);
if (failed.length) process.exit(1);
