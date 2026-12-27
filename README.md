# Board-Maske

Ein Aufgaben-Board im Browser für Deine eigene Markdown-Datei.
Ohne Konto, ohne Server, ohne Cloud. Die Datei bleibt auf Deinem Gerät, die Seite baut keine einzige Verbindung ins Netz auf.

Die Datei ist normales Markdown: Du kannst sie mit jedem Editor öffnen, in Git ablegen, mit Syncthing abgleichen oder einer KI zum Bearbeiten geben. Die Maske ist nur eine bequemere Ansicht darauf.

Open Source unter MIT-Lizenz. **Es gibt keinen Support.** Benutzung auf eigene Verantwortung, bitte Sicherungen Deiner Datei behalten.

## Los geht's

1. **Öffnen.** https://board.hallmann.top/v2/ im Browser aufrufen. Oder das ZIP entpacken (`v2/board-maske-v2.zip`) und die `index.html` doppelklicken. Am besten am PC in Chrome oder Edge.
2. **Board anlegen.** Auf **Neues Board anlegen** tippen. Gefragt wird nach Titel, Namen (Du und alle, die mitmachen, auch eine KI) und Projekten. Danach wählst Du, wo die Datei liegen soll. Hast Du schon eine Datei, nimm **Board-Datei öffnen**.
3. **Erste Karte.** Auf **Erste Karte anlegen** tippen, später immer oben auf **+ Neue Karte** (oder Taste `n`). Ein Titel reicht, dann **Anlegen**.
4. **Karte benutzen.** Ein Tipp auf die Karte öffnet sie. Dort schreibst Du eine Notiz, hakst sie ab oder änderst sie mit **Bearbeiten**. Verschieben und Status stehen darunter.
5. **Wer bist Du?** Fragt die Maske danach, wähle Deinen Namen. Dann stimmen „Neu“, „Für Dich“ und „Mir zugeteilt“. Ändern geht im Menü ☰ unter „Wer bin ich?“. Das merkt sich nur dieser Browser.

Alles Weitere steht im Menü ☰ (am Handy oben neben dem Titel, am PC oben in der linken Spalte), auch die **Einrichtung** (Namen, Projekte, Ziele, KI) und die Sprache (Deutsch, Englisch).

**Beispiel ansehen** zeigt ein erfundenes Board, das nur im Browser liegt. **Beispiel schließen** bringt Dich zurück.

### Die Leiste

| Knopf | Zeigt |
|---|---|
| Neu | was andere seit Deinem letzten Besuch geändert haben |
| Alle | die ganze Liste ohne Filter, Fragen an Dich stehen ganz oben; die Zahl zählt offene Karten |
| Für Dich | nur die Fragen, die auf Deine Antwort warten |
| KI arbeitet | Karten, die gerade bei einer KI liegen |
| Fokus | Karten mit Stern (höchstens fünf) und Karten mit Frist in höchstens 7 Tagen |
| Filter | Mir zugeteilt, Projekte, Frist, heute Erledigtes und mehr |

### Speichern je nach Browser

| Browser | Wie |
|---|---|
| Edge, Chrome, Opera, Brave (PC) | Die Maske schreibt jede Änderung sofort in die gewählte Datei. Ändert ein anderes Programm die Datei, zeigt die Maske das nach wenigen Sekunden. Nach einem Neustart fragt der Browser einmal, ob er wieder schreiben darf. |
| Firefox, Safari, alle Handys | Die Maske arbeitet auf einer Kopie im Browser. Nach einer Änderung steht oben **Nicht gesichert: herunterladen**. Ein Tipp darauf gibt Dir die Datei. Für echtes Arbeiten am Handy siehe unten. |

### Am Handy mit der Datei auf dem PC

Die Seite `handy.html` (im Ordner `v2/` auf GitHub, nicht im ZIP) erklärt das und enthält einen Prompt zum Kopieren: Eine KI (Claude, ChatGPT o. ä.) richtet damit auf dem PC den kleinen Dienst `board_lokal.py` (liegt im ZIP-Download `v2/board-maske-v2.zip` neben der `index.html`, den Code gibt es auch hier auf GitHub) und ein VPN (Tailscale oder WireGuard) ein. Danach öffnet das Handy das Board über das VPN und schreibt direkt in die Datei auf dem PC. Nichts liegt offen im Internet, kein Port am Router.

