"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

export type SubTab = {
  href: string;
  label: string;
  count?: number | string;
  /** explizit aktiv (z. B. bei ?tab=…); ohne Angabe: aktiv, wenn der Pfad genau passt */
  active?: boolean;
  testId?: string;
  countTestId?: string;
  /** Zähler hervorheben (z. B. Chancen) */
  tone?: "chance";
};

/**
 * Unterreiter innerhalb einer Seite – bewusst anders als das Hauptmenü (Unterstrich statt gefüllter Fläche),
 * damit man sieht, ob man das Hauptmenü oder nur die Ansicht wechselt.
 */
export function SubTabs({ items, right }: { items: SubTab[]; right?: SubTab }) {
  const pathname = usePathname() ?? "";
  const render = (t: SubTab) => {
    const active = t.active ?? pathname === t.href.split("?")[0];
    return (
      <Link key={t.href} href={t.href} role="tab" aria-selected={active} data-testid={t.testId}
        className={`-mb-px flex items-center gap-1.5 whitespace-nowrap border-b-2 px-1 pb-2 text-sm ${active ? "border-pink font-semibold text-navy" : "border-transparent text-muted hover:text-navy hover:border-line"}`}>
        {t.label}
        {t.count !== undefined && (
          <span data-testid={t.countTestId}
            className={`rounded-full px-1.5 text-xs tabular-nums ${t.tone === "chance" && Number(t.count) > 0 ? "bg-emerald-100 text-emerald-800" : "bg-canvas text-muted"}`}>{String(t.count)}</span>
        )}
      </Link>
    );
  };
  return (
    <div className="flex flex-wrap items-end gap-x-5 gap-y-2 border-b border-line" role="tablist">
      {items.map(render)}
      {right && <div className="ml-auto flex">{render(right)}</div>}
    </div>
  );
}
