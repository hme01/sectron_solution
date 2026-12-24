# Architektur

## Überblick

Eine einzige Next.js-Anwendung (App Router) mit serverseitiger Geschäftslogik, PostgreSQL als zentraler
Datenbank und einem separaten Backup-Dienst aus demselben Image. Bewusst **keine** Microservices,
keine zusätzlichen Message-Queues – einfach zu betreiben und mit Claude Code weiterzuentwickeln.

```
Browser ──HTTPS──▶ Next.js (React Server Components + Server Actions)
                     │  src/app/…            Seiten, Formulare, API-Routen (PDF, Export, Health)
                     │  src/server/services  Geschäftslogik + Berechtigungsprüfung + Audit
                     │  src/server/records   Personalakten lesen/schreiben, Rechte je Bereich
                     │  src/lib/payroll      Berechnungsengine (rein funktional)
                     │  src/lib/records      Akte, Import, Export, Papierkorb, Urlaub (rein funktional)
                     │  src/lib/pdf          PDF-Erzeugung und PDF-Auslesen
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
| Datensätze | `src/lib/records`, `src/lib/import` | keine DB, keine I/O; arbeiten auf einem typisierten Bestand (`Store`, `model.ts`); gemeinsam genutzt von Server- und Einzelplatz-Version |
| Datenzugriff | `src/server/records` | `store.ts` lädt den Bestand, führt eine Änderung aus und schreibt nur die Unterschiede in einer Transaktion; `mapping.ts` Datenbank ↔ `Store`; `access.ts` blendet Bereiche ohne Recht aus und lehnt Änderungen daran ab |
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

### Personalakte, Import, Papierkorb
- `changeRecords` (`src/server/records/store.ts`) ist der einzige Weg, Akten zu ändern: Bestand laden → reine Funktion aus
  `src/lib/records` anwenden → Unterschiede speichern → Verlauf (`ChangeRecord`) und Audit schreiben. Alles oder nichts.
- **Eine interne ID je Person**; die Personalnummer ist ein zweiter, änderbarer Schlüssel.
- **Gültigkeit:** Beschäftigung, Vergütung, Steuer und Sozialversicherung haben Stände mit „gültig ab“ (`Employment`,
  `EmployeeDataPeriod`). Die Abrechnung nimmt den zum Monat gültigen Stand.
- **Import** (`services/imports.ts`): Datei → `ImportRun` mit verschlüsselter Vorschau → Entscheidung je Angabe → Übernahme.
  Eine Rücknahme stellt den vorherigen Stand her, soweit seitdem nichts geändert oder abgerechnet wurde.
- **Papierkorb:** Gelöschte Zeilen tragen eine `trashId`. Der Filter in `src/lib/db.ts` blendet sie in allen Abfragen aus; wer sie
  braucht, schreibt `WITH_TRASH`. Endgültiges Löschen läuft über `erase.ts`. Abgeschlossene Abrechnungen kommen nie in den Papierkorb.
- **Export** (`services/export.ts`): Datenbereiche in `src/lib/records/datasets.ts`; Dateien über API-Routen (`src/server/http.ts`).
- **Sicherungspaket** (`services/package.ts`): ZIP mit JSON-Bestand und Originaldateien, wahlweise verschlüsselt; Format gemeinsam mit
  der Einzelplatz-Version (`src/lib/records/package.ts`).

### PDF-Vorlage
- `src/lib/pdf/payslip-template.ts` (Felder, Prüfung), `services/payslip-template.ts` (Speichern in `AppSetting`, Vorschau als Bild
  über `pdftoppm`). Archivierte PDFs werden nie neu erzeugt.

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
| Firma | `Company`, `HealthInsurer`, `HealthInsurerRate` (Beitragssätze je Zeitraum) |
| Mitarbeiter | `Employee`, `EmployeeTaxData`, `EmployeeSocialInsurance`, `EmployeeBankAccount`, `Employment` und `EmployeeDataPeriod` (Stände mit „gültig ab“), `ChangeRecord` (Änderungsverlauf) |
| Import & Papierkorb | `ImportRun`, `ImportRunItem`, `TrashItem`, `ArchiveExport` |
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
