"use client";

import * as React from "react";

/**
 * Hält die Sitzung bei Benutzeraktivität aktiv (gedrosselter Ping) und meldet
 * nach Ablauf der Inaktivitätszeit automatisch ab. Die maßgebliche Prüfung
 * erfolgt immer serverseitig.
 */
export function SessionWatcher({ timeoutMinutes }: { timeoutMinutes: number }) {
  React.useEffect(() => {
    let lastActivity = Date.now();
    let lastPing = Date.now();
    const onActivity = () => {
      lastActivity = Date.now();
      if (Date.now() - lastPing > 2 * 60_000) {
        lastPing = Date.now();
        fetch("/api/session/ping", { method: "POST", credentials: "same-origin" }).then((r) => {
          // Vollständiges Neuladen beabsichtigt: verwirft clientseitigen Zustand nach Sitzungsende
          // eslint-disable-next-line @next/next/no-location-assign-relative-destination
          if (r.status === 401) window.location.href = "/login?abgelaufen=1";
        }).catch(() => undefined);
      }
    };
    const events = ["mousedown", "keydown", "scroll", "touchstart"];
    events.forEach((e) => window.addEventListener(e, onActivity, { passive: true }));
    const timer = window.setInterval(() => {
      if (Date.now() - lastActivity > timeoutMinutes * 60_000) {
        // eslint-disable-next-line @next/next/no-location-assign-relative-destination
        window.location.href = "/login?abgelaufen=1";
      }
    }, 30_000);
    return () => {
      events.forEach((e) => window.removeEventListener(e, onActivity));
      window.clearInterval(timer);
    };
  }, [timeoutMinutes]);
  return null;
}
