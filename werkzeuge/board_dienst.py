#!/usr/bin/env python3
"""Board-Maske, allgemeiner Dienst mit Einstellungsdatei: Personen, KIs, Assistent und Bausteine statt fester Pfade.

Erweitert board_lokal.py (gleiche Sicherheitsregeln) um Anhaenge, Archiv, eine kleine Schnittstelle fuer KIs
und das Ereignisprotokoll fuer den Wecker. Nur Python-Standardbibliothek (ab 3.11), kein Zugriff nach aussen.

  python board_dienst.py --einstellungen board.toml            # starten
  python board_dienst.py --einstellungen board.toml --prompt   # Einrichtungstext fuer Assistent und KIs ausgeben

Alle Einstellungen stehen kommentiert in beispiel.board.toml. Lizenz MIT, kein Support.
"""
import argparse
import hmac
import http.server
import ipaddress
import json
import os
import re
import subprocess
import socket
import sys
import tempfile
import threading
import time
import tomllib
import urllib.request
from datetime import date, datetime
from html import escape
from pathlib import Path
from urllib.parse import parse_qs, quote, unquote, urlsplit

HIER = Path(__file__).resolve().parent
sys.path.insert(0, str(HIER))
import board_format as bf        # noqa: E402
import board_lokal as basis      # noqa: E402
import board_quelle      # noqa: E402

basis.SPERRE = threading.RLock()      # Lesen, Aendern, Schreiben als ein Schritt, auch verschachtelt

ORDNERNAME_RE = re.compile(r"^(?:\d{8}_[0-9a-z-]{0,40}_)?[0-9a-z]{4,12}$")
ANHANG_RE = re.compile(r"^\s*(?:[-*]\s+)?Anhang:\s+(anhaenge/((?:\d{8}_[0-9a-z-]{0,40}_)?[0-9a-z]{4,12})/([^\s()]+))"
                       r"(?:\s+\(([^()]*)\))?\s*$")
STAND_RE = re.compile(r"^Stand\s+\d{1,2}\.\d{1,2}\.[^:]*(?::\d{2})?:?\s*(.*)$")
MAX_ANFRAGE = 1024 * 1024
AKTIONEN = ("neu", "aendern", "abhaken", "verschieben", "loeschen", "anhang_verweis", "anhang_weg", "archivieren")
# Nie als Anhang einlesen: Schluessel- und Zugangsordner sowie Dateien, die wie Geheimnisse heissen.
QUELLEN_SPERRE = {".secrets", ".ssh", ".gnupg", ".aws", ".azure", ".kube", ".docker", ".config", ".claude", ".git", "appdata"}
NAME_SPERRE = re.compile(r"(api|zugangs?|privat|private|ssh|geheim)[_ .-]?(schl(ue|ü)ssel|key)|geheim|passw|kennwort|secret|"
                         r"credential|id_rsa|id_ed25519|mnemonic|seed.?phrase|^\.env|\.(pem|key|ppk|kdbx|pfx|p12)$", re.I)
# Anhaenge zum Ansehen in einem neuen Tab (GET /ansicht/...): Endung -> Inhaltstyp. HTML und SVG laufen in einer Sandbox
# ohne Herkunft (kein Zugriff auf die Maske), alles andere fuehrt nichts aus.
ANSICHT_TYPEN = {".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif", ".webp": "image/webp",
                 ".avif": "image/avif", ".bmp": "image/bmp", ".pdf": "application/pdf", ".mp4": "video/mp4", ".webm": "video/webm",
                 ".m4v": "video/mp4", ".mov": "video/quicktime", ".mp3": "audio/mpeg", ".m4a": "audio/mp4", ".wav": "audio/wav",
                 ".ogg": "audio/ogg", ".opus": "audio/ogg", ".aac": "audio/aac", ".html": "text/html; charset=utf-8",
                 ".htm": "text/html; charset=utf-8", ".svg": "image/svg+xml", ".txt": "text/plain; charset=utf-8",
                 ".md": "text/plain; charset=utf-8", ".csv": "text/plain; charset=utf-8", ".log": "text/plain; charset=utf-8",
                 ".json": "text/plain; charset=utf-8"}
BILD_WEG = re.compile(r"^/ordner/([0-9a-z]{4,12})/\.bild$")      # kein echter Dateiname beginnt mit einem Punkt
BILDER = ("png", "jpg", "jpeg", "gif", "webp", "avif", "bmp")


class Einstellungen:
    """board.toml lesen. Relative Pfade gelten ab dem Ordner der Einstellungsdatei."""

    def __init__(self, pfad):
        self.pfad = Path(pfad).expanduser().resolve()
        with open(self.pfad, "rb") as f:
            d = tomllib.load(f)
        ordner = self.pfad.parent

        def p(wert):
            w = Path(os.path.expandvars(str(wert))).expanduser()
            return (w if w.is_absolute() else ordner / w).resolve()

        self.datei = p(d.get("datei", "board.md"))
        ar = d.get("archiv")
        if not isinstance(ar, dict):      # archiv = "datei.md" (nur der Pfad) oder Abschnitt [archiv] mit den Fristen
            ar = {"datei": ar} if ar else {}
        self.archiv = p(ar["datei"]) if ar.get("datei") else self.datei.with_name(bf.archiv_name(self.datei.name))
        self.warnungen = []
        self.archiv_erl = self._zahl(ar, "erledigt_nach_tagen", bf.ARCHIV_ERL, 1, 3650)
        self.archiv_verw = self._zahl(ar, "verworfen_nach_tagen", bf.ARCHIV_VERW, 1, 3650)
        self.archiv_pruefen = self._zahl(ar, "pruefen_alle_tage", 1, 1, 90)
        self.anhaenge = p(d.get("anhaenge") or self.datei.parent / "anhaenge") if d.get("anhaenge", "x") != "" else None
        self.inbox = str(d.get("inbox", ""))
        self.sprache = str(d.get("sprache", "")).lower()     # Vorgabe fuer die Oberflaeche (de, en), sonst Browsersprache
        self.zustand = p(d.get("zustand") or ordner / "zustand")
        self.seite = p(d.get("seite") or HIER.parent / "v2")
        self.host = str(d.get("host", "127.0.0.1"))
        self.port = int(d.get("port", 8790))
        self.erlaube = [str(x) for x in d.get("erlaube", [])]
        self.namen = [str(x) for x in d.get("namen", [])]
        try:
            self.alias = basis.alias_pruefen(d.get("alias", "board"))
        except ValueError as f:
            self.alias = ""
            self.warnungen.append("%s; es gilt kein Alias" % f)
        self.schluessel = str(d.get("schluessel", ""))
        self.api_netze = [str(x) for x in d.get("api_netze", [])]
        self.personen = [str(x) for x in d.get("personen", [])]
        self.projekte = [str(x) for x in d.get("projekte", [])]
        self.kis = [dict(name=str(k["name"]), art=str(k.get("art", "")), aufgabe=str(k.get("aufgabe", "")))
                    for k in d.get("ki", [])]
        a = d.get("assistent", {})
        self.assistent = str(a.get("name", "")) if a.get("an", bool(a)) else ""
        self.assistent_wo = str(a.get("wo", "server"))
        w = d.get("weiterleitung", {})
        self.weiter = str(w.get("url", "")).rstrip("/")      # zweites Board, das Kurz, Inbox und Assistent-Start bekommt
        q = d.get("quelle", {})
        self.quelle = str(q.get("url", "")).rstrip("/")      # echtes Board: die Maske liest und schreibt dort (board_quelle.py)
        b = d.get("bausteine", {})
        self.archivieren = bool(b.get("archivieren", False))
        self.wecker = bool(b.get("wecker", False))
        if self.quelle:      # weckt und leitet das echte Board selbst, archiviert dort board_archivieren.py (mit den Fristen aus [archiv]): hier nichts davon doppelt
            self.weiter, self.archivieren, self.wecker = "", False, False
        n = d.get("nutzung", {})
        self.nutzung_claude = p(n["claude"]) if n.get("claude") else None            # ratelimit_stand.json (Statuszeile von Claude Code)
        self.nutzung_apify = p(n["apify_schluessel"]) if n.get("apify_schluessel") else None   # Datei mit dem Apify-Schluessel (nur lesend genutzt)
        self.nutzung_codex = p(n["codex"]) if n.get("codex") else None               # Ordner der Codex-Sitzungen (nur rate_limits wird gelesen)
        # Sparmodus: nur diese Datei wird geschrieben (an, wege, bis); wer sie liest (Starter, Board-Lauf), richtet sich danach.
        self.sparmodus_datei = p(n.get("sparmodus") or self.zustand / "sparmodus.json")
        self.nutzung_verlauf = self.zustand / "nutzung_verlauf.json"
        # Knopf "Bild (Nano Banana)" an jeder Karte (nur im Live-Modus): skript erzeugt das Bild und haengt es an die Karte.
        bi = d.get("bild", {})
        self.bild_skript = p(bi["skript"]) if bi.get("skript") else None
        self.bild_sitzung = {str(x).lower() for x in bi.get("sitzung_projekte", [])}      # diese Projekte nie ueber die Schnittstelle
        if self.bild_skript and not (self.quelle and self.anhaenge):
            self.bild_skript = None
            self.warnungen.append("[bild] geht nur im Live-Modus ([quelle]) mit Anhaengen, der Knopf bleibt aus")
        self.waechter = bool(b.get("waechter", False))
        self.waechter_datei = p(b.get("waechter_datei") or self.zustand / "fertig.log")

    def _zahl(self, abschnitt, name, standard, kleinst, groesst):
        """Ganze Zahl aus der Einstellungsdatei; Unsinn (Text, Komma, zu klein oder gross) ergibt den Standard plus Warnung."""
        if name not in abschnitt:
            return standard
        w = abschnitt[name]
        if isinstance(w, bool) or not isinstance(w, int) or not (kleinst <= w <= groesst):
            self.warnungen.append("[archiv] %s = %r ist ungueltig (erlaubt: ganze Zahl %d bis %d), es gilt %d"
                                  % (name, w, kleinst, groesst, standard))
            return standard
        return w

    @property
    def ki_namen(self):
        return [k["name"] for k in self.kis] + ([self.assistent] if self.assistent else [])

    def neue_datei(self):
        kopf = ["# " + self.datei.stem, "",
                "> Board-Datei der Board-Maske. Jede Aufgabe ist eine Zeile, eingerückte Zeilen darunter gehören dazu."]
        if self.personen or self.ki_namen:
            kopf.append("> Namen: " + ", ".join(self.personen + self.ki_namen))
        if self.projekte:
            kopf.append("> Projekte: " + ", ".join(self.projekte))
        self.datei.parent.mkdir(parents=True, exist_ok=True)
        bf.speichern(self.datei, kopf, [], {s: [] for s in bf.STATUS})


