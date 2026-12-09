// Allgemeine Kontaktadresse (anfrage@moovin.de, per Google-Weiterleitung im Ticketsystem):
// Dort schreiben Eigentümer, Geschäftskontakte und Dienstleister – aber auch Interessenten. Die KI bekommt deshalb einen
// Hinweis, über welche Adresse die Mail kam; entscheidend bleibt der Inhalt der Mail. Reine Funktionen (ohne Datenbank).

const EMAIL = /([\w.+-]+@[\w-]+(?:\.[\w-]+)+)/g;

/** Liefert die allgemeine Kontaktadresse, wenn sie unter den Empfängern (An-Kopf) steht – sonst null. */
export function receivedViaGeneral(to: string | null | undefined, general: string): string | null {
  if (!to || !general) return null;
  const list = (to.match(EMAIL) ?? []).map((x) => x.toLowerCase());
  return list.includes(general.toLowerCase()) ? general.toLowerCase() : null;
}

export function kontaktadresseHint(address: string): string {
  return `Eingegangen über: ${address} (allgemeine Kontaktadresse von moovin – dorthin schreiben vor allem Eigentümer, Geschäftskontakte und Dienstleister, aber auch Interessenten; maßgeblich ist der Inhalt der Mail)`;
}
