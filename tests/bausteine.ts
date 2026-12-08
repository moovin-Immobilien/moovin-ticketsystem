// Schnelltest der reinen Bausteine – ohne Server, ohne Datenbank, ohne Kosten (läuft in Sekunden).
//
//   npm run test:unit
//
// Prüft die Regeln, die beim Livetest am 08.12.2026 (T-227) nachgeschärft wurden: welche Brevo-Anhänge als Unterlagen
// übernommen werden, wann eine Mail einen Anhang ankündigt und wie Adressen mit Tippfehlern einem Objekt zugeordnet werden.
// Dazu „Alle herunterladen“: sichere Dateinamen und das ZIP-Archiv der Anhänge.
// Die Oberfläche und die Abläufe mit Datenbank prüft weiterhin `npm run test:e2e`.

import { parseBrevo, announcesAttachment } from "../src/lib/inbound/parse";
import { addressKey, normalizeAddress, matchObjects, matchWithInactive, type CrmObject } from "../src/lib/crm/match";
import { classifyAttachment, downloadName, safeFilename } from "../src/lib/attachments";
import { uniqueNames, zipSize, zipStream, ZIP_MAX_FILES, type ZipEntry } from "../src/lib/zip";
import { crc32 } from "node:zlib";

let ok = 0;
const failed: string[] = [];
function check(name: string, fn: () => void) {
  try { fn(); ok++; console.log(`  ✓ ${name}`); } catch (e) { failed.push(name); console.log(`  ✗ ${name}\n      ${(e as Error).message}`); }
}
function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(msg);
}
async function checkAsync(name: string, fn: () => Promise<void>) {
  try { await fn(); ok++; console.log(`  ✓ ${name}`); } catch (e) { failed.push(name); console.log(`  ✗ ${name}\n      ${(e as Error).message}`); }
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

// ---------- Anhänge herunterladen ----------
const bytes = (t: string) => new TextEncoder().encode(t);
const PDF = bytes("%PDF-1.7 Test"), JPG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]), EXE = bytes("MZ Programm");
const RLO = String.fromCharCode(0x202e); // unsichtbares Zeichen „ab hier von rechts nach links“

console.log("Dateinamen beim Herunterladen");
check("Endung passt zum erkannten Inhalt – auch wenn der Absender etwas anderes behauptet", () => {
  const name = (file: string, head: Uint8Array) => downloadName(file, classifyAttachment(file, head));
  assert(name("Gehaltsnachweis Oktober.pdf", PDF) === "Gehaltsnachweis Oktober.pdf", name("Gehaltsnachweis Oktober.pdf", PDF));
  assert(name("IMG_0001.JPEG", JPG) === "IMG_0001.JPEG" && name("Foto.png", JPG) === "Foto.png.jpg", name("Foto.png", JPG));
  assert(name("Rechnung.bat", PDF) === "Rechnung.bat.pdf" && name("Scan.html", PDF) === "Scan.html.pdf", name("Rechnung.bat", PDF));
  assert(name("Scan 2026.12.08", PDF) === "Scan 2026.12.08.pdf", name("Scan 2026.12.08", PDF));
  assert(name(`Ausweis${RLO}fdp.exe`, PDF) === "Ausweisfdp.exe.pdf", "getarnte Endung");
  assert(classifyAttachment("Bewerbung.pdf", EXE).kind === "blocked", "Programm mit PDF-Endung muss gesperrt bleiben");
});
check("Namen ohne Pfade, Steuerzeichen und Windows-Fallen; höchstens 120 Zeichen; leer wird „anhang“", () => {
  assert(safeFilename("../../etc/passwd") === "_.._etc_passwd", safeFilename("../../etc/passwd"));
  assert(safeFilename("C:\\Users\\x\\a.pdf") === "C__Users_x_a.pdf", safeFilename("C:\\Users\\x\\a.pdf"));
  assert(safeFilename(" .versteckt.pdf. ") === "versteckt.pdf" && safeFilename("a\tb\n.pdf") === "ab.pdf", safeFilename("a\tb\n.pdf"));
  assert(safeFilename("CON.pdf") === "_CON.pdf" && safeFilename("nul") === "_nul" && safeFilename("Konto.pdf") === "Konto.pdf", safeFilename("CON.pdf"));
  assert(safeFilename("") === "anhang" && safeFilename(" . ") === "anhang", safeFilename(" . "));
  const long = safeFilename(`${"ä".repeat(200)}.pdf`);
  assert([...long].length === 120 && long.endsWith(".pdf"), `${[...long].length} Zeichen`);
});
check("Gleiche Namen werden durchnummeriert, auch bei anderer Groß-/Kleinschreibung", () => {
  const n = uniqueNames(["Scan.pdf", "scan.PDF", "Scan.pdf", "Scan (2).pdf", "ohne", "ohne"]);
  assert(JSON.stringify(n) === JSON.stringify(["Scan.pdf", "scan (2).PDF", "Scan (3).pdf", "Scan (2) (2).pdf", "ohne", "ohne (2)"]), JSON.stringify(n));
  assert(new Set(n.map((x) => x.toLowerCase())).size === n.length, "nicht eindeutig");
});

