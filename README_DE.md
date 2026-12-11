# IELTS Review Lab

[简体中文](README.md) · [English](README_EN.md) · [Deutsch](README_DE.md)

IELTS Review Lab hilft dir, bereits bearbeitete Aufgaben auszuwerten: Warum war eine Antwort falsch, und was solltest du als Nächstes üben? Das Projekt liefert Übungsbeispiele, aber keine offiziellen IELTS- oder Cambridge-Prüfungsaufgaben. Verwende nur Material, das du nutzen darfst.

- **Reading und Listening:** Feste Regeln vergleichen deine Antworten mit dem Lösungsschlüssel. Optionales Modellfeedback zeigt Textbelege, erklärt Umschreibungen und schlägt Fehlerursachen vor. Die Software prüft, ob jedes Zitat nach der Normalisierung einem Abschnitt der Eingabe entspricht; damit ist nicht die gesamte Erklärung inhaltlich überprüft.
- **Gezieltes Üben:** Sieh dir Fehler nach Ursache an, wiederhole fällige Aufgaben und übe Rechtschreibung. Die Wiederholungsrate im Browser beruht auf den gespeicherten Auswertungen. Beim regulären Speichern bleiben modulübergreifend insgesamt 100 Einträge erhalten.
- **Writing und Speaking:** Übe in mehreren Schritten, auf Wunsch mit Feedback.

## Webanwendung

Verwende Node 22 (innerhalb der 22er-Reihe ab 22.13) und installiere die im Lockfile festgelegten Abhängigkeiten.

```bash
npm ci
npm run dev
```

Öffne <http://localhost:5173/ielts>.

