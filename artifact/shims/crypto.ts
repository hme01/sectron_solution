/**
 * Ersatz für `src/lib/crypto.ts` in der Artefakt-Version: Die Daten liegen ausschließlich in einer
 * lokalen Datei auf dem Rechner des Benutzers; die *Enc-Felder der Momentaufnahmen enthalten Klartext.
 * (Schutz der Datei: Windows-Benutzerkonto und BitLocker.)
 */
export function decryptString(value: string | null | undefined): string | null {
  return value ?? null;
}
