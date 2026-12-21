#!/usr/bin/env python3
"""Echter Sync-Test (^dd770f): zwei Syncthing-Instanzen auf einem Rechner gleichen eine KOPIE der Board-Datei ab.
Beide aendern gleichzeitig (eine Instanz ist dabei aus), Syncthing legt eine Konfliktkopie an, board_sync.js mischt sie
zurueck, danach sind beide Ordner gleich.

    python test/syncthing_echt.py [ARBEITSORDNER] [--board DATEI]

ARBEITSORDNER (Standard: Temp) bekommt zwei Ordner "Heim/Board" und "Geraet/Board" und je eine Syncthing-Konfiguration.
Nur 127.0.0.1, ohne Discovery, Relays und Statistik. Braucht syncthing im PATH (oder SYNCTHING=Pfad) und node.
"""
import json, os, re, shutil, subprocess, sys, tempfile, time, urllib.request, xml.etree.ElementTree as ET
from pathlib import Path

WURZEL = Path(__file__).resolve().parent.parent
ST = os.environ.get("SYNCTHING") or shutil.which("syncthing")
if not ST:
    for p in (Path.home() / "AppData/Local/Microsoft/WinGet/Packages").glob("Syncthing.Syncthing*/*/syncthing.exe"):
        ST = str(p)
if not ST:
    sys.exit("syncthing nicht gefunden (SYNCTHING=Pfad setzen)")
args = [a for a in sys.argv[1:] if not a.startswith("--")]
ARBEIT = Path(args[0] if args else tempfile.mkdtemp(prefix="bm_syncthing_")).resolve()
BOARD = Path(sys.argv[sys.argv.index("--board") + 1]) if "--board" in sys.argv else WURZEL / "src" / "beispiel.md"
FOLDER = "board-maske"
STIGNORE = (WURZEL / "werkzeuge" / "stignore.txt").read_text(encoding="utf-8")
ok_n = fehl_n = 0


def pruefe(name, bed, info=""):
    global ok_n, fehl_n
    if bed: ok_n += 1
    else: fehl_n += 1
    print(("ok    " if bed else "FEHLT ") + name + ("" if bed or not info else "  " + str(info)[:400]), flush=True)


