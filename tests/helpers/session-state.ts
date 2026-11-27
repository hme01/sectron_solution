/** Gemeinsamer Zustand für das gemockte next/headers in Integrationstests. */
export const sessionState: { token: string | null; ip: string } = { token: null, ip: "127.0.0.1" };
