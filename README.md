# Board-Maske

Ein Aufgaben-Board im Browser für Deine eigene Markdown-Datei.
Ohne Konto, ohne Server, ohne Cloud. Die Datei bleibt auf Deinem Gerät, die Seite baut keine einzige Verbindung ins Netz auf.

Die Datei ist normales Markdown: Du kannst sie mit jedem Editor öffnen, in Git ablegen, mit Syncthing abgleichen oder einer KI zum Bearbeiten geben. Die Maske ist nur eine bequemere Ansicht darauf.

Open Source unter MIT-Lizenz. **Es gibt keinen Support.** Benutzung auf eigene Verantwortung, bitte Sicherungen Deiner Datei behalten.

## Benutzen

1. https://board.hallmann.top/v1/ öffnen, oder `v1/index.html` von der eigenen Platte bzw. einem eigenen Webspace.
2. **Eigene Datei öffnen** oder **Neue Datei anlegen**. Beim Anlegen fragt die Einrichtung nach Titel, Namen, Projekten und dem Prompt für eine KI. Das alles steht danach im Kopf der Datei.
3. Wer bist Du? Den eigenen Namen wählen, damit „Meine“ und „Fragen an mich“ stimmen. Das merkt sich nur dieser Browser.

**Beispiel ansehen** zeigt ein Beispiel-Board, das nur im Browser liegt.

### Speichern je nach Browser

| Browser | Wie |
|---|---|
| Edge, Chrome, Opera, Brave (PC) | Die Maske schreibt direkt in die gewählte Datei (File System Access). Ändert ein anderes Programm die Datei, zeigt die Maske das nach wenigen Sekunden. |
| Firefox, Safari, alle Handys | Die Maske arbeitet auf einer Kopie im Browser. **Herunterladen** (oder **Teilen** am Handy) gibt die Datei wieder heraus. Für echtes Arbeiten am Handy siehe unten. |

### Am Handy mit der Datei auf dem PC

`v1/handy.html` erklärt das und enthält einen Prompt zum Kopieren: Eine KI (Claude, ChatGPT o. ä.) richtet damit auf dem PC den kleinen Dienst `board_lokal.py` (liegt im ZIP-Download `v1/board-maske-v1.zip` neben der `index.html`, den Code gibt es auch hier auf GitHub) und ein VPN (Tailscale oder WireGuard) ein. Danach öffnet das Handy das Board über das VPN und schreibt direkt in die Datei auf dem PC. Nichts liegt offen im Internet, kein Port am Router.

Von Hand (im entpackten ZIP bzw. im Ordner `v1/` des Repos):

```
python board_lokal.py --datei /pfad/zu/board.md
```

öffnet die Maske unter http://127.0.0.1:8790/. Mit `--inbox` nimmt der Dienst zusätzlich Dateien für die Claude-Inbox an (Ordner `inbox` neben der Board-Datei, je höchstens 25 MB, nichts wird überschrieben). Für das VPN `--host` auf die VPN-Adresse des PCs setzen (Tailscale-Netz 100.64.0.0/10 ist schon erlaubt, ein WireGuard-Netz mit `--erlaube 10.77.0.0/24`).

Der Dienst braucht nur Python 3.9 oder neuer, keine Pakete. Er liefert ausschließlich die Maske und die eine Datei, nimmt nur Anfragen aus erlaubten Netzen mit passendem Host-Kopf an, schreibt atomar und lehnt Schreibversuche ab, wenn die Datei sich inzwischen geändert hat (ETag/If-Match).

### Claude-Anbindung (optional, Standard aus)

In der **Einrichtung** lässt sich die Claude-Anbindung einschalten. Dann gibt es drei Dinge, alle ohne Netz und ohne Server, nur über die Board-Datei:

* **Kurz an Claude:** oben der Knopf „Claude online/offline“ oder im Menü „Kurz an Claude“. Die Nachricht landet im Kopf der Datei unter `### An Claude`. Antworten erscheinen oben als Hinweis mit „Gelesen“, „Antworten“ und „Zur Karte“. Aus einer Karte heraus geht „An Claude zu dieser Karte“.
* **Inbox:** Dateien in das Feld im Kurz-Fenster ziehen. Die Maske legt sie in den Inbox-Ordner (Standard `inbox` neben der Board-Datei; beim ersten Mal wählst Du den Ordner aus, File System Access) und sagt Claude Bescheid. Browser ohne Ordnerzugriff (Firefox, Safari, Handys ohne Dienst): Dateien mit dem Dateimanager in den Ordner legen und „Inbox durchsehen lassen“ tippen. Über `board_lokal.py --inbox` geht das Ablegen auch vom Handy.
* **Online-Anzeige:** Deine Claude-Code-Sitzung schreibt regelmäßig `Claude online: JJJJ-MM-TT HH:MM` in den Kopf. Ist der Zeitpunkt höchstens 5 Minuten alt, zeigt die Maske „Claude online“.

