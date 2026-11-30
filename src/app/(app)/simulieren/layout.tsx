import { requireAgent } from "@/lib/auth";
import { PageHeader } from "@/components/PageHeader";
import { SubTabs } from "@/components/SubTabs";

/** Testphase: Testmails einspielen, Testbatterie (Admin) und Testberichte (Admin). Im Menü nur für Admins. */
export default async function TestphaseLayout({ children }: LayoutProps<"/simulieren">) {
  const agent = await requireAgent();
  const admin = agent.role === "admin";
  return (
    <div className="space-y-5">
      <PageHeader title="Testphase" sub="Testtickets erzeugen und auswerten – für Testtickets geht nie eine Mail raus." />
      <SubTabs items={[
        { href: "/simulieren", label: admin ? "Testmail & Testbatterie" : "Testmail", testId: "tab-testmail" },
        ...(admin ? [{ href: "/simulieren/bericht", label: "Testberichte", testId: "tab-testberichte" }] : []),
      ]} />
      {children}
    </div>
  );
}
