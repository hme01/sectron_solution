# Berechnungsengine – Grundlagen, Validierung und Abdeckung

Die Brutto-Netto-Berechnung liegt vollständig in `src/lib/payroll/` und ist **rein funktional**
(keine Datenbankzugriffe). Dieselbe Funktion `calculatePayroll()` wird von der Oberfläche,
den Tests und der PDF-Erzeugung genutzt – es gibt keine doppelte Berechnungslogik.

## 1. Grundsätze

| Grundsatz | Umsetzung |
|---|---|
| Keine erfundenen Sätze | Lohnsteuer aus dem **amtlichen BMF-Programmablaufplan**; SV-Werte aus Rechengrößen-VO / Bekanntmachungen, mit Quellenangabe je Parametersatz |
| Keine Netto-Schätzungen | Exakte Dezimalarithmetik (`decimal.js`), Rundung nach den jeweiligen Regeln |
| Versionierte Jahresparameter | Tabelle `LegalParameterSet` (Jahr + Version). Jede Abrechnung speichert ID **und** Kopie des verwendeten Satzes |
| Kennzeichnung unvollständiger Fälle | Jede Berechnung liefert Hinweise: **BLOCKING** (nicht unterstützt → Prüfen/Abschließen gesperrt), **WARNING** (muss beim Prüfen bestätigt werden), **INFO** |
| Nachvollziehbarkeit | Rechenweg (`explanation`) wird angezeigt und gespeichert; Engine-Version und PAP-Version stehen auf der PDF |

## 2. Lohnsteuer, Solidaritätszuschlag, Kirchensteuer