/** Liest ein ZIP wieder ein (Verzeichnis am Ende → Dateiköpfe → Inhalte) und prüft dabei Längen und Prüfsummen. */
function readZip(zip: Uint8Array) {
  const v = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
  const end = zip.length - 22;
  assert(v.getUint32(end, true) === 0x06054b50, "Ende des Verzeichnisses fehlt");
  const count = v.getUint16(end + 10, true), dirSize = v.getUint32(end + 12, true), dirOffset = v.getUint32(end + 16, true);
  assert(dirOffset + dirSize === end, "Verzeichnis liegt nicht direkt vor dem Ende");
  const dec = new TextDecoder("utf-8", { fatal: true });
  const out: { name: string; data: Uint8Array; time: number; date: number }[] = [];
  let p = dirOffset;
  for (let i = 0; i < count; i++) {
    assert(v.getUint32(p, true) === 0x02014b50, `Verzeichniseintrag ${i}`);
    const flags = v.getUint16(p + 8, true), method = v.getUint16(p + 10, true), crc = v.getUint32(p + 16, true), size = v.getUint32(p + 24, true);
    const nameLen = v.getUint16(p + 28, true), local = v.getUint32(p + 42, true);
    const name = dec.decode(zip.subarray(p + 46, p + 46 + nameLen));
    assert(flags === 0x0800 && method === 0 && v.getUint32(p + 20, true) === size, `Eintrag ${name}`);
    assert(v.getUint32(local, true) === 0x04034b50 && v.getUint32(local + 14, true) === crc && v.getUint32(local + 18, true) === size, `Dateikopf ${name}`);
    assert(dec.decode(zip.subarray(local + 30, local + 30 + v.getUint16(local + 26, true))) === name, `Name im Dateikopf ${name}`);
    const data = zip.subarray(local + 30 + nameLen, local + 30 + nameLen + size);
    assert(crc32(data) === crc, `Prüfsumme ${name}`);
    out.push({ name, data, time: v.getUint16(p + 12, true), date: v.getUint16(p + 14, true) });
    p += 46 + nameLen;
  }
  assert(p === end, "Verzeichnis hat eine andere Länge als angegeben");
  return out;
}
async function collect(entries: ZipEntry[], load: (i: number) => Promise<Uint8Array>) {
  const parts: Uint8Array[] = [];
  for await (const part of zipStream(entries, load)) parts.push(part);
  return Buffer.concat(parts);
}

(async () => {
  console.log("ZIP-Archiv der Anhänge");
  const big = new Uint8Array(700_000).map((_, i) => (i * 31) % 251);
  const contents = [PDF, JPG, new Uint8Array(0), big];
  const entries: ZipEntry[] = [
    { name: "Gehaltsnachweis Oktober.pdf", size: PDF.length, modified: new Date("2026-12-08T15:02:10Z") },
    { name: "Personalausweis Vorder- und Rückseite – Müller.jpg", size: JPG.length, modified: new Date("2026-07-01T10:00:00Z") },
    { name: "leer.pdf", size: 0 },
    { name: "Mietschuldenfreiheit.pdf", size: big.length },
  ];
  await checkAsync("Archiv ist lesbar: Namen (Umlaute), Inhalte, Prüfsummen, angekündigte Größe, deutsche Uhrzeit", async () => {
    let inMemory = 0, most = 0;
    const zip = await collect(entries, async (i) => { most = Math.max(most, ++inMemory); await Promise.resolve(); inMemory--; return contents[i]; });
    assert(zip.length === zipSize(entries), `${zip.length} Bytes statt ${zipSize(entries)}`);
    const files = readZip(zip);
    assert(files.length === 4 && files.every((f, i) => f.name === entries[i].name && Buffer.compare(f.data, contents[i]) === 0), files.map((f) => f.name).join(", "));
    assert(most === 1, "mehr als eine Datei gleichzeitig geladen");
    // 08.12.2026 15:02:10 UTC = 16:02:10 in Deutschland (Winterzeit); 01.07.2026 10:00 UTC = 12:00 (Sommerzeit)
    assert(files[0].date === (((2026 - 1980) << 9) | (12 << 5) | 8) && files[0].time === ((16 << 11) | (2 << 5) | 5), `${files[0].date} ${files[0].time}`);
    assert(files[1].time === (12 << 11), `Sommerzeit ${files[1].time}`);
  });
  await checkAsync("Abbruch, wenn eine Datei eine andere Größe hat als angekündigt oder das Archiv zu groß würde", async () => {
    const fails = async (e: ZipEntry[], load: (i: number) => Promise<Uint8Array>) => { try { await collect(e, load); return false; } catch { return true; } };
    assert(await fails([{ name: "a.pdf", size: 5 }], async () => PDF), "falsche Größe nicht bemerkt");
    assert(await fails([{ name: "a.pdf", size: 2 ** 31 }], async () => PDF), "zu großes Archiv nicht abgelehnt");
    assert(await fails(Array.from({ length: ZIP_MAX_FILES + 1 }, (_, i) => ({ name: `${i}.pdf`, size: 0 })), async () => new Uint8Array(0)), "zu viele Dateien nicht abgelehnt");
  });

  console.log(`\n${ok} bestanden, ${failed.length} fehlgeschlagen`);
  if (failed.length) process.exit(1);
})();