Von Hand (im entpackten ZIP bzw. im Ordner `v2/` des Repos):

```
python board_lokal.py --datei /pfad/zu/board.md
```

Danach im Browser http://127.0.0.1:8790/ öffnen. Die Datei muss es noch nicht geben, nur ihren Ordner: Dann fragt die Maske beim ersten Öffnen nach Titel, Namen und Projekten und legt die Datei an. Beenden mit Strg+C.

| Angabe | Wofür |
|---|---|
| `--port 8800` | anderer Port, wenn 8790 belegt ist |
| `--host 100.x.y.z` | die VPN-Adresse des PCs, damit das Handy herankommt (das Tailscale-Netz 100.64.0.0/10 ist schon erlaubt) |
| `--erlaube 10.77.0.0/24` | weiteres Netz erlauben, z. B. WireGuard |
| `--alias aufgaben` | Name im Heimnetz, hier `aufgaben.local` (Standard `board`, `""` = aus), siehe „Adresse statt IP“ |
| `--name mein-pc` | weiterer Name, unter dem der PC aufgerufen wird (Alias, Rechnername und `*.ts.net` gelten von selbst) |
| `--inbox` | nimmt Dateien für die KI an (Ordner `inbox` neben der Board-Datei, je höchstens 25 MB, nichts wird überschrieben) |

Anhänge an einzelnen Karten zeigt dieser kleine Dienst nicht. Das geht am PC mit direkt geöffneter Datei. Wer mehr braucht (Anhänge am Handy, mehrere KIs, Archiv über den Dienst), nimmt aus dem Repo `werkzeuge/board_dienst.py` (Python 3.11+) mit einer Einstellungsdatei. Alle Einstellungen sind in `werkzeuge/beispiel.board.toml` erklärt.

Der Dienst braucht nur Python 3.9 oder neuer, keine Pakete. Er liefert ausschließlich die Maske und die eine Datei, nimmt nur Anfragen aus erlaubten Netzen mit passendem Host-Kopf an (IP, `localhost`, Alias, Rechnername, `*.ts.net`, `--name`), schreibt atomar und lehnt Schreibversuche ab, wenn die Datei sich inzwischen geändert hat (ETag/If-Match).

### KI anbinden (optional, Standard aus)

In der **Einrichtung** lässt sich die Anbindung an Claude Code einschalten. In der Maske heißt die KI dann „Assistent“. Es gibt drei Dinge, alle ohne Netz und ohne Server, nur über die Board-Datei:

* **Nachricht schreiben:** unten im Feld „Suchen oder Nachricht an Assistent“. Die Nachricht landet im Kopf der Datei unter `### An Claude`. Antworten erscheinen oben als Hinweis mit „Gelesen“, „Antworten“ und „Zur Karte“. Ältere stehen im Menü unter „Verlauf der Kurznachrichten“.
* **Inbox:** Dateien über die Büroklammer im selben Feld anhängen. Die Maske legt sie in den Inbox-Ordner (Standard `inbox` neben der Board-Datei; beim ersten Mal wählst Du den Ordner aus) und sagt der KI Bescheid. Browser ohne Ordnerzugriff (Firefox, Safari, Handys ohne Dienst): Dateien mit dem Dateimanager in den Ordner legen. Über `board_lokal.py --inbox` geht das Ablegen auch vom Handy.
* **Online-Anzeige:** Deine Claude-Code-Sitzung schreibt regelmäßig `Claude online: JJJJ-MM-TT HH:MM` in den Kopf. Ist der Zeitpunkt höchstens 5 Minuten alt, gilt der Assistent als online.

Den Text für Claude Code gibt es im Menü unter **Assistent einrichten (Prompt)**: Claude Code im Ordner der Board-Datei starten und mit `/loop 1m` laufen lassen. Für andere KIs gibt es **Prompt für Deine KI kopieren**.

