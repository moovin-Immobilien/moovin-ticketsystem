"use client";
import { useState, useTransition } from "react";
import { sendAction, regenerateAction, closeAction, manualDraftAction } from "./actions";
import { ZUSAGEN, zusage, applyZusage, type ZusageKey } from "@/lib/zusagen";

type Action = { id: number; label: string; status: string; blocked_reason: string | null; type: string };

export function DraftPanel(props: { ticketId: number; draftId: number | null; draftText: string; actions: Action[]; recipient: string; editable: boolean; ticketOpen?: boolean; awaitsReply?: boolean; lastOutId?: number | null; openTaskId?: number | null }) {
  const [text, setText] = useState(props.draftText);
  const [selected, setSelected] = useState<number[]>(props.actions.filter((a) => a.status === "vorgeschlagen").map((a) => a.id));
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [awaitReply, setAwaitReply] = useState(!!props.awaitsReply);
  const [taskDone, setTaskDone] = useState(false);
  // „Ich kümmere mich“ / „In moovin erledigt“: Text und Häkchen vor der Wahl, damit „Rückgängig“ alles zurückholt
  const [chosen, setChosen] = useState<{ key: ZusageKey; base: string; selectedBefore: number[] } | null>(null);
  const chosenZusage = chosen ? zusage(chosen.key) : null;
  // Entsteht beim Senden eine Aufgabe für den AM (manuelle Aktion ausgewählt) oder gibt es schon eine offene? Dann das Häkchen anbieten
  const taskAhead = !!props.openTaskId || chosenZusage?.gruppe === "kuemmern" || props.actions.some((a) => selected.includes(a.id) && /^Aufgabe für den AM/.test(a.label));
  const choose = (key: string) => {
    if (!key) { undoChoice(); return; }
    const base = chosen?.base ?? text;
    const before = chosen?.selectedBefore ?? selected;
    const z = zusage(key);
    if (!z) return;
    setText(applyZusage(base, z.key));
    setChosen({ key: z.key, base, selectedBefore: before });
    // „In moovin erledigt“: die passende vorgeschlagene Aufgabe ist damit erledigt
    setSelected(z.aktion ? before.filter((id) => props.actions.find((a) => a.id === id)?.type !== z.aktion) : before);
  };
  const undoChoice = () => {
    if (chosen) { setText(chosen.base); setSelected(chosen.selectedBefore); }
    setChosen(null);
  };
  const [pending, start] = useTransition();
  const send = (force: boolean) => start(async () => {
    const r = await sendAction(props.ticketId, props.draftId!, text, selected, { awaitReply, knownLastMessageId: props.lastOutId ?? null, force, taskDone: taskAhead && taskDone, zusage: chosen?.key ?? null });
    if (r.conflict) {
      if (confirm(r.message)) send(true); else setMsg({ ok: false, text: "Nicht gesendet – bitte Verlauf prüfen (Seite neu laden)." });
      return;
    }
    setMsg({ ok: r.ok, text: r.message + (r.ok && r.failed?.length ? ` Fehler: ${r.failed.map((f) => f.error).join("; ")}` : "") });
  });
  const hasPlaceholder = /\[AM:/.test(text);

  if (!props.editable || !props.draftId) {
    // Offenes Ticket ohne offenen Entwurf (z. B. nach „Wiedereröffnen“, T-295): KI-Entwurf, selbst schreiben oder ohne Antwort schließen.
    // Geschlossene Tickets rufen das Panel ohne Empfänger auf – dort nur „Neuen KI-Entwurf erstellen“.
    return (
      <div className="flex flex-wrap gap-2" data-testid="no-draft-actions">
        <button className="btn-ghost" disabled={pending} onClick={() => start(async () => { await regenerateAction(props.ticketId); })}>{pending ? "Bitte warten …" : "Neuen KI-Entwurf erstellen"}</button>
        {(props.ticketOpen ?? !!props.recipient) && <>
          <button className="btn-ghost" disabled={pending} data-testid="manual-draft" onClick={() => start(async () => { await manualDraftAction(props.ticketId); })}>Selbst antworten</button>
          <button className="btn-ghost" disabled={pending} onClick={() => { if (confirm("Ticket ohne Antwort schließen?")) start(async () => { await closeAction(props.ticketId); }); }}>Ohne Antwort schließen</button>
        </>}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div>
        <div className="flex items-baseline justify-between mb-1">
          <label className="label">Antwort an {props.recipient}</label>
          {hasPlaceholder && <span className="text-xs text-pink">Eckige Klammern im Text entfernen, bevor gesendet wird</span>}
        </div>
        <div className="mb-2 flex flex-wrap items-center gap-2 text-sm" data-testid="zusage-bar">
          <span className="text-xs text-muted">Antwort anpassen:</span>
          {(["kuemmern", "erledigt"] as const).map((g) => (
            <select key={g} className="input w-auto py-1 text-sm" data-testid={`zusage-${g}`} aria-label={g === "kuemmern" ? "Ich kümmere mich" : "In moovin erledigt"}
              value={chosenZusage?.gruppe === g ? chosenZusage.key : ""} onChange={(e) => choose(e.target.value)} disabled={pending}>
              <option value="">{g === "kuemmern" ? "Ich kümmere mich …" : "In moovin erledigt …"}</option>
              {ZUSAGEN.filter((z) => z.gruppe === g).map((z) => <option key={z.key} value={z.key}>{z.label}</option>)}
            </select>
          ))}
          {chosenZusage && (
            <span className="rounded-full bg-navy/5 px-2 py-0.5 text-xs text-navy" data-testid="zusage-chosen">
              {chosenZusage.gruppe === "kuemmern" ? "Beim Senden entsteht eine Aufgabe" : "Beim Senden entsteht eine Notiz"}
              {" · "}<button type="button" className="underline" onClick={undoChoice}>Rückgängig</button>
            </span>
          )}
        </div>
        <textarea className="input font-[inherit] leading-relaxed min-h-72" value={text} onChange={(e) => setText(e.target.value)} />
        <p className="mt-1 text-xs text-muted">Die moovin-Signatur (Hilfecenter-Link, Firmenangaben, Datenschutz) wird beim Versand automatisch angehängt.</p>
      </div>

      {props.actions.length > 0 && (() => {
        // Eine Aufgabe je Ticket: alle manuellen Punkte („Aufgabe für den AM …“) als eine Karte mit Checkliste, so wie sie später in Mein Bereich steht
        const manual = props.actions.filter((a) => /^Aufgabe für den AM/.test(a.label));
        const other = props.actions.filter((a) => !manual.includes(a));
        const head = manual[0]?.label.match(/^Aufgabe für den AM(?: \(([^)]*)\))?: /);
        const row = (a: Action, text: string) => (
          <li key={a.id} className="flex items-start gap-3 text-sm">
            <input type="checkbox" className="mt-0.5 accent-navy" disabled={a.status !== "vorgeschlagen"} checked={selected.includes(a.id)}
              onChange={(e) => setSelected((s) => (e.target.checked ? [...s, a.id] : s.filter((x) => x !== a.id)))} />
            <div>
              <div className={a.status === "blockiert" ? "text-amber-800" : "text-ink"}>{text}</div>
              {a.blocked_reason && <div className="text-xs text-amber-700">{a.blocked_reason}</div>}
            </div>
          </li>
        );
        return (
          <div>
            <div className="label">Aktionen nach Freigabe</div>
            <ul className="space-y-2">
              {manual.length > 0 && (
                <li className="rounded-lg border border-line bg-white px-3 py-2" data-testid="manual-task">
                  <div className="text-sm font-medium text-navy">Eine Aufgabe für den AM{head?.[1] ? <span className="font-normal text-muted"> · {head[1]}</span> : null}</div>
                  <ul className="mt-1 space-y-1">{manual.map((a) => row(a, a.label.replace(/^Aufgabe für den AM(?: \([^)]*\))?: /, "• ")))}</ul>
                </li>
              )}
              {other.map((a) => (
                <li key={a.id} className={`rounded-lg border px-3 py-2 ${a.status === "blockiert" ? "border-amber-200 bg-amber-50" : "border-line bg-white"}`}>
                  <ul>{row(a, a.label)}</ul>
                </li>
              ))}
            </ul>
          </div>
        );
      })()}

      <label className="flex items-center gap-2 text-sm text-ink">
        <input type="checkbox" name="awaitReply" className="accent-navy" checked={awaitReply} onChange={(e) => setAwaitReply(e.target.checked)} />
        Rückfrage an den Bewerber – Ticket wartet auf seine Antwort
      </label>
      {taskAhead && (
        <label className="flex items-center gap-2 text-sm text-ink" data-testid="task-done-label">
          <input type="checkbox" name="taskDone" className="accent-navy" checked={taskDone} onChange={(e) => setTaskDone(e.target.checked)} />
          Aufgabe gleich als erledigt markieren – ich habe das in moovin schon gemacht (sonst bleibt sie unter „Offene Aufgaben“)
        </label>
      )}

      {msg && <div className={`rounded-lg px-3 py-2 text-sm ${msg.ok ? "bg-emerald-50 text-emerald-800" : "bg-pink-50 text-pink"}`}>{msg.text}</div>}

      <div className="flex flex-wrap gap-2">
        <button className="btn-pink" disabled={pending || hasPlaceholder || !text.trim()}
          onClick={() => send(false)}>
          {pending ? "Bitte warten …" : "Freigeben & senden"}
        </button>
        <button className="btn-ghost" disabled={pending} onClick={() => start(async () => { await regenerateAction(props.ticketId); setMsg(null); })}>Neu generieren</button>
        <button className="btn-ghost" disabled={pending} onClick={() => { if (confirm("Ticket ohne Antwort schließen?")) start(async () => { await closeAction(props.ticketId); }); }}>Ohne Antwort schließen</button>
        <button className="btn-ghost" disabled={pending || (text === props.draftText && !chosen)} onClick={() => { setText(props.draftText); if (chosen) setSelected(chosen.selectedBefore); setChosen(null); }}>Entwurf zurücksetzen</button>
      </div>
    </div>
  );
}