def art_von(name):
    end = name.rsplit(".", 1)[-1].lower()
    if end in BILDER:
        return "bild"
    return {"pdf": "pdf", "html": "html", "htm": "html", "mp4": "video", "webm": "video", "mov": "video",
            "mp3": "audio", "m4a": "audio", "wav": "audio", "txt": "text", "md": "text"}.get(end, "datei")


def anhaenge_von(cfg, e):
    """Anhang-Zeilen der Notiz als Liste; n ist die laufende Nummer."""
    out = []
    for z in e["notiz"].split("\n"):
        m = ANHANG_RE.match(z)
        if not m or not cfg.anhaenge:
            continue
        datei = cfg.anhaenge / m.group(2) / m.group(3)
        if datei.resolve().parent.parent != cfg.anhaenge:
            continue
        st = datei.stat() if datei.is_file() else None
        out.append({"n": len(out) + 1, "name": m.group(3), "titel": "", "art": art_von(m.group(3)),
                    "groesse": st.st_size if st else 0, "von": (m.group(4) or "").split(" ")[0],
                    "zeit": datetime.fromtimestamp(st.st_mtime).strftime("%Y-%m-%d %H:%M") if st else "",
                    "url": "/ordner/" + m.group(2) + "/" + m.group(3), "alt": False, "zeile": z})
    return out


def quelle_fehler(quelle):
    """None, wenn die Datei angehaengt werden darf. Der Temp-Ordner liegt unter AppData und zaehlt ab dort."""
    teile = [t.lower() for t in quelle.parts]
    temp = [t.lower() for t in Path(tempfile.gettempdir()).resolve().parts]
    if teile[:len(temp)] == temp:
        teile = teile[len(temp):]
    if set(teile[:-1]) & QUELLEN_SPERRE:
        return "Aus diesem Ordner (Zugangsdaten, Programmeinstellungen) wird nichts angehängt"
    if NAME_SPERRE.search(quelle.name):
        return "Der Dateiname klingt nach Zugangsdaten, so etwas wird nicht angehängt"
    return None


def frage_von(cfg, e):
    """(fuer_dich, frage, empfehlung): letzte Stand-Zeile beginnt mit BRAUCHT <Person>."""
    staende = [m.group(1) for m in (STAND_RE.match(z) for z in e["notiz"].split("\n")) if m]
    if not staende or not cfg.personen or e["status"] in bf.ZU:
        return False, "", ""
    namen = "|".join(re.escape(n) for n in cfg.personen)
    if not re.match(r"(?i)[*_]*braucht (%s)\b" % namen, staende[-1]):
        return False, "", ""
    frage, _, empfehlung = staende[-1].partition("Empfehlung:")
    return True, frage.strip(), empfehlung.strip()


_NUTZ = {"apify": (0.0, None)}
CLAUDE_MAX_ALTER_MIN = 45
APIFY_PAUSE_S = 600


def nutzung_claude(datei, jetzt=None):
    """Zwei Fenster aus ratelimit_stand.json. Fenster nach dem Ruecksetzen: 0 Prozent.
    Messwert aelter als 45 Min: bleibt sichtbar, aber alt=True (die Maske zeigt die Uhrzeit der Messung, kein Soll, keine Prognose)."""
    jetzt = jetzt or time.time()
    q = {"name": "Claude", "bekannt": False, "zeilen": [], "alter_min": None, "gemessen": None, "alt": False}
    try:
        d = json.loads(Path(datei).read_text(encoding="utf-8"))
        gemessen = int(d["gemessen_epoch"])
        alter = (jetzt - gemessen) / 60
    except (OSError, ValueError, KeyError, TypeError):
        return q
    q.update(alter_min=round(alter), gemessen=gemessen, alt=alter > CLAUDE_MAX_ALTER_MIN)
    for schluessel, label in (("five_hour", "5 Std"), ("seven_day", "Woche")):
        w = d.get(schluessel)
        if not isinstance(w, dict) or w.get("prozent") is None:
            if schluessel == "five_hour":           # Claude Code laesst das Fenster nach dem Ruecksetzen weg
                q["zeilen"].append({"label": label, "prozent": 0, "bis": None})
            continue
        bis = w.get("resets_at")
        q["zeilen"].append({"label": label, "prozent": 0 if bis and bis < jetzt else round(float(w["prozent"])), "bis": bis})
    q["bekannt"] = bool(q["zeilen"])
    return q


def nutzung_apify(schluessel_datei, jetzt=None):
    """Monatsverbrauch bei Apify (GET /v2/users/me/limits), hoechstens alle 10 Minuten; Fehler = unbekannt."""
    jetzt = jetzt or time.time()
    zeit, alt = _NUTZ["apify"]
    if alt is not None and jetzt - zeit < APIFY_PAUSE_S:
        return alt
    q = {"name": "Apify", "bekannt": False, "zeilen": [], "alter_min": None}
    try:
        schluessel = Path(schluessel_datei).read_text(encoding="utf-8").strip()
        anfrage = urllib.request.Request("https://api.apify.com/v2/users/me/limits", headers={"Authorization": "Bearer " + schluessel})
        with urllib.request.urlopen(anfrage, timeout=8) as r:
            d = json.loads(r.read().decode("utf-8"))["data"]
        grenze, ist = float(d["limits"]["maxMonthlyUsageUsd"]), float(d["current"]["monthlyUsageUsd"])
        ende = d["monthlyUsageCycle"]["endAt"]
        bis = int(datetime.fromisoformat(ende.replace("Z", "+00:00")).timestamp())
        q.update(bekannt=grenze > 0, alter_min=0, zeilen=[{"label": "Monat", "prozent": round(100 * ist / grenze) if grenze else 0, "bis": bis,
                                                          "text": "%.2f / %.0f $" % (ist, grenze)}])
    except (OSError, ValueError, KeyError, TypeError):
        pass
    _NUTZ["apify"] = (jetzt, q)
    return q


VERLAUF_TAGE = 8
VERLAUF_ABSTAND_S = 240
_VERLAUF_SPERRE = threading.Lock()


def verlauf_merken(c, jetzt=None):
    """Haengt den aktuellen Messwert an nutzung_verlauf.json (Tempo-Prognose): hoechstens alle 4 Minuten, 8 Tage lang."""
    jetzt = jetzt or time.time()
    try:
        d = json.loads(Path(c.nutzung_claude).read_text(encoding="utf-8"))
        if jetzt - float(d["gemessen_epoch"]) > CLAUDE_MAX_ALTER_MIN * 60:
            return
        f5, f7 = d.get("five_hour") or {}, d.get("seven_day") or {}
        zeile = [int(d["gemessen_epoch"]), f5.get("prozent"), f5.get("resets_at"), f7.get("prozent"), f7.get("resets_at")]
    except (OSError, ValueError, KeyError, TypeError):
        return
    with _VERLAUF_SPERRE:
        try:
            alt = json.loads(c.nutzung_verlauf.read_text(encoding="utf-8"))
            assert isinstance(alt, list)
        except (OSError, ValueError, AssertionError):
            alt = []
        if alt and alt[-1][0] >= zeile[0]:
            return                                       # derselbe Messwert noch einmal
        if alt and zeile[0] - alt[-1][0] < VERLAUF_ABSTAND_S and alt[-1][2] == zeile[2]:
            return
        alt = [z for z in alt if z[0] > jetzt - VERLAUF_TAGE * 86400] + [zeile]
        c.zustand.mkdir(parents=True, exist_ok=True)
        tmp = c.nutzung_verlauf.with_name(c.nutzung_verlauf.name + ".%d.tmp" % os.getpid())
        tmp.write_text(json.dumps(alt), encoding="utf-8")
        os.replace(tmp, c.nutzung_verlauf)


def prognose(verlauf, spalte, bis, prozent, jetzt, fenster_s):
    """Wann waere das Fenster bei jetzigem Tempo voll? Rueckgabe: (text, epoch|None). Tempo = Anstieg der letzten Messwerte
    im selben Fenster (5 Std: letzte 60 Min, Woche: letzte 24 Std), mindestens 2 Messwerte mit 10 Min Abstand."""
    if bis is None:
        return "", None
    rueck = 3600 if fenster_s <= 6 * 3600 else 86400
    punkte = [(z[0], z[spalte]) for z in verlauf if z[spalte] is not None and z[spalte + 1] == bis and z[0] >= jetzt - rueck]
    if len(punkte) < 2 or punkte[-1][0] - punkte[0][0] < 600:
        return "Prognose braucht noch Messwerte", None
    (t0, p0), (t1, p1) = punkte[0], punkte[-1]
    tempo = (p1 - p0) / (t1 - t0)                       # Prozentpunkte je Sekunde
    if tempo <= 0:
        return "reicht bis Reset", None
    voll = t1 + (100 - p1) / tempo
    if voll >= bis:
        return "reicht bis Reset", None
    return "voll ca. " + time.strftime("%H:%M" if voll - jetzt < 20 * 3600 else "%a %d.%m. %H:%M", time.localtime(voll)), int(voll)


def sparmodus_lesen(c, jetzt=None):
    jetzt = jetzt or time.time()
    try:
        d = json.loads(c.sparmodus_datei.read_text(encoding="utf-8"))
        if d.get("an") and float(d.get("bis") or 0) > jetzt:
            return {"an": True, "wege": [w for w in d.get("wege", []) if w in SPAR_WEGE], "bis": int(d["bis"]), "seit": d.get("seit")}
    except (OSError, ValueError, TypeError, AttributeError):
        pass
    return {"an": False, "wege": [], "bis": None}


SPAR_WEGE = ("zurueckstellen", "modell", "effort")


