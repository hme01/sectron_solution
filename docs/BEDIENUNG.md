# Bedienung

## Einmalige Einrichtung

1. **Firma** pflegen: Name, Rechtsform, Anschrift, Bundesland der Betriebsstätte, Steuernummer, Finanzamt,
   Betriebsnummer, Bankverbindung, Logo, „Teilnahme am Umlageverfahren U1“ (nur bis 30 Beschäftigte).
2. **Einstellungen → Krankenkassen**: alle genutzten Kassen mit kassenindividuellem Zusatzbeitrag sowie
   U1/U2-Sätzen – von Hand oder per [Datenimport](#datenimport-csv-und-pdf). (Für Minijobs gelten automatisch die
   Sätze der Minijob-Zentrale.)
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

## Datenimport (CSV und PDF)

*Datenimport* in der Seitenleiste (Recht „Datenimport“, standardmäßig nur Administratoren; zusätzlich sind die
Rechte für die betroffenen Daten nötig).

1. **Datei wählen** und *Datei einlesen*. Dabei wird noch nichts an den Stammdaten geändert.
2. **Vorschau prüfen.** Jedes Feld ist gekennzeichnet: *erkannt* (mit Fundstelle), *unklar – prüfen* (der gelesene
   Wert steht darunter und wird erst durch **Übernehmen** eingetragen), *ungültig* oder *fehlt*. Werte lassen sich
   direkt korrigieren; danach *Änderungen prüfen*.
3. Bei vorhandenen Datensätzen werden alter und neuer Wert gegenübergestellt. Datensätze mit Fehlern werden
   nicht gespeichert, einzelne lassen sich abwählen.
4. **Freigeben und speichern** – oder *Verwerfen* (die hochgeladene Datei wird dann gelöscht).

Die **Importhistorie** zeigt Zeitpunkt, Datei, Ergebnis (angelegt, geändert, übersprungen, Fehler) und wer
freigegeben hat.

**Mitarbeiter:** Unter *Datenimport* gibt es einen ausfüllbaren **Fragebogen (PDF)** und eine **CSV-Vorlage**.
Andere Fragebögen werden anhand ihrer Beschriftungen gelesen, eingescannte Seiten per Texterkennung (OCR).
Doppelte werden über Personalnummer, Steuer-ID, SV-Nummer oder Name + Geburtsdatum erkannt. Nicht ausgefüllte
Angaben bleiben leer; Vorgaben des Programms (z. B. Personalnummer) sind gesondert ausgewiesen.

**Krankenkassen:** Name, Betriebsnummer, IK, Beitragssätze, Zusatzbeitrag, U1, U2, Insolvenzgeldumlage, gültig
ab/bis. Jeder Stand wird als Beitragssatz-Zeitraum gespeichert; die Abrechnung nimmt die am Monatsende geltenden
U1/U2-Sätze. Weicht der Zusatzbeitrag in einer Personalakte von der Kasse ab oder ist deren Zeitraum abgelaufen,
erscheint in der Abrechnung ein Hinweis. Beim Import kann der Zusatzbeitrag der Versicherten mit angepasst werden
(nur nach ausdrücklicher Auswahl).

**Grenzen:** PDF bis 10 MB und 10 Seiten; höchstens 500 Zeilen je Import. Die Texterkennung kann sich irren –
**vergleichen Sie Werte aus Scans immer mit dem Original**, besonders Handschrift und Ankreuzfelder.

## Daten löschen

Nur Administratoren. Vor jedem Löschen wird aufgelistet, was entfernt wird.

| Was | Wo |
|---|---|
| Einzelner Mitarbeiter | Personalakte → **Löschen** |
| Einzelne Krankenkasse | *Einstellungen → Krankenkassen* → **Krankenkasse löschen** (Versicherte vorher umstellen oder ohne Kasse weiterführen) |
| Importierte Datei | Datenimport → *Details* → **Datei löschen** |
| Aufbewahrungspflichtige Unterlagen | *Einstellungen → Datenlöschung & Aufbewahrung*: erst Archiv exportieren, dann bereinigen |
| **Alles** | ebenda, *Gefahrenbereich* → **Alle Daten löschen**: Eingabe von `ALLE DATEN LÖSCHEN` und Ihr Passwort |

**Aufbewahrungspflicht:** Mitarbeiter mit abgeschlossenen Abrechnungen lassen sich nicht einfach löschen. Das
Zurücksetzen behält solche Akten standardmäßig (archiviert). Sollen auch sie weg, sind nötig: ein höchstens
24 Stunden altes **Aufbewahrungsarchiv** (ZIP mit AES-256-Passwort; unter Windows mit
[7-Zip](https://www.7-zip.org) öffnen), Ihre Erklärung, dass Sie es geprüft haben, und die Bestätigung. Die
gesetzliche Aufbewahrungspflicht erfüllen Sie dann mit diesem Archiv – Datei und Passwort sicher aufbewahren.

**Was nach dem Zurücksetzen bleibt:** Ihr Zugang (andere Benutzer nur, wenn Sie sie nicht mitlöschen), Rollen,
Sicherheitseinstellungen, mitgelieferte Lohnarten und Jahresparameter. **Backups** enthalten die gelöschten Daten
weiterhin, außer Sie wählen beim Zurücksetzen „Backup-Dateien löschen“. Bereits heruntergeladene Dateien
(PDF, SEPA, Archive) und Kopien auf anderen Datenträgern müssen Sie selbst entfernen.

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