- Füge, soweit vorhanden, Text oder Transkript und Fragen ein. Lösungsschlüssel und eigene Antworten stehen im selben Feld, etwa `1 FALSE NG` oder `2 two weeks | two week`. Speichere den Aufgabensatz für einen weiteren Durchlauf und trage dann nur deine neuen Antworten ein.
- **Vollständige Aufgabensätze:** Pro Passage oder Teil zählt die jüngste Auswertung. Die Ansicht kann Erstversuche und Wiederholungen mischen; die Summe muss also nicht aus einer einzigen Prüfungssimulation stammen. Vergib pro Durchgang einen eigenen, in allen Teilen einheitlichen Quellennamen: `Demo Test A Run 1 Passage 1` bis `Passage 3`, danach `Run 2`; beim Hörverstehen `Part 1` bis `Part 4`. Um gespeicherte Aufgaben wiederzuverwenden, lade sie, ändere die Quelle und deaktiviere das Speichern in der Bibliothek, falls du keine zweite Kopie brauchst. Vor Wiederholungen mit demselben Namen kannst du den ursprünglichen Markdown-Bericht exportieren. Für Reading gilt die Academic-Tabelle. Bei einem vollständigen Satz mit 37–40 erfassten Fragen zählt die tatsächliche Zahl richtiger Antworten ohne Hochrechnung auf 40. Das Ergebnis ist keine offizielle Prüfungsnote.
- Trage beim Vergleich der Lesemethode beide Werte ausdrücklich ein: beim ersten Lesen übersehene Belegstellen und erneutes Lesen ohne neuen Erkenntnisgewinn. Leere Angaben zählen als null; bei wenigen Einträgen können sich die Vergleichsgruppen überschneiden.
- Die ungefähre Gesamtwortzahl der vollständigen Schreibsimulation enthält die Abschnittsmarkierungen. Zähle beide Antworttexte getrennt und ohne Markierungen: [Für IELTS Academic gelten](https://ielts.org/take-a-test/test-types/ielts-academic-test/ielts-academic-format-writing) mindestens 150 Wörter bei Task 1 und 250 bei Task 2.
- Ohne API-Schlüssel bleiben regelbasierte Prüfungen und gekennzeichnetes simuliertes Feedback verfügbar. Für echtes Modellfeedback kannst du einen kompatiblen Dienst konfigurieren. Prüfe vor dem Senden die Vorschau; Zugang, Kosten und Browser-Kompatibilität hängen vom Anbieter ab.

## Lokale MCP-Schnittstelle

Beim direkten Start ist Node, aber keine Installation von npm-Paketen erforderlich. Empfohlen wird Node 22.

```bash
node mcp/server.js
```

Registriere den Befehl in einem MCP-Host, beispielsweise Claude Desktop, Claude Code oder Codex. Siehe die [Konfigurationsbeispiele](README.md) und die [Anleitung für den Review-Skill](skills/ielts-review/SKILL.md). Modellzugang und Kontingent hängen vom Host ab.

Der Host kann eingegebene Antworten oder aus einem Bild erkannten Text übergeben. Das Programm prüft importierte Aufgabensätze, wertet Antworten anhand des Schlüssels aus, kontrolliert Zitate und speichert Fehlerursachen und Wiederholungsergebnisse. Standardmäßig liegen die JSON-Daten in `~/.ielts-review-lab`; die Bibliothek im Browser ist davon getrennt und wird nicht synchronisiert.

Prüfe für eine Wiederholung die Quelle mit `list_sets`. Übergib dann `module`, die bestehende `set_id` und die neuen Antworten an `ingest_passage`, statt das Material über `source` erneut zu importieren. Verwende bei geänderten Aufgaben oder Lösungen ein Versionspräfix und prüfe vor dem Import, dass die neue ID nicht bereits vorhanden ist. Dieselbe normalisierte ID kann den alten Satz auch dann überschreiben, wenn eine spätere Prüfung fehlschlägt.

## Daten, Sicherung und Modellanfragen

In Auswertungen im Browser wird der vollständige Ausgangstext standardmäßig nicht gespeichert. In der Aufgabenbibliothek gespeichertes oder über MCP importiertes Material kann lokal erhalten bleiben. Externe Modell- und Hostdienste können Material vom Gerät übertragen. Beim Einsatz des Vercel-Proxys verarbeitet dieser vor der Weiterleitung den API-Schlüssel und die Anfragevariablen.

**Vollständiger Lernexport:** Die separaten API-Schlüsseleinstellungen fehlen, doch gespeicherte Ausgangstexte und Modellprotokolle können enthalten sein. Der Import kann unterstützte Bereiche überschreiben, führt sie nicht zusammen und importiert keine Modellprotokolle. Die Erfolgsmeldung bestätigt nicht jeden Schreibvorgang. Bewahre die ursprüngliche JSON-Datei privat auf und sichere vorhandene Daten im Zielprofil. Prüfe nach dem Neuladen eindeutig erkennbare Aufgabensätze, Auswertungen und benötigte Fehler- oder Wiederholungssammlungen, bevor du das alte Profil leerst.

**Reproduktionspaket:** Dieser separate Export enthält keine eigenen Felder für die Roheingabe. Modellausgaben können daraus zitieren; in v0.4 werden ältere Einträge beim Export mehrerer Protokolle möglicherweise gekürzt. Prüfe die Datei vor dem Teilen und verwende sie nicht als vollständige Sicherung.

## Entwicklung

```bash
npm run check
npm run ielts:check-template-versions
```

[Der dokumentierte Ubuntu-CI-Lauf](https://github.com/roclee2692/ielts-review-lab/actions/runs/40476473055/job/122095832959) verwendete Node 22.23.3. Lint, Typprüfung, 155 Tests in 15 Dateien, Build, Abgleich der generierten Werkzeugdateien und Vorlagenprüfungen waren erfolgreich. Playwright lief in diesem Durchgang nicht. Die separaten Browsertests startest du so:

```bash
npx playwright install chromium
npm run test:e2e
```


- [Architektur](docs/ielts/ARCHITECTURE.md)
- [Regelquellen](docs/ielts/RULES.md)
- [Modellvorlagen](docs/ielts/PROMPTS.md)
- [Auswertung und Protokollierung](docs/ielts/REVIEW_AND_AUDIT.md)
- [Roadmap](docs/ROADMAP.md)

## Lizenz und Herkunft

[MIT](LICENSE). Das Modul entstand in CS Hub und wird hier eigenständig weiterentwickelt. Das eigenständige Repository und dessen Prüfungen sind vom Entwurf für die Integration in CS Hub getrennt.
