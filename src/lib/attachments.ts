/**
 * Anhänge sicher ausliefern: Der Dateityp wird am Inhalt erkannt (erste Bytes), nicht an der Angabe des Absenders.
 * Vorschau nur für PDF und gängige Bilder; Office-Dateien nur als Download; alles andere (Programme, Archive,
 * HTML/SVG, Dateien mit Makros, Unbekanntes) ist gesperrt.
 */

export type AttachmentKind = "pdf" | "image" | "office" | "blocked";

export type AttachmentClass = {
  kind: AttachmentKind;
  /** Content-Type, mit dem die Datei ausgeliefert wird (nie der vom Absender angegebene). */
  mime: string;
  /** Darf im Browser als Vorschau geöffnet werden. */
  preview: boolean;
  /** Grund bei gesperrten Dateien (für die Anzeige im Ticket). */
  reason?: string;
};

const MACRO_EXT = /\.(docm|dotm|xlsm|xltm|xlam|pptm|potm|ppam|ppsm|sldm)$/i;
const OFFICE_ZIP: Record<string, string> = {
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  odt: "application/vnd.oasis.opendocument.text",
  ods: "application/vnd.oasis.opendocument.spreadsheet",
};
const OFFICE_OLE: Record<string, string> = { doc: "application/msword", xls: "application/vnd.ms-excel" };

function startsWith(b: Uint8Array, sig: number[], offset = 0) {
  if (b.length < offset + sig.length) return false;
  return sig.every((v, i) => b[offset + i] === v);
}
const ascii = (s: string) => [...s].map((c) => c.charCodeAt(0));

export function extOf(filename: string): string {
  const m = /\.([a-z0-9]{1,8})$/i.exec(filename.trim());
  return m ? m[1].toLowerCase() : "";
}

/** Erkennt den Typ anhand der ersten Bytes (16 reichen) und der Dateiendung. */
export function classifyAttachment(filename: string, head: Uint8Array): AttachmentClass {
  const ext = extOf(filename);
  const blocked = (reason: string): AttachmentClass => ({ kind: "blocked", mime: "application/octet-stream", preview: false, reason });

  if (MACRO_EXT.test(filename)) return blocked("Office-Datei mit Makros");
  if (startsWith(head, ascii("%PDF-"))) return { kind: "pdf", mime: "application/pdf", preview: true };
  if (startsWith(head, [0xff, 0xd8, 0xff])) return { kind: "image", mime: "image/jpeg", preview: true };
  if (startsWith(head, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return { kind: "image", mime: "image/png", preview: true };
  if (startsWith(head, ascii("GIF87a")) || startsWith(head, ascii("GIF89a"))) return { kind: "image", mime: "image/gif", preview: true };
  if (startsWith(head, ascii("RIFF")) && startsWith(head, ascii("WEBP"), 8)) return { kind: "image", mime: "image/webp", preview: true };
  // HEIC/HEIF (iPhone-Fotos): Browser zeigen sie meist nicht an → nur Download
  if (startsWith(head, ascii("ftyp"), 4) && ["heic", "heix", "hevc", "heif", "mif1", "msf1"].some((b) => startsWith(head, ascii(b), 8)))
    return { kind: "image", mime: "image/heic", preview: false };
  // Word/Excel neu (ZIP-Container) – nur mit passender Endung, sonst ist es ein beliebiges Archiv
  if (startsWith(head, [0x50, 0x4b, 0x03, 0x04])) {
    if (OFFICE_ZIP[ext]) return { kind: "office", mime: OFFICE_ZIP[ext], preview: false };
    return blocked("Archiv (ZIP)");
  }
  // Word/Excel alt (OLE)
  if (startsWith(head, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])) {
    if (OFFICE_OLE[ext]) return { kind: "office", mime: OFFICE_OLE[ext], preview: false };
    return blocked("Unbekannte Office-Datei");
  }
  if (startsWith(head, ascii("MZ")) || startsWith(head, [0x7f, 0x45, 0x4c, 0x46])) return blocked("Programmdatei");
  return blocked("Dateityp nicht erlaubt");
}

/** Endungen, die zum erkannten Inhalt passen (Office-Dateien sind schon über die Endung erkannt). */
const CONTENT_EXT: Record<string, string[]> = {
  "application/pdf": ["pdf"],
  "image/jpeg": ["jpg", "jpeg", "jpe", "jfif"],
  "image/png": ["png"],
  "image/gif": ["gif"],
  "image/webp": ["webp"],
  "image/heic": ["heic", "heif"],
};
const WINDOWS_RESERVED = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])(\.|$)/i;
/** Steuerzeichen und unsichtbare Richtungs-/Formatzeichen – mit ihnen lässt sich eine Endung optisch tarnen. */
function invisible(c: number) {
  return c < 0x20 || (c >= 0x7f && c <= 0x9f) || (c >= 0x200b && c <= 0x200f) || (c >= 0x202a && c <= 0x202e) || (c >= 0x2060 && c <= 0x2069) || c === 0xfeff;
}

/** Dateiname zum Speichern: ohne Pfade, Steuer- und unsichtbare Zeichen, auch unter Windows gültig, höchstens 120 Zeichen. */
export function safeFilename(filename: string): string {
  const visible = [...filename.normalize("NFC")].filter((ch) => !invisible(ch.codePointAt(0) ?? 0)).join("");
  let name = visible.replace(/[\\/:*?"<>|]/g, "_").replace(/\s+/g, " ").replace(/^[. ]+|[. ]+$/g, "") || "anhang";
  if (WINDOWS_RESERVED.test(name)) name = `_${name}`;
  const chars = [...name];
  if (chars.length > 120) {
    const ext = extOf(name);
    name = ext ? `${chars.slice(0, 119 - ext.length).join("").replace(/[. ]+$/, "")}.${ext}` : chars.slice(0, 120).join("");
  }
  return name;
}

/**
 * Dateiname, unter dem ein Anhang auf dem Rechner landet (Download und Archiv): bereinigt, und die Endung passt zum
 * erkannten Inhalt. Der Typ wird am Inhalt erkannt – auf dem Rechner entscheidet aber die Endung, womit die Datei
 * geöffnet wird. „Rechnung.bat“ mit PDF-Anfang wird deshalb zu „Rechnung.bat.pdf“.
 */
export function downloadName(filename: string, cls: AttachmentClass): string {
  const name = safeFilename(filename);
  const exts = CONTENT_EXT[cls.mime];
  return !exts || exts.includes(extOf(name)) ? name : `${name}.${exts[0]}`;
}

/** Dateiname für Content-Disposition: ASCII-Fallback plus UTF-8 (RFC 5987), ohne Steuerzeichen und Anführungszeichen. */
export function contentDisposition(type: "inline" | "attachment", filename: string): string {
  const clean = filename.replace(/[\x00-\x1f\x7f"\\/]/g, "_").slice(0, 150) || "anhang";
  const fallback = clean.normalize("NFKD").replace(/[^\x20-\x7e]/g, "_");
  return `${type}; filename="${fallback}"; filename*=UTF-8''${encodeURIComponent(clean)}`;
}