def sparmodus_schreiben(c, daten, jetzt=None):
    """an=True: wege (Teilmenge von SPAR_WEGE) und bis ("5h" oder "woche" = Reset-Zeit des Fensters). Schreibt NUR sparmodus.json."""
    jetzt = jetzt or time.time()
    if daten.get("an") is not True:
        neu = {"an": False, "wege": [], "bis": None, "seit": None, "geaendert": time.strftime("%Y-%m-%d %H:%M:%S", time.localtime(jetzt))}
    else:
        wege = [w for w in SPAR_WEGE if w in (daten.get("wege") or [])]
        if not wege:
            raise ValueError("kein Weg gewaehlt")
        q = nutzung_claude(c.nutzung_claude) if c.nutzung_claude else {"zeilen": []}
        z = {"5h": "5 Std", "woche": "Woche"}.get(daten.get("bis", "5h"))
        bis = next((t["bis"] for t in q["zeilen"] if t["label"] == z and t.get("bis")), None)
        if not q.get("bekannt") or q["alt"] or not bis or bis <= jetzt:
            raise ValueError("Reset-Zeit unbekannt (kein frischer Messwert)")
        neu = {"an": True, "wege": wege, "bis": int(bis), "bis_text": time.strftime("%d.%m. %H:%M", time.localtime(bis)),
               "seit": time.strftime("%Y-%m-%d %H:%M:%S", time.localtime(jetzt))}
    c.zustand.mkdir(parents=True, exist_ok=True)
    tmp = c.sparmodus_datei.with_name(c.sparmodus_datei.name + ".%d.tmp" % os.getpid())
    tmp.write_text(json.dumps(neu, ensure_ascii=False, indent=1), encoding="utf-8")
    os.replace(tmp, c.sparmodus_datei)
    return sparmodus_lesen(c, jetzt)


_CODEX = {}   # Sitzungsdatei -> (Aenderungszeit, Groesse, letzter Messwert)


def codex_messung(datei):
    """Letzter Stand einer Codex-Sitzungsdatei: (Zeitpunkt, rate_limits) oder None.
    Gelesen werden nur Zeitstempel und das Feld payload.rate_limits, nie Inhalte der Sitzung."""
    treffer = None
    try:
        with open(datei, "rb") as f:
            for roh in f:
                if b'"rate_limits"' not in roh:
                    continue
                try:
                    z = json.loads(roh)
                    rl = z["payload"]["rate_limits"]
                    if rl.get("limit_id", "codex") != "codex" or not (rl.get("primary") or rl.get("secondary")):
                        continue
                    treffer = (int(datetime.fromisoformat(z["timestamp"].replace("Z", "+00:00")).timestamp()), rl)
                except (ValueError, KeyError, TypeError, AttributeError):
                    continue
    except OSError:
        return None
    return treffer


def nutzung_codex(ordner, jetzt=None):
    """Zwei Codex-Fenster aus den Sitzungsdateien (~/.codex/sessions). None ohne Messwert: dann keine Codex-Gruppe.
    Codex laeuft selten: der letzte Wert bleibt mit seiner Uhrzeit stehen, nach dem Ruecksetzen 0 Prozent.
    soll=True: die Maske zeigt den Sollmarker auch bei altem Wert (er aendert sich nur, wenn Codex laeuft)."""
    jetzt = jetzt or time.time()
    try:
        dateien = sorted(((f.stat(), f) for f in Path(ordner).rglob("*.jsonl")), key=lambda x: x[0].st_mtime, reverse=True)
    except OSError:
        return None
    beste = None
    for st, f in dateien[:40]:
        if beste and st.st_mtime < beste[0]:      # aeltere Dateien koennen keinen neueren Messwert enthalten
            break
        alt = _CODEX.get(f)
        if not alt or alt[:2] != (st.st_mtime_ns, st.st_size):
            alt = _CODEX[f] = (st.st_mtime_ns, st.st_size, codex_messung(f))
        if alt[2] and (not beste or alt[2][0] > beste[0]):
            beste = alt[2]
    if not beste:
        return None
    gemessen, rl = beste
    zeilen = {}
    for w in (rl.get("primary"), rl.get("secondary")):
        try:
            label = {300: "5 Std", 10080: "Woche"}[w["window_minutes"]]
            bis = int(w["resets_at"]) if w.get("resets_at") else None
            zeilen[label] = {"label": label, "prozent": 0 if bis and bis < jetzt else round(float(w["used_percent"])), "bis": bis}
        except (ValueError, KeyError, TypeError):
            continue
    if not zeilen:
        return None
    alter = (jetzt - gemessen) / 60
    return {"name": "Codex", "bekannt": True, "zeilen": [zeilen[n] for n in ("5 Std", "Woche") if n in zeilen],
            "alter_min": round(alter), "gemessen": gemessen, "alt": alter > CLAUDE_MAX_ALTER_MIN, "soll": True}


def nutzung_stand(c):
    quellen = []
    if c.nutzung_claude:
        q = nutzung_claude(c.nutzung_claude)
        if q["bekannt"] and not q["alt"]:
            verlauf_merken(c)
            try:
                verlauf = json.loads(c.nutzung_verlauf.read_text(encoding="utf-8"))
            except (OSError, ValueError):
                verlauf = []
            jetzt = time.time()
            for z in q["zeilen"]:
                spalte, dauer = (1, 5 * 3600) if z["label"] == "5 Std" else (3, 7 * 86400)
                z["prognose"], z["voll"] = prognose(verlauf, spalte, z.get("bis"), z["prozent"], jetzt, dauer)
        quellen.append(q)
    codex = nutzung_codex(c.nutzung_codex) if c.nutzung_codex else None      # nur Anzeige: kein Verlauf, kein Sparmodus
    if codex:
        quellen.append(codex)
    if c.nutzung_apify:
        quellen.append(nutzung_apify(c.nutzung_apify))
    return {"quellen": quellen, "sparmodus": sparmodus_lesen(c), "sparen_moeglich": bool(c.nutzung_claude)}


def eintrag_aussen(cfg, e):
    fuer, frage, empfehlung = frage_von(cfg, e)
    anh = [{k: v for k, v in a.items() if k != "zeile"} for a in anhaenge_von(cfg, e)]
    return dict(e, anhaenge=anh, fuer_dich=fuer, frage=frage, empfehlung=empfehlung)


def ordner_fuer(cfg, e):
    """Vorhandener Ordner mit der Kennung, sonst JJJJMMTT_titel_id (wie die Maske)."""
    if cfg.anhaenge.is_dir():
        da = [d.name for d in cfg.anhaenge.iterdir()
              if d.is_dir() and ORDNERNAME_RE.match(d.name) and (d.name == e["id"] or d.name.endswith("_" + e["id"]))]
        if da:
            return sorted(da, key=len, reverse=True)[0]
    t = e["text"].lower()
    for a, b in (("ä", "ae"), ("ö", "oe"), ("ü", "ue"), ("ß", "ss")):
        t = t.replace(a, b)
    t = re.sub(r"[^a-z0-9]+", "-", t).strip("-")[:40].strip("-")
    return (e["seit"] or date.today().isoformat()).replace("-", "") + "_" + t + "_" + e["id"]


# ---------------------------------------------------------------- Ereignisse fuer den Wecker

LEISE = {"verschoben", "stern", "geloescht", "archiviert"}


def ereignisse(alt, neu):
    """Was sich durch ein Speichern in der Maske geaendert hat (also durch einen Menschen)."""
    def lesen(daten):
        kopf, eintraege, _ = bf.lesen_text(daten.decode("utf-8", "replace"))
        return kopf, {e["id"]: e for e in eintraege if e["id"]}
    (kopf_a, a), (kopf_n, n) = lesen(alt), lesen(neu)
    out = []
    for i, e in n.items():
        v = a.get(i)
        if v is None:
            out.append((i, "neu", e["text"]))
            continue
        if v["status"] != e["status"]:
            out.append((i, "haken" if e["status"] == "Erledigt" else "status", e["status"] + ": " + e["text"]))
        elif v["zuletzt"] != e["zuletzt"]:
            out.append((i, "haken", e["text"]))
        for feld in ("text", "beschreibung", "wer", "allein", "frist", "projekt"):
            if v[feld] != e[feld]:
                out.append((i, feld, str(e[feld])[:300]))
        if v["notiz"] != e["notiz"]:
            dazu = [z for z in e["notiz"].split("\n") if z not in v["notiz"].split("\n")]
            if dazu:
                out.append((i, "notiz", " / ".join(dazu)[:600]))
        if v["ab"] != e["ab"] and v["zuletzt"] == e["zuletzt"]:
            out.append((i, "verschoben", e["ab"]))
        if v["fokus"] != e["fokus"]:
            out.append((i, "stern", e["fokus"]))
    out += [(i, "geloescht", v["text"]) for i, v in a.items() if i not in n]
    # "Kurz an Claude": neue Zeilen unter "### An Claude" im Kopf
    if "### An Claude" in kopf_n:
        dazu = [z for z in kopf_n[kopf_n.index("### An Claude") + 1:] if z.startswith("- ") and z not in kopf_a]
        out += [("", "kurz", z[2:][:600]) for z in dazu]
    return out


# ---------------------------------------------------------------- Weiterleitung an ein zweites Board (optional)
# [weiterleitung] url = "http://127.0.0.1:8765": "Kurz an Claude" und "Inbox durchsehen" aus dieser Maske gehen dort an
# /api/kurz bzw. /api/inbox, "Assistent neu starten" an /api/assistent; Claudes Antworten kommen alle 20 Sekunden
# zurueck unter die Kurznachricht. Die Maske selbst spricht nie mit dem zweiten Board, nur dieser Dienst.

KURZ_ZEILE = re.compile(r"^(\d{4}-\d{2}-\d{2} \d{2}:\d{2}) ([^:]{1,40}): (.*?)(?: karte:\^?([0-9a-z]{4,12}))? \^(k[0-9a-f]{6})\s*$")
INBOX_ZEICHEN = "\U0001F4E5 Inbox durchsehen"
WEITER_SPERRE = threading.Lock()


def weiter_aufruf(c, pfad, daten=None):
    """(Status, Antwort) vom zweiten Board; Fehler kommen als Status 0 und Text zurueck."""
    import urllib.error
    import urllib.request
    anfrage = urllib.request.Request(c.weiter + pfad, headers={"Content-Type": "application/json"},
                                     data=None if daten is None else json.dumps(daten, ensure_ascii=False).encode("utf-8"))
    try:
        with urllib.request.urlopen(anfrage, timeout=10) as r:
            return r.status, json.loads(r.read().decode("utf-8") or "{}")
    except urllib.error.HTTPError as f:
        try:
            return f.code, json.loads(f.read().decode("utf-8") or "{}")
        except ValueError:
            return f.code, {}
    except (OSError, ValueError) as f:
        return 0, {"fehler": str(f)}


def weiter_karte(c):
    return c.zustand / "weiterleitung.json"


