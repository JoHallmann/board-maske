#!/bin/sh
# Board-Maske: Board-Ordner mit anderen Geräten abgleichen, ohne Server (Syncthing). Für Linux und macOS.
#
#   sh sync_einrichten.sh [--ordner PFAD] [--datei BOARD.md] [--mit GERAETE-ID] [--verteiler] [--wache]
#
#   --ordner     Board-Ordner (Standard: ~/Board)
#   --datei      vorhandene Board-Datei, die in den Ordner kopiert wird (nur wenn dort noch keine gleichnamige liegt)
#   --mit        Geräte-ID eines anderen Geräts (mehrmals oder mit Komma)
#   --verteiler  das Gerät unter --mit läuft immer und stellt Dir die übrigen Geräte vor (z. B. ein Heimserver)
#   --wache      dieses Gerät läuft immer: mischt gleichzeitige Änderungen auch ohne offene Maske (braucht Node)
#
# Was passiert: Syncthing wird installiert (Paketverwaltung, fragt nach dem Passwort), startet bei jeder
# Anmeldung, der Ordner "board-maske" wird angelegt, am Ende steht Deine Geräte-ID. Mehrfach ausführen schadet nicht.
# Lizenz MIT.
set -eu

ORDNER="$HOME/Board"
DATEI=""
MIT=""
VERTEILER=0
WACHE=0
while [ $# -gt 0 ]; do
  case "$1" in
    --ordner) ORDNER="$2"; shift 2 ;;
    --datei) DATEI="$2"; shift 2 ;;
    --mit) MIT="$MIT,$2"; shift 2 ;;
    --verteiler) VERTEILER=1; shift ;;
    --wache) WACHE=1; shift ;;
    -h|--help) sed -n '2,15p' "$0"; exit 0 ;;
    *) echo "Unbekannte Angabe: $1 (Hilfe: --help)"; exit 1 ;;
  esac
done
HIER=$(cd "$(dirname "$0")" && pwd)
schritt() { printf '\n== %s\n' "$1"; }

# 1. Syncthing finden oder installieren
schritt "Syncthing"
if ! command -v syncthing >/dev/null 2>&1; then
  echo "Installiere Syncthing ..."
  if [ "$(uname)" = "Darwin" ]; then
    command -v brew >/dev/null 2>&1 || { echo "Homebrew fehlt: https://brew.sh, danach dieses Skript erneut starten."; exit 1; }
    brew install syncthing
  elif command -v pacman >/dev/null 2>&1; then sudo pacman -S --needed --noconfirm syncthing
  elif command -v apt-get >/dev/null 2>&1; then sudo apt-get update && sudo apt-get install -y syncthing
  elif command -v dnf >/dev/null 2>&1; then sudo dnf install -y syncthing
  elif command -v zypper >/dev/null 2>&1; then sudo zypper --non-interactive install syncthing
  elif command -v apk >/dev/null 2>&1; then sudo apk add syncthing
  else echo "Keine bekannte Paketverwaltung. Bitte Syncthing von https://syncthing.net/downloads/ installieren."; exit 1
  fi
fi
ST=$(command -v syncthing)
echo "gefunden: $ST ($("$ST" --version | cut -d' ' -f1-2))"
CFG=$("$ST" paths | grep -m1 'config\.xml' | sed 's/^[[:space:]]*//')
[ -f "$CFG" ] || { "$ST" generate --no-port-probing >/dev/null; echo "Grundeinstellung angelegt."; }

# 2. Starten und Autostart
laeuft() { "$ST" cli show system >/dev/null 2>&1; }
if [ "$(uname)" = "Darwin" ]; then
  brew services start syncthing >/dev/null 2>&1 || true
elif command -v systemctl >/dev/null 2>&1 && systemctl --user show-environment >/dev/null 2>&1; then
  systemctl --user enable --now syncthing.service >/dev/null 2>&1 || true
fi
if ! laeuft; then
  # ohne systemd oder brew: selbst starten und über die Anmeldung starten lassen
  nohup "$ST" serve --no-browser >/dev/null 2>&1 &
  mkdir -p "$HOME/.config/autostart"
  printf '[Desktop Entry]\nType=Application\nName=Syncthing (Board)\nExec=%s serve --no-browser\nX-GNOME-Autostart-enabled=true\n' "$ST" > "$HOME/.config/autostart/syncthing-board.desktop"
fi
i=0; while ! laeuft && [ $i -lt 60 ]; do sleep 0.5; i=$((i + 1)); done
laeuft || { echo "Syncthing startet nicht. Bitte einmal ab- und wieder anmelden und das Skript erneut starten."; exit 1; }
echo "läuft, startet künftig bei jeder Anmeldung."
ID=$("$ST" device-id)