class Instanz:
    def __init__(self, name, gui, port):
        self.name, self.gui, self.port = name, gui, port
        self.home = ARBEIT / ("st_" + name.lower())
        self.ordner = ARBEIT / name / "Board"
        self.proc = None
        if not (self.home / "config.xml").exists():
            subprocess.run([ST, "generate", "--home", str(self.home), "--no-port-probing"], check=True, capture_output=True)
        self.key = ET.parse(self.home / "config.xml").getroot().find("gui/apikey").text
        self.id = subprocess.run([ST, "device-id", "--home", str(self.home)], check=True, capture_output=True, text=True).stdout.strip()

    def start(self):
        log = open(self.home / "lauf.log", "ab")
        self.proc = subprocess.Popen([ST, "serve", "--home", str(self.home), "--no-browser", "--no-restart",
                                      "--gui-address=127.0.0.1:%d" % self.gui], stdout=log, stderr=log,
                                     creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
        for _ in range(100):
            try:
                self.api("GET", "/rest/system/ping"); return
            except Exception:
                time.sleep(0.3)
        raise RuntimeError(self.name + " startet nicht")

    def stopp(self):
        if self.proc:
            try: self.api("POST", "/rest/system/shutdown")
            except Exception: pass
            try: self.proc.wait(15)
            except Exception: self.proc.kill()
            self.proc = None

    def api(self, methode, pfad, daten=None):
        req = urllib.request.Request("http://127.0.0.1:%d%s" % (self.gui, pfad), method=methode,
                                     data=None if daten is None else json.dumps(daten).encode(),
                                     headers={"X-API-Key": self.key, "Content-Type": "application/json"})
        with urllib.request.urlopen(req, timeout=10) as r:
            t = r.read()
            return json.loads(t) if t and t[:1] in b"{[" else t

    def einrichten(self, anderer):
        self.api("PATCH", "/rest/config/options", {
            "globalAnnounceEnabled": False, "localAnnounceEnabled": False, "relaysEnabled": False, "natEnabled": False,
            "listenAddresses": ["tcp://127.0.0.1:%d" % self.port], "urAccepted": -1, "crashReportingEnabled": False,
            "autoUpgradeIntervalH": 0, "startBrowser": False})
        self.api("PUT", "/rest/config/devices/" + anderer.id, {"deviceID": anderer.id, "name": anderer.name,
                                                                "addresses": ["tcp://127.0.0.1:%d" % anderer.port]})
        self.ordner.mkdir(parents=True, exist_ok=True)
        (self.ordner / ".stignore").write_text(STIGNORE, encoding="utf-8")
        self.api("PUT", "/rest/config/folders/" + FOLDER, {
            "id": FOLDER, "label": "Board", "path": str(self.ordner), "type": "sendreceive",
            "devices": [{"deviceID": self.id}, {"deviceID": anderer.id}],
            "rescanIntervalS": 5, "fsWatcherEnabled": True, "fsWatcherDelayS": 1, "maxConflicts": 10})

    def scan(self):
        try: self.api("POST", "/rest/db/scan?folder=" + FOLDER)
        except Exception: pass


def warte(bed, sek=60):
    for _ in range(int(sek * 4)):
        if bed(): return True
        time.sleep(0.25)
    return False


def kopien(o):
    return sorted(p.name for p in o.iterdir() if "sync-conflict" in p.name)


def lies(p):
    try: return p.read_text(encoding="utf-8")
    except Exception: return None


def zeile(text, i):
    return next(z for z in text.split("\n") if z.startswith("- [") and z.rstrip().endswith("^" + i))


def main():
    print("Arbeitsordner:", ARBEIT, "| Board:", BOARD, "| syncthing:", ST)
    heim, ger = Instanz("Heim", 18391, 22191), Instanz("Geraet", 18392, 22192)
    try:
        heim.start(); ger.start()
        heim.einrichten(ger); ger.einrichten(heim)
        basis = BOARD.read_text(encoding="utf-8")
        (heim.ordner / "Aufgaben.md").write_text(basis, encoding="utf-8", newline="")
        heim.scan()
        pruefe("Erstabgleich: Datei kommt beim zweiten Gerät an", warte(lambda: lies(ger.ordner / "Aufgaben.md") == basis, 90))
        (heim.ordner / ".board-verlauf").mkdir(exist_ok=True)
        subprocess.run(["node", str(WURZEL / "werkzeuge" / "board_sync.js"), str(heim.ordner)], check=True, capture_output=True)
        pruefe("Verlauf liegt nur lokal (.stignore)", warte(lambda: True, 3) and not (ger.ordner / ".board-verlauf").exists())

        ids = re.findall(r"^- \[ \] .*\^([0-9a-z]{4,12})\s*$", basis, re.M)
        k1, k2, k3 = ids[0], ids[len(ids) // 2], ids[-1]
        # Geraet ist aus; beide aendern
        ger.stopp()
        a = basis.replace(zeile(basis, k1), zeile(basis, k1).replace(" ^" + k1, " vom-Heim ^" + k1))
        a = a.replace(zeile(basis, k3), zeile(basis, k3).replace(" ^" + k3, " #heim ^" + k3))
        b = basis.replace(zeile(basis, k2), zeile(basis, k2).replace("- [ ]", "- [x]"))
        b = b.replace(zeile(basis, k3), zeile(basis, k3) + "\n  Geraet 21.12. 12:00 (Board, Notiz): unterwegs ergänzt")
        (ger.ordner / "Aufgaben.md").write_text(b, encoding="utf-8", newline="")
        time.sleep(1.5)
        (heim.ordner / "Aufgaben.md").write_text(a, encoding="utf-8", newline="")
        heim.scan()
        ger.start(); ger.scan()
        pruefe("Syncthing legt eine Konfliktkopie an", warte(lambda: kopien(heim.ordner) and kopien(ger.ordner), 120),
               (kopien(heim.ordner), kopien(ger.ordner)))
        k = kopien(heim.ordner)
        pruefe("Syncthing selbst mischt nicht (eine Seite fehlt in der Datei)",
               not ("vom-Heim" in (lies(heim.ordner / "Aufgaben.md") or "") and "unterwegs ergänzt" in (lies(heim.ordner / "Aufgaben.md") or "")))
        r = subprocess.run(["node", str(WURZEL / "werkzeuge" / "board_sync.js"), str(heim.ordner)], capture_output=True, text=True, encoding="utf-8")
        print("  board_sync:", r.stdout.strip().replace("\n", " | "))
        m = lies(heim.ordner / "Aufgaben.md")
        pruefe("Gemischt: Änderung vom Heim da", "vom-Heim ^" + k1 in m)
        pruefe("Gemischt: Änderung vom Gerät da (erledigt)", re.search(r"^- \[x\] .*\^" + k2 + r"\s*$", m, re.M) is not None)
        pruefe("Gemischt: dieselbe Karte von beiden Seiten", "#heim ^" + k3 in m and "unterwegs ergänzt" in m)
        pruefe("Konfliktkopie liegt in .board-konflikte", k and (heim.ordner / ".board-konflikte" / k[0]).exists())
        heim.scan()
        pruefe("Beide Geräte gleich, Konfliktkopie überall weg",
               warte(lambda: lies(ger.ordner / "Aufgaben.md") == m and not kopien(ger.ordner) and not kopien(heim.ordner), 120),
               (kopien(heim.ordner), kopien(ger.ordner)))
        pruefe(".board-konflikte bleibt lokal", not (ger.ordner / ".board-konflikte").exists())
        # Anhang-Ordner kommt mit
        (heim.ordner / "anhaenge").mkdir(exist_ok=True)
        (heim.ordner / "anhaenge" / "notiz.txt").write_text("Anhang\n", encoding="utf-8")
        heim.scan()
        pruefe("Anhänge werden mit abgeglichen", warte(lambda: lies(ger.ordner / "anhaenge" / "notiz.txt") == "Anhang\n", 60))
    finally:
        heim.stopp(); ger.stopp()
    print("%d ok, %d fehlt" % (ok_n, fehl_n))
    sys.exit(1 if fehl_n else 0)


if __name__ == "__main__":
    main()
