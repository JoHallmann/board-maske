# Board auf mehreren Geräten, ohne Server

Die Board-Datei liegt in einem Ordner, und **Syncthing** hält diesen Ordner auf allen Deinen Geräten gleich. Syncthing ist kostenlos und quelloffen und schickt die Dateien direkt von Gerät zu Gerät, verschlüsselt, ohne Konto und ohne Cloud. Ändern zwei Geräte dieselbe Datei gleichzeitig, führt die Board-Maske beide Fassungen Karte für Karte zusammen.

Die Einrichtung dauert je Gerät etwa fünf Minuten. Du brauchst kein Vorwissen.

## Was Du brauchst

1. Die Dateien aus dem ZIP der Board-Maske (`board-maske-v2.zip`), entpackt in einen Ordner Deiner Wahl.
2. Ein Gerät, das meistens an ist (Heim-PC, kleiner Server, Laptop), ist hilfreich, aber nicht nötig. Syncthing gleicht ab, sobald zwei Geräte gleichzeitig online sind.

## 1. Erstes Gerät einrichten

**Windows 10 oder 11:** Im entpackten Ordner `sync_einrichten.cmd` doppelklicken. Fragt Windows nach einer Freigabe für Syncthing im Netzwerk, „Zulassen“ wählen (ohne Freigabe klappt es auch, nur langsamer über Umwege).

**Mac:** Terminal öffnen und eingeben (den Pfad zum entpackten Ordner anpassen):

```
sh ~/Downloads/board-maske-v2/sync_einrichten.sh
```