# 3. Board-Ordner
schritt "Board-Ordner"
mkdir -p "$ORDNER"
ORDNER=$(cd "$ORDNER" && pwd)
IGN="$ORDNER/.stignore"
touch "$IGN"
for m in "// Board-Maske: bleibt auf jedem Gerät für sich" ".board-verlauf" ".board-konflikte" "*.board-tmp" "*.crswap"; do
  grep -qxF "$m" "$IGN" || printf '%s\n' "$m" >> "$IGN"
done
if [ -n "$DATEI" ]; then
  ZIEL="$ORDNER/$(basename "$DATEI")"
  if [ -e "$ZIEL" ]; then echo "$ZIEL gibt es schon, nicht überschrieben."; else cp "$DATEI" "$ZIEL"; echo "Board-Datei kopiert: $ZIEL"; fi
fi
if ! "$ST" cli config folders list | grep -qx board-maske; then
  "$ST" cli config folders add --id board-maske --label Board --path "$ORDNER" --fswatcher-delays 2 --rescan-intervals 600 >/dev/null
  "$ST" cli config folders board-maske versioning type set simple >/dev/null
  echo "Ordner angelegt: $ORDNER (von anderen Geräten ersetzte Dateien: die letzten 5 Fassungen bleiben in .stversions)"
else
  ORDNER=$("$ST" cli config folders board-maske path get)
  echo "Ordner gibt es schon: $ORDNER"
fi

# 4. Andere Geräte
for m in $(printf '%s' "$MIT" | tr ',' ' ' | tr '[:lower:]' '[:upper:]'); do
  schritt "Gerät $m"
  if ! "$ST" cli config devices list | grep -qx "$m"; then
    if [ $VERTEILER -eq 1 ]; then
      "$ST" cli config devices add --device-id "$m" --name "Board-$(printf '%s' "$m" | cut -c1-7)" --auto-accept-folders --introducer >/dev/null
    else
      "$ST" cli config devices add --device-id "$m" --name "Board-$(printf '%s' "$m" | cut -c1-7)" --auto-accept-folders >/dev/null
    fi
  fi
  "$ST" cli config folders board-maske devices list | grep -qx "$m" || "$ST" cli config folders board-maske devices add --device-id "$m" >/dev/null
  echo "verbunden und Board-Ordner geteilt."
done

# 5. Wache (nur für Geräte, die immer laufen)
if [ $WACHE -eq 1 ]; then
  schritt "Wache"
  if ! command -v node >/dev/null 2>&1; then
    echo "Node fehlt (Paket nodejs). Ohne Wache mischt die Maske, sobald sie offen ist."
  else
    NODE=$(command -v node)
    LOG="$ORDNER/.board-konflikte/wache.log"
    mkdir -p "$ORDNER/.board-konflikte"
    if [ "$(uname)" = "Darwin" ]; then
      P="$HOME/Library/LaunchAgents/de.board-maske.wache.plist"
      mkdir -p "$(dirname "$P")"
      cat > "$P" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>Label</key><string>de.board-maske.wache</string>
<key>ProgramArguments</key><array><string>$NODE</string><string>$HIER/board_sync.js</string><string>$ORDNER</string><string>--wache</string><string>--log</string><string>$LOG</string></array>
<key>RunAtLoad</key><true/><key>KeepAlive</key><true/>
</dict></plist>
EOF
      launchctl unload "$P" >/dev/null 2>&1 || true
      launchctl load "$P"
    elif command -v systemctl >/dev/null 2>&1 && systemctl --user show-environment >/dev/null 2>&1; then
      mkdir -p "$HOME/.config/systemd/user"
      cat > "$HOME/.config/systemd/user/board-sync-wache.service" <<EOF
[Unit]
Description=Board-Maske: gleichzeitige Änderungen zusammenführen
After=syncthing.service

[Service]
ExecStart="$NODE" "$HIER/board_sync.js" "$ORDNER" --wache --log "$LOG"
Restart=on-failure

[Install]
WantedBy=default.target
EOF
      systemctl --user daemon-reload
      systemctl --user enable --now board-sync-wache.service >/dev/null 2>&1
    else
      pgrep -f "board_sync.js $ORDNER --wache" >/dev/null 2>&1 || nohup "$NODE" "$HIER/board_sync.js" "$ORDNER" --wache --log "$LOG" >/dev/null 2>&1 &
      echo "(ohne systemd: nach jedem Neustart dieses Skript mit --wache erneut starten)"
    fi
    echo "läuft."
  fi
fi

schritt "Fertig"
echo "Deine Geräte-ID:"
echo "  $ID"
echo
echo "Board-Ordner: $ORDNER"
echo "Auf dem anderen Gerät dasselbe Skript mit dieser ID starten (--mit $ID),"
echo "dann hier noch einmal mit dessen ID. Am Handy: Syncthing-Fork, dort die ID eintragen oder"
echo "den QR-Code scannen (http://127.0.0.1:8384, Aktionen, ID anzeigen)."
echo "In der Maske: Board-Datei aus diesem Ordner öffnen, im Menü 'Ordner verbinden' und den Ordner wählen."