**Grenze:** Claude antwortet nur, solange Deine Claude-Code-Sitzung mit dem Einrichtungs-Prompt läuft, mit bis zu 1 Minute Verzug. Die Maske selbst ruft Claude nie auf, sie schreibt nur in die Datei.

## Format der Datei

```
# Titel

Namen: Anna, Ben, KI
Projekte: haushalt, garten, arbeit
Quest: Garten fertig (garten)     (höchstens drei Ziele, je mit ihren Projekten)
Claude: an                        (nur mit KI-Anbindung)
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

**Fragen an Dich:** Eine Notizzeile `BRAUCHT ANNA: Frage. Empfehlung: Tipp` erscheint bei Anna unter „Für Dich“, bis darunter eine Antwortzeile `Anna 25.11. 18:30 (Board): …` steht. Eine Entscheidungsliste darunter (`E1 Thema: a Option; b Option (b)` oder `E2 Frage (ja)`) wird zu Knöpfen.

**Notizen:** Jede Karte hat im Popup ein Feld „Notiz schreiben“. „➤ Senden“ (oder Strg+Enter) hängt eine Zeile `Anna 30.11. 10:15 (Board, Notiz): Text` an die Notiz; die Karte bleibt, wo sie ist, eine offene Frage bleibt offen. Wer zuständig ist (Mensch oder KI), antwortet darunter mit einer neuen Zeile. Das Popup zeigt die Notiz als Verlauf und aktualisiert sich, sobald jemand anderes in die Datei schreibt.

**Notiz-Stand:** Beginnt der jüngste Eintrag einer Notiz mit `LAEUFT`, `WARTET BIS`, `ERLEDIGT` oder `BRAUCHT NAME:`, zeigt die Karte das als Schild. Notizen dürfen einfaches Markdown enthalten (`**fett**`, `*kursiv*`, `` `Code` ``, Listen, `[[Wiki-Link]]`).

**Quests:** Bis zu drei Zeilen `Quest: Name (projekt1, projekt2)` im Kopf. Karten dieser Projekte bekommen einen Farbstreifen, alles andere klappt unter „Ohne Quest“ zusammen, sobald Du nach einem Ziel filterst.

**Stand und Gesehen:** Den Abschnitt am Ende pflegt nur die Maske. Er hält je Karte fest, wann und von wem sie zuletzt geändert wurde, und je Person, wann sie zuletzt da war und welche Karten sie seitdem geöffnet hat. Daraus entstehen „Neu“ (seit Deinem letzten Besuch von jemand anderem geändert), „Angefasst“, „✓ Heute“ und „unverändert N T“, auf jedem Gerät gleich, weil es in der Datei steht. Für andere Programme sind das freie Zeilen.

**Anhänge und Wiki (nur am PC mit Ordnerzugriff):** Im Menü „Ordner verbinden“ den Ordner wählen, in dem die Board-Datei liegt. Dann zeigt die Karte Anhänge aus ihrem Ordner unter `anhaenge/` (Bilder als Vorschau), nimmt über „Anhang hinzufügen“ neue an (Notizzeile `Anhang: anhaenge/<Ordner>/datei`) und öffnet `[[Wiki-Links]]` als Textansicht der passenden `.md`-Datei im Ordner.

**An Claude:** Jede Nachricht ist eine Zeile `- JJJJ-MM-TT HH:MM Name: Text [karte:id] ^kxxxxxx`. Darunter, zwei Leerzeichen eingerückt, die Antworten `Claude JJJJ-MM-TT HH:MM: …` (Folgezeilen ebenfalls eingerückt) und `gelesen JJJJ-MM-TT HH:MM`, das die Maske beim Tippen auf „Gelesen“ setzt.

Die Maske lässt alles stehen, was sie nicht versteht: freie Zeilen, fremde Felder, Zeilenenden (LF oder CRLF).

**Anhang-Ordner mit Datum und Titel.** Neue Ordner heißen `JJJJMMTT_titel_id`, z. B. `anhaenge/20261213_board-maske_a1b2c3/`. Das Datum ist das Erstellungsdatum der Karte (`seit:`), damit der Ordner nicht wandert; die Kennung am Ende hält ihn bei einem neuen Titel zusammen. Ein vorhandener Ordner der Karte (auch der alte `anhaenge/<id>/` aus v1) wird weiter benutzt.

**Archiv.** Erledigtes nach 14 Tagen und Verworfenes nach 30 Tagen (mit Dienst in `board.toml` unter `[archiv]` einstellbar: `erledigt_nach_tagen`, `verworfen_nach_tagen`, `pruefen_alle_tage`) verschiebt die Maske einmal am Tag (und über das Menü „Archivieren“) in die Datei `<Name>-Archiv.md` im verbundenen Ordner, im selben Format. Erst wird ins Archiv geschrieben, dann aus dem Board genommen. Bei einer Suche bietet die Maske „Auch im Archiv suchen“ an; die Treffer sind nur zum Lesen (im Live-Modus sucht der Dienst dafür im Archiv des echten Boards, `GET /archiv?q=Worte` oder `?id=Kennung`). So bleibt die Board-Datei klein, auch für die KI.

**Wecken.** Steht in der letzten Stand-Zeile einer wartenden Karte `WARTET BIS TT.MM. [HH:MM]` und ist der Zeitpunkt erreicht, holt die Maske sie nach Offen und schreibt darunter `Name TT.MM. HH:MM (Board): Wieder offen, …`. Ohne Datum geschieht das nach 7 Tagen ohne Änderung (Wiedervorlage); Karten einer KI mit `allein:ja` wachen erst mit ihrem `ab:` auf.

### Adresse statt IP

Beim Start nennt der Dienst alle Adressen, unter denen er erreichbar ist. `<rechner>` steht für den Namen des PCs, auf dem er läuft.

| Von wo | Adresse | Was dafür nötig ist |
|---|---|---|
| am PC selbst | `http://localhost:8790/` | nichts |
| im Heimnetz | `http://board.local:8790/` | `--host 0.0.0.0 --erlaube 192.168.1.0/24` (Dein Heimnetz) |
| über Tailscale | `http://<rechner>:8790/` | `--host 0.0.0.0` oder die Tailscale-Adresse, MagicDNS in Tailscale an (Standard) |

