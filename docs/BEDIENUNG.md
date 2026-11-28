# Bedienung

## Einmalige Einrichtung

1. **Firma** pflegen: Name, Rechtsform, Anschrift, Bundesland der Betriebsstätte, Steuernummer, Finanzamt,
   Betriebsnummer, Bankverbindung, Logo, „Teilnahme am Umlageverfahren U1“ (nur bis 30 Beschäftigte).
2. **Einstellungen → Krankenkassen**: alle genutzten Kassen mit kassenindividuellem Zusatzbeitrag sowie
   U1/U2-Sätzen. (Für Minijobs gelten automatisch die Sätze der Minijob-Zentrale.)
3. **Einstellungen → Sicherheit**: Abmeldezeit bei Inaktivität, Sperre nach Fehlversuchen.
4. **Benutzer** anlegen (jede Person einen eigenen Zugang). Einladung per Link oder Startpasswort.
5. **Lohnarten** prüfen und bei Bedarf eigene ergänzen (z. B. „Erschwerniszulage“ – laufend, steuer- und SV-pflichtig).

## Mitarbeiter anlegen (einmalig je Person)

*Mitarbeiter → Mitarbeiter hinzufügen*

- **Persönliche Daten**: Personalnummer (Vorschlag), Name, Geburtsdatum, Anschrift, Eintritt.
- **Beschäftigung & Vergütung**: Beschäftigungsart (Vollzeit, Teilzeit, Minijob, Midijob, …), Stundenlohn
  *oder* Monatsgehalt, Wochenstunden, Urlaubstage. Felder werden passend zur Beschäftigungsart eingeblendet.
- **Steuer**: Steuer-ID, Steuerklasse, Kinderfreibeträge, Konfession, Freibetrag (laut ELStAM).
  Bei Minijobs: „Pauschsteuer 2 %“.
- **Sozialversicherung**: SV-Nummer, Krankenkasse, Beitragsgruppen (Vorschlag je Beschäftigungsart),
  Personengruppe, Kinderanzahl (Pflegeversicherung), Midijob.
- **Bank**: IBAN, BIC, Bank.

Personalverwaltung (ohne Gehaltsrecht) legt persönliche Daten an; Vergütung, Steuer, SV und Bank ergänzt
die Lohnbuchhaltung. **Lohnerhöhung:** Tab *Beschäftigung* → neues „Gültig ab“-Datum → Speichern (Historie bleibt).

## Monatsabrechnung (empfohlen für den monatlichen Lauf)

*Monatsabrechnung* zeigt alle im Monat beschäftigten Mitarbeiter in einer Tabelle.

1. Monat wählen, für Stundenlöhner die **Stunden** eintragen (reguläre, Über-, Sonntags-, Feiertags-, Nachtstunden),
   dazu Urlaubs- und Krankheitstage. Gehälter werden automatisch angesetzt.
2. „Ausgewählte berechnen“ – optional werden wiederkehrende Lohnarten des Vormonats übernommen
   (z. B. Jobticket, laufende Provision; keine Einmalzahlungen/Vorschüsse). Zusätzliche Lohnarten je Person über „Details“.
3. „Alle berechneten prüfen“ (Warnhinweise vorher in den Details ansehen und bestätigen).
4. „Alle geprüften abschließen“ – PDFs werden archiviert.
5. **Überweisungen (SEPA):** Ausführungsdatum wählen, SEPA-Datei herunterladen und im Online-Banking importieren.
   Voraussetzung: gültige Firmen-IBAN; Mitarbeiter ohne gültige IBAN werden angezeigt und ausgelassen.

Abrechnungen mit blockierenden Hinweisen bleiben „Berechnet“ und müssen einzeln geklärt werden.

## Einzelabrechnung (8 Schritte)

*Einzelabrechnung*

1. **Mitarbeiter** und 2. **Monat** wählen → „Abrechnung starten“.
3. **Stammdaten** werden automatisch geladen und angezeigt.
4. **Arbeitszeit**: reguläre Stunden (Stundenlöhner), Überstunden, Sonntags-/Feiertags-/Nachtstunden,
   Urlaubs- (vorbelegt), Krankheits- und sonstige Fehltage.
5. **Zuschläge & Lohnarten**: Zuschlagsprozente; weitere Lohnarten hinzufügen (Sonderzahlung, Bonus, Provision,
   Fahrtkostenzuschuss, Sachbezug, Vorschuss …).
6. **Speichern & berechnen**.
7. **Prüfen**: Ergebnis, Steuer/SV, Arbeitgeberkosten, Rechenweg, Hinweise.
   - Rote Hinweise (**blockierend**) = nicht unterstützter Fall → kann nicht abgeschlossen werden.
   - Gelbe Hinweise (**Warnung**) → beim Prüfen bestätigen.
   - „PDF-Vorschau (Entwurf)“ zeigt die Abrechnung mit Wasserzeichen.
   - „Als geprüft markieren“.
8. **Abschließen & PDF erzeugen** → die Abrechnung ist unveränderlich archiviert; PDF herunterladen.

### Aufbau der PDF-Abrechnung