Den Prompt für Claude Code gibt es im Menü unter **Claude einrichten (Prompt)**: Claude Code im Ordner der Board-Datei starten und mit `/loop 1m` laufen lassen.

**Grenze:** Claude antwortet nur, solange Deine Claude-Code-Sitzung mit dem Einrichtungs-Prompt läuft, mit bis zu 1 Minute Verzug. Die Maske selbst ruft Claude nie auf, sie schreibt nur in die Datei.

## Format der Datei

```
# Titel

Namen: Anna, Ben, KI
Projekte: haushalt, garten, arbeit
Quest: Garten fertig (garten)     (höchstens drei Ziele, je mit ihren Projekten)
Claude: an                        (nur mit Claude-Anbindung)
Inbox: inbox
Claude online: 2026-11-25 17:21   (schreibt Claude)

### Prompt
Text für eine KI, die diese Datei mitbearbeitet.

### An Claude
- 2026-11-25 17:20 Anna: Bitte die Rechnungen zusammenfassen karte:c0ffee ^k1a2b3c
  Claude 2026-11-25 17:21: Erledigt, Summe steht in der Karte.
  gelesen 2026-11-25 17:30

## Offen
- [ ] Titel #projekt @wer allein:ja alle:1w aufwand:u30m ab:2026-12-01 frist:2026-12-15 seit:2026-11-25 ^a1b2c3
  Beschreibung: Was genau zu tun ist.
  Weitere eingerückte Zeilen sind die Notiz (Stand, Verlauf, Fragen).

## Wartet auf
## Zurückgestellt
## Erledigt
- [x] … erledigt:2026-11-25 ^…
## Verworfen
- [-] … verworfen:2026-11-25 ^…
### Board-Maske: Stand und Gesehen (nicht bearbeiten)
^a1b2c3 2026-11-30 10:15 5f3a09c1 Anna
Gesehen Anna: ab 2026-11-30 08:00 blick 2026-11-30 10:15 c0ffee=81d2e4aa
```

| Feld | Bedeutung |
|---|---|
| `#projekt` | eines der Projekte aus dem Kopf (das letzte passende Wort zählt, andere `#wörter` bleiben Teil des Titels) |
| `@wer` | zuständig, Leerzeichen als `_` |
| `allein:ja` | eine KI darf das ohne Rückfrage erledigen |
| `alle:3t` / `2w` / `1m` / `1j` | wiederkehrend; Abhaken setzt `ab:` auf das nächste Datum statt zu erledigen |
| `aufwand:` | `u5m`, `u30m`, `u2h`, `ab2h` |
| `ab:` | erst ab diesem Tag fällig, davor blass |
| `frist:` | Frist |
| `fokus:` | Stern, höchstens fünf gleichzeitig |
| `^id` | sechs Hexzeichen, eindeutig; fehlt sie, ergänzt die Maske sie |

**Fragen an Dich:** Eine Notizzeile `BRAUCHT ANNA: Frage. Empfehlung: Tipp` erscheint bei Anna unter „Fragen an mich“, bis darunter eine Antwortzeile `Anna 25.11. 18:30 (Board): …` steht. Eine Entscheidungsliste darunter (`E1 Thema: a Option; b Option (b)` oder `E2 Frage (ja)`) wird zu Knöpfen.

**Notizen:** Jede Karte hat im Popup ein Feld „Notiz schreiben“. „➤ Senden“ (oder Strg+Enter) hängt eine Zeile `Anna 30.11. 10:15 (Board, Notiz): Text` an die Notiz; die Karte bleibt, wo sie ist, eine offene Frage bleibt offen. Wer zuständig ist (Mensch oder KI), antwortet darunter mit einer neuen Zeile. Das Popup zeigt die Notiz als Verlauf und aktualisiert sich, sobald jemand anderes in die Datei schreibt.

**Notiz-Stand:** Beginnt der jüngste Eintrag einer Notiz mit `LAEUFT`, `WARTET BIS`, `ERLEDIGT` oder `BRAUCHT NAME:`, zeigt die Karte das als Schild. Notizen dürfen einfaches Markdown enthalten (`**fett**`, `*kursiv*`, `` `Code` ``, Listen, `[[Wiki-Link]]`).

**Quests:** Bis zu drei Zeilen `Quest: Name (projekt1, projekt2)` im Kopf. Karten dieser Projekte bekommen einen Farbstreifen, alles andere klappt unter „Ohne Quest“ zusammen. „▶ Jetzt“ zeigt eine Karte nach der anderen (erst Fokus, dann Fragen an Dich, nahe Frist, Quest).