**Im Heimnetz.** Der Dienst meldet den Namen selbst (mDNS), ohne Zusatzpaket und nur, wenn Du das Heimnetz erlaubt hast. Gibt es dort schon ein `board.local`, nimmt er `board-2.local` und schreibt das beim Start hin. Wer zwei Boards betreibt, gibt jedem besser einen eigenen Alias, dann bleibt die Adresse immer gleich. Die Firewall des PCs muss den Port des Dienstes (TCP) und mDNS (UDP 5353) aus dem Heimnetz zulassen. Kennt ein Gerät keine `.local`-Namen (manche ältere Android-Geräte), nimm Rechnername oder IP. Jedes Gerät im erlaubten Netz kann das Board öffnen: `board_lokal.py` kennt keinen Schlüssel, `board_dienst.py` schon (`schluessel`).

**Über Tailscale.** `.local` gibt es dort nicht, dafür kennt Tailscale jeden Rechner beim Namen. Das ist der empfohlene Weg, es ist nichts einzurichten. Soll die Adresse `board` heißen und dient der PC nur dem Board, kannst Du ihn in der Tailscale-Verwaltung umbenennen („Edit machine name“) und den Alias gleich lassen. Bei einem Rechner, dessen Name schon woanders eingetragen ist (Freigaben, Verknüpfungen), lass das.

**Hinter `tailscale serve`.** `tailscale serve --bg 8790` gibt dem Board eine https-Adresse (`https://<rechner>.<tailnet>.ts.net/`), der Dienst bleibt dabei auf `127.0.0.1`. Er erkennt Anfragen, die über einen Proxy kommen, und behandelt sie als das fremde Gerät, das sie sind: Der Schlüssel gilt, und die Schnittstelle für Programme bleibt zu. Nicht nehmen: `tailscale funnel` (öffnet das Board ins Internet, der Dienst lehnt solche Anfragen ab) und `tailscale serve --tcp` (reicht die Verbindung ohne Absender durch; ein Gerät, das sich als `localhost` ausgibt, sähe dann aus wie dieser PC).