Das Skript braucht Homebrew (https://brew.sh) und sagt Bescheid, wenn es fehlt.

**Linux** (Ubuntu, Debian, Fedora, Arch, Omarchy, openSUSE, Alpine): Terminal öffnen und eingeben:

```
sh ~/Downloads/board-maske-v2/sync_einrichten.sh
```

Es fragt einmal nach Deinem Passwort, um Syncthing zu installieren.

**Was das Skript macht:** Es installiert Syncthing (nur für Dich), startet es bei jeder Anmeldung unsichtbar, legt den Ordner `Board` in Deinem Benutzerordner an und gibt ihn als „board-maske“ frei. Am Ende zeigt es Deine **Geräte-ID**, eine lange Kennung aus Buchstaben und Ziffern. Mehrfaches Ausführen schadet nicht.

Hast Du schon eine Board-Datei, gib sie gleich mit, dann wird sie in den Ordner kopiert:

```
sync_einrichten.cmd -Datei C:\Pfad\zu\board.md
sh sync_einrichten.sh --datei ~/pfad/zu/board.md
```

Einen anderen Ordner wählst Du mit `-Ordner` (Windows) bzw. `--ordner` (Mac, Linux). Unter Windows nicht „Dokumente“, „Downloads“ oder „Desktop“ selbst nehmen: Diese Ordner lässt Chrome nicht als Ganzes verbinden, ein Unterordner darin geht.

## 2. Weitere Geräte koppeln

Auf dem zweiten Gerät dasselbe Skript starten und dabei die Geräte-ID des ersten angeben:

```
sync_einrichten.cmd -Mit ABCDEFG-HIJKLMN-...
sh sync_einrichten.sh --mit ABCDEFG-HIJKLMN-...
```

Dann auf dem **ersten** Gerät das Skript noch einmal starten, jetzt mit der ID des zweiten. Erst wenn beide sich gegenseitig kennen, fließen Dateien. Der Ordner wird automatisch angenommen.

**Mit einem Gerät, das immer läuft:** Gib beim Koppeln eines neuen Geräts zusätzlich `-Verteiler` bzw. `--verteiler` an. Dann stellt das immer laufende Gerät dem neuen alle übrigen vor, und Du musst jedes neue Gerät nur noch mit diesem einen koppeln.

## 3. Android-Handy

1. **Syncthing-Fork** installieren (aus F-Droid, Entwickler „researchxxl“; die alte App „Syncthing“ wird nicht mehr gepflegt).
2. In der App über „+“ ein Gerät hinzufügen und die ID Deines PCs eintragen oder dessen QR-Code scannen. Den QR-Code zeigt der PC unter http://127.0.0.1:8384 (oben rechts „Aktionen“, „ID anzeigen“).
3. Auf dem PC das Skript mit der ID des Handys starten (die App zeigt sie im Menü als Geräte-ID).
4. Die App fragt dann, ob sie den Ordner „Board“ annehmen soll: annehmen und einen Ordner auf dem Handy wählen.
5. Akku-Optimierung für Syncthing-Fork ausschalten, wenn die App danach fragt, sonst gleicht sie nur ab, solange sie offen ist.

In der Maske am Handy: Chrome öffnen, die Board-Datei aus diesem Ordner öffnen. Ob Chrome am Handy direkt in die Datei schreiben kann, hängt von der Chrome-Fassung ab; die Maske sagt es Dir. Kann sie es nicht, arbeitet sie auf einer Kopie, und **Teilen** gibt die Datei zurück in den Ordner. Bequemer bleibt dort der Weg über `handy.html` (Handy greift per VPN auf die Datei am PC zu).

## 4. iPhone und iPad

Syncthing gibt es dort nur als Bezahl-App (**Möbius Sync**, einmalig wenige Euro). Safari kann keine Dateien direkt beschreiben, die Maske arbeitet dort also auf einer Kopie. Zum Lesen und für kleine Änderungen über **Teilen** reicht das; für mehr den Weg über `handy.html` nehmen.

## 5. In der Maske

1. Die Maske öffnen (https://board.hallmann.top/v2/ oder `index.html` aus dem ZIP), **Eigene Datei öffnen** und die Board-Datei aus dem Board-Ordner wählen.
2. Im Menü **Ordner verbinden** und denselben Board-Ordner wählen.

Fertig. Ändert ein anderes Gerät die Datei, zeigt die Maske das nach wenigen Sekunden.

## Wenn zwei Geräte gleichzeitig ändern

Syncthing selbst führt nichts zusammen: Es legt die zweite Fassung als Kopie daneben (`Aufgaben.sync-conflict-….md`). Die Maske findet solche Kopien alle paar Sekunden und führt sie zusammen:

1. Was nur ein Gerät geändert hat, wird übernommen: neue Karten, Notizen, Häkchen, verschobene Karten, gelöschte Karten.
2. Haben beide dieselbe Karte geändert, werden die Zeilen gemischt; zwei verschiedene Titel oder Felder entscheidet die jüngere Fassung.
3. Wo das nicht eindeutig geht, behält die Maske beide Fassungen und meldet „Bitte ansehen: ^kennung“.
4. Die Kopie wandert danach in den Unterordner `.board-konflikte`, nichts geht verloren. Dort steht auch, was zusammengeführt wurde.

Damit das auch passiert, wenn gerade keine Maske offen ist, kann ein immer laufendes Gerät die **Wache** übernehmen: Skript mit `-Wache` bzw. `--wache` starten. Dafür braucht das Gerät Node (https://nodejs.org). Von Hand geht es mit:

```
node board_sync.js ~/Board            # einmal nachsehen und zusammenführen
node board_sync.js ~/Board --wache    # dauernd, alle 10 Sekunden
node board_sync.js ~/Board --probe    # nur zeigen, was es tun würde
```

Am besten läuft die Wache auf genau einem Gerät.

## Was bleibt auf jedem Gerät für sich

Die Datei `.stignore` im Board-Ordner sorgt dafür, dass der Verlauf der Maske (`.board-verlauf`), die Konfliktablage (`.board-konflikte`) und Zwischendateien nicht abgeglichen werden. Ersetzt ein anderes Gerät eine Datei, hält Syncthing die letzten fünf Fassungen in `.stversions`.

## Probleme

| Was | Was tun |
|---|---|
| Die Geräte finden sich nicht | Beide Geräte müssen die ID des anderen kennen (Schritt 2 auf beiden Seiten). Unter http://127.0.0.1:8384 steht, ob ein Gerät „Verbunden“ ist. |
| Es dauert lange | Ohne Windows-Freigabe oder hinter strengen Routern geht Syncthing über Umwege (Relais). Das ist verschlüsselt, nur langsamer. |
| Handy gleicht nicht ab | Akku-Optimierung für Syncthing-Fork ausschalten. |
| „Ordner verbinden“ verweigert den Ordner | Nicht „Dokumente“, „Downloads“ oder „Desktop“ selbst wählen, sondern den Board-Ordner darin. |
| Syncthing wieder entfernen | Windows: Verknüpfungen „Syncthing (Board)“ und „Board-Sync Wache“ im Autostart-Ordner löschen (Windows-Taste+R, `shell:startup`), dann `winget uninstall Syncthing.Syncthing`. Mac: `brew services stop syncthing`. Linux: `systemctl --user disable --now syncthing board-sync-wache`. Der Board-Ordner bleibt stehen. |
