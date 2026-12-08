// Objekt-Erkennung im Mailtext und Namensabgleich AM → Mailadresse. Reine Funktionen (ohne DB), damit sie testbar bleiben.

export type CrmObject = {
  object_id: string; // moovin-ID (z. B. MV-ABC123) oder CRM-<id>
  title: string | null;
  street: string | null;
  zip: string | null;
  match_key: string | null; // normalisierte „Straße Hausnummer“
  am_email: string | null;
  am_name: string | null;
  /** in Vermarktung (online, Quervermarktung, Mieter vorschlagen, Mietvertrag, Exposé) – gewinnt bei Mehrdeutigkeit */
  live?: boolean;
};

export type ObjectMatch = {
  /** „adresse_unscharf“ = Adresse nur mit Tippfehler-Toleranz erkannt (Schreibweise in der Mail weicht vom CRM ab) */
  how: "moovin_id" | "adresse" | "adresse_unscharf" | null;
  candidates: CrmObject[];
  /** genau ein AM über alle Treffer → zuständig; sonst null */
  amEmail: string | null;
  amName: string | null;
  /** Objekt nur, wenn alle Treffer dieselbe Adresse haben */
  object: CrmObject | null;
  note: string | null;
};

/** Kleinbuchstaben, Umlaute ausgeschrieben, „Straße/Strasse/Str.“ → „str“, Bindestriche/Satzzeichen → Leerzeichen, „25 a“ → „25a“. */
export function normalizeAddress(s: string): string {
  return ` ${s} `
    .toLowerCase()
    .replace(/ß/g, "ss").replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue")
    .normalize("NFKD").replace(/[̀-ͯ]/g, "")
    .replace(/[-_,;:()"'„“”/\\|]+/g, " ")
    .replace(/(strasse|str\.|str)(?=[\s\d.]|$)/g, "str ")
    .replace(/\s+str(?=\s)/g, "str")
    .replace(/\.(?!\d)/g, " ")
    .replace(/(\d+)\s+([a-z])(?![a-z0-9])/g, "$1$2")
    .replace(/\s+/g, " ")
    .trim();
}

/** Schlüssel für die Adress-Suche: nur mit Hausnummer, sonst null (z. B. Stellplätze ohne Nummer). */
export function addressKey(street: string | null | undefined): string | null {
  if (!street) return null;
  const n = normalizeAddress(street);
  // „Overbeckstraße 2-4“ → „overbeckstr 2“ (erste Hausnummer genügt)
  const m = n.match(/^(.*?\D)\s?(\d+[a-z]?)(?:\s.*)?$/);
  if (!m) return null;
  const key = `${m[1].trim()} ${m[2]}`.replace(/\s+/g, " ");
  return key.length >= 6 ? key : null;
}

const ID_RE = /\bMV-[A-Z]{3}\d{3}\b/gi;

function escapeRe(s: string) { return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); }

/** Editierabstand (Levenshtein) mit Obergrenze: liefert max + 1, sobald die Grenze überschritten ist. */
function editDistance(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let rowMin = i;
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (cur[j] < rowMin) rowMin = cur[j];
    }
    if (rowMin > max) return max + 1;
    prev = cur;
  }
  return prev[b.length];
}

/**
 * Erlaubte Tippfehler im Straßennamen (ohne Leerzeichen gezählt, inkl. „str“): ab 10 Zeichen einer, ab 14 Zeichen zwei.
 * Kurze Namen nur exakt – dort liegen echte Nachbarn zu dicht beieinander (Ulmenstr./Ulmer Str., Bruchstr./Buchstr.).
 */
function typoBudget(len: number): number { return len >= 14 ? 2 : len >= 10 ? 1 : 0; }

/**
 * Tippfehler-Toleranz – nur wenn es keinen exakten Adresstreffer gibt: „Georg schumman Str 288“ → „georg schumannstr 288“ (T-227).
 * Die Hausnummer muss exakt stimmen, der Straßenname direkt davor darf leicht abweichen (Buchstabendreher, „Strase“, andere Wortgrenzen);
 * der Anfangsbuchstabe muss stimmen (Hirschbergstr. ist nicht Kirschbergstr.). Steht direkt hinter der Hausnummer eine PLZ,
 * muss sie zum Objekt passen (die Wohnadresse des Absenders in einer anderen Stadt ist kein Treffer).
 * Es zählt nur die beste Übereinstimmung, und nur, wenn sie auf genau EINE Adresse zeigt – sonst lieber kein Treffer
 * (Eingang ohne AM) als ein falscher AM.
 */
