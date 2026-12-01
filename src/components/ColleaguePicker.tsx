"use client";
import { useRouter } from "next/navigation";

/** Auswahl „Bereich von …“: eigener Bereich oder der einer Kollegin/eines Kollegen (Vertretung, Unterstützung). */
export function ColleaguePicker({ current, me, agents, tab }: { current: string; me: string; agents: { email: string; name: string }[]; tab: string }) {
  const router = useRouter();
  return (
    <label className="flex items-center gap-2 text-sm text-muted">
      Bereich von
      <select className="input h-9 w-56" value={current} data-testid="colleague-picker"
        onChange={(e) => router.push(e.target.value === me ? `/mein?tab=${tab}` : `/mein?tab=${tab}&am=${encodeURIComponent(e.target.value)}`)}>
        {agents.map((a) => <option key={a.email} value={a.email}>{a.email === me ? `${a.name} (ich)` : a.name}</option>)}
      </select>
    </label>
  );
}