Die Abrechnung („Abrechnung der Brutto-Netto-Bezüge“) ist bewusst neutral schwarz/weiß gehalten:

| Bereich | Inhalt / Herkunft |
|---|---|
| Kopfraster | Pers.-Nr., Abteilung, **Kostenstelle** (Personalakte → Beschäftigung), SV-Nummer, Steuer-ID, Eintritt/Austritt, Geburtsdatum, Kasse, Steuerklasse (Faktor) / Kinderfreibeträge, Personengruppe, KV-Beitragssatz / AN-Anteil, Konfession, PV-Zuschlag (kinderlos ja/nein / Kinder für Abschlag), Freibetrag und Hinzurechnung (monatlich / ×12), Übergangsbereich (Midijob), **MFB** = Mehrfachbeschäftigung (Personalakte → Sozialversicherung) |
| SV-Tage / St.-Tage | monatlich und kumuliert im Kalenderjahr je Zweig (nur Zweige mit beitragspflichtigem Entgelt), BGR = Beitragsgruppenschlüssel |
| Urlaub | Resturlaub Vorjahr, Jahresanspruch, im Monat genommen, Resturlaub zum Monatsende (aus der Urlaubsverwaltung) |
| Freies Feld rechts | Hinweise: Korrekturversion mit Grund, Teilmonat, Pauschsteuer, Midijob-Bemessung, Märzklausel, PKV-Zuschuss |
| Anschrift | Absender, „persönlich / vertraulich“, Anrede, Name, Anschrift – passend für Fensterkuverts (DIN 5008 Form B) |
| Lohnarten | Nr., Bezeichnung, bezahlte Menge, Faktor, %-Zuschlag, Kennzeichen St/SV/GB (Legende in der Fußnote), Betrag; bei mehr als 11 Lohnarten werden die übrigen in einer Sammelzeile zusammengefasst (Einzelaufstellung im Lohnkonto) |
| Steuer / Sozialversicherung | Monatswerte und Jahressummen (Σ) für Steuer-Brutto, LSt, KiSt, SolZ, KV/PV/RV/AV-Brutto und -Beitrag; Steuer- und SV-rechtliche Abzüge |
| Unten | Nettoentgelt, aufgelaufene Jahreswerte, Netto-Be-/Abzüge (inkl. Sachbezüge), Summe Netto-Be-/Abzüge, Auszahlungsbetrag, Bankverbindung, Fußnoten |

Ein in den Firmendaten hochgeladenes Logo wird optional links oberhalb der Anschrift gedruckt. VWL und
betriebliche Altersversorgung sind als Lohnarten nicht vorgesehen und erscheinen daher mit 0,00 EUR.

Ändert sich nach der Berechnung eine Stammdate, verlangt das Programm eine Neuberechnung.

## Korrekturen

Abgeschlossene Abrechnung öffnen → „Korrektur erstellen“ mit Begründung → neue Version durchläuft die Schritte
4–8. Die ursprüngliche Version bleibt mit PDF erhalten und erhält den Status „Korrigiert“. Folgemonate werden
**nicht** automatisch neu berechnet (Hinweis erscheint).

## Archiv und Auswertungen

- **Abrechnungsarchiv**: Suche nach Name/Personalnummer, Jahr, Monat, Status; Summen gültiger Versionen; PDF-Download.
- **Auswertungen**: Lohnjournal je Monat (Kontrollwerte für Lohnsteuer-Anmeldung), Beiträge je Krankenkasse
  (Hilfe für Beitragsnachweise), Jahreswerte je Mitarbeiter, CSV-Export (Excel).

## Lohnkonto und Datenauskunft

In der Personalakte: **„Lohnkonto <Jahr>“** erzeugt eine Jahresübersicht (PDF) aller abgeschlossenen Monate mit
Steuer- und SV-Werten. Administratoren können über **„Datenauskunft“** alle zu einer Person gespeicherten Daten
als JSON-Datei exportieren (Auskunftsersuchen nach Art. 15 DSGVO). Beide Abrufe werden protokolliert.

## Zwei-Faktor-Anmeldung

Seitenleiste → *Zwei-Faktor-Anmeldung* → „Einrichtung starten“ → QR-Code mit einer Authenticator-App scannen →
Code eingeben → **Wiederherstellungscodes sicher notieren**. Danach wird bei jeder Anmeldung zusätzlich der
6-stellige Code abgefragt. Administratoren können die Einrichtung unter *Einstellungen → Sicherheit* je Rolle
verpflichtend machen und bei verlorenem Smartphone in der Benutzerverwaltung zurücksetzen.

## Urlaub

*Urlaub* zeigt für alle Mitarbeiter Jahresurlaub, Rest Vorjahr, genommen, verbleibend. In der Detailansicht
Urlaub eintragen (Arbeitstage), Anspruch und Resturlaub speichern. Erfasster Urlaub wird im Abrechnungsassistenten
als Urlaubstage vorbelegt.

## Backups

Automatisch täglich. Zusätzlich: *Backups → Backup jetzt erstellen* bzw. „Testen“ (Wiederherstellungstest).
Wiederherstellung über `restore.bat`. Siehe [BACKUP.md](BACKUP.md).
