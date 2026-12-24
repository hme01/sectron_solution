# Bedienung

## Einmalige Einrichtung

1. **Firma** pflegen: Name, Rechtsform, Anschrift, Bundesland der Betriebsstätte, Steuernummer, Finanzamt,
   Betriebsnummer, Bankverbindung, Logo, „Teilnahme am Umlageverfahren U1“ (nur bis 30 Beschäftigte).
2. **Krankenkassen** (eigener Punkt in der Seitenleiste): alle genutzten Kassen mit Zusatzbeitrag sowie U1/U2-Sätzen,
   von Hand oder per [Datenimport](#datenimport). Beim Einlesen von Mitarbeitern werden fehlende Kassen automatisch
   angelegt. (Für Minijobs gelten automatisch die Sätze der Minijob-Zentrale.)
3. **Einstellungen → Sicherheit**: Abmeldezeit bei Inaktivität, Sperre nach Fehlversuchen.
4. **Benutzer** anlegen (jede Person einen eigenen Zugang). Einladung per Link oder Startpasswort.
5. **Lohnarten** prüfen und bei Bedarf eigene ergänzen (z. B. „Erschwerniszulage“ – laufend, steuer- und SV-pflichtig).
6. **PDF-Vorlage** (freiwillig): [Texte und Gestaltung](#pdf-vorlage-anpassen) der Lohnabrechnung anpassen.

## Übersicht und Suche

Die **Übersicht** zeigt unter „Offene Daten und Aufgaben“, was fehlt oder zu erledigen ist: unvollständige
Mitarbeiterdaten, offene Importe, nicht zugeordnete Dokumente, offene Abrechnungen. Ein Klick führt direkt an die
richtige Stelle. **Fehler** müssen vor der Abrechnung behoben werden, **Warnungen** sollten geprüft werden,
**Hinweise** sind zur Kenntnis.

Die **Suche** oben findet Personen (Name, Personalnummer, Steuer-ID, SV-Nummer), Krankenkassen, Dokumente und
Abrechnungsmonate. Angezeigt wird nur, wofür Sie berechtigt sind.

## Mitarbeiter anlegen

*Mitarbeiter → Mitarbeiter hinzufügen*. Zum Speichern genügen Vor- und Nachname; alles Weitere kann später folgen, von
Hand oder durch ein eingelesenes Dokument. Was für eine Abrechnung noch fehlt, steht in der Personalakte und in der
Übersicht. Wer viele Personen hat, liest sie über den [Datenimport](#datenimport) ein.

Personalverwaltung (ohne Gehaltsrecht) legt persönliche Daten an; Vergütung, Steuer, SV und Bank ergänzt die
Lohnbuchhaltung.

**Mehrere auf einmal:** In der Mitarbeiterliste Personen ankreuzen. Dann erscheinen *Daten ändern* (z. B. Krankenkasse
oder Wochenstunden, mit Vorschau vor dem Speichern), *Archivieren*, *Reaktivieren*, *Exportieren* und *Löschen*.

## Personalakte

Alles zu einer Person an einer Stelle: persönliche Stammdaten, Beschäftigung und Vertrag, Gehalt und Vergütung,
Steuerdaten, Sozialversicherung, Krankenkasse, Bankverbindung, dazu die Reiter **Abrechnungen**, **Urlaub**,
**Dokumente** und **Verlauf**.

- **Bearbeiten** steht an jedem Abschnitt. *Herkunft der Angaben anzeigen* blendet ein, woher ein Wert
  stammt (von Hand oder aus welcher Datei).
- **Gehaltsänderungen** und andere Änderungen mit Stichtag: Datum bei „Gültig ab“ eintragen. Der bisherige Stand bleibt
  erhalten und steht unter „Vergütungshistorie“ bzw. „Frühere und künftige Stände“.
- Änderungen gelten für künftige und noch offene Abrechnungen. **Abgeschlossene Abrechnungen ändern sich nie.**
- **Mitarbeiterdaten vervollständigen** zeigt nur die Felder, die noch fehlen.
- Unter **Dokumente** lassen sich Unterlagen direkt in dieser Akte ablegen. Enthält ein Dokument Angaben, die der
  Akte fehlen oder widersprechen, zeigt das Programm sie zur Entscheidung an.

## Datenimport

*Datenimport* in der Seitenleiste: Dateien hineinziehen oder auswählen, auch mehrere gleichzeitig.

| Datei | Was passiert |
|---|---|
| CSV, Excel (`.xlsx`) | Mitarbeiter oder Krankenkassen, eine Zeile je Datensatz. Vorlagen gibt es auf der Seite |
| PDF, auch eingescannt, und Fotos (JPG, PNG, WebP) | Fragebögen, Arbeitsverträge, Gehaltsschreiben, Bescheinigungen. Text aus Scans wird per Texterkennung gelesen |
| JSON | Daten aus anderen Programmen |

**Ablauf:** Datei wählen → **prüfen** → **übernehmen**. Bis zum Übernehmen wird nichts an den Stammdaten geändert.

- **Bekannte Personen** werden über Personalnummer, Steuer-ID, SV-Nummer oder Name und Geburtsdatum erkannt und ergänzt,
  nicht doppelt angelegt. Leere Felder in der Datei löschen nichts.
- **Weicht ein Wert ab**, stehen alter und neuer Wert nebeneinander, und Sie wählen. Bei Angaben mit Stichtag fragt das
  Programm nach „Gültig ab“.
- **Unklare Werte** (etwa schlecht lesbare Stellen im Scan) werden nicht eingetragen, sondern zur Prüfung angezeigt.
- **Fehlerhafte Zeilen** halten den Rest nicht auf. Sie bleiben im Vorgang stehen und lassen sich dort ergänzen.
- Dieselbe Datei ein zweites Mal: Das Programm weist darauf hin und fragt nach.

Die **Importhistorie** zeigt Datei, Zeitpunkt, Ergebnis und Status. Ein Vorgang lässt sich wieder öffnen, **rückgängig
machen** oder löschen. Beim Löschen eines Vorgangs bleiben bereits übernommene Mitarbeiter erhalten.

**Grenzen:** 25 MB je Datei (Excel 10 MB), 15 Seiten je PDF. Die Texterkennung kann sich irren –
**vergleichen Sie Werte aus Scans immer mit dem Original**, besonders Handschrift und Ankreuzfelder. Alles wird auf Ihrem
Rechner verarbeitet; nichts geht an fremde Dienste.

## Dokumente

*Dokumente* zeigt alle Unterlagen. Gehört ein Dokument erkennbar zu einer Person, liegt es bereits in deren Akte. Alles
andere steht unter **„Noch nicht zugeordnet“**: Person wählen, fertig. Das Original bleibt erhalten, bis Sie es löschen.

## Datenexport

*Datenexport*: Daten wählen (z. B. Stammdaten, Brutto-Netto-Übersicht, Urlaub, Krankenkassen), dazu Mitarbeiter,
Zeitraum und Spalten, Vorschau ansehen, als **Excel, CSV oder PDF** herunterladen. Mitarbeiter- und Krankenkassendateien lassen sich ohne Nacharbeit wieder einlesen – praktisch,
um viele Angaben in Excel zu ändern.

Unter „Alles auf einmal“ gibt es den **vollständigen Systemexport** (eine Excel-Datei mit allen Bereichen) und alle
abgeschlossenen Lohnabrechnungen als PDF in einer ZIP-Datei. Für Umzug und Sicherung ist das
[Sicherungspaket](#datensicherung) gedacht.

## Löschen und Papierkorb

Papierkorb-Symbol anklicken, **Löschen** bestätigen, fertig. Das geht bei Mitarbeitern, Krankenkassen, Dokumenten,
Importvorgängen, Abwesenheiten und Abrechnungsentwürfen, in Listen auch für mehrere auf einmal.

- Gelöschtes liegt im **Papierkorb** und lässt sich dort vollständig wiederherstellen.
- **Endgültig löschen** (Recht „Papierkorb endgültig leeren“) entfernt die Daten aus der Datenbank.
- **Abgeschlossene Lohnabrechnungen bleiben immer im Archiv**, auch wenn die Person gelöscht wird. Sie sind
  aufbewahrungspflichtig und enthalten die damaligen Stammdaten.

Unter *Einstellungen → Datenlöschung & Aufbewahrung* (nur Administratoren) gibt es zusätzlich:

| Was | Voraussetzung |
|---|---|
| Aufbewahrungspflichtige Unterlagen entfernen | Aufbewahrungsarchiv exportiert (höchstens 24 Stunden alt; ZIP mit AES-256-Passwort, unter Windows mit [7-Zip](https://www.7-zip.org) öffnen), Erklärung, Bestätigungstext und Passwort |
| **Alle Daten löschen** | Eingabe von `ALLE DATEN LÖSCHEN` und Ihr Passwort. Akten mit Aufbewahrungspflicht bleiben, solange Sie nichts anderes wählen |

Die gesetzliche Aufbewahrungspflicht erfüllen Sie nach dem Entfernen mit dem Archiv – Datei und Passwort sicher
aufbewahren. **Nach dem Zurücksetzen bleiben:** Ihr Zugang (andere Benutzer nur, wenn Sie sie nicht mitlöschen), Rollen,
Sicherheitseinstellungen, mitgelieferte Lohnarten und Jahresparameter. **Backups** enthalten die gelöschten Daten
weiterhin, außer Sie wählen „Backup-Dateien löschen“. Heruntergeladene Dateien müssen Sie selbst entfernen.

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

Die Abrechnung („Abrechnung der Brutto-Netto-Bezüge“) ist in der Standardvorlage neutral schwarz/weiß gehalten:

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

### PDF-Vorlage anpassen

*PDF-Vorlage* in der Seitenleiste (Recht „Einstellungen …“): Schrift, Farben, Linien, Logo, einzelne Bereiche, eine
Mitteilung an alle und alle Beschriftungen. Die **Vorschau** daneben zeigt Änderungen sofort, wahlweise mit einer erfundenen
Person oder mit einer vorhandenen Abrechnung. Erst **Als Vorlage übernehmen** speichert. Danach gilt die Vorlage für
Entwürfe und alle neu abgeschlossenen Abrechnungen; bereits abgeschlossene PDFs bleiben unverändert.

Ein leeres Textfeld bedeutet Standardtext. Zu helle Farben und zu lange Texte weist das Programm ab, weil die Abrechnung
lesbar bleiben muss. *Standardvorlage laden* führt jederzeit zurück.

## Korrekturen

Abgeschlossene Abrechnung öffnen → „Korrektur erstellen“ mit Begründung → neue Version durchläuft die Schritte
4–8. Die ursprüngliche Version bleibt mit PDF erhalten und erhält den Status „Korrigiert“. Folgemonate werden
**nicht** automatisch neu berechnet (Hinweis erscheint).

## Archiv und Auswertungen

- **Abrechnungsarchiv**: Suche nach Name/Personalnummer, Jahr, Monat, Status; Summen gültiger Versionen; PDF-Download.
- **Auswertungen**: Lohnjournal je Monat (Kontrollwerte für Lohnsteuer-Anmeldung), Beiträge je Krankenkasse
  (Hilfe für Beitragsnachweise), Jahreswerte je Mitarbeiter, CSV-Export (Excel).
- **Auswertungen → Änderungsverlauf**: was wann von wem geändert wurde, von Hand oder durch einen Import, mit altem und
  neuem Wert (Angaben, für die Ihnen das Recht fehlt, werden nicht gezeigt).

## Lohnkonto und Datenauskunft

In der Personalakte: **„Lohnkonto <Jahr>“** erzeugt eine Jahresübersicht (PDF) aller abgeschlossenen Monate mit
Steuer- und SV-Werten. Administratoren können über **„Datenauskunft“** alle zu einer Person gespeicherten Daten
als JSON-Datei exportieren (Auskunftsersuchen nach Art. 15 DSGVO). Beide Abrufe werden protokolliert.

## Zwei-Faktor-Anmeldung

Seitenleiste → *Zwei-Faktor-Anmeldung* → „Einrichtung starten“ → QR-Code mit einer Authenticator-App scannen →
Code eingeben → **Wiederherstellungscodes sicher notieren**. Danach wird bei jeder Anmeldung zusätzlich der
6-stellige Code abgefragt. Administratoren können die Einrichtung unter *Einstellungen → Sicherheit* je Rolle
verpflichtend machen und bei verlorenem Smartphone in der Benutzerverwaltung zurücksetzen.

## Urlaub und Fehlzeiten

*Urlaub* zeigt für alle Mitarbeiter Anspruch, Rest aus dem Vorjahr, genommene, geplante und verbleibende Tage. Über
*Abwesenheit eintragen* genügen Person, Art und Zeitraum; die Arbeitstage schlägt das Programm vor (Feiertage bitte
selbst abziehen). Die Tage werden im Abrechnungsentwurf des Monats vorbelegt. Als genommen gelten sie, sobald die
Abrechnung des Monats abgeschlossen ist.

## Datensicherung

- **Automatisch:** Die Datenbank wird täglich verschlüsselt gesichert. Zusätzlich *Backup jetzt erstellen* und *Testen*.
  Wiederherstellung über `restore.bat`.
- **Sicherungspaket:** eine einzelne Datei mit Mitarbeitern, Abrechnungen samt PDFs, Dokumenten und Importen, auf Wunsch mit
  Passwort. Beim Einspielen sehen Sie zuerst, was das Paket enthält. Ergänzt wird nur, was fehlt; Vorhandenes und
  abgeschlossene Abrechnungen bleiben unverändert. Damit lassen sich auch einzelne endgültig gelöschte Personen zurückholen
  oder die Daten auf einen anderen Rechner übertragen.

Siehe [BACKUP.md](BACKUP.md).
