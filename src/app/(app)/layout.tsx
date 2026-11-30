import Link from "next/link";
import { requireAgent, showTestTickets, testSql } from "@/lib/auth";
import { sql } from "@/lib/db";
import { demoMode } from "@/lib/env";
import { moovinEnabled } from "@/lib/settings";
import { logoutAction } from "../login/actions";
import { toggleTestTicketsAction } from "./simulieren/actions";
import { NavLinks, type NavItem } from "@/components/NavLinks";

export default async function AppLayout({ children }: LayoutProps<"/">) {
  const agent = await requireAgent();
  const moovinOn = await moovinEnabled();
  const showTests = await showTestTickets(agent);
  const [c] = await sql`select
      (select count(*) from ticket.tickets t where t.assignee_email is null and t.status not in ('beantwortet','geschlossen') and t.merged_into is null and ${testSql(showTests)}) as eingang,
      (select count(*) from ticket.agents where not active and approved_at is null) as pending,
      exists (select 1 from ticket.tickets where is_test) as has_tests`;
  // Hauptmenü: „Arbeiten“ für alle, „Verwaltung“ nur für Admins (Seitenüberschrift = Menüname)
  const nav: NavItem[] = [
    { href: "/mein", label: "Mein Bereich" },
    { href: "/eingang", label: "Allgemeiner Eingang", count: Number(c.eingang) },
    { href: "/tickets", label: "Alle Tickets" },
    { href: "/wissen", label: "Wissen" },
  ];
  const adminNav: NavItem[] = agent.role === "admin"
    ? [
        { href: "/dashboard", label: "Dashboard" },
        { href: "/team", label: "Team", count: Number(c.pending) },
        { href: "/einstellungen", label: "Einstellungen" },
        { href: "/simulieren", label: "Testphase" },
        { href: "/audit", label: "Audit-Log" },
      ]
    : [];
  return (
    <div className="flex-1 flex flex-col">
      <header className="bg-white border-b border-line">
        <div className="mx-auto max-w-[90rem] px-6 h-14 flex items-center gap-4">
          <Link href="/mein" className="flex shrink-0 items-center gap-3">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/moovin-logo.svg" alt="moovin" className="h-6 w-auto shrink-0" />
            <span className="hidden 2xl:inline text-sm font-semibold text-navy border-l border-line pl-3">Tickets</span>
          </Link>
          <NavLinks items={nav} adminItems={adminNav} />
          <div className="ml-auto flex items-center gap-3 text-sm">
            {c.has_tests && (
              <form action={toggleTestTicketsAction.bind(null, !showTests)}>
                <button className={`badge whitespace-nowrap ${showTests ? "bg-violet-100 text-violet-800" : "bg-canvas text-muted"}`} data-testid="toggle-tests"
                  title={showTests ? "Testtickets werden in den Listen angezeigt" : "Testtickets sind ausgeblendet"}>
                  TEST {showTests ? "ein" : "aus"}
                </button>
              </form>
            )}
            <form action="/suche"><input name="q" placeholder="Suchen …" title="Name, Mailadresse, Objekt oder Ticket-Nr." className="input h-8 w-28 2xl:w-48 text-xs" /></form>
            <span className="hidden 2xl:inline text-muted whitespace-nowrap" title={agent.email}>{agent.name}</span>
            <form action={logoutAction}><button className="text-muted hover:text-pink text-xs">Abmelden</button></form>
          </div>
        </div>
      </header>
      {demoMode() && (
        <div className="bg-amber-50 border-b border-amber-200 text-amber-800 text-xs">
          <div className="mx-auto max-w-[90rem] px-6 py-1.5">Demo-Modus: Kein Claude-API-Key hinterlegt – Anliegen werden per Stichwortregeln erkannt. Mit Key arbeitet Claude.</div>
        </div>
      )}
      {!moovinOn && (
        <div className="bg-sky-50 border-b border-sky-200 text-sky-800 text-xs" data-testid="banner-moovin-off">
          <div className="mx-auto max-w-[90rem] px-6 py-1.5">Livetest ohne moovin-Anbindung: Zuordnung zum AM über das CRM (Objekt in der Mail), keine Bewerberdaten – Entwürfe bitte prüfen, Aktionen werden Aufgaben.</div>
        </div>
      )}
      <main className="mx-auto max-w-[90rem] w-full px-6 py-6 flex-1">{children}</main>
    </div>
  );
}