function fuzzyAddressMatches(norm: string, objects: CrmObject[]): CrmObject[] {
  const tokens = norm.trim().split(" ");
  const at = new Map<string, number[]>(); // Hausnummer → Positionen im Text
  tokens.forEach((t, i) => { if (/^\d+[a-z]?$/.test(t)) at.set(t, [...(at.get(t) ?? []), i]); });
  if (!at.size) return [];
  const zips = new Map<string, Set<string>>(); // Adresse → PLZ der Objekte dort
  for (const o of objects) if (o.match_key && o.zip) zips.set(o.match_key, (zips.get(o.match_key) ?? new Set()).add(o.zip));
  const dist = new Map<string, number>(); // Adresse (match_key) → Abstand, nur Treffer innerhalb der Toleranz
  for (const o of objects) {
    const key = o.match_key;
    if (!key || dist.has(key)) continue;
    const cut = key.lastIndexOf(" ");
    if (cut < 1) continue;
    const name = key.slice(0, cut);
    const compact = name.replace(/ /g, "");
    const budget = typoBudget(compact.length);
    const positions = budget ? at.get(key.slice(cut + 1)) : undefined;
    if (!positions) continue;
    const words = name.split(" ").length;
    let best = budget + 1;
    for (const pos of positions) {
      const after = tokens[pos + 1] ?? "";
      if (/^\d{5}$/.test(after) && zips.has(key) && !zips.get(key)!.has(after)) continue;
      for (let n = Math.max(1, words - 1); n <= words + 1 && n <= pos; n++) {
        let cand = tokens.slice(pos - n, pos).join("");
        // „Strase“, „Strasse.“ & Co. zählen nicht als Tippfehler im Namen
        if (compact.endsWith("str")) cand = cand.replace(/str[a-z]{1,3}$/, "str");
        if (cand[0] !== compact[0]) continue;
        best = Math.min(best, editDistance(compact, cand, budget));
      }
    }
    if (best <= budget) dist.set(key, best);
  }
  if (!dist.size) return [];
  const min = Math.min(...dist.values());
  const keys = [...dist].filter(([, d]) => d === min).map(([k]) => k);
  if (keys.length !== 1) return [];
  return objects.filter((o) => o.match_key === keys[0]);
}

/**
 * Sucht Objekte im Mailtext: zuerst moovin-ID (MV-ABC123), dann „Straße Hausnummer“ (mit PLZ zur Unterscheidung,
 * wenn dieselbe Adresse in mehreren Orten vorkommt), zuletzt dieselbe Adresse mit Tippfehler-Toleranz.
 * Zuständig ist der AM nur, wenn alle Treffer denselben AM haben.
 */
