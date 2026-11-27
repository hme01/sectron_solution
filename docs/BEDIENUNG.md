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

## Monatliche Abrechnung (8 Schritte)

*Neue Abrechnung*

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

Ändert sich nach der Berechnung eine Stammdate, verlangt das Programm eine Neuberechnung.

## Korrekturen

Abgeschlossene Abrechnung öffnen → „Korrektur erstellen“ mit Begründung → neue Version durchläuft die Schritte
4–8. Die ursprüngliche Version bleibt mit PDF erhalten und erhält den Status „Korrigiert“. Folgemonate werden
**nicht** automatisch neu berechnet (Hinweis erscheint).

## Archiv und Auswertungen

- **Abrechnungsarchiv**: Suche nach Name/Personalnummer, Jahr, Monat, Status; Summen gültiger Versionen; PDF-Download.
- **Auswertungen**: Lohnjournal je Monat (Kontrollwerte für Lohnsteuer-Anmeldung), Beiträge je Krankenkasse
  (Hilfe für Beitragsnachweise), Jahreswerte je Mitarbeiter, CSV-Export (Excel).

## Urlaub

*Urlaub* zeigt für alle Mitarbeiter Jahresurlaub, Rest Vorjahr, genommen, verbleibend. In der Detailansicht
Urlaub eintragen (Arbeitstage), Anspruch und Resturlaub speichern. Erfasster Urlaub wird im Abrechnungsassistenten
als Urlaubstage vorbelegt.

## Backups

Automatisch täglich. Zusätzlich: *Backups → Backup jetzt erstellen* bzw. „Testen“ (Wiederherstellungstest).
Wiederherstellung über `restore.bat`. Siehe [BACKUP.md](BACKUP.md).
