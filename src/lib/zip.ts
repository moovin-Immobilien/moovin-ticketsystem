/**
 * ZIP-Archiv ohne Kompression („store“) für „Alle herunterladen“ bei Anhängen – bewusst ohne Zusatzpaket.
 * PDFs und Fotos sind bereits komprimiert; das Archiv bündelt nur. Weil nichts komprimiert wird, steht die Größe
 * vorab fest (Content-Length), und es liegt immer nur eine Datei im Speicher.
 * Klassisches Format ohne ZIP64: Die Grenzen unten liegen weit unter 4 GB und 65.535 Dateien.
 */
import { crc32 } from "node:zlib";

export type ZipEntry = { name: string; size: number; modified?: Date };

/** Obergrenzen für ein Archiv – schützen Laufzeit und Speicher; darüber bleibt der Einzel-Download. */
export const ZIP_MAX_BYTES = 1024 ** 3;
export const ZIP_MAX_FILES = 500;

const enc = new TextEncoder();
const UTF8_NAMES = 0x0800;
const PIECE = 256 * 1024;

/** Macht Namen eindeutig (ohne Rücksicht auf Groß-/Kleinschreibung): „Scan.pdf“, „Scan (2).pdf“ … */
export function uniqueNames(names: string[]): string[] {
  const used = new Set<string>();
  return names.map((name) => {
    const dot = name.lastIndexOf(".");
    const [stem, ext] = dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, ""];
    let candidate = name;
    for (let n = 2; used.has(candidate.toLowerCase()); n++) candidate = `${stem} (${n})${ext}`;
    used.add(candidate.toLowerCase());
    return candidate;
  });
}

/** Größe des fertigen Archivs in Bytes. */
export function zipSize(entries: ZipEntry[]): number {
  return entries.reduce((sum, e) => sum + 30 + 46 + 2 * enc.encode(e.name).length + e.size, 22);
}

/** ZIP kennt nur Ortszeit ohne Zeitzone – geschrieben wird deutsche Zeit, wie in der Oberfläche. */
function dosTime(d: Date) {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Berlin", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" }).formatToParts(d);
  const p = (type: string) => Number(parts.find((x) => x.type === type)?.value ?? 0);
  const year = Math.min(Math.max(p("year"), 1980), 2107);
  return { time: (p("hour") << 11) | (p("minute") << 5) | (p("second") >> 1), date: ((year - 1980) << 9) | (p("month") << 5) | p("day") };
}

type Meta = { name: Uint8Array; size: number; crc: number; time: number; date: number };

function localHeader(m: Meta): Uint8Array {
  const b = new Uint8Array(30 + m.name.length);
  const v = new DataView(b.buffer);
  v.setUint32(0, 0x04034b50, true);
  v.setUint16(4, 20, true); // benötigte Version 2.0
  v.setUint16(6, UTF8_NAMES, true);
  v.setUint16(8, 0, true); // ohne Kompression
  v.setUint16(10, m.time, true);
  v.setUint16(12, m.date, true);
  v.setUint32(14, m.crc, true);
  v.setUint32(18, m.size, true);
  v.setUint32(22, m.size, true);
  v.setUint16(26, m.name.length, true);
  b.set(m.name, 30);
  return b;
}

function directoryEntry(m: Meta, offset: number): Uint8Array {
  const b = new Uint8Array(46 + m.name.length);
  const v = new DataView(b.buffer);
  v.setUint32(0, 0x02014b50, true);
  v.setUint16(4, 20, true);
  v.setUint16(6, 20, true);
  v.setUint16(8, UTF8_NAMES, true);
  v.setUint16(10, 0, true);
  v.setUint16(12, m.time, true);
  v.setUint16(14, m.date, true);
  v.setUint32(16, m.crc, true);
  v.setUint32(20, m.size, true);
  v.setUint32(24, m.size, true);
  v.setUint16(28, m.name.length, true);
  v.setUint32(42, offset, true); // Position des Dateikopfs im Archiv
  b.set(m.name, 46);
  return b;
}

function endOfDirectory(count: number, dirSize: number, dirOffset: number): Uint8Array {
  const b = new Uint8Array(22);
  const v = new DataView(b.buffer);
  v.setUint32(0, 0x06054b50, true);
  v.setUint16(8, count, true);
  v.setUint16(10, count, true);
  v.setUint32(12, dirSize, true);
  v.setUint32(16, dirOffset, true);
  return b;
}

/**
 * Liefert das Archiv stückweise: je Datei Kopf und Inhalt, am Ende das Inhaltsverzeichnis.
 * `load` holt den Inhalt der Datei mit dem angegebenen Index – erst dann, wenn sie an der Reihe ist.
 * Weicht die Größe von der angekündigten ab, bricht der Strom ab (sonst stimmte die angekündigte Gesamtgröße nicht).
 */
export async function* zipStream(entries: ZipEntry[], load: (index: number) => Promise<Uint8Array>): AsyncGenerator<Uint8Array, void, undefined> {
  if (entries.length > ZIP_MAX_FILES || zipSize(entries) > ZIP_MAX_BYTES) throw new Error("ZIP: zu viele oder zu große Dateien");
  const directory: Uint8Array[] = [];
  let offset = 0;
  for (let i = 0; i < entries.length; i++) {
    const data = await load(i);
    if (data.length !== entries[i].size) throw new Error(`ZIP: Datei ${i + 1} hat ${data.length} statt ${entries[i].size} Bytes`);
    const meta: Meta = { name: enc.encode(entries[i].name), size: data.length, crc: crc32(data), ...dosTime(entries[i].modified ?? new Date()) };
    const head = localHeader(meta);
    directory.push(directoryEntry(meta, offset));
    yield head;
    for (let o = 0; o < data.length; o += PIECE) yield data.subarray(o, o + PIECE);
    offset += head.length + data.length;
  }
  for (const d of directory) yield d;
  yield endOfDirectory(entries.length, directory.reduce((sum, d) => sum + d.length, 0), offset);
}