**Stand und Gesehen:** Den Abschnitt am Ende pflegt nur die Maske. Er hält je Karte fest, wann und von wem sie zuletzt geändert wurde, und je Person, wann sie zuletzt da war und welche Karten sie seitdem geöffnet hat. Daraus entstehen „Neu“ (seit Deinem letzten Besuch von jemand anderem geändert), „Angefasst“, „Heute geschafft“ und „unverändert N T“, auf jedem Gerät gleich, weil es in der Datei steht. Für andere Programme sind das freie Zeilen.

**Anhänge und Wiki (nur am PC mit Ordnerzugriff):** Im Menü „Ordner verbinden“ den Ordner wählen, in dem die Board-Datei liegt. Dann zeigt die Karte Anhänge aus ihrem Ordner unter `anhaenge/` (Bilder als Vorschau), nimmt über „Anhang hinzufügen“ neue an (Notizzeile `Anhang: anhaenge/<Ordner>/datei`) und öffnet `[[Wiki-Links]]` als Textansicht der passenden `.md`-Datei im Ordner.

**An Claude:** Jede Nachricht ist eine Zeile `- JJJJ-MM-TT HH:MM Name: Text [karte:id] ^kxxxxxx`. Darunter, zwei Leerzeichen eingerückt, die Antworten `Claude JJJJ-MM-TT HH:MM: …` (Folgezeilen ebenfalls eingerückt) und `gelesen JJJJ-MM-TT HH:MM`, das die Maske beim Tippen auf „Gelesen“ setzt.

Die Maske lässt alles stehen, was sie nicht versteht: freie Zeilen, fremde Felder, Zeilenenden (LF oder CRLF).

**Ab v2: Anhang-Ordner mit Datum und Titel.** Neue Ordner heißen `JJJJMMTT_titel_id`, z. B. `anhaenge/20261213_board-maske_3a58b7/`. Das Datum ist das Erstellungsdatum der Karte (`seit:`), damit der Ordner nicht wandert; die Kennung am Ende hält ihn bei einem neuen Titel zusammen. Ein vorhandener Ordner der Karte (auch der alte `anhaenge/<id>/` aus v1) wird weiter benutzt.

**Ab v2: Archiv.** Erledigtes nach 14 Tagen und Verworfenes nach 30 Tagen (mit Dienst in `board.toml` unter `[archiv]` einstellbar: `erledigt_nach_tagen`, `verworfen_nach_tagen`, `pruefen_alle_tage`) verschiebt die Maske einmal am Tag (und über das Menü „Archivieren“) in die Datei `<Name>-Archiv.md` im verbundenen Ordner, im selben Format. Erst wird ins Archiv geschrieben, dann aus dem Board genommen. Bei einer Suche bietet die Maske „Auch im Archiv suchen“ an; die Treffer sind nur zum Lesen (im Live-Modus sucht der Dienst dafür im Archiv des echten Boards, `GET /archiv?q=Worte` oder `?id=Kennung`). So bleibt die Board-Datei klein, auch für die KI.

**Ab v2: Wecken.** Steht in der letzten Stand-Zeile einer wartenden Karte `WARTET BIS TT.MM. [HH:MM]` und ist der Zeitpunkt erreicht, holt die Maske sie nach Offen und schreibt darunter `Name TT.MM. HH:MM (Board): Wieder offen, …`. Ohne Datum geschieht das nach 7 Tagen ohne Änderung (Wiedervorlage); Karten einer KI mit `allein:ja` wachen erst mit ihrem `ab:` auf.

## Datenschutz und Sicherheit

* Die Seite ist eine einzige HTML-Datei mit eingebettetem Skript. Keine Fremd-Skripte, keine Schriften aus dem Netz, keine Statistik.
* Die Content-Security-Policy verbietet jede Netzverbindung (`connect-src 'none'`) und erlaubt nur die eingebetteten Skripte und Stile über ihre SHA-256-Summe. Nur die von `board_lokal.py` ausgelieferte Fassung darf mit genau diesem Dienst sprechen (`connect-src 'self'`).
* Im Browser bleiben nur: der Zugriff auf die gewählte Datei bzw. die Kopie und, mit Claude-Anbindung, auf den Inbox-Ordner bzw. den verbundenen Ordner (IndexedDB) sowie Dein Name, eingeklappte Bereiche, die zuletzt geöffneten Karten, „Später“ aus „Jetzt“ und ein angefangener Text an Claude (localStorage). Anhänge zeigt die Seite nur als lokale `blob:`-Adressen. **Board schließen** im Menü löscht Datei- und Ordnerzugriff und Kopie, das Löschen der Websitedaten im Browser entfernt alles.
* Die Claude-Anbindung ändert daran nichts: auch dann baut die Seite keine Verbindung auf. Claude liest und schreibt die Datei auf Deinem Rechner.
* `pruefsummen.txt` in jeder Version enthält die SHA-256-Summen der ausgelieferten Dateien und des ZIPs.
* Auf dem Webspace liegt **keine** `.py`-Datei: Der Hoster würde sie als Skript ausführen (HTTP 500), und ein Server soll nie ein fremdes Skript ausführen. `board_lokal.py` gibt es nur im ZIP (`board-maske-v1.zip`) und hier auf GitHub.

