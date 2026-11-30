import { requireAdmin } from "@/lib/auth";
import { PageHeader } from "@/components/PageHeader";
import { SubTabs } from "@/components/SubTabs";

/** Einstellungen (Admin): alles, was das System steuert – an einem Ort statt verteilt auf Team/Objekte/Autonomie. */
export default async function EinstellungenLayout({ children }: LayoutProps<"/einstellungen">) {
  await requireAdmin();
  return (
    <div className="space-y-5" data-testid="einstellungen">
      <PageHeader title="Einstellungen" sub="Anbindungen an moovin, Mail und CRM, Objektzuordnung und wie selbstständig die KI antworten darf." />
      <SubTabs items={[
        { href: "/einstellungen", label: "Anbindungen", testId: "tab-anbindungen" },
        { href: "/einstellungen/objekte", label: "Objekte & AMs", testId: "tab-objekte" },
        { href: "/einstellungen/autonomie", label: "Autonomie", testId: "tab-autonomie" },
      ]} />
      {children}
    </div>
  );
}
