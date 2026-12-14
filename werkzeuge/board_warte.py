#!/usr/bin/env python3
"""Wecker und Waechter fuer den Assistenten: laufen im Hintergrund und enden, sobald es etwas zu melden gibt.

  python board_warte.py wecker   --einstellungen board.toml   # Aenderungen von Menschen am Board
  python board_warte.py waechter --einstellungen board.toml   # Arbeitssitzungen haben fertig gemeldet

Das Ende des Befehls weckt den Assistenten; er verarbeitet die Ausgabe und startet den Befehl neu.
Gemeldetes merkt sich die Zustandsdatei im Ordner "zustand". Nur Python-Standardbibliothek, Lizenz MIT.
"""
import argparse
import json
import sys
import time
from pathlib import Path

HIER = Path(__file__).resolve().parent
sys.path.insert(0, str(HIER))
from board_dienst import Einstellungen     # noqa: E402

TAKT_S = 2
RUHE_S = 30      # so lange nach der letzten Zeile warten, ob noch mehr kommt
MAX_S = 120      # spaetestens so lange nach der ersten Zeile melden


def neue_zeilen(datei, ab):
    """Vollstaendige Zeilen ab Byte-Position ab; liefert (zeilen, neue Position)."""
    try:
        if datei.stat().st_size < ab:      # Datei wurde neu angefangen
            ab = 0
        with open(datei, "rb") as f:
            f.seek(ab)
            roh = f.read()
    except FileNotFoundError:
        return [], 0
    ende = roh.rfind(b"\n") + 1
    return [z for z in roh[:ende].decode("utf-8", "replace").splitlines() if z.strip()], ab + ende


def weckt(zeile):
    try:
        return not json.loads(zeile).get("leise")
    except (ValueError, AttributeError):
        return True


def warte(datei, stand, nur_wichtige, ruhe=RUHE_S, hoechstens=MAX_S, takt=TAKT_S):
    """Blockiert, bis etwas zu melden ist, gibt die Zeilen zurueck und merkt sich die Position."""
    try:
        ab = int(stand.read_text(encoding="utf-8"))
    except (FileNotFoundError, ValueError):
        ab = 0
    erste = letzte = None
    anzahl = 0
    while True:
        zeilen, pos = neue_zeilen(datei, ab)
        jetzt = time.monotonic()
        if len(zeilen) != anzahl:
            anzahl, letzte = len(zeilen), jetzt
        if any(not nur_wichtige or weckt(z) for z in zeilen):
            erste = erste or jetzt
            if jetzt - letzte >= ruhe or jetzt - erste >= hoechstens:
                stand.parent.mkdir(parents=True, exist_ok=True)
                stand.write_text(str(pos), encoding="utf-8")
                return zeilen
        time.sleep(takt)


def main():
    ap = argparse.ArgumentParser(description="Wecker oder Wächter für den Assistenten.")
    ap.add_argument("art", choices=("wecker", "waechter"))
    ap.add_argument("--einstellungen", default="board.toml")
    ap.add_argument("--ruhe", type=float, default=RUHE_S, help="Sekunden Ruhe vor dem Melden")
    a = ap.parse_args()
    c = Einstellungen(a.einstellungen)
    if not (c.wecker if a.art == "wecker" else c.waechter):
        sys.exit("Der Baustein %s ist in den Einstellungen ausgeschaltet." % a.art)
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    datei = c.zustand / "ereignisse.jsonl" if a.art == "wecker" else c.waechter_datei
    try:
        zeilen = warte(datei, c.zustand / (a.art + ".stand"), a.art == "wecker", ruhe=a.ruhe,
                       takt=min(TAKT_S, max(a.ruhe / 2, 0.1)))
    except KeyboardInterrupt:
        return
    print("%s: %d neue Zeile(n) aus %s" % (a.art.capitalize(), len(zeilen), datei.name))
    for z in zeilen:
        print(z)
    print("Danach den Befehl wieder starten.")


if __name__ == "__main__":
    main()
