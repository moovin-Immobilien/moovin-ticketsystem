"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

export type NavItem = { href: string; label: string; count?: number };

// Unterseiten ohne eigenen Menüpunkt → Menüpunkt, zu dem sie gehören
const ALIAS: Record<string, string> = { "/abwesenheit": "/mein", "/suche": "/tickets" };

/**
 * Hauptmenü in zwei Gruppen: „Arbeiten“ (alle) und „Verwaltung“ (nur Admin, mit Trenner).
 * Der aktive Menüpunkt ist auch auf Unterseiten markiert (z. B. /tickets/123, /einstellungen/autonomie).
 */
export function NavLinks({ items, adminItems = [] }: { items: NavItem[]; adminItems?: NavItem[] }) {
  const pathname = usePathname() ?? "";
  const base = "/" + (pathname.split("/")[1] ?? "");
  const current = ALIAS[base] ?? base;
  const link = (n: NavItem) => {
    const active = current === n.href;
    return (
      <Link key={n.href} href={n.href} aria-current={active ? "page" : undefined}
        className={`px-2 2xl:px-2.5 py-1.5 rounded-lg whitespace-nowrap ${active ? "bg-navy text-white font-semibold" : "text-muted hover:text-navy hover:bg-canvas"}`}>
        {n.label}
        {n.count ? <span className="ml-1.5 rounded-full bg-pink px-1.5 text-[11px] font-semibold text-white tabular-nums">{n.count}</span> : null}
      </Link>
    );
  };
  return (
    <nav className="flex items-center gap-0.5 text-sm" data-testid="main-nav">
      {items.map(link)}
      {adminItems.length > 0 && (
        <>
          <span className="mx-1.5 h-5 w-px bg-line" aria-hidden />
          <span className="hidden 2xl:inline mr-1 text-[10px] font-semibold uppercase tracking-wider text-muted">Verwaltung</span>
          <div className="flex gap-0.5" data-testid="admin-nav">{adminItems.map(link)}</div>
        </>
      )}
    </nav>
  );
}
