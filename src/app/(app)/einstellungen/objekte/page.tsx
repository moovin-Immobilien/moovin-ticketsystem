import { sql } from "@/lib/db";
import { requireAdmin } from "@/lib/auth";
import { addAgentAction } from "../../team/actions";

/** Einstellungen › Objekte & AMs (Admin): AMs laut CRM (mit Freischaltung) und Objektsuche. Abgleich selbst: Reiter „Anbindungen“. */
export default async function ObjekteAms(props: PageProps<"/einstellungen/objekte">) {
  await requireAdmin();
  const sp = await props.searchParams;
  const q = typeof sp.q === "string" ? sp.q.trim() : "";
  const ams = await sql`select o.am_name, o.am_email, count(*) filter (where o.live) as live, count(*) as total, a.active as agent_active, a.name as agent_name
    from ticket.crm_objects o left join ticket.agents a on a.email = o.am_email
    where o.active and o.am_name is not null group by o.am_name, o.am_email, a.active, a.name order by count(*) filter (where o.live) desc, o.am_name`;
  const like = `%${q}%`;
  const found = q ? await sql`select * from ticket.crm_objects where active and (object_id ilike ${like} or title ilike ${like} or am_name ilike ${like} or customer ilike ${like})
                              order by live desc, title limit 50` : [];

  return (
    <div className="space-y-6" data-testid="objekte">
      <section className="card overflow-hidden" data-testid="crm-ams">
        <div className="px-5 pt-4 pb-2"><h2 className="font-semibold text-navy">AMs laut CRM</h2>
          <p className="text-xs text-muted">Tickets gehen nur an AMs, die im Ticketsystem freigeschaltet sind; die übrigen landen mit Hinweis im Allgemeinen Eingang.</p></div>
        <table className="w-full text-sm">
          <thead className="bg-canvas text-left text-xs uppercase tracking-wide text-muted">
            <tr><th className="px-4 py-2">AM (CRM)</th><th className="px-4 py-2">Adresse</th><th className="px-4 py-2">in Vermarktung</th><th className="px-4 py-2">Objekte</th><th className="px-4 py-2">Ticketsystem</th></tr>
          </thead>
          <tbody>
            {ams.length === 0 && <tr><td colSpan={5} className="px-4 py-6 text-center text-muted">Noch kein Abgleich.</td></tr>}
            {ams.map((a) => (
              <tr key={`${a.am_name}-${a.am_email}`} className="border-t border-line">
                <td className="px-4 py-2">{a.am_name}</td>
                <td className="px-4 py-2 text-muted">{a.am_email ?? <span className="text-amber-700">nicht zuordenbar</span>}</td>
                <td className="px-4 py-2 tabular-nums">{Number(a.live)}</td>
                <td className="px-4 py-2 tabular-nums">{Number(a.total)}</td>
                <td className="px-4 py-2">
                  {a.agent_active ? <span className="badge bg-emerald-50 text-emerald-700">freigeschaltet</span>
                    : a.am_email ? (
                      <form action={addAgentAction}>
                        <input type="hidden" name="email" value={a.am_email} /><input type="hidden" name="name" value={a.agent_name ?? a.am_name} />
                        <button className="btn-ghost text-xs">Freischalten</button>
                      </form>
                    ) : "–"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="card p-5 space-y-3">
        <h2 className="font-semibold text-navy">Objekt suchen</h2>
        <form className="flex gap-2"><input name="q" defaultValue={q} placeholder="moovin-ID, Adresse, AM oder Kunde" className="input w-96" /><button className="btn-ghost">Suchen</button></form>
        {q && (
          <table className="w-full text-sm" data-testid="crm-search">
            <tbody>
              {found.length === 0 && <tr><td className="py-2 text-muted">Kein Treffer.</td></tr>}
              {found.map((o) => (
                <tr key={o.object_id} className="border-t border-line">
                  <td className="py-2 pr-3 tabular-nums">{o.object_id}</td><td className="py-2 pr-3">{o.title}</td>
                  <td className="py-2 pr-3 text-muted">{o.stage}</td><td className="py-2 pr-3">{o.am_name ?? "–"}</td><td className="py-2 text-muted">{o.customer}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}
