# Architektur

## Überblick

Eine einzige Next.js-Anwendung (App Router) mit serverseitiger Geschäftslogik, PostgreSQL als zentraler
Datenbank und einem separaten Backup-Dienst aus demselben Image. Bewusst **keine** Microservices,
keine zusätzlichen Message-Queues – einfach zu betreiben und mit Claude Code weiterzuentwickeln.

```
Browser ──HTTPS──▶ Next.js (React Server Components + Server Actions)
                     │  src/app/…            Seiten, Formulare, API-Routen (PDF, Export, Health)
                     │  src/server/services  Geschäftslogik + Berechtigungsprüfung + Audit
                     │  src/lib/payroll      Berechnungsengine (rein funktional)
                     │  src/lib/pdf          PDF-Erzeugung
                     ▼
                  Prisma 7 (Driver Adapter pg) ──▶ PostgreSQL 17
```

## Schichten und Verantwortlichkeiten

| Schicht | Ordner | Regeln |
|---|---|---|
| Oberfläche | `src/app/(app)/…`, `src/components` | Server Components laden Daten über Services; Client Components nur für Interaktion (Formulare, Assistent) |
| Server Actions | `src/app/**/actions.ts` | dünn: Recht prüfen (`requireActionPermission`), Service aufrufen, `ActionResult` zurückgeben (`runAction`) |
| Services | `src/server/services` | Validierung (zod), Berechtigungen (`assertCan`), Transaktionen, optimistische Sperre, Audit |
| Engine | `src/lib/payroll` | keine DB, keine I/O; Eingaben/Ergebnis typisiert (`engine/types.ts`); vollständig unit-getestet |
| Infrastruktur | `src/lib/db.ts`, `crypto.ts`, `logger.ts`, `env.ts`, `src/server/backup` | zentrale Hilfsfunktionen |

## Wichtige Abläufe

### Abrechnung
1. `createDraft` – Entwurf je Mitarbeiter/Monat (doppelte Anlage durch Unique-Constraint + Wiederverwendung ausgeschlossen),
   Urlaubstage aus der Urlaubsverwaltung vorbelegt.
2. `calculatePayslip` – lädt Stammdaten zum Abrechnungsmonat (Beschäftigungsstand „gültig ab“), Jahresparameter,
   Firmendaten und Vorwerte (Jahreswerte aus abgeschlossenen Abrechnungen), erzeugt automatische Positionen
   (`buildAutomaticItems`) und berechnet (`calculatePayroll`). Speichert Ergebnis, Positionen und **Momentaufnahmen**
   (Stammdaten inkl. Hash, Firma, Parameter, Engine-Version).
3. `checkPayslip` – nur ohne BLOCKING-Hinweise, Warnungen müssen bestätigt werden, Stammdaten-Hash muss unverändert sein.
4. `finalizePayslip` – PDF erzeugen, verschlüsselt speichern (SHA-256), Status `FINALIZED`, Jahreswerte neu berechnen,
   Vorgängerversion bei Korrektur auf `CORRECTED` setzen (Inhalt unverändert).
5. `createCorrection` – neue Version mit Bezug (`supersedesId`) und Begründung.

### Monatsabrechnung, SEPA, Lohnkonto
- `src/server/services/payroll-batch.ts`: verarbeitet je Zeile die regulären Workflow-Funktionen (gleiche Rechte,
  Sperren und Prüfungen); Fehler einer Zeile brechen die anderen nicht ab.
- `src/lib/sepa/pain001.ts` (rein funktional, gegen ISO-20022-Schema getestet) + `src/server/services/sepa.ts`.
- `src/lib/pdf/lohnkonto.ts` + `src/server/services/employee-reports.ts` (Lohnkonto, DSGVO-Auskunft).

### Zwei-Faktor-Anmeldung
- `src/lib/auth/totp.ts` (RFC 6238), `src/server/services/mfa.ts`. Nach korrektem Passwort wird statt einer Sitzung
  eine Einmal-Herausforderung (`UserToken` Typ `MFA_CHALLENGE`, 5 Minuten) erzeugt; erst der gültige Code erzeugt die Sitzung.

### Gleichzeitiges Arbeiten
- `Employee.version`, `Company.version`, `Payslip.lockVersion`: Updates nur mit erwarteter Version
  (`updateMany where {id, version}`); sonst `ConflictError` mit Hinweis zum Neuladen.
- Eindeutigkeit `(employeeId, year, month, version)` verhindert doppelte Abrechnungen.

## Datenmodell (Auszug, `prisma/schema.prisma`)

| Bereich | Tabellen |
|---|---|
| Benutzer & Rechte | `User`, `Role`, `RolePermission`, `UserPermissionOverride`, `Session`, `UserToken`, `LoginAttempt`, `AppSetting` |
| Firma | `Company`, `HealthInsurer` |
| Mitarbeiter | `Employee`, `EmployeeTaxData`, `EmployeeSocialInsurance`, `EmployeeBankAccount`, `Employment` (Historie) |
| Abrechnung | `WageType` (Lohnarten), `Payslip` (Versionen, Status, Momentaufnahmen), `PayslipItem` (Positionen), `EmployeeYearTotal` (Jahreswerte), `LegalParameterSet` (versionierte Parameter) |
| Urlaub | `VacationEntitlement`, `VacationEntry` |
| Dokumente & Audit | `Document` (verschlüsselt), `AuditLog` |

Geldbeträge: `Decimal(12,2)`. Verschlüsselte Felder enden auf `Enc`.

## Erweiterung (Beispiele)

- **Neue Lohnart:** in der Oberfläche anlegen – keine Programmierung nötig. Neue *Behandlungsart* →
  `src/lib/payroll/wage-types.ts` + `engine/calculate.ts` + Tests.
- **Neues Jahr:** siehe [BERECHNUNG.md](BERECHNUNG.md), Abschnitt 2.
- **Neue Berechtigung:** `src/lib/auth/permissions.ts` (Liste + Standardrollen), Seed ergänzt ADMIN automatisch.
- **Schemaänderung:** `prisma/schema.prisma` ändern → `npm run db:migrate -- --name <beschreibung>` → Migration einchecken.
  Im Container werden Migrationen beim Start automatisch eingespielt.
- **Nicht unterstützte Fälle umsetzen** (z. B. PKV-Zuschuss): Engine erweitern, BLOCKING-Hinweis entfernen,
  Testfälle (möglichst amtliche Beispiele) ergänzen.
