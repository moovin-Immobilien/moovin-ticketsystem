import Link from "next/link";
import type { ReactNode } from "react";

/**
 * Einheitlicher Seitenkopf: Überschrift = Name im Hauptmenü.
 * Unterseiten zeigen darüber den Bereich als Link („Alle Tickets ›“).
 */
export function PageHeader({ title, parent, sub, children }: {
  title: ReactNode;
  parent?: { href: string; label: string };
  sub?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div>
        {parent && <Link href={parent.href} className="text-xs text-muted hover:text-navy">{parent.label} ›</Link>}
        <h1 className="text-xl font-semibold text-navy">{title}</h1>
        {sub && <div className="text-sm text-muted max-w-3xl">{sub}</div>}
      </div>
      {children}
    </div>
  );
}