- Quelle: XML-Pseudocode des BMF (<https://www.bmf-steuerrechner.de/interface/pseudocodes.xhtml>),
  abgelegt in `scripts/pap/bmf/Lohnsteuer2025.xml` und `Lohnsteuer2026.xml`.
- `scripts/pap/generate-pap.ts` übersetzt den Pseudocode **1:1** nach TypeScript
  (`src/lib/payroll/pap/generated/`). Die Java-BigDecimal-Arithmetik wird durch
  `src/lib/payroll/pap/bigdecimal.ts` exakt nachgebildet.
- **Validierung 2026:** 113 Prüffälle der externen Prüfschnittstelle des BMF-Lohnsteuerrechners
  (`tests/fixtures/bmf-lohnsteuer-2026.json`, Abruf mit `npm run pap:fetch-testcases`) – alle Steuerklassen,
  Lohnhöhen von 603 € bis 30.000 €, Kinderfreibeträge, Kirchensteuer-Bemessungsgrundlage, Soli, PV-Merkmale
  (kinderlos, Sachsen, Abschläge), KV-Zusatzbeitrag, RV-/AV-Freiheit, Freibetrag, Hinzurechnung, Faktorverfahren,
  Tageslohnsteuer, sonstige Bezüge, **privat Versicherte (PKPV/PKPVAGZ)** und Beschäftigte ohne RV/AV-Pflicht.
  **Alle 113 Fälle stimmen centgenau überein.**
- 2025: aus dem amtlichen XML generiert; der öffentliche Prüfzugang des BMF für 2025 ist nicht mehr aktiv,
  daher **nicht** gegen BMF-Prüffälle validiert.
- Kirchensteuer: 8 % (BY, BW) bzw. 9 % der PAP-Bemessungsgrundlage (Kinderfreibeträge berücksichtigt),
  Abrundung auf volle Cent.
- Teilmonat (Ein-/Austritt im Monat): Tageslohnsteuer × Kalendertage (LZZ = Tag).
- Sonstige Bezüge: Jahreslohnsteuer-Verfahren des PAP mit voraussichtlichem Jahresarbeitslohn
  (Vorwerte aus abgeschlossenen Abrechnungen + laufender Lohn hochgerechnet).
- Altersentlastungsbetrag und Faktorverfahren: über die PAP-Eingaben.

**Neues Steuerjahr:** XML herunterladen → `scripts/pap/bmf/` → `npm run pap:generate` → Jahr in
`src/lib/payroll/pap/index.ts` registrieren → Prüffälle abrufen (`pap:fetch-testcases`, Jahr im Skript ergänzen)
→ Tests ausführen. Zusätzlich neuen Parametersatz in `src/lib/payroll/params/` anlegen (wird beim Start geseedet)
oder in der Oberfläche unter *Einstellungen → Jahresparameter* eine neue Version speichern.

## 3. Sozialversicherung

| Bereich | Umsetzung |
|---|---|
| KV | allgemeiner (14,6 %) bzw. ermäßigter (14,0 %) Satz + kassenindividueller Zusatzbeitrag, je Hälfte AN/AG |
| PV | 3,6 %; AG 1,8 % (Sachsen 1,3 %); Kinderlosenzuschlag 0,6 % (ab Monat nach Vollendung des 23. Lj.); Abschlag 0,25 % je Kind ab dem 2. bis 5. Kind unter 25 |
| RV / AV | 18,6 % / 2,6 %, je Hälfte; Beitragsgruppe „nur AG-Anteil“ (RV 3, AV 2) |
| BBG | KV/PV 5.812,50 €, RV/AV 8.450 € monatlich (2026), anteilig bei Teilmonaten (SV-Tage/30) |
| Einmalzahlungen | anteilige Jahres-BBG mit Vorwerten des Jahres |
| Minijob (gewerblich) | AG pauschal KV 13 %, RV 15 %; AN-Aufstockung RV (18,6 % − 15 %, Mindestbemessung 175 €); einheitliche Pauschsteuer 2 % (abgerundet); U1/U2/Insolvenzgeldumlage nach Sätzen der Minijob-Zentrale |
| Midijob | § 20 Abs. 2a SGB IV: BE gesamt mit Faktor F, BE Arbeitnehmer; Gesamtbeitrag aus BE, AN-Anteil aus BE_AN, AG trägt die Differenz |
| Umlagen | U1 (nur bei Teilnahme), U2 aus Krankenkassen-Stammdaten, Insolvenzgeldumlage 0,15 % |
| Privat Versicherte | Beitragsgruppen KV/PV 0 + Monatsbeiträge PKV/PPV: AG-Zuschuss = halber Beitrag, höchstens AG-Anteil bei Versicherungspflicht (KV 7,3 % + ½ durchschn. Zusatzbeitrag, PV 1,8 % bzw. 1,3 % Sachsen, auf Entgelt bis BBG); steuerfrei (§ 3 Nr. 62 EStG) und beitragsfrei als Lohnart 450/451; Lohnsteuer mit Basisbeitrag (PKPV) abzüglich Zuschuss (PKPVAGZ) |
| Kurzfristige Beschäftigung | Personengruppe 110, BGRS 0000: versicherungsfrei; U1 (nur bei > 4 Wochen), U2 und Insolvenzgeldumlage nach Sätzen der Minijob-Zentrale; Lohnsteuer nach ELStAM (ohne RV/AV-Teil der Vorsorgepauschale) oder pauschal 25 % + Soli + pauschale KiSt (§ 40a Abs. 1 EStG) |
| Märzklausel | Einmalzahlung Jan–März über der anteiligen Jahres-BBG (maßgeblich KV, sonst RV) → Zuordnung zum Dezember des Vorjahres: beitragspflichtig bis zur anteiligen Vorjahres-BBG, Sätze und Zusatzbeitrag des Vorjahres; Vorjahreswerte aus abgeschlossenen Abrechnungen |

Rundung: Beiträge kaufmännisch auf Cent je Anteil (AN, AG getrennt), bei Minijob-RV AN = Gesamtbeitrag − AG-Pauschale.

## 4. Lohnarten und Zuschläge

- SFN-Zuschläge (§ 3b EStG): steuerfrei bis Sonntag 50 %, Feiertag 125 %, 24.12./25.–26.12./1.5. 150 %,
  Nacht 25 % (0–4 Uhr 40 %), Grundlohn max. 50 €/Std.; SV-frei nur bis Grundlohn 25 €/Std. Mehrbeträge
  werden automatisch steuer-/beitragspflichtig.
- Sachbezüge mit 50-€-Freigrenze (§ 8 Abs. 2 S. 11 EStG): Summe ≤ 50 € frei, sonst voll pflichtig. Sachbezüge
  werden nicht ausgezahlt (Abzug vom Netto).
- Pauschalierung (z. B. Fahrtkostenzuschuss 15 %): Pauschale LSt, Soli 5,5 % und pauschale Kirchensteuer
  (vereinfachtes Verfahren) trägt der Arbeitgeber.
- Netto-Bezüge (z. B. Auslagenersatz) und Netto-Abzüge (z. B. Vorschuss) wirken nur auf die Auszahlung.
- Eigene Lohnarten: unter *Lohnarten* mit steuer-/SV-rechtlicher Behandlung (mit Plausibilitätsprüfung).

## 5. Validierung anhand der Referenzabrechnung (März 2026)

Testfall `tests/unit/payroll-engine.test.ts` → „Referenzabrechnung März 2026“ (rechnerisch identisch,
personenbezogene Daten der Vorlage wurden **nicht** übernommen):

| Wert | Beleg | Engine |
|---|---|---|
| 36,00 Std × 15,04 € (LA 102) | 541,44 € | 541,44 € |
| RV-Beitrag AN | 19,49 € | 19,49 € |
| Netto / Auszahlung | 521,95 € | 521,95 € |
| SV-AG-Anteil | 151,61 € | 151,61 € (KV 70,39 + RV 81,22) |
| Zus. AG-Kosten | 12,82 € | 12,82 € (Pauschsteuer 10,82 + U2 1,19 + InsoU 0,81) |
| Gesamtkosten | 705,87 € | 705,87 € |
| SV-Tage / PGRS / BGRS | 30 / 109 / 6100 | 30 / 109 / 6100 |

Hinweis: Die Übereinstimmung der „Zus. AG-Kosten“ ergibt sich mit **U2 0,22 %**, **Insolvenzgeldumlage 0,15 %**,
**ohne U1-Teilnahme** und **abgerundeter Pauschsteuer**. Diese Werte sind als Parameter hinterlegt und beim
Betrieb zu prüfen (Einstellungen → Firma „U1-Teilnahme“, Jahresparameter).

## 6. Abdeckung – was ist NICHT (vollständig) umgesetzt?

### Blockierend (Abrechnung kann nicht geprüft/abgeschlossen werden)
- Beitragsgruppe KV/PV 0 ohne hinterlegte Beiträge zur privaten Versicherung (außer Werkstudenten/kurzfristig)
- Minijob mit individueller Besteuerung nach ELStAM (nur Pauschsteuer 2 % umgesetzt)
- Märzklausel, wenn die Vorjahreswerte nicht vollständig in diesem Programm abgerechnet wurden
- Kurzfristige Beschäftigung mit Pauschsteuer 25 % bei Stundenlohn über 19 €
- Nicht unterstützte Beitragsgruppen (z. B. PV „halber Beitrag“)
- Kein Beschäftigungsverhältnis im Monat, negativer Auszahlungsbetrag, fehlende Jahresparameter/PAP

### Warnung (muss beim Prüfen ausdrücklich bestätigt werden)
- **Midijob**: Formel umgesetzt und getestet (Stetigkeit an der Obergrenze, AN-Entlastung), aber **nicht gegen
  eine amtliche Beispielrechnung validiert**; Verteilung des Kinderlosenzuschlags auf BE_AN ist zu prüfen
- Fehlende Steuer-ID, fehlender Zusatzbeitrag/U2-Satz, Mindestlohnunterschreitung, Überschreiten der Minijob-Grenze
- Vergütungsänderung innerhalb des Monats (es wird der zuletzt gültige Stand verwendet)
- Unvollständige Vorwerte bei Einmalzahlungen (Vormonate nicht in diesem Programm abgerechnet)
- Hinweise zu Parametern, die vor produktiver Nutzung geprüft werden sollen (`reviewNotes`)
- Kurzfristige Beschäftigung: fehlende/zu lange Befristung, Bedingungen der 25-%-Pauschalierung (18 Arbeitstage, 150 €/Tag)
- Privat Versicherte ohne gesonderten Basisbeitrag (es werden die vollen Beiträge angesetzt)

### Nicht enthalten (keine Funktion)
- **Elektronische Meldungen**: ELStAM-Abruf, Lohnsteuer-Anmeldung/-Bescheinigung (ELSTER), Beitragsnachweise,
  DEÜV-Meldungen, eAU – hierfür weiterhin sv.net/ELSTER bzw. ein systemgeprüftes Programm nutzen.
  Die Auswertungen liefern die Kontrollsummen.
- Automatische Rückrechnung von Folgemonaten bei Korrekturen (Hinweis erscheint)
- Fünftelregelung (Entschädigungen), Versorgungsbezüge, Kurzarbeitergeld, Zuschüsse zu Kranken-/Mutterschaftsgeld,
  betriebliche Altersversorgung (Entgeltumwandlung), Lohnpfändungsberechnung (nur manueller Netto-Abzug),
  Lohnsteuer-Jahresausgleich durch den Arbeitgeber, Minijob im Privathaushalt, Mehrfachbeschäftigung
- Urlaubsentgelt nach 13-Wochen-Durchschnitt (vereinfacht: Stundenlohn × Wochenstunden/5 je Tag)
- Automatischer Feiertagskalender (Urlaubstage werden als Arbeitstage manuell erfasst)

## 7. Parameter, die vor produktivem Einsatz zu prüfen sind

In den Parametersätzen unter `reviewNotes` gekennzeichnet und in jeder Berechnung als INFO angezeigt:

- Umlagesätze der Minijob-Zentrale (U1 0,8 %, U2 0,22 %) und Insolvenzgeldumlage (0,15 %)
- Pauschal-Kirchensteuersätze (vereinfachtes Verfahren) je Bundesland
- Grenzen der 25-%-Pauschalierung bei kurzfristiger Beschäftigung (150 €/Arbeitstag, 19 €/Stunde)
- Kassenindividuelle Zusatzbeiträge und U1/U2-Sätze (in den Krankenkassen-Stammdaten zu pflegen)
