---
name: board-karten
description: 'Wie eine Karte in der Board-Datei der Board-Maske aufgebaut ist (Titel, Beschreibung, wer, allein, ab, frist, Status, Notizformen) und wie eine Frage an einen Menschen geschrieben wird, damit die Maske Auswahlknöpfe zeigt. Laden, BEVOR eine KI-Sitzung eine Karte anlegt oder ändert, ein ab-Datum oder einen Status setzt oder einer Karte eine Frage stellt, und wenn jemand schreibt „Antworten nicht auswählbar“ oder „keine Knöpfe“.'
---

# Karten in der Board-Datei richtig aufbauen

Die Board-Maske liest und schreibt eine Markdown-Datei. Eine KI bearbeitet dieselbe Datei und muss das Format genau einhalten, sonst fehlen Knöpfe oder Karten. Das ganze Format steht in der README (Abschnitt „Format der Datei“); hier steht, worauf es beim Aufbau ankommt.

## Eine Karte

```
- [ ] Titel #projekt @wer allein:ja alle:1w aufwand:u30m ab:JJJJ-MM-TT frist:JJJJ-MM-TT seit:JJJJ-MM-TT ^id
  Beschreibung: Hintergrund, genauer Auftrag, Wortlaut der Person.
  Stand TT.MM. HH:MM: LAEUFT ...
```

- **Titel:** kurz (etwa 60 Zeichen), mit einem Verb, sagt, was zu tun ist. Hintergrund gehört nicht hinein.
- **Beschreibung:** eigene eingerückte Zeile(n) `Beschreibung: …` direkt unter der Karte, vor der Notiz.
- **`#projekt`:** eines der Projekte aus dem Kopf der Datei (`Projekte:`).
- **`@wer`:** wer zuständig ist, ein Name aus `Namen:`. Die KI bekommt nur Karten mit ihrem Namen oder `allein:ja`.
- **`allein:ja`:** die KI darf es ohne Rückfrage erledigen. Ein Feld, kein Wort im Titel.
- **`ab:`** erst ab diesem Tag fällig; davor ist die Karte blass und **zeigt keine offene Frage** (siehe unten). **`frist:`** harte Frist. **`alle:`** wiederholt die Karte (`3t`, `1w`, `1m`, `1j`): abhaken setzt `ab:` weiter, statt zu erledigen, also nie `[x]` von Hand.
- **`^id`:** sechs Hexzeichen, bleibt immer gleich. Fehlt sie, ergänzt die Maske sie.
- **Abschnitt** bestimmt den Status: `## Offen`, `## Wartet auf`, `## Zurückgestellt` (die Person hat es geparkt: nicht von der KI wieder öffnen), `## Erledigt` mit `[x] … erledigt:JJJJ-MM-TT`, `## Verworfen` mit `[-] … verworfen:JJJJ-MM-TT` (nicht erneut vorschlagen).

## Notizen

Eingerückt unter der Karte, Zeile für Zeile, jede mit Datum. Die jüngste Stand-Zeile beginnt mit genau einem Zustand, die Karte zeigt ihn als Schild:

- `ERLEDIGT` (dann auch abhaken, mit Beleg in der Zeile)
- `BRAUCHT NAME: Frage. Empfehlung: Tipp` (die Karte geht an NAME, siehe unten)
- `LAEUFT`
- `WARTET BIS TT.MM.` (Karte unter `## Wartet auf`; ist das Datum erreicht, holt die Maske sie zurück)

Nachrichten aus der Maske stehen als `Name TT.MM. HH:MM (Board, Notiz): Text` und sind Aufträge oder Rückfragen: lesen, umsetzen, darunter mit neuer Zeile antworten. Nie ändern oder löschen. Längeres gehört in eine Datei neben dem Board und in die Notiz als `[[Seitenname]]`.

## Eine Frage an einen Menschen, mit Knöpfen

Die Maske baut die Knöpfe („Passt“, Auswahl je Entscheidung, „Rest wie empfohlen“) aus der Notizzeile. Sie erscheint unter „Fragen an mich“, wenn **alle** vier Bedingungen stimmen:

1. Die letzte Zeile mit `BRAUCHT NAME:` steht in der Notiz, und danach folgt noch keine Antwortzeile `Name … (Board): …`.
2. Die Karte ist nicht erledigt, verworfen oder zurückgestellt.
3. **`ab:` ist leer oder heute/früher.** Eine Frage mit `ab:` in der Zukunft erscheint nicht unter „Fragen an mich“, die Antworten sind dann nur Text und nicht auswählbar. Eine Frage ist immer jetzt dran: `ab:` vor oder mit der Frage löschen.
4. Die Zeile steht in der festen Form:

```
BRAUCHT ANNA: Welchen Einstieg nehmen? a Frage ans Publikum; b Zahl zuerst. Empfehlung: b, hält besser.
```

Mehrere Entscheidungen (ab zwei): erste Zeile `BRAUCHT ANNA: Titel. Antwort etwa: E1 ja, E2 a`, darunter je Entscheidung eine Zeile, Empfehlung in der Klammer am Zeilenende:

```
E1 Ausblick drinlassen? (ja, passt zur Reihe)
E2 Reihenfolge: a Entwurf zuerst; b Karte zuerst (a, Entwurf ist fertig)
```

Die Empfehlung beginnt mit `ja`, `nein` oder dem Buchstaben der Option, danach der Grund. „Nimm die erste“ wird kein Knopf. Jede Frage nennt, worum es geht und was bei „Ja“ passiert, ohne Vorwissen lesbar; Optionen ausgeschrieben. Muss die Person selbst etwas tun, steht dort `Dein Teil: …` ohne Empfehlung.

Antwort lesen: `Anna TT.MM. HH:MM (Board): Passt` heißt Empfehlung umsetzen; `(Board, Notiz): …` ist eigener Text (Rückfrage, Info, Änderungswunsch), die Frage bleibt offen, bis die KI neu antwortet. Die neue Notiz ersetzt die alte: Beantwortetes weglassen, Offenes mitnehmen.

## Vor „fertig“

1. Titel kurz mit Verb, Hintergrund in `Beschreibung:`, `allein:ja` als Feld.
2. Jede Notiz beginnt mit einem der vier Zustände.
3. Karten mit offener Frage: kein `ab:` in der Zukunft, nicht zurückgestellt, Frage in der festen Form. Kontrolle: die Karte erscheint in der Maske unter „Fragen an mich“.
4. Nichts gelöscht, was nicht verstanden wurde.
