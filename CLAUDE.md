# CLAUDE.md – Hinweise für die Weiterentwicklung

Interne Lohnabrechnungssoftware (Deutsch). Next.js 16 (App Router) · React 19 · TypeScript strict ·
Tailwind 4 · Prisma 7 (prisma-client-Generator, Driver Adapter `pg`) · PostgreSQL 17 · Vitest 5.

## Befehle

```bash
npm run dev                 # Entwicklung (benötigt PostgreSQL + .env)
npm run typecheck           # tsc --noEmit
npm run lint                # eslint .
npm test                    # Unit + Integration (Integration legt <DATABASE_URL>_test an)
npm run test:unit           # ohne Datenbank
npm run db:migrate -- --name <name>   # Migration nach Schemaänderung
npm run pap:generate        # Lohnsteuer-Code aus scripts/pap/bmf/*.xml erzeugen
docker compose up -d --build          # kompletter Stack (lokal)
```

## Architekturregeln

- **Berechnung** nur in `src/lib/payroll/` (rein funktional, keine DB). Einstieg `engine/calculate.ts`
  (`calculatePayroll`), automatische Positionen `engine/automatic-items.ts`. Keine Berechnungslogik in UI/Services duplizieren.
- **Lohnsteuer** ausschließlich über den generierten amtlichen PAP (`pap/generated/*` – NICHT manuell bearbeiten).
- **Keine hart codierten Steuer-/SV-Werte** außerhalb von `src/lib/payroll/params/*` (versionierte Jahresparameter;
  werden in die DB geseedet, Abrechnungen speichern Snapshot + ID).
- Nicht unterstützte Fälle als `BLOCKING`-Issue melden, unsichere als `WARNING` – niemals still „irgendwie“ rechnen.
- **Rechte** immer serverseitig: Server Actions → `requireActionPermission(...)`, Services → `assertCan(...)`,
  Seiten → `requirePagePermission(...)`, API-Routen → `getCurrentUser()` + `can(...)`. Neue Rechte in
  `src/lib/auth/permissions.ts` eintragen.
- Server Actions sind dünn (`runAction` + `ActionResult`), Logik in `src/server/services/*`.
- Sensible Felder (`*Enc`) mit `encryptString`/`decryptString` (`src/lib/crypto.ts`); nur entschlüsseln, wenn
  der Benutzer das Recht hat. Dokumente über `storeDocument`/`readDocument`.
- Mutationen mit optimistischer Sperre (`version`/`lockVersion`) und `audit(...)` (sensible Werte werden maskiert).
- Datenimport: Erkennung in `src/lib/import/*` und `src/lib/pdf/extract.ts`, Speichern nur über Vorschau +
  Freigabe (`src/server/services/imports.ts`). Unklare Werte nie vorbelegen.
- Löschen nur über `src/server/services/deletion.ts` / `erase.ts`. Neue Tabellen oder Felder mit Personenbezug
  dort berücksichtigen und in `tests/integration/deletion.test.ts` absichern.
- Validierung zentral mit zod (`src/lib/validation/*`, Schemas in den Services). Deutsche Fehlermeldungen.
- Abgeschlossene Abrechnungen (`FINALIZED`) niemals ändern – Korrektur = neue Version.
- Funktionen, die in Client Components übergeben werden, müssen Server Actions sein (keine Callbacks aus Server Components).

## Tests

- Engine-Änderungen: `tests/unit/payroll-engine.test.ts` erweitern; Referenzabrechnung März 2026 muss grün bleiben.
- PAP-Änderungen: `tests/unit/lohnsteuer-bmf.test.ts` (amtliche BMF-Prüffälle).
- DB-/Rechte-/Workflow-Änderungen: `tests/integration/*` (Hilfen in `tests/helpers/fixtures.ts`).
- Keine Testläufe erfinden – Ergebnisse in `docs/TESTS.md` nur nach tatsächlicher Ausführung aktualisieren.

## Konventionen

- UI-Texte, Kommentare und Dokumentation auf Deutsch; Code-Bezeichner auf Englisch.
- Geld: `Decimal(12,2)` in der DB, `decimal.js` in der Engine, Anzeige mit `formatEuro`.
- Datumswerte als `@db.Date` (UTC-Mitternacht), Eingabe `YYYY-MM-DD` (`parseDateInput`).
- Keine Geheimnisse im Code; Konfiguration über `.env` (`src/lib/env.ts`).
