import "server-only";
import { sql } from "../db";
import { matchObjects, matchWithInactive, type CrmObject, type ObjectMatch } from "./match";

// Objekte für die Erkennung im Mailtext (einige Tausend Zeilen) im Speicher. Jede Instanz prüft per kurzer Abfrage,
// ob seit dem Laden ein Abgleich lief (Stand + Anzahl) – so bleibt keine Serverless-Instanz auf altem Stand.
let cache: { version: string; rows: CrmObject[] } | null = null;

export function invalidateObjectCache() { cache = null; inactiveCache = null; }

async function matchable(): Promise<CrmObject[]> {
  const [v] = await sql`select coalesce(max(synced_at)::text, '') || ':' || count(*) as version from ticket.crm_objects where active`;
  if (cache && cache.version === v.version) return cache.rows;
  const rows = await sql<CrmObject[]>`select object_id, title, street, zip, match_key, am_email, am_name, live from ticket.crm_objects where active`;
  cache = { version: String(v.version), rows: [...rows] };
  return cache.rows;
}

// Nicht mehr aktive Objekte (Abschluss im CRM z. B. „verloren“ oder älter als 60 Tage) – nur für die Erkennung per moovin-ID.
let inactiveCache: { version: string; rows: CrmObject[] } | null = null;
async function inactiveWithId(): Promise<CrmObject[]> {
  const [v] = await sql`select coalesce(max(synced_at)::text, '') || ':' || count(*) as version from ticket.crm_objects where not active`;
  if (inactiveCache && inactiveCache.version === v.version) return inactiveCache.rows;
  const rows = await sql<CrmObject[]>`select object_id, title, street, zip, match_key, am_email, am_name, false as live from ticket.crm_objects
    where not active and object_id like 'MV-%' and am_email is not null`;
  inactiveCache = { version: String(v.version), rows: [...rows] };
  return inactiveCache.rows;
}

/**
 * Erkennt das Objekt (moovin-ID oder Adresse) in Betreff und Text einer Mail – inkl. zitierter Originalmail.
 * Steht eine moovin-ID in der Mail, deren Abschluss im CRM nicht mehr aktiv ist (z. B. Mandat beendet, T-276),
 * bleibt der AM laut CRM zuständig – die ID ist eindeutig. Adressen werden nur gegen aktive Objekte geprüft.
 */
export async function recognizeObject(text: string): Promise<ObjectMatch> {
  const t = text.slice(0, 60_000);
  const m = matchObjects(t, await matchable());
  return m.how ? m : matchWithInactive(t, [], await inactiveWithId());
}

export async function crmObject(objectId: string) {
  const [o] = await sql`select * from ticket.crm_objects where object_id = ${objectId}`;
  return o ?? null;
}