Der Schlüssel-Link (`…/?k=<schluessel>`) gilt je Adresse. Wer von der IP auf den Namen wechselt, öffnet ihn dort einmal neu.

<details>
<summary>Freiwillig und nicht erprobt: ein eigener Name <code>board</code> als Tailscale-Dienst</summary>

Tailscale kann einem Dienst einen eigenen Namen geben (Tailscale Services), unabhängig vom Rechner: `board.<tailnet>.ts.net`. Das ist mehr Aufwand und greift in die Anmeldung des Rechners ein. Diese Anleitung folgt der [Tailscale-Doku](https://tailscale.com/kb/1552/tailscale-services) und ist hier **nicht getestet**.

Vorher wissen:

* Der Rechner braucht ein **Tag** und gehört danach keinem Benutzer mehr. Regeln und Freigaben, die an Deinem Benutzer hängen, gelten für ihn nicht mehr, und per Tailscale SSH kommt er nicht mehr auf Geräte von Benutzern. Sein Schlüssel läuft standardmäßig nicht mehr ab. Nimm keinen Rechner, auf dem noch anderes über Tailscale läuft.
* Nötig sind Tailscale ab 1.86 und Admin-Rechte im Tailnet.
* Aus der Doku nicht zu klären: ob Windows als Anbieter geht, ob der kostenlose Tarif reicht, ob der kurze Name `board` ohne den Rest funktioniert, ob der Rechner seinen eigenen Dienst erreicht.

Schritte:

1. In der Tailscale-Verwaltung ein Tag anlegen (etwa `tag:board`) und dem Rechner geben.
2. Unter „Services“ den Dienst `board` mit Port 443 anlegen.
3. In den Zugriffsregeln erlauben: `{"src": ["autogroup:member"], "dst": ["svc:board"], "ip": ["443"]}`
4. Am Rechner: `tailscale serve --service=svc:board --https=443 127.0.0.1:8790`
5. In der Verwaltung den Rechner als Anbieter des Dienstes freigeben.
6. Linux-Geräte mit Tailscale 1.93 oder älter brauchen einmal `tailscale set --accept-routes`.

Zurück: `tailscale serve drain svc:board`, dann `tailscale serve clear svc:board`. Das Tag geht weg, wenn Du den Rechner neu mit Deinem Konto anmeldest.

</details>

## Datenschutz und Sicherheit

* Die Seite ist eine einzige HTML-Datei mit eingebettetem Skript. Keine Fremd-Skripte, keine Schriften aus dem Netz, keine Statistik.
* Die Content-Security-Policy verbietet jede Netzverbindung (`connect-src 'none'`) und erlaubt nur die eingebetteten Skripte und Stile über ihre SHA-256-Summe. Nur die von `board_lokal.py` ausgelieferte Fassung darf mit genau diesem Dienst sprechen (`connect-src 'self'`).
* Im Browser bleiben nur: der Zugriff auf die gewählte Datei bzw. die Kopie und, mit KI-Anbindung, auf den Inbox-Ordner bzw. den verbundenen Ordner (IndexedDB) sowie Dein Name, eingeklappte Bereiche, die zuletzt geöffneten Karten und ein angefangener Text an Claude (localStorage). Anhänge zeigt die Seite nur als lokale `blob:`-Adressen. **Board schließen** im Menü löscht Datei- und Ordnerzugriff und Kopie, das Löschen der Websitedaten im Browser entfernt alles.
* Die KI-Anbindung ändert daran nichts: auch dann baut die Seite keine Verbindung auf. Claude liest und schreibt die Datei auf Deinem Rechner.
* `pruefsummen.txt` im Ordner jeder Version auf GitHub enthält die SHA-256-Summen der ausgelieferten Dateien und des ZIPs.
* Auf dem Webspace liegt **keine** `.py`-Datei: Der Hoster würde sie als Skript ausführen (HTTP 500), und ein Server soll nie ein fremdes Skript ausführen. `board_lokal.py` gibt es nur im ZIP (`board-maske-v2.zip`) und hier auf GitHub.

Wer die Seite selbst ablegt, kann die CSP zusätzlich als HTTP-Kopfzeile senden, siehe `beispiel.htaccess` auf GitHub.

**Mehrere Geräte ohne Server.** Liegt die Board-Datei in einem Ordner, den Syncthing zwischen Deinen Geräten abgleicht, führt die Maske gleichzeitige Änderungen Karte für Karte zusammen (sobald der Ordner verbunden ist). Einrichtung für Windows, Mac, Linux und Android mit einem Skript aus dem ZIP: [SYNC.md](SYNC.md).

## Versionen

Jede Version liegt in ihrem eigenen Ordner (`v1/`, `v2/` …). v2 ist die aktuelle, v1 bleibt unverändert liegen; Links mit Versionsnummer bleiben stabil. Eine freigegebene Version trägt die Datei `.freigegeben`, das Bauskript verweigert dann den Neubau.

Ausnahmen bisher: v1 wurde am 25.11.2026 um die optionale Claude-Anbindung ergänzt (Standard aus) und am selben Tag so umgestellt, dass `board_lokal.py` nicht mehr auf dem Webspace liegt, sondern nur im ZIP und auf GitHub (Link-Änderung, keine Änderung der Maske). Am 30.11.2026 bekam v1 das Notizfeld und danach weitere Funktionen (getrennte Fragen, Fokus bei naher Frist, Jetzt, Quests, Bilanz, Notiz-Stand, Anhänge und Wiki am PC, Stand und Gesehen in der Datei). Bestehende Dateien bleiben gültig; der Stand-Abschnitt kommt beim ersten Speichern dazu. Neue Summen stehen in `pruefsummen.txt`.

## Bauen und testen

```
python werkzeuge/build.py v2          # baut v2/ aus src/ (mit ZIP); freigegebene Version nur mit --nachtrag "Text"
python test/rundlauf.py               # Formatlogik: Rundlauf, Einrichtung, CRLF, fremde Wörter
node test/v2.js                       # v2-Formatlogik: Ordnernamen, Archiv, WARTET BIS
python test/alias.py                  # Alias, board.local, Host-Prüfung, Schlüssel hinter tailscale serve (alles nur auf 127.0.0.1)
python test/quelle.py                 # Live-Modus gegen ein Attrappen-Board und die Archiv-Einstellungen
node test/bild.js <bildordner>        # Knopf „Bild (Nano Banana)“: beide Wege, Grenzen, Fehler (Attrappen, 412 px)
node test/mail_links.js                 # Mail-Adressen in Notizen: Satzzeichen, Klammern, Fettschrift (ohne Browser)
node test/browser.js v2 <bildordner>  # Edge/Chrome headless: Klickwege, Dienst, CSP, Netz, Bildschirmfotos
node test/start.js <bildordner>       # Startansicht „Neu“, Anker-Links, „‹ Liste“ (390 px und PC, DE und EN)
node test/gleich.js <bildordner>      # Eine Maske für alle: Datei und laufendes Board sehen gleich aus und bedienen sich gleich
node test/reif.js v2 <bildordner>     # Erster Besuch, leeres Board, Getipptes, „Neu“, gleichzeitige Änderung (390 px und PC)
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

Der Ordner `skills/` liegt auf GitHub, nicht im ZIP. `skills/board-karten/SKILL.md` erklärt einer KI, wie eine Karte aufgebaut ist und wie sie eine Frage stellt, damit die Maske Antwortknöpfe zeigt. Wichtigste Regel: Eine Frage („BRAUCHT NAME: …“) erscheint nur unter „Für Dich“, wenn `ab:` leer oder nicht in der Zukunft ist und die Karte nicht zurückgestellt, erledigt oder verworfen ist. Den Ordner nach `.claude/skills/` kopieren (oder in den Prompt der Einrichtung einfügen).
