import { hash, verify } from "@node-rs/argon2";

/**
 * Passwort-Hashing mit Argon2id (OWASP-Empfehlung: m=19 MiB, t=2, p=1).
 */
const OPTIONS = {
  algorithm: 2, // Algorithm.Argon2id (const enum, daher als Zahl)
  memoryCost: 19456,
  timeCost: 2,
  parallelism: 1,
} as const;

export async function hashPassword(password: string): Promise<string> {
  return hash(password, OPTIONS);
}

export async function verifyPassword(passwordHash: string, password: string): Promise<boolean> {
  try {
    return await verify(passwordHash, password);
  } catch {
    return false;
  }
}

/** Fester Dummy-Hash, damit auch bei unbekanntem Benutzer gleich lange gerechnet wird (Timing). */
let dummyHash: string | null = null;
export async function dummyVerify(password: string): Promise<void> {
  dummyHash ??= await hashPassword("dummy-password-for-timing");
  await verifyPassword(dummyHash, password);
}

export const PASSWORD_MIN_LENGTH = 12;

/** Passwortrichtlinie: mind. 12 Zeichen, Groß-/Kleinbuchstaben, Ziffer. */
export function validatePasswordPolicy(password: string, context: { username?: string; email?: string } = {}): string | null {
  if (password.length < PASSWORD_MIN_LENGTH) return `Das Passwort muss mindestens ${PASSWORD_MIN_LENGTH} Zeichen lang sein.`;
  if (password.length > 200) return "Das Passwort ist zu lang.";
  if (!/[a-zäöüß]/.test(password) || !/[A-ZÄÖÜ]/.test(password) || !/\d/.test(password)) {
    return "Das Passwort muss Groß- und Kleinbuchstaben sowie mindestens eine Ziffer enthalten.";
  }
  const lower = password.toLowerCase();
  if (context.username && context.username.length >= 3 && lower.includes(context.username.toLowerCase())) {
    return "Das Passwort darf den Benutzernamen nicht enthalten.";
  }
  if (context.email) {
    const local = context.email.split("@")[0]?.toLowerCase();
    if (local && local.length >= 3 && lower.includes(local)) return "Das Passwort darf die E-Mail-Adresse nicht enthalten.";
  }
  return null;
}
