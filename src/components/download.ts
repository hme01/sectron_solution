"use client";

import * as React from "react";
import { toast } from "sonner";

const OFFLINE = "Der Server ist gerade nicht erreichbar. Bitte in einem Moment erneut versuchen.";

/** Anfrage an eine eigene API-Route; meldet Fehler verständlich und gibt dann `null` zurück. */
export async function request(url: string, init: RequestInit): Promise<Response | null> {
  const res = await fetch(url, init).catch(() => null);
  if (res?.ok) return res;
  toast.error(res ? ((await res.json().catch(() => null)) as { error?: string } | null)?.error ?? "Das hat nicht geklappt. Bitte erneut versuchen." : OFFLINE);
  return null;
}

/** Datei vom Server anfordern und speichern. Rückgabe: ob es geklappt hat. */
export async function downloadPost(url: string, body: unknown, fallback: string): Promise<boolean> {
  const res = await request(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  if (!res) return false;
  const header = res.headers.get("content-disposition") ?? "", encoded = /filename\*=UTF-8''([^;]+)/.exec(header)?.[1];
  const link = Object.assign(document.createElement("a"), { href: URL.createObjectURL(await res.blob()), download: encoded ? decodeURIComponent(encoded) : /filename="([^"]+)"/.exec(header)?.[1] ?? fallback });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
  return true;
}

export function useBusy(): [boolean, (fn: () => Promise<unknown>) => Promise<void>] {
  const [busy, setBusy] = React.useState(false);
  return [busy, React.useCallback(async (fn) => { setBusy(true); try { await fn(); } finally { setBusy(false); } }, [])];
}