export function matchObjects(text: string, objects: CrmObject[]): ObjectMatch {
  const none: ObjectMatch = { how: null, candidates: [], amEmail: null, amName: null, object: null, note: null };
  if (!text.trim() || !objects.length) return none;

  let how: ObjectMatch["how"] = null;
  let cands: CrmObject[] = [];
  const ids = new Set((text.match(ID_RE) ?? []).map((x) => x.toUpperCase()));
  if (ids.size) {
    cands = objects.filter((o) => ids.has(o.object_id.toUpperCase()));
    if (cands.length) how = "moovin_id";
  }
  if (!cands.length) {
    const norm = ` ${normalizeAddress(text)} `;
    cands = objects.filter((o) => o.match_key && new RegExp(`[^a-z0-9]${escapeRe(o.match_key)}(?![0-9a-z])`).test(norm));
    const exact = cands.length > 0;
    if (!exact) cands = fuzzyAddressMatches(norm, objects);
    if (cands.length) {
      how = exact ? "adresse" : "adresse_unscharf";
      // Gleiche Straße in mehreren Orten: PLZ aus dem Text entscheidet, wenn vorhanden
      const zips = new Set(cands.map((c) => c.zip).filter(Boolean));
      if (zips.size > 1) {
        const inText = cands.filter((c) => c.zip && new RegExp(`(^|\\D)${c.zip}(\\D|$)`).test(text));
        if (inText.length) cands = inText;
      }
      // „Markt 1“ steckt in „Am Markt 1“: der längere Treffer gewinnt
      cands = cands.filter((c) => !cands.some((d) => d.match_key!.length > c.match_key!.length && d.match_key!.endsWith(c.match_key!)));
    }
  }
  if (!cands.length) return none;

  // Verschiedene AMs an derselben Adresse: Objekte in Vermarktung haben Vorrang vor Auftragseingang/On Hold
  if (new Set(cands.map((c) => c.am_email)).size > 1 && cands.some((c) => c.live)) cands = cands.filter((c) => c.live);
  const ams = [...new Set(cands.map((c) => c.am_email).filter(Boolean))] as string[];
  const addrs = new Set(cands.map((c) => c.match_key ?? c.object_id));
  // Mehrere Objekte an derselben Adresse (z. B. Folgeauftrag): das Objekt in Vermarktung ist gemeint
  const object = addrs.size === 1 ? cands.find((c) => c.live) ?? cands[0] : null;
  const amEmail = ams.length === 1 && cands.every((c) => c.am_email === ams[0]) ? ams[0] : null;
  const amName = amEmail ? cands.find((c) => c.am_email === amEmail)?.am_name ?? null : null;
  let note: string | null = null;
  if (!amEmail && ams.length > 1) note = `Mehrere Objekte verschiedener AMs erkannt (${[...new Set(cands.map((c) => c.am_name).filter(Boolean))].join(", ")})`;
  else if (!amEmail) note = `Objekt erkannt (${cands[0].title ?? cands[0].object_id}), aber kein AM im CRM zuordenbar`;
  return { how, candidates: cands.slice(0, 10), amEmail, amName, object, note };
}

/**
 * Erkennung mit Rückfall auf nicht mehr aktive Objekte (Abschluss im CRM z. B. „verloren“ oder älter als 60 Tage):
 * Dort zählt nur eine moovin-ID in der Mail – sie ist eindeutig, der AM laut CRM bleibt zuständig (Livetest T-276).
 * Adressen werden nur gegen aktive Objekte geprüft, weil dieselbe Adresse später neu vermarktet werden kann.
 */
export function matchWithInactive(text: string, active: CrmObject[], inactive: CrmObject[]): ObjectMatch {
  const m = matchObjects(text, active);
  if (m.how) return m;
  const old = matchObjects(text, inactive);
  return old.how === "moovin_id" ? old : m;
}

// ---------- AM-Name (CRM-Auswahlliste) → Mailadresse (CRM-Benutzer) ----------

function normName(s: string) {
  return s.toLowerCase().replace(/ß/g, "ss").replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue")
    .normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^a-z\s-]/g, " ").replace(/\s+/g, " ").trim();
}

/**
 * Ordnet einen AM-Namen aus dem CRM („Lillyan-Mia Gehlsen“) einem CRM-Benutzer zu („Lilly Gehlsen“, gehlsen@…).
 * Regel: gleicher Nachname und ein Vorname-Teil ist Präfix des anderen (mind. 3 Zeichen). Aktive Benutzer zuerst.
 * Mehrdeutig → null (lieber Allgemeiner Eingang als falscher AM).
 */
export function resolveAmEmail(name: string, users: { full_name: string; email: string; active: boolean }[]): string | null {
  const n = normName(name);
  if (!n) return null;
  const exact = users.filter((u) => normName(u.full_name) === n);
  const pick = (list: typeof users) => {
    const act = list.filter((u) => u.active);
    const pool = act.length ? act : list;
    const emails = [...new Set(pool.map((u) => u.email.toLowerCase()))];
    return emails.length === 1 ? emails[0] : null;
  };
  if (exact.length) return pick(exact);
  const parts = n.split(" ");
  const last = parts.at(-1)!;
  const firsts = parts.slice(0, -1).flatMap((p) => p.split("-")).filter((p) => p.length >= 3);
  const fuzzy = users.filter((u) => {
    const q = normName(u.full_name).split(" ");
    if (q.at(-1) !== last) return false;
    const qf = q.slice(0, -1).flatMap((p) => p.split("-")).filter((p) => p.length >= 3);
    return firsts.some((a) => qf.some((b) => a.startsWith(b) || b.startsWith(a)));
  });
  return fuzzy.length ? pick(fuzzy) : null;
}
