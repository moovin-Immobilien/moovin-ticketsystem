/** Arten der Rückmeldung zur KI-Antwort (gleiche Werte wie der Check in Migration 015). */
export const FEEDBACK_KINDS = [
  { key: "inhalt_falsch", label: "Inhalt falsch" },
  { key: "fehlt_etwas", label: "Es fehlt etwas" },
  { key: "zu_viel", label: "Zu lang / überflüssige Sätze" },
  { key: "ton_stil", label: "Ton / Stil" },
  { key: "anliegen_falsch", label: "Anliegen falsch erkannt" },
  { key: "keine_antwort", label: "Antwort fehlte / war leer" },
  { key: "sonstiges", label: "Sonstiges" },
] as const;

export const feedbackLabel = (key: string) => FEEDBACK_KINDS.find((k) => k.key === key)?.label ?? key;
