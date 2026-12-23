/** Fachlicher Fehler mit für Benutzer verständlicher Meldung. */
export class UserError extends Error {
  constructor(message: string, readonly fieldErrors?: Record<string, string>) {
    super(message);
    this.name = "UserError";
  }
}