def weiter_laden(c):
    try:
        return json.loads(weiter_karte(c).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}


def weiter_speichern(c, karte):
    c.zustand.mkdir(parents=True, exist_ok=True)
    bf.atomar(weiter_karte(c), json.dumps(karte, ensure_ascii=False, indent=1).encode("utf-8"))


def kurz_antwort_eintragen(c, kid, zeit, text):
    """Eine Antwort unter die Kurznachricht kid im Kopf der Board-Datei schreiben (Zeile "  Claude <Zeit>: Text")."""
    with basis.SPERRE:
        kopf, eintraege, frei, crlf = bf.laden(c.datei)
        i = next((n for n, z in enumerate(kopf) if z.startswith("- ") and z.endswith("^" + kid)), -1)
        if i < 0:
            return False
        j = i + 1
        while j < len(kopf) and kopf[j].startswith(" ") and kopf[j].strip():
            j += 1
        zeilen = [s for s in text.split("\n")]
        neu = ["  Claude %s: %s" % (zeit, zeilen[0].strip())] + ["  " + s.strip() for s in zeilen[1:] if s.strip()]
        kopf[j:j] = neu
        bf.speichern(c.datei, kopf, eintraege, frei, crlf)
    return True


def weiter_kurz(c, alt, neu):
    """Neue Kurznachrichten aus dem Kopf (nach einem Speichern in der Maske) ans zweite Board geben."""
    def kopf_von(daten):
        return bf.lesen_text(daten.decode("utf-8", "replace"))[0]
    ka, kn = kopf_von(alt), kopf_von(neu)
    if "### An Claude" not in kn:
        return
    dazu = [z[2:] for z in kn[kn.index("### An Claude") + 1:] if z.startswith("- ") and z not in ka]
    for z in dazu:
        m = KURZ_ZEILE.match(z)
        if m:
            threading.Thread(target=weiter_eine, args=(c,) + m.groups()[1:], daemon=True).start()


def weiter_roh(c, pfad, kopf, daten):
    """Rohe Daten (Datei) ans zweite Board: (Status, Antwort), Fehler als Status 0."""
    import urllib.error
    import urllib.request
    anfrage = urllib.request.Request(c.weiter + pfad, data=daten, headers=dict(kopf, **{"Content-Type": "application/octet-stream"}))
    try:
        with urllib.request.urlopen(anfrage, timeout=120) as r:
            return r.status, json.loads(r.read().decode("utf-8") or "{}")
    except urllib.error.HTTPError as f:
        try:
            return f.code, json.loads(f.read().decode("utf-8") or "{}")
        except ValueError:
            return f.code, {}
    except (OSError, ValueError) as f:
        return 0, {"fehler": str(f)}


def karte_vermerk(c, kid, text):
    """Eine Zeile unter die Notiz der Karte kid schreiben (hier: Weiterleitung ist gescheitert)."""
    with basis.SPERRE:
        kopf, eintraege, frei, crlf = bf.laden(c.datei)
        e = next((x for x in eintraege if x["id"] == kid), None)
        if not e:
            return
        e["notiz"] = (e["notiz"] + "\n" if e["notiz"] else "") + "Board-Maske v2 %s: %s" % (time.strftime("%d.%m. %H:%M"), text)
        bf.speichern(c.datei, kopf, eintraege, frei, crlf)


NOTIZ_ZEILE = re.compile(r"^\s*(\S+) \d\d\.\d\d\. \d\d:\d\d \(Board(, Notiz)?\):\s*(.*)$")
LISTE_ZEILE = re.compile(r"^[A-Z]{0,2}\d{1,3}\s")


def weiter_notiz(c, kid, nur_notiz, text):
    """Notiz oder Antwort aus der Maske an die gleiche Karte im zweiten Board: /api/antwort (Passt oder Senden)."""
    t = text.strip()
    if nur_notiz:
        art, tx = "senden", t
    elif re.match(r"Passt\b", t):
        art, tx = "passt", re.sub(r"^Passt\.?\s*", "", t)
    elif LISTE_ZEILE.match(t):
        art, tx = "senden", t
    else:                              # "Wieder offen ..." und Verwandtes sind Vermerke der Maske, keine Nachricht
        return
    status, antwort = weiter_aufruf(c, "/api/antwort", {"id": kid, "art": art, "text": tx})
    if status != 200:
        karte_vermerk(c, kid, "Nicht ans echte Board weitergegeben: %s" % (antwort.get("fehler") or "keine Verbindung"))


def weiter_datei(c, kid, ordner, name):
    """Anhang aus der Maske an die gleiche Karte im zweiten Board: /api/anhang mit dem Dateiinhalt."""
    datei = c.anhaenge / ordner / name
    try:
        if datei.resolve().parent.parent != c.anhaenge.resolve():
            return
        daten = datei.read_bytes()
    except OSError:
        karte_vermerk(c, kid, "Anhang %s nicht ans echte Board weitergegeben: Datei nicht lesbar" % name)
        return
    status, antwort = weiter_roh(c, "/api/anhang?id=" + kid, {"X-Dateiname": quote(name)}, daten)
    if status != 200:
        karte_vermerk(c, kid, "Anhang %s nicht ans echte Board weitergegeben: %s" % (name, antwort.get("fehler") or "keine Verbindung"))


def weiter_karten(c, alt, neu):
    """Neue Notizen, Antworten und Anhaenge von Personen an Karten (nach einem Speichern in der Maske) ans zweite Board."""
    def lesen(daten):
        return {e["id"]: e for e in bf.lesen_text(daten.decode("utf-8", "replace"))[1] if e["id"]}
    a, n = lesen(alt), lesen(neu)
    for kid, e in n.items():
        v = a.get(kid)
        if v is None or v["notiz"] == e["notiz"]:
            continue
        vorher = v["notiz"].split("\n")
        for z in e["notiz"].split("\n"):
            if z in vorher:
                continue
            m = NOTIZ_ZEILE.match(z)
            if m and m.group(1) in c.personen:
                threading.Thread(target=weiter_notiz, args=(c, kid, bool(m.group(2)), m.group(3)), daemon=True).start()
                continue
            m = ANHANG_RE.match(z)
            if m and c.anhaenge and (m.group(4) or "").split(" ")[0] in c.personen:
                threading.Thread(target=weiter_datei, args=(c, kid, m.group(2), m.group(3)), daemon=True).start()


def weiter_eine(c, wer, text, karte, kid):
    zusatz = text[len(INBOX_ZEICHEN):].lstrip(": ").strip() if text.startswith(INBOX_ZEICHEN) else ""
    if text.startswith(INBOX_ZEICHEN) and not zusatz:
        status, antwort = weiter_aufruf(c, "/api/inbox", {})
    else:
        gesamt = "(Board-Maske v2, %s) %s%s" % (wer, text, " [Karte ^%s]" % karte if karte else "")
        status, antwort = weiter_aufruf(c, "/api/kurz", {"text": gesamt, "bezug": ""})
    with WEITER_SPERRE:
        karte_ = weiter_laden(c)
        if status == 200 and antwort.get("id"):
            karte_[kid] = {"echt": antwort["id"], "antwort_t": ""}
            weiter_speichern(c, karte_)
            return
    grund = antwort.get("fehler") or "keine Verbindung zum Board"
    kurz_antwort_eintragen(c, kid, time.strftime("%Y-%m-%d %H:%M"), "Nicht angekommen: %s" % grund)


def weiter_abgleich(c):
    """Antworten des zweiten Boards zurueck unter die Kurznachrichten dieser Maske holen."""
    with WEITER_SPERRE:
        karte = weiter_laden(c)
    if not karte:
        return
    status, daten = weiter_aufruf(c, "/api/daten")
    if status != 200:
        return
    echt = {x.get("id"): x for x in daten.get("kurz", [])}
    geaendert = False
    for kid, m in karte.items():
        x = echt.get(m.get("echt"))
        if x and x.get("antwort") and x.get("antwort_t", "") != m.get("antwort_t", ""):
            if kurz_antwort_eintragen(c, kid, x["antwort_t"], x["antwort"]):
                m["antwort_t"] = x["antwort_t"]
                geaendert = True
    if geaendert:
        with WEITER_SPERRE:
            weiter_speichern(c, karte)


def weiter_schleife(c):
    while True:
        time.sleep(20)
        try:
            weiter_abgleich(c)
        except Exception as fehler:
            sys.stderr.write("Abgleich mit dem zweiten Board: %s\n" % type(fehler).__name__)


# ------------------------------------------------------------ Bild-Knopf
# Zwei Wege: "api" (das Skript hat einen Schluessel, das Bild ist nach Sekunden an der Karte und kostet etwas) und
# "sitzung" (Kurznachricht an das echte Board, eine KI-Sitzung erzeugt das Bild kostenlos im Browser). Welcher gilt, sagt
# "skript bereit" als JSON {bereit, preise, monat, grenze, grund}. Die Maske zeigt den Weg vor dem Absenden und schickt ihn mit.
BILD_FORMATE = ("1:1", "9:16", "16:9", "3:4", "4:3", "2:3", "3:2", "4:5", "5:4", "21:9")
BILD_GROESSEN = ("1K", "2K", "4K")
BILD_VORLAGEN = ("png", "jpg", "jpeg", "webp")
BILD_TEXT_MAX, BILD_ZEIT, BILD_ZUGLEICH = 1200, 420, 2
BILD_SPERRE = threading.Lock()
BILD_LAEUFE = {}         # Karten-id -> {"laeuft", "weg", "zeit", "fehler", "schluessel", "um"}