Wer die Seite selbst ablegt, kann die CSP zusätzlich als HTTP-Kopfzeile senden, siehe `beispiel.htaccess`.

**Ab v2: Mehrere Geräte ohne Server.** Liegt die Board-Datei in einem Ordner, den Syncthing zwischen Deinen Geräten abgleicht, führt die Maske gleichzeitige Änderungen Karte für Karte zusammen (sobald der Ordner verbunden ist). Einrichtung für Windows, Mac, Linux und Android mit einem Skript aus dem ZIP: [SYNC.md](SYNC.md).

## Versionen

Jede Version liegt in ihrem eigenen Ordner (`v1/`, später `v2/` …); Links mit Versionsnummer bleiben stabil. Eine freigegebene Version trägt die Datei `.freigegeben`, das Bauskript verweigert dann den Neubau.

Ausnahmen bisher: v1 wurde am 25.11.2026 um die optionale Claude-Anbindung ergänzt (Standard aus) und am selben Tag so umgestellt, dass `board_lokal.py` nicht mehr auf dem Webspace liegt, sondern nur im ZIP und auf GitHub (Link-Änderung, keine Änderung der Maske). Am 30.11.2026 bekam v1 auf Jonas' Wunsch das Notizfeld und danach die Lücken E1 bis E5 (getrennte Fragen, Fokus bei naher Frist, Jetzt, Quests, Bilanz, Notiz-Stand, Anhänge und Wiki am PC, Stand und Gesehen in der Datei). Bestehende Dateien bleiben gültig; der Stand-Abschnitt kommt beim ersten Speichern dazu. Neue Summen stehen in `pruefsummen.txt`.

## Bauen und testen

```
python werkzeuge/build.py v1          # baut v1/ aus src/ (mit ZIP); freigegebene Version nur mit --nachtrag "Text"
python test/rundlauf.py               # Formatlogik: Rundlauf, Einrichtung, CRLF, fremde Wörter
node test/v2.js                       # v2-Formatlogik: Ordnernamen, Archiv, WARTET BIS
python test/quelle.py                 # Live-Modus gegen ein Attrappen-Board und die Archiv-Einstellungen
node test/browser.js v2 <bildordner>  # Edge/Chrome headless: Klickwege, Dienst, CSP, Netz, Bildschirmfotos
node test/zusammenfuehren.js [board.md] # Zusammenführen gleichzeitiger Änderungen (optional an einer echten Datei)
node test/sync_browser.js v2          # Maske findet eine Syncthing-Konfliktkopie und führt sie zusammen
python test/syncthing_echt.py <ordner> # zwei echte Syncthing-Instanzen nur auf 127.0.0.1 (syncthing.exe nötig)
```

Gebraucht werden Python 3.9+, für die Tests Node 22 und Edge oder Chrome. `test/rundlauf.py --original <server.py> --datei <board.md>` vergleicht die Formatlogik zusätzlich mit einer Python-Fassung (nur auf einer Kopie der Datei).

Quellen: `src/format.js` (Lesen/Schreiben des Formats), `src/board.js` (Oberfläche), `src/board.css`, `src/index.html`, `src/handy.html`, `src/zusammenfuehren.js`, `werkzeuge/board_lokal.py`, `werkzeuge/board_sync.js`, `werkzeuge/sync_einrichten.*`.

## Lizenz

MIT, siehe `LICENSE`. Copyright (c) 2026 Jonas Hallmann.

## Von mir

Gebaut von Jonas Hallmann. Weitere Projekte:

* [BiteLite](https://bitelite.app/): Ernährungstagebuch ohne Kalorienzählen
* [PocketPodium](https://pocketpodium.app/): Reden üben, Füllwörter und Tempo messen

## Skill für Claude Code: `skills/board-karten`

`skills/board-karten/SKILL.md` erklärt einer KI, wie eine Karte aufgebaut ist und wie sie eine Frage stellt, damit die Maske Antwortknöpfe zeigt. Wichtigste Regel: Eine Frage („BRAUCHT NAME: …“) erscheint nur unter „Fragen an mich“, wenn `ab:` leer oder nicht in der Zukunft ist und die Karte nicht zurückgestellt, erledigt oder verworfen ist. Den Ordner nach `.claude/skills/` kopieren (oder in den Prompt der Einrichtung einfügen).
