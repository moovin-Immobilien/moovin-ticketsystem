import Link from "next/link";
import { redirect } from "next/navigation";
import { PageHeader } from "@/components/PageHeader";
import { SubTabs } from "@/components/SubTabs";
import { sql } from "@/lib/db";
import { requireAgent, visibleSql, showTestTickets, testSql } from "@/lib/auth";
import { moovinEnabled } from "@/lib/settings";
import { StatusBadge, IntentBadge, ConfidenceBar, fmtDateTime, TestBadge } from "@/components/ui";
import { markClass } from "@/components/signals";
import type { Signal } from "@/lib/signals";

const VIEWS = [
  { key: "offen", label: "Offen" },
  { key: "meine", label: "Meine" },
  { key: "wartet", label: "Wartet auf Bewerber" },
  { key: "ueberfaellig", label: "Überfällig" },
  { key: "erledigt", label: "Erledigt" },
] as const;

export default async function TicketsPage(props: PageProps<"/tickets">) {
  const agent = await requireAgent();
  const moovinOn = await moovinEnabled();
  const sp = await props.searchParams;
  // „Eingang ohne AM“ hat einen eigenen Menüpunkt – alte Links auf die Ansicht dorthin
  if (sp.view === "pool") redirect("/eingang");
  const view = (VIEWS.some((v) => v.key === sp.view) ? sp.view : "offen") as (typeof VIEWS)[number]["key"];
  const email = typeof sp.email === "string" ? sp.email.toLowerCase().trim() : "";
  // Filter nach zuständigem AM (für Vertretung/Unterstützung): "" = alle, "pool" = ohne AM, sonst Adresse
  const am = typeof sp.am === "string" ? sp.am.toLowerCase().trim() : "";
  const agents = await sql`select email, name from ticket.agents where active order by name`;
  const open = sql`t.status not in ('beantwortet','geschlossen','wartet') and t.merged_into is null`;

  // Sichtbarkeit: das ganze Team sieht alle Tickets (visibleSql)
  const visible = visibleSql(agent);
  const showTests = await showTestTickets(agent);
  const tests = testSql(showTests);
  const filter =
    view === "meine" ? sql`t.assignee_email = ${agent.email} and ${open}` :
    view === "ueberfaellig" ? sql`t.due_at < now() and ${open}` :
    view === "wartet" ? sql`t.status = 'wartet'` :
    view === "erledigt" ? sql`t.status in ('beantwortet','geschlossen')` : open;
  const byEmail = email ? sql`and t.sender_email = ${email}` : sql``;
  const byAm = am === "pool" ? sql`and t.assignee_email is null` : am ? sql`and t.assignee_email = ${am}` : sql``;

  const rows = await sql`
    select t.*, a.name as assignee_name,
      (select count(*) from ticket.messages m where m.ticket_id = t.id) as msg_count,
      (select count(*) from ticket.actions x where x.ticket_id = t.id and x.status in ('vorgeschlagen','blockiert')) as open_actions
    from ticket.tickets t left join ticket.agents a on a.email = t.assignee_email
    where ${visible} and ${tests} and ${filter} ${byEmail} ${byAm}
    order by case when t.status in ('beantwortet','geschlossen') then 1 else 0 end, t.due_at asc nulls last, t.created_at desc
    limit 200`;

  // Offen/Überfällig zählen wie die Liste (TEST-Schalter, AM- und Mailfilter);
  // Auto-Quote und Antwortzeit sind Qualitätskennzahlen und zählen immer nur echte Tickets.
  const [counts] = await sql`
    select count(*) filter (where ${open}) as offen,
           count(*) filter (where ${open} and t.due_at < now()) as ueberfaellig
    from ticket.tickets t where ${visible} and ${tests} ${byEmail} ${byAm}`;
  const [quality] = await sql`
    select count(*) filter (where t.auto_handled and t.created_at > now() - interval '7 days') as auto7,
           count(*) filter (where t.first_response_at is not null and t.created_at > now() - interval '7 days') as answered7,
           percentile_cont(0.5) within group (order by extract(epoch from (t.first_response_at - t.created_at))/60) filter (where t.first_response_at is not null) as median_min
    from ticket.tickets t where ${visible} and not t.is_test ${byEmail} ${byAm}`;
  const scope = [am === "pool" ? "ohne AM" : am ? (agents.find((a) => a.email === am)?.name ?? am) : "", email].filter(Boolean).join(" · ");

  return (
    <div className="space-y-5">
      <PageHeader title="Alle Tickets" sub="Nachschlagen und Überblick – alle Tickets des Teams, nach AM oder Mailadresse filterbar." />
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <Kpi testId="kpi-offen" label={`Offen${showTests ? " (inkl. TEST)" : ""}`} value={counts.offen} />
        <Kpi testId="kpi-ueberfaellig" label={`Überfällig${showTests ? " (inkl. TEST)" : ""}`} value={counts.ueberfaellig} warn={Number(counts.ueberfaellig) > 0} />
        <Kpi testId="kpi-auto" label={`Auto-Antworten (7 Tage)${showTests ? " – ohne TEST" : ""}`} value={`${quality.auto7} / ${quality.answered7}`} />
        <Kpi testId="kpi-median" label={`Median erste Antwort${showTests ? " – ohne TEST" : ""}`} value={quality.median_min === null ? "–" : `${Math.round(Number(quality.median_min))} min`} />
      </div>
      {scope && <p className="text-xs text-muted -mt-2" data-testid="kpi-scope">Kennzahlen gefiltert: {scope}</p>}

      <div className="flex flex-wrap items-end gap-3">
        <div className="flex-1 min-w-0">
          <SubTabs items={VIEWS.map((v) => ({ href: `/tickets?view=${v.key}${email ? `&email=${encodeURIComponent(email)}` : ""}${am ? `&am=${encodeURIComponent(am)}` : ""}`, label: v.label, active: view === v.key, testId: `view-${v.key}` }))} />
        </div>
        <form className="flex gap-2" action="/tickets">
          <input type="hidden" name="view" value={view} />
          <select name="am" defaultValue={am} className="input w-52" data-testid="am-filter" aria-label="Zuständiger AM">
            <option value="">Alle AMs</option>
            <option value="pool">Eingang ohne AM</option>
            {agents.map((a) => <option key={a.email} value={a.email}>{a.email === agent.email ? `${a.name} (ich)` : a.name}</option>)}
          </select>
          <input name="email" defaultValue={email} placeholder="Nach Mailadresse filtern" className="input w-56" />
          <button className="btn-ghost">Filtern</button>
          {(email || am) && <Link href={`/tickets?view=${view}`} className="btn-ghost" title="Filter zurücksetzen">×</Link>}
        </form>
      </div>

      <div className="card overflow-hidden">
        <table className="w-full text-sm">
          <thead className="bg-canvas text-left text-xs uppercase tracking-wide text-muted">
            <tr>
              <th className="px-4 py-2.5 font-semibold">#</th>
              <th className="px-4 py-2.5 font-semibold">Absender / Betreff</th>
              <th className="px-4 py-2.5 font-semibold">Anliegen</th>
              <th className="px-4 py-2.5 font-semibold">Objekt</th>
              <th className="px-4 py-2.5 font-semibold">Status</th>
              <th className="px-4 py-2.5 font-semibold">KI</th>
              <th className="px-4 py-2.5 font-semibold">Fällig</th>
              <th className="px-4 py-2.5 font-semibold">AM</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && (
              <tr><td colSpan={8} className="px-4 py-10 text-center text-muted">Keine Tickets in dieser Ansicht.</td></tr>
            )}
            {rows.map((t) => {
              const overdue = t.due_at && new Date(t.due_at) < new Date() && !["beantwortet", "geschlossen"].includes(t.status);
              // Abschluss-Chance (Stufe 1, offen): dezent markiert wie in „Zu erledigen“, ohne die Liste umzusortieren (Paket 7)
              const chance = Number(t.priority) === 1 && !["beantwortet", "geschlossen", "wartet"].includes(t.status) && !t.merged_into;
              return (
                <tr key={t.id} className="border-t border-line hover:bg-canvas/60" data-testid={`list-${t.id}`} data-chance={chance ? "1" : undefined}>
                  <td className={`px-4 py-3 text-muted tabular-nums whitespace-nowrap ${chance ? markClass(1, t.signals as Signal[]) : "border-l-4 border-transparent"}`} title={chance ? "Abschluss-Chance" : undefined}>
                    <Link href={`/tickets/${t.id}`}>T-{t.id}</Link>
                    {chance && <span className="ml-1.5 text-[10px] text-emerald-600" aria-label="Abschluss-Chance">▲</span>}
                    {t.is_test && <div className="mt-1"><TestBadge isTest /></div>}
                  </td>
                  <td className="px-4 py-3">
                    <Link href={`/tickets/${t.id}`} className="block">
                      <div className="font-medium text-ink">{t.sender_name || t.sender_email}</div>
                      <div className="text-muted truncate max-w-xs">{t.subject || "(ohne Betreff)"}</div>
                    </Link>
                  </td>
                  <td className="px-4 py-3">
                    <IntentBadge intent={t.intent} />
                    {t.needs_human && !["beantwortet", "geschlossen"].includes(t.status) && <div className="text-xs text-pink mt-1">Mensch nötig</div>}
                  </td>
                  <td className="px-4 py-3 text-muted max-w-[14rem] truncate">{t.object_title ?? (t.applicant_known || !moovinOn ? "–" : <span className="text-amber-700">unbekannter Absender</span>)}</td>
                  <td className="px-4 py-3"><StatusBadge status={t.status} />{t.auto_handled && <div className="text-xs text-emerald-700 mt-1">automatisch</div>}</td>
                  <td className="px-4 py-3 whitespace-nowrap"><ConfidenceBar value={t.confidence} /></td>
                  <td className={`px-4 py-3 tabular-nums whitespace-nowrap ${overdue ? "text-pink font-semibold" : "text-muted"}`}>{["beantwortet", "geschlossen", "wartet"].includes(t.status) || !t.due_at ? "–" : fmtDateTime(t.due_at)}</td>
                  <td className="px-4 py-3 text-muted whitespace-nowrap">{t.assignee_name ?? <span className="badge bg-slate-100 text-slate-600">ohne AM</span>}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function Kpi({ label, value, warn, testId }: { label: string; value: string | number; warn?: boolean; testId?: string }) {
  return (
    <div className="card px-4 py-3" data-testid={testId}>
      <div className="text-xs text-muted">{label}</div>
      <div className={`text-2xl font-semibold tabular-nums ${warn ? "text-pink" : "text-navy"}`}>{String(value)}</div>
    </div>
  );
}