def bild_skript(c, argumente, zeit):
    """(Rueckgabewert, Ausgabe, Fehlertext) des Skripts, nie ueber eine Shell; Anhaenge gehen an das echte Board dieses Dienstes."""
    umgebung = dict(os.environ, PYTHONUTF8="1", PYTHONIOENCODING="utf-8", BOARD_BASIS_LOKAL=c.quelle)
    try:
        r = subprocess.run([sys.executable, str(c.bild_skript)] + argumente, capture_output=True, stdin=subprocess.DEVNULL, timeout=zeit,
                           env=umgebung, cwd=str(c.bild_skript.parent), creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
    except subprocess.TimeoutExpired:
        return -1, "", "Das hat zu lange gedauert."
    except OSError as f:
        return -1, "", "Das Bild-Skript startet nicht (%s)." % (f.strerror or type(f).__name__)
    return r.returncode, r.stdout.decode("utf-8", "replace"), r.stderr.decode("utf-8", "replace")


def bild_bereit(c, projekt):
    """{weg, preise, monat, grenze, grund}; ohne klares Ja des Skripts immer der kostenlose Weg."""
    if projekt.lower() in c.bild_sitzung:
        return {"weg": "sitzung", "grund": ""}
    status, aus, _ = bild_skript(c, ["bereit"], 20)
    try:
        d = json.loads(aus) if status == 0 else {}
        assert isinstance(d, dict)
    except (ValueError, AssertionError):
        d = {}
    if d.get("bereit") is not True:
        return {"weg": "sitzung", "grund": str(d.get("grund", ""))[:120]}
    return {"weg": "api", "preise": d.get("preise") or {}, "monat": d.get("monat", 0), "grenze": d.get("grenze", 0), "grund": ""}


def bild_pruefen(daten, kid):
    """Eingaben aus der Maske -> (text, vorlage oder "", format, groesse); ValueError mit Klartext."""
    text = str(daten.get("text") or "").replace("\r\n", "\n").strip()
    if len(text) < 3:
        raise ValueError("Erst beschreiben, was auf dem Bild sein soll.")
    if len(text) > BILD_TEXT_MAX or "\0" in text:
        raise ValueError("Der Text ist zu lang (höchstens %d Zeichen)." % BILD_TEXT_MAX)
    form, groesse = str(daten.get("format") or "1:1"), str(daten.get("groesse") or "1K")
    if form not in BILD_FORMATE or groesse not in BILD_GROESSEN:
        raise ValueError("Format oder Größe gibt es nicht.")
    vorlage = str(daten.get("vorlage") or "")
    if vorlage:
        teile = vorlage.split("/")
        if len(teile) != 2 or board_quelle.karte_aus_ordner(teile[0]) != kid or teile[1].rsplit(".", 1)[-1].lower() not in BILD_VORLAGEN:
            raise ValueError("Diese Vorlage geht nicht (nur png, jpg oder webp dieser Karte).")
    return text, vorlage, form, groesse


def bild_erzeugen(c, kid, text, vorlage, form, groesse):
    """Hintergrund: Skript aufrufen, Ergebnis im Zustand merken. vorlage = (Name, Bytes) oder None."""
    ordner = c.zustand / "bilder"
    marke = "%s_%s" % (kid, time.strftime("%Y%m%d_%H%M%S"))
    fehler, vor = "", None
    try:
        ordner.mkdir(parents=True, exist_ok=True)
        ziel = ordner / ("bild_%s.png" % marke)
        # "=" und "--": ein Text, der mit "-" beginnt, bleibt Text und wird keine Option
        argumente = ["api", "--karte=" + kid, "--format=" + form, "--groesse=" + groesse, "--aus=" + str(ziel), "--titel=Bild (Nano Banana)"]
        if vorlage:
            vor = ordner / ("vorlage_%s.%s" % (marke, vorlage[0].rsplit(".", 1)[-1].lower()))
            vor.write_bytes(vorlage[1])
            argumente += ["--bild=" + str(vor), "--vergleich=" + str(ordner / ("vergleich_%s.html" % marke))]
        status, _, err = bild_skript(c, argumente + ["--", text], BILD_ZEIT)
        if status != 0:
            zeilen = [z.strip() for z in err.splitlines() if z.strip()]
            fehler = (zeilen[-1] if zeilen else "Das Bild-Skript ist abgebrochen.")[:300]
    except Exception as f:
        fehler = "Das ging schief (%s)." % type(f).__name__
    finally:
        try:
            if vor:
                vor.unlink(missing_ok=True)
        except OSError:
            pass
        with BILD_SPERRE:
            BILD_LAEUFE[kid].update(laeuft=False, fehler=fehler, zeit=time.strftime("%H:%M"))
        if fehler:
            print("Bild-Knopf ^%s: %s" % (kid, fehler), file=sys.stderr)


class Dienst(basis.Dienst):
    server_version = "BoardDienst/1"
    cfg = None
    api_netze = []

    # ------------------------------------------------------------ Zugang

    def erlaubt(self):
        if not super().erlaubt():
            return False
        if not self.cfg.schluessel or self.dieser_pc():
            return True
        keks = re.search(r"(?:^|;)\s*bm=([^;]+)", self.headers.get("Cookie") or "")
        return bool(keks) and hmac.compare_digest(unquote(keks.group(1)).encode(), self.cfg.schluessel.encode())

    def api_erlaubt(self):
        """Schnittstelle: nur dieser Rechner (oder api_netze) und nie aus einer Webseite heraus."""
        if not self.erlaubt() or self.headers.get("Origin") or self.headers.get("Sec-Fetch-Site"):
            return False
        ip = self.ip()
        return self.dieser_pc() or any(ip in n for n in self.api_netze if n.version == ip.version)

    def antwort(self, status, obj):
        self.senden(status, json.dumps(obj, ensure_ascii=False).encode("utf-8"), "application/json; charset=utf-8",
                    {"Connection": "close"} if self.command == "POST" else {})

    # ------------------------------------------------------------ Lesen

    def do_GET(self):
        teile = urlsplit(self.path)
        pfad, frage = teile.path, parse_qs(teile.query)
        k = frage.get("k", [""])[0]
        if k and self.cfg.schluessel and basis.Dienst.erlaubt(self):
            if not hmac.compare_digest(k.encode(), self.cfg.schluessel.encode()):
                return self.senden(403, b"falscher Schluessel\n")
            keks = "bm=%s; Path=/; Max-Age=31536000; HttpOnly; SameSite=Lax" % self.cfg.schluessel
            return self.senden(303, kopf={"Location": pfad, "Set-Cookie": keks})
        if pfad.startswith("/api/"):
            if not self.api_erlaubt():
                return self.senden(403, b"verboten\n")
            if self.cfg.quelle:
                return self.senden(404, b"Die Schnittstelle gibt es am echten Board (Adresse der Quelle), nicht hier\n")
            return self.api_lesen(pfad, frage)
        if not self.erlaubt():
            return self.senden(403, b"verboten: diese Adresse braucht den Link mit Schluessel\n")
        if pfad in ("/", "/index.html"):
            return self.seite()
        if pfad == "/nutzung":
            return self.antwort(200, nutzung_stand(self.cfg))
        if self.cfg.quelle and pfad == "/board.md":
            return self.quelle_lesen()
        if pfad == "/handy.html" and (self.cfg.seite / "handy.html").is_file():
            return self.senden(200, (self.cfg.seite / "handy.html").read_bytes(), "text/html; charset=utf-8")
        if pfad.startswith("/ansicht/") and self.cfg.anhaenge:
            return self.ansicht(unquote(pfad[len("/ansicht/"):]))
        if BILD_WEG.match(pfad) and self.cfg.bild_skript:
            return self.bild_stand(BILD_WEG.match(pfad).group(1))
        if pfad.startswith("/ordner/") and self.cfg.anhaenge:
            return self.ordner_lesen(unquote(pfad[len("/ordner/"):]), "liste" in frage)
        if pfad == "/archiv" and self.cfg.quelle:      # nur lesend, ?q=Worte oder ?id=Kennung, die Suche macht das echte Board
            q, kennung = (frage.get("q") or [""])[0].strip(), (frage.get("id") or [""])[0].strip()
            if not q and not kennung:
                return self.senden(404, b"Das Archiv liegt im echten Board: nur mit ?q=Worte oder ?id=Kennung durchsuchbar\n")
            try:
                return self.senden(200, self.quelle.archiv_md(q, kennung), "text/markdown; charset=utf-8")
            except board_quelle.QuelleFehler as f:
                return self.senden(f.status, (f.text + "\n").encode("utf-8"))
        if pfad == "/archiv":
            daten = self.cfg.archiv.read_bytes() if self.cfg.archiv.is_file() else None
            if daten is None:
                return self.senden(404, b"noch kein Archiv\n")
            return self.senden(200, daten, "text/markdown; charset=utf-8", {"ETag": basis.etag(daten)})
        return super().do_GET()

    def seite(self):
        c = self.cfg
        html = basis.seite_fuer_dienst((c.seite / "index.html").read_text(encoding="utf-8"), c.inbox if self.inbox else "")
        metas = {"board-personen": ", ".join(c.personen), "board-ki": ", ".join(c.ki_namen), "board-assistent": c.assistent,
                 "board-anhaenge": "1" if c.anhaenge else "", "board-weiter": "1" if (c.weiter or c.quelle) else "", "board-quelle": "1" if c.quelle else "", "board-nutzung": "1" if (c.nutzung_claude or c.nutzung_apify or c.nutzung_codex) else "",
                 "board-bild": "1" if c.bild_skript else "",
                 "board-archiv-erl": str(c.archiv_erl), "board-archiv-verw": str(c.archiv_verw), "board-archiv-tage": str(c.archiv_pruefen), "board-archiv": "auto" if c.archivieren else "lesen", "board-sprache": c.sprache}
        zusatz = "".join('<meta name="%s" content="%s">\n' % (n, escape(v, quote=True)) for n, v in metas.items() if v)
        html = html.replace("<head>", "<head>\n" + zusatz, 1)
        return self.senden(200, html.encode("utf-8"), "text/html; charset=utf-8")

    def unter_anhaengen(self, rel):
        teile = [t for t in rel.split("/") if t]
        if len(teile) > 2 or (teile and not ORDNERNAME_RE.match(teile[0])):
            return None
        if len(teile) == 2 and (teile[1] != basis.sicherer_name(teile[1])):
            return None
        return self.cfg.anhaenge.joinpath(*teile)

    def datei_aus(self, rel):
        """(Name, Bytes) einer Anhangsdatei: zuerst im Ordner dieses Dienstes, im Live-Modus sonst aus dem echten Board."""
        ziel = self.unter_anhaengen(rel)
        if ziel is not None and ziel.is_file() and ziel.resolve().parent.parent == self.cfg.anhaenge:
            return ziel.name, ziel.read_bytes()
        teile = [t for t in rel.split("/") if t]
        if ziel is not None and self.cfg.quelle and len(teile) == 2:
            try:
                status, inhalt = self.quelle.anhang_holen(teile[0], teile[1])
            except board_quelle.QuelleFehler:
                return None
            if status == 200:
                return teile[1], inhalt
        return None

    def ansicht(self, rel):
        gefunden = self.datei_aus(rel)
        if gefunden is None:
            return self.senden(404, b"nicht gefunden\n")
        titel, inhalt = gefunden
        typ = ANSICHT_TYPEN.get(Path(titel).suffix.lower())
        name = quote(titel)
        if typ is None:        # Unbekanntes wird nie angezeigt, nur geladen
            return self.senden(200, inhalt, "application/octet-stream",
                               {"Content-Disposition": "attachment; filename*=UTF-8''" + name, "Content-Security-Policy": "sandbox"})
        kopf = {"Content-Disposition": "inline; filename*=UTF-8''" + name}
        if typ.startswith(("text/html", "image/svg")):
            kopf["Content-Security-Policy"] = "sandbox allow-scripts"
        elif typ.startswith("image/"):     # Vorschaubilder der Karte nicht bei jedem Oeffnen neu holen
            kopf["Cache-Control"] = "private, max-age=600"
        return self.senden(200, inhalt, typ, kopf)

    def ordner_lesen(self, rel, liste):
        ziel = self.unter_anhaengen(rel)
        if ziel is None:
            return self.senden(404, b"nicht gefunden\n")
        if ziel.is_dir() or (self.cfg.quelle and liste and len([t for t in rel.split("/") if t]) == 1):
            if not liste:
                return self.senden(404, b"nicht gefunden\n")
            namen = {p.name: ("directory" if p.is_dir() else "file") for p in sorted(ziel.iterdir())} if ziel.is_dir() else {}
            if self.cfg.quelle:
                try:
                    namen.update({n: "file" for n in self.quelle.anhang_liste(rel.strip("/"))})
                except board_quelle.QuelleFehler:
                    pass
            return self.antwort(200, [{"name": n, "kind": k} for n, k in sorted(namen.items())])
        gefunden = self.datei_aus(rel)
        if gefunden is None:
            return self.senden(404, b"nicht gefunden\n")
        # Immer als Download: die Maske holt die Bytes und bestimmt den Typ selbst, HTML wird so nie ausgefuehrt.
        return self.senden(200, gefunden[1], "application/octet-stream",
                           {"Content-Disposition": "attachment", "Content-Security-Policy": "sandbox"})

    def api_lesen(self, pfad, frage):
        c = self.cfg
        if pfad == "/api/daten":
            with basis.SPERRE:
                kopf, eintraege, _, _ = bf.laden(c.datei)
                if bf.normalisieren(eintraege):
                    self.aendern_datei(lambda es: True)
                    kopf, eintraege, _, _ = bf.laden(c.datei)
            return self.antwort(200, {"status": bf.STATUS, "projekte": bf.kopf_liste(kopf, "Projekte") or c.projekte,
                                      "fokus_max": bf.FOKUS_MAX, "heute": date.today().isoformat(), "assistent": c.assistent,
                                      "personen": c.personen, "ki": c.ki_namen,
                                      "eintraege": [eintrag_aussen(c, e) for e in eintraege]})
        if pfad == "/api/archiv":
            eintraege = bf.laden(c.archiv)[1] if c.archiv.is_file() else []
            if frage.get("id"):
                eintraege = [e for e in eintraege if e["id"] == frage["id"][0].lstrip("^")]
            else:
                q = frage.get("q", [""])[0].lower().split()
                eintraege = [e for e in eintraege
                             if all(w in " ".join([e["text"], e["beschreibung"], e["notiz"], e["id"]]).lower() for w in q)][:50]
            return self.antwort(200, {"eintraege": [eintrag_aussen(c, e) for e in eintraege]})
        return self.senden(404, b"nicht gefunden\n")

    # ------------------------------------------------------------ Schreiben

    def geschrieben(self, alt, neu):
        if self.cfg.weiter:
            try:
                weiter_kurz(self.cfg, alt, neu)
                weiter_karten(self.cfg, alt, neu)
            except Exception as fehler:
                sys.stderr.write("Weiterleitung: %s\n" % type(fehler).__name__)
        if not self.cfg.wecker:
            return
        try:
            zeit = time.strftime("%Y-%m-%d %H:%M:%S")
            zeilen = [json.dumps({"t": zeit, "id": i, "art": art, "leise": art in LEISE, "text": text}, ensure_ascii=False)
                      for i, art, text in ereignisse(alt, neu)]
            if zeilen:
                self.cfg.zustand.mkdir(parents=True, exist_ok=True)
                with open(self.cfg.zustand / "ereignisse.jsonl", "a", encoding="utf-8", newline="\n") as f:
                    f.write("\n".join(zeilen) + "\n")
        except Exception as fehler:          # das Protokoll darf ein Speichern nie scheitern lassen
            sys.stderr.write("Ereignis nicht protokolliert: %s\n" % type(fehler).__name__)

    def quelle_lesen(self):
        try:
            daten, tag, neu = self.quelle.board_md_neu()
        except board_quelle.QuelleFehler as f:
            return self.senden(f.status, (f.text + "\n").encode("utf-8"))
        kopf = {"ETag": tag, "X-Board-Neu": neu}       # Neu aus dem echten Board (leer = nichts neu)
        if self.headers.get("If-None-Match") == tag:
            return self.senden(304, kopf=kopf)
        return self.senden(200, daten, "text/markdown; charset=utf-8", kopf)

    def quelle_schreiben(self):
        if not self.erlaubt() or not self.gleiche_herkunft():
            return self.senden(403, b"verboten\n")
        try:
            laenge = int(self.headers.get("Content-Length") or "-1")
        except ValueError:
            laenge = -1
        if laenge < 0 or laenge > basis.MAX_GROESSE:
            return self.senden(413, b"zu gross oder ohne Laenge\n")
        roh = self.rfile.read(laenge)
        try:
            neu = roh.decode("utf-8")
        except UnicodeDecodeError:
            return self.senden(400, b"kein UTF-8\n")
        Q = self.quelle
        with Q.sperre:
            try:
                aktuell = Q.board_md()[1]
                erwartet = self.headers.get("If-Match")
                alt = Q.basis_text(erwartet) if erwartet and erwartet != "*" else None
                if alt is None:
                    return self.senden(412, b"Der Stand ist veraltet, bitte neu laden\n", kopf={"ETag": aktuell})
                Q.uebersetzen(alt, neu)
                Q.stand_speichern(board_quelle.stand_aus(neu))
                Q.vergessen()
            except board_quelle.QuelleFehler as f:
                Q.vergessen()
                return self.senden(f.status, (f.text + "\n").encode("utf-8"))
        return self.senden(204, kopf={"ETag": basis.etag(roh)})

    def do_PUT(self):
        pfad = urlsplit(self.path).path
        if self.cfg.quelle and pfad == "/board.md":
            return self.quelle_schreiben()
        if not (pfad.startswith("/ordner/") or pfad == "/archiv"):
            return super().do_PUT()
        if not self.erlaubt() or not self.gleiche_herkunft():
            return self.senden(403, b"verboten\n")
        try:
            laenge = int(self.headers.get("Content-Length") or "-1")
        except ValueError:
            laenge = -1
        grenze = basis.MAX_GROESSE if pfad == "/archiv" else basis.MAX_INBOX
        if laenge < 0 or laenge > grenze:
            return self.senden(413, b"zu gross oder ohne Laenge\n")
        daten = self.rfile.read(laenge)
        if len(daten) != laenge:
            return self.senden(400, b"unvollstaendig\n")
        if pfad == "/archiv":
            if not self.cfg.archivieren:
                return self.senden(403, b"Archivieren ist ausgeschaltet\n")
            with basis.SPERRE:
                alt = self.cfg.archiv.read_bytes() if self.cfg.archiv.is_file() else b""
                if self.headers.get("If-Match") not in (basis.etag(alt), "*"):
                    return self.senden(412, b"Archiv wurde inzwischen geaendert\n")
                bf.atomar(self.cfg.archiv, daten)
            return self.senden(204, kopf={"ETag": basis.etag(daten)})
        ziel = self.unter_anhaengen(unquote(pfad[len("/ordner/"):])) if self.cfg.anhaenge else None
        if ziel is None or ziel.parent.parent != self.cfg.anhaenge:
            return self.senden(400, b"Pfad nicht erlaubt\n")
        with basis.SPERRE:
            if ziel.exists():
                return self.senden(409, b"gibt es schon\n")
            ziel.parent.mkdir(parents=True, exist_ok=True)
            bf.atomar(ziel, daten)
        return self.senden(201)

    def aendern_datei(self, tun):
        """Frisch lesen, aendern, speichern. tun(eintraege) liefert False, wenn nichts zu schreiben ist."""
        c = self.cfg
        with basis.SPERRE:
            kopf, eintraege, frei, crlf = bf.laden(c.datei)
            ergebnis = tun(eintraege)
            if ergebnis is not False:
                archiv = [e["id"] for e in bf.laden(c.archiv)[1]] if c.archiv.is_file() else []
                bf.normalisieren(eintraege, archiviert=archiv)
                bf.speichern(c.datei, kopf, eintraege, frei, crlf)
            return ergebnis

    def assistent_neu(self):
        """Aus der Maske: Assistent am zweiten Board neu starten (gleiche Herkunft, Schluessel-Cookie)."""
        if not (self.cfg.weiter or self.cfg.quelle) or not self.erlaubt() or not self.gleiche_herkunft(pflicht=True):
            return self.senden(403, b"verboten\n", kopf={"Connection": "close"})
        if self.cfg.quelle:
            try:
                status, antwort = self.quelle.assistent()
            except board_quelle.QuelleFehler as f:
                status, antwort = 502, {"fehler": f.text}
        else:
            status, antwort = weiter_aufruf(self.cfg, "/api/assistent", {})
        return self.antwort(200 if status == 200 else (status or 502), {"ok": status == 200, "fehler": antwort.get("fehler", "")})

    def sparmodus_setzen(self):
        """Aus der Maske: Sparmodus an/aus. Schreibt nur sparmodus.json (Einstellung [nutzung] sparmodus), sonst nichts."""
        if not self.cfg.nutzung_claude or not self.erlaubt() or not self.gleiche_herkunft(pflicht=True):
            return self.senden(403, b"verboten\n", kopf={"Connection": "close"})
        try:
            laenge = int(self.headers.get("Content-Length") or "-1")
            if not 0 <= laenge <= 4096:
                return self.senden(413, b"zu gross oder ohne Laenge\n", kopf={"Connection": "close"})
            daten = json.loads(self.rfile.read(laenge).decode("utf-8"))
            assert isinstance(daten, dict)
            neu = sparmodus_schreiben(self.cfg, daten)
        except (ValueError, AssertionError) as f:
            return self.antwort(400, {"ok": False, "fehler": str(f) or "kein JSON-Objekt"})
        except OSError as f:
            return self.antwort(503, {"ok": False, "fehler": f.strerror or "Datei nicht erreichbar"})
        return self.antwort(200, {"ok": True, "sparmodus": neu})

    def bild_karte(self, kid):
        return next((e for e in self.quelle.daten()["eintraege"] if e.get("id") == kid), None)

    def bild_stand(self, kid):
        """GET: laufender oder letzter Auftrag dieser Karte; mit ?weg=1 dazu, welcher Weg gilt und was er kostet."""
        try:
            karte = self.bild_karte(kid)
        except board_quelle.QuelleFehler as f:
            return self.antwort(f.status, {"ok": False, "fehler": f.text})
        if not karte:
            return self.antwort(404, {"ok": False, "fehler": "Karte nicht gefunden"})
        with BILD_SPERRE:
            alt = BILD_LAEUFE.get(kid) or {}
            zeigen = alt.get("laeuft") or time.time() - alt.get("um", 0) < 3600      # ein alter Fehler interessiert niemanden mehr
            lauf = {k: alt[k] for k in ("laeuft", "weg", "zeit", "fehler")} if alt and zeigen else None
        aus = {"ok": True, "lauf": lauf}
        if parse_qs(urlsplit(self.path).query).get("weg"):
            aus["bereit"] = bild_bereit(self.cfg, str(karte.get("projekt") or ""))
        return self.antwort(200, aus)

    def bild_auftrag(self, kid):
        """POST {text, vorlage, format, groesse, weg, wer}: Bild erzeugen (api) oder eine Sitzung beauftragen (sitzung)."""
        c = self.cfg
        if not c.bild_skript or not self.erlaubt() or not self.gleiche_herkunft(pflicht=True):
            return self.senden(403, b"verboten\n", kopf={"Connection": "close"})
        try:
            laenge = int(self.headers.get("Content-Length") or "-1")
            if not 0 <= laenge <= 16384:
                return self.senden(413, b"zu gross oder ohne Laenge\n", kopf={"Connection": "close"})
            daten = json.loads(self.rfile.read(laenge).decode("utf-8"))
            if not isinstance(daten, dict):
                raise ValueError("kein JSON-Objekt")
            text, vorlage, form, groesse = bild_pruefen(daten, kid)
        except ValueError as f:
            return self.antwort(400, {"ok": False, "fehler": "kein JSON-Objekt" if isinstance(f, (json.JSONDecodeError, UnicodeDecodeError)) else str(f)})
        schluessel = json.dumps([text, vorlage, form, groesse])
        with BILD_SPERRE:
            alt = BILD_LAEUFE.get(kid) or {}
            if alt.get("laeuft"):
                return self.antwort(409, {"ok": False, "fehler": "An dieser Karte entsteht gerade schon ein Bild."})
            if alt.get("weg") == "sitzung" and not alt.get("fehler") and alt.get("schluessel") == schluessel and time.time() - alt.get("um", 0) < 600:
                return self.antwort(409, {"ok": False, "fehler": "Genau dieses Bild ist schon beauftragt."})
            if sum(1 for x in BILD_LAEUFE.values() if x["laeuft"]) >= BILD_ZUGLEICH:
                return self.antwort(429, {"ok": False, "fehler": "Es entstehen gerade schon %d Bilder, bitte kurz warten." % BILD_ZUGLEICH})
            lauf = BILD_LAEUFE[kid] = {"laeuft": True, "weg": "", "zeit": time.strftime("%H:%M"), "fehler": "", "schluessel": schluessel, "um": time.time()}

        def ende(status, fehler, **mehr):
            with BILD_SPERRE:
                lauf.update(laeuft=False, fehler=fehler)
            return self.antwort(status, dict({"ok": not fehler}, **(dict(mehr, fehler=fehler) if fehler else mehr)))
        try:
            karte = self.bild_karte(kid)
            if not karte:
                return ende(404, "Karte nicht gefunden")
            bereit = bild_bereit(c, str(karte.get("projekt") or ""))
            if bereit["weg"] != daten.get("weg"):      # nie etwas kosten lassen, was die Maske anders angekuendigt hat
                return ende(409, "Der Weg hat sich geändert, bitte den Hinweis lesen und nochmal senden.", bereit=bereit)
            datei = self.datei_aus(vorlage) if vorlage else None
            if vorlage and datei is None:
                return ende(404, "Die Vorlage ist nicht mehr da.")
            lauf["weg"] = bereit["weg"]
            if bereit["weg"] == "api":
                threading.Thread(target=bild_erzeugen, args=(c, kid, text, datei, form, groesse), daemon=True).start()
                return self.antwort(200, {"ok": True, "weg": "api"})
            wer = str(daten.get("wer") or "")
            auftrag = ("Bild-Knopf an ^%s%s: Bitte eine Sitzung starten, die dieses Bild mit Nano Banana kostenlos in Google Flow macht "
                       "(nicht über die Schnittstelle) und an die Karte hängt. Projekt %s, Format %s, Größe %s, Vorlage: %s. Wunsch: %s"
                       % (kid, " (%s)" % wer if wer in c.personen else "", karte.get("projekt") or "ohne", form, groesse,
                          "Anhang " + vorlage.split("/")[1] if vorlage else "keine", text))
            status, a = self.quelle.aufruf("/api/kurz", {"text": auftrag[:2000], "bezug": ""})
            self.quelle.vergessen()
            if status != 200:
                return ende(502, a.get("fehler") or "Das echte Board nimmt den Auftrag nicht an.")
            return ende(200, "", weg="sitzung")
        except board_quelle.QuelleFehler as f:
            return ende(f.status, f.text)
        except Exception:
            with BILD_SPERRE:
                lauf.update(laeuft=False, fehler="Das ging schief.")
            raise

    def gesehen_melden(self):
        """Aus der Maske (Live-Modus): geoeffnete Karten oder "Alle als gesehen" an das echte Board, das den Stand fuehrt."""
        if not self.cfg.quelle or not self.erlaubt() or not self.gleiche_herkunft(pflicht=True):
            return self.senden(403, b"verboten\n", kopf={"Connection": "close"})
        try:
            laenge = int(self.headers.get("Content-Length") or "-1")
            if not 0 <= laenge <= 65536:
                return self.senden(413, b"zu gross oder ohne Laenge\n", kopf={"Connection": "close"})
            daten = json.loads(self.rfile.read(laenge).decode("utf-8"))
            assert isinstance(daten, dict)
        except (ValueError, AssertionError):
            return self.antwort(400, {"ok": False, "fehler": "kein JSON-Objekt"})
        ids = daten.get("ids")
        if daten.get("alle") is not True and not (isinstance(ids, list) and ids):
            return self.antwort(400, {"ok": False, "fehler": "ids oder alle fehlt"})
        try:
            self.quelle.gesehen(ids if isinstance(ids, list) else None, daten.get("alle") is True)
        except board_quelle.QuelleFehler as f:
            return self.antwort(f.status, {"ok": False, "fehler": f.text})
        return self.antwort(200, {"ok": True})

    def do_POST(self):
        self.close_connection = True
        if urlsplit(self.path).path == "/assistent":
            return self.assistent_neu()
        if urlsplit(self.path).path == "/gesehen":
            return self.gesehen_melden()
        if urlsplit(self.path).path == "/sparmodus":
            return self.sparmodus_setzen()
        if BILD_WEG.match(urlsplit(self.path).path):
            return self.bild_auftrag(BILD_WEG.match(urlsplit(self.path).path).group(1))
        if not self.api_erlaubt() or not (self.headers.get("Content-Type") or "").startswith("application/json"):
            return self.senden(403, b"verboten\n", kopf={"Connection": "close"})
        if self.cfg.quelle:
            return self.antwort(404, {"ok": False, "fehler": "Im Live-Modus gibt es die Schnittstelle nur am echten Board"})
        try:
            laenge = int(self.headers.get("Content-Length") or "-1")
            if not 0 <= laenge <= MAX_ANFRAGE:
                return self.senden(413, b"zu gross oder ohne Laenge\n")
            daten = json.loads(self.rfile.read(laenge).decode("utf-8"))
            assert isinstance(daten, dict)
        except (ValueError, AssertionError):
            return self.antwort(400, {"ok": False, "fehler": "kein JSON-Objekt"})
        name = urlsplit(self.path).path[len("/api/"):]
        aktion = getattr(self, "api_" + name) if name in AKTIONEN else None
        if aktion is None:
            return self.antwort(404, {"ok": False, "fehler": "diese Schnittstelle gibt es hier nicht"})
        try:
            status, ergebnis = aktion(daten)
        except ValueError as f:
            status, ergebnis = 400, {"ok": False, "fehler": str(f)}
        except OSError as f:
            status, ergebnis = 503, {"ok": False, "fehler": f.strerror or "Datei nicht erreichbar"}
        return self.antwort(status, ergebnis)

    def auf_karte(self, daten, tun):
        """tun(e) auf der Karte daten["id"]; liefert (status, antwort)."""
        aid, out = str(daten.get("id", "")).lstrip("^"), {}

        def alle(eintraege):
            for e in eintraege:
                if e["id"] == aid:
                    r = tun(e, eintraege)
                    if r is False:
                        return False
                    out.update(r or {})
                    out["gefunden"] = True
                    return True
            return False
        self.aendern_datei(alle)
        if not out.pop("gefunden", False):
            return 404, {"ok": False, "fehler": "Karte nicht gefunden"}
        return 200, dict(out, ok=True)

    def projekte(self):
        return set(p.lower() for p in bf.kopf_liste(bf.laden(self.cfg.datei)[0], "Projekte") or self.cfg.projekte)

    def api_neu(self, daten):
        felder = bf.bereinigen(daten, self.projekte())
        if not felder.get("text"):
            raise ValueError("text fehlt")
        neu = bf.leer()
        lang = felder.pop("_lang", "")
        neu.update(felder, seit=date.today().isoformat())
        if lang:
            neu["beschreibung"] = bf.mehrzeilig(lang + "\n" + neu["beschreibung"])

        def dazu(eintraege):
            eintraege.append(neu)
            return True
        self.aendern_datei(dazu)
        return 200, {"ok": True, "id": neu["id"]}

    def api_aendern(self, daten):
        felder = bf.bereinigen(daten, self.projekte())

        def tun(e, eintraege):
            lang = felder.pop("_lang", "")
            if "notiz" in felder:
                # Anhang-Zeilen ueberleben das Ersetzen der Notiz
                behalten = [a["zeile"] for a in anhaenge_von(self.cfg, e) if a["zeile"] not in felder["notiz"].split("\n")]
                felder["notiz"] = "\n".join(([felder["notiz"]] if felder["notiz"] else []) + behalten)
            fokus = sum(1 for x in eintraege if x["fokus"] and x is not e)
            if felder.get("fokus") and fokus >= bf.FOKUS_MAX:
                raise ValueError("Höchstens %d Sterne" % bf.FOKUS_MAX)
            e.update(felder)
            if lang:
                e["beschreibung"] = bf.mehrzeilig(lang + "\n" + e["beschreibung"])
            if "notiz" in felder and frage_von(self.cfg, e)[0]:
                # Rueckgabe: eine Frage an eine Person gibt die Karte an diese Person zurueck
                for name in self.cfg.personen:
                    if re.search(r"(?i)braucht %s\b" % re.escape(name), e["notiz"]):
                        e["wer"], e["allein"] = name, False
                        break
        return self.auf_karte(daten, tun)

    def api_abhaken(self, daten):
        return self.auf_karte(daten, lambda e, _: {"ab": bf.karte_abhaken(e)})

    def api_verschieben(self, daten):
        def tun(e, _):
            ab = bf.karte_verschieben(e, daten.get("um", ""), str(daten.get("ab", "")))
            if ab is None:
                raise ValueError("um (z. B. 2w) oder ab (JJJJ-MM-TT) fehlt")
            return {"ab": ab}
        return self.auf_karte(daten, tun)

    def api_loeschen(self, daten):
        return self.auf_karte(daten, lambda e, eintraege: eintraege.remove(e))

    def api_anhang_verweis(self, daten):
        if not self.dieser_pc():
            return 403, {"ok": False, "fehler": "Dateien vom Dienstrechner nur von dort aus"}
        if not self.cfg.anhaenge:
            return 404, {"ok": False, "fehler": "Anhänge sind ausgeschaltet"}
        roh = str(daten.get("pfad", ""))
        if roh.startswith(("\\\\", "//")) or not Path(roh).is_absolute():
            raise ValueError("nur vollständige Pfade dieses Rechners, keine Netzpfade")
        quelle = Path(roh).resolve()
        fehler = quelle_fehler(quelle)
        if fehler:
            raise ValueError(fehler)
        if not quelle.is_file():
            raise ValueError("Datei nicht gefunden")
        if quelle.stat().st_size > basis.MAX_INBOX:
            raise ValueError("Datei größer als 25 MB")
        inhalt = quelle.read_bytes()

        def tun(e, _):
            ordner = self.cfg.anhaenge / ordner_fuer(self.cfg, e)
            ordner.mkdir(parents=True, exist_ok=True)
            name = basis.freier_name(ordner, re.sub(r"[\s()]+", "_", basis.sicherer_name(quelle.name)))
            bf.atomar(ordner / name, inhalt)
            zeile = "Anhang: anhaenge/%s/%s (%s %s)" % (ordner.name, name, (self.cfg.ki_namen or ["KI"])[0].replace(" ", "_"),
                                                      time.strftime("%d.%m. %H:%M"))
            e["notiz"] = (e["notiz"] + "\n" if e["notiz"] else "") + zeile
            return {"n": len(anhaenge_von(self.cfg, e)), "art": art_von(name), "pfad": str(ordner / name), "name": name}
        return self.auf_karte(daten, tun)

    def api_anhang_weg(self, daten):
        def tun(e, _):
            treffer = [a for a in anhaenge_von(self.cfg, e) if a["n"] == int(daten.get("n", 0))]
            if not treffer:
                raise ValueError("Anhang nicht gefunden")
            zeilen = e["notiz"].split("\n")
            zeilen.remove(treffer[0]["zeile"])
            e["notiz"] = "\n".join(zeilen)
        return self.auf_karte(daten, tun)

    def api_archivieren(self, daten):
        if not self.cfg.archivieren:
            return 403, {"ok": False, "fehler": "Archivieren ist ausgeschaltet (Baustein archivieren)"}
        with basis.SPERRE:
            ids = bf.archivieren(self.cfg.datei, self.cfg.archiv, trocken=bool(daten.get("trocken")),
                                erl=self.cfg.archiv_erl, verw=self.cfg.archiv_verw)
        return 200, {"ok": True, "ids": ids, "anzahl": len(ids)}


def prompt_text(c):
    """Einrichtungstext fuer Assistent und KIs, aus den Einstellungen."""
    url = "http://127.0.0.1:%d" % c.port
    werkzeug = 'python "%s"' % (HIER / "board_warte.py")
    z = ["# Arbeiten mit dem Board", "",
         "Board-Datei: %s (Archiv: %s). Menschen: %s. KIs: %s." % (c.datei, c.archiv.name, ", ".join(c.personen) or "-",
                                                                   ", ".join(c.ki_namen) or "-"), "",
         "## Regeln für alle KIs",
         "- Deine Aufgaben: Karten mit @DeinName. Mit allein:ja arbeitest Du ohne Rückfrage.",
         "- Die Datei nicht direkt bearbeiten, solange der Dienst läuft, sondern über die Schnittstelle (nur von diesem Rechner):",
         "  - lesen: GET %s/api/daten · Archiv: GET %s/api/archiv?q=Wort" % (url, url),
         "  - POST (Content-Type: application/json) %s/api/neu {text, projekt, wer}" % url,
         "  - POST /api/aendern {id, notiz | status | wer | allein | ab | frist | beschreibung}",
         "  - POST /api/abhaken {id} · /api/verschieben {id, um: \"2w\"} · /api/anhang_verweis {id, pfad}",
         "- Die erste Zeile Deiner Notiz beginnt mit \"Stand TT.MM. HH:MM:\" und einem von ERLEDIGT, BRAUCHT <NAME>:, LAEUFT,",
         "  WARTET BIS <Datum>. Bei ERLEDIGT zusätzlich abhaken. BRAUCHT <NAME>: enthält eine Frage mit \"Empfehlung:\"."]
    for k in c.kis:
        if k["aufgabe"] or k["art"]:
            z.append("- %s (%s): %s" % (k["name"], k["art"] or "KI", k["aufgabe"]))
    if c.assistent:
        z += ["", "## Assistent: %s (%s)" % (c.assistent, "auf dem Dienstrechner" if c.assistent_wo == "server" else "auf einem anderen Rechner"),
              "Du verteilst und prüfst, Du arbeitest große Aufgaben nicht selbst ab."]
        if c.assistent_wo != "server":
            z.append("Du läufst nicht auf dem Dienstrechner: die Adresse des Dienstrechners statt 127.0.0.1 nehmen; Deine Adresse "
                     "muss in api_netze stehen. Wecker und Wächter laufen dort, wo die Board-Datei liegt.")
        if c.wecker:
            z.append("- Wecker (im Hintergrund starten, endet bei Änderungen am Board, danach neu starten): "
                     "%s wecker --einstellungen \"%s\"" % (werkzeug, c.pfad))
        if c.waechter:
            z.append("- Wächter (endet, wenn eine Arbeitssitzung fertig meldet): %s waechter --einstellungen \"%s\". "
                     "Arbeitssitzungen hängen am Ende eine Zeile an %s an." % (werkzeug, c.pfad, c.waechter_datei))
    return "\n".join(z) + "\n"


def starten(c):
    """Server bauen (ohne serve_forever), auch fuer Tests."""
    if not (c.seite / "index.html").is_file():
        sys.exit("index.html fehlt in %s" % c.seite)
    if not c.datei.exists():
        c.neue_datei()
    for w in c.warnungen:
        print("Warnung:", w, file=sys.stderr)
    klasse = type("D", (Dienst,), {
        "cfg": c, "datei": c.datei, "quelle": board_quelle.Quelle(c) if c.quelle else None,
        "inbox": (c.datei.parent / c.inbox).resolve() if c.inbox else None,
        "inbox_name": c.inbox,
        "netze": [ipaddress.ip_network(n, strict=False) for n in basis.STANDARD_NETZE + c.erlaube],
        "api_netze": [ipaddress.ip_network(n, strict=False) for n in c.api_netze],
        "namen": {n.lower() for n in c.namen}, "rechner": basis.eigene_namen(c.alias)})

    class Server(http.server.ThreadingHTTPServer):
        allow_reuse_address = os.name != "nt"      # Windows liesse sonst einen zweiten Dienst auf denselben Port
        address_family = socket.AF_INET6 if ":" in c.host else socket.AF_INET
    if c.weiter:
        threading.Thread(target=weiter_schleife, args=(c,), daemon=True).start()
    if c.nutzung_claude:
        def verlauf_schleife():
            while True:
                verlauf_merken(c)
                time.sleep(300)
        threading.Thread(target=verlauf_schleife, daemon=True).start()
    return Server((c.host, c.port), klasse)


def main():
    ap = argparse.ArgumentParser(description="Board-Maske als Dienst mit Einstellungsdatei.")
    ap.add_argument("--einstellungen", default="board.toml", help="Pfad zur Einstellungsdatei (Standard board.toml)")
    ap.add_argument("--prompt", action="store_true", help="Einrichtungstext für Assistent und KIs ausgeben und beenden")
    ap.add_argument("--protokoll", metavar="DATEI", help="Meldungen in diese Datei statt ins Fenster (Start ohne Konsole)")
    a = ap.parse_args()
    if a.protokoll:
        sys.stdout = sys.stderr = open(a.protokoll, "a", encoding="utf-8", buffering=1)
    if not Path(a.einstellungen).is_file():
        sys.exit("Einstellungsdatei fehlt: %s (Vorlage: beispiel.board.toml)" % a.einstellungen)
    c = Einstellungen(a.einstellungen)
    if a.prompt:
        sys.stdout.reconfigure(encoding="utf-8")
        print(prompt_text(c), end="")
        return
    srv = starten(c)
    print("%s Board-Dienst: http://%s:%d/  Datei: %s" % (time.strftime("%d.%m. %H:%M"), c.host, c.port, c.datei), flush=True)
    merkbar = basis.adressen_text(c.host, c.port, c.alias, c.erlaube)
    if merkbar:
        print(merkbar, flush=True)
    ansage = basis.im_heimnetz_melden(srv.RequestHandlerClass, c.host, c.port, c.alias, c.erlaube)
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        if ansage:
            ansage.beenden()


if __name__ == "__main__":
    main()
