#!/usr/bin/env python3
"""Live-Modus der Board-Maske: die Maske arbeitet auf einem laufenden Board statt auf einer Datei.

Einstellung in board.toml:   [quelle]
                             url = "http://127.0.0.1:8765"

Die Maske selbst spricht weiter nur mit dem Dienst und kennt nur die ganze Markdown-Datei (GET und PUT board.md).
Dieser Baustein uebersetzt:
  Lesen    GET <url>/api/daten  ->  Markdown im Format der Maske (synthese)
  Schreiben  PUT board.md       ->  einzelne Aufrufe an die Schnittstelle der Quelle (uebersetzen):
                                    /api/neu, /api/aendern, /api/abhaken, /api/verschieben, /api/loeschen,
                                    /api/antwort, /api/anhang, /api/anhang_weg, /api/kurz, /api/kurz_gelesen, /api/inbox
Es gibt keinen zweiten Schreiber auf der Board-Datei: geschrieben wird nur ueber die Quelle. Ist sie nicht erreichbar,
antwortet der Dienst mit 502/503 und einem lesbaren Text, er zeigt nie ein leeres Board.

Nichts Privates steht hier: Adresse, Namen und Pfade kommen aus board.toml. Nur Standardbibliothek. Lizenz MIT.
"""
import hashlib
import json
import re
import threading
import time
import urllib.error
import urllib.request
from collections import Counter, OrderedDict
from datetime import datetime
from urllib.parse import quote

import board_format as bf
import board_lokal as basis

KOPF_STAND = "### Board-Maske: Stand und Gesehen (nicht bearbeiten)"
ZEIT = r"\d{4}-\d{2}-\d{2} \d{2}:\d{2}"
KURZ_ZEILE = re.compile(r"^- (" + ZEIT + r") ([^:]{1,40}): (.*?)(?: karte:\^?([0-9a-z]{4,12}))? \^(k[0-9a-f]{6})\s*$")
GELESEN_ZEILE = re.compile(r"^\s+gelesen " + ZEIT + r"\s*$")
PERSON_ZEILE = re.compile(r"^\s*(\S+) \d\d\.\d\d\. \d\d:\d\d \(Board(, Notiz)?\):\s*(.*)$")
LISTE_ZEILE = re.compile(r"^[A-Z]{0,2}\d{1,3}\s")
VERMERK = re.compile(r"Wieder (offen|geöffnet)\b")
ANHANG_ZEILE = re.compile(r"^\s*(?:[-*]\s+)?Anhang:\s+anhaenge/([0-9a-z_-]+)/([^\s()]+)(?:\s+\(([^()]*)\))?\s*$")
NAME_N = re.compile(r"^(\d+)_")
INBOX_ZEICHEN = "\U0001F4E5 Inbox durchsehen"
FELDER = ("text", "projekt", "wer", "allein", "ab", "frist", "alle", "aufwand", "beschreibung")
CACHE_ZEIT = 1.5


def stand_aus(text):
    """Der Abschnitt "Stand und Gesehen" am Dateiende (Ueberschrift bis Ende), sonst leer."""
    zeilen = text.splitlines()
    for i, z in enumerate(zeilen):
        if z.strip() == KOPF_STAND:
            return "\n".join(zeilen[i:]) + "\n"
    return ""


QUEST_ZEILE = re.compile(r"^(>\s*)?\**Quest\**\s*:", re.I)
PROMPT_KOPF = re.compile(r"^###\s+Prompt\b", re.I)


def einrichtung_aus(kopf):
    """Die Einrichtung (Titel, Namen, Projekte, Quests, Prompt) aus den Kopfzeilen einer Board-Datei (Jonas 18.12.2026:
    gespeicherte Einstellungen gingen im Live-Modus beim Neuladen verloren, weil der Kopf immer neu gebaut wird)."""
    titel = next((z[2:].strip() for z in kopf if re.match(r"^#\s+", z)), "")
    prompt, im = [], False
    for z in kopf:
        if PROMPT_KOPF.match(z):
            im = True
            continue
        if im and re.match(r"^#{1,6}\s", z):
            im = False
        if im:
            prompt.append(z)
    while prompt and not prompt[-1].strip():
        prompt.pop()
    return {"titel": titel, "namen": bf.kopf_liste(kopf, "Namen"), "projekte": bf.kopf_liste(kopf, "Projekte"),
            "quests": [re.sub(r"^>\s*", "", z).strip() for z in kopf if QUEST_ZEILE.match(z)], "prompt": prompt}


class QuelleFehler(Exception):
    def __init__(self, status, text):
        super().__init__(text)
        self.status, self.text = status, text


def datei_name(n, name):
    """Name im Anhang-Zeile: laufende Nummer vorn, Rest ohne Leerzeichen und Klammern."""
    sauber = re.sub(r"[\s()]+", "_", basis.sicherer_name(name)) or "datei"
    return "%d_%s" % (n, sauber)


def karte_aus_ordner(ordner):
    """Die Karten-id steckt am Ende des Ordnernamens (auch bei JJJJMMTT_slug_id)."""
    return ordner.rsplit("_", 1)[-1]


class Quelle:
    def __init__(self, c):
        self.url = c.quelle.rstrip("/")
        self.zustand = c.zustand
        self.personen = list(c.personen)
        self.namen = list(c.personen) + list(c.ki_namen)
        self.vorlage = c.datei          # eine alte Kopie des Boards: liefert den ersten Stand-und-Gesehen-Block
        self.anhaenge = c.anhaenge
        self.inbox = c.inbox
        self.sperre = threading.RLock()
        self._daten, self._zeit, self._gen = None, 0.0, 0
        self._texte = OrderedDict()     # ETag -> Text, damit ein PUT gegen genau den gelesenen Stand rechnet
        self._letzter = None            # (Schluessel, Text, ETag)
        self.warnungen = []

    # ------------------------------------------------------------ Verbindung

    def roh(self, pfad, daten=None, bytes_=None, kopf=None, zeit=20):
        """(Status, Koerper, Kopfzeilen); Status 0 bei Verbindungsfehler (Koerper = Text des Fehlers)."""
        h = dict(kopf or {})
        if bytes_ is not None:
            h["Content-Type"] = "application/octet-stream"
            koerper = bytes_
        elif daten is not None:
            h["Content-Type"] = "application/json"
            koerper = json.dumps(daten, ensure_ascii=False).encode("utf-8")
        else:
            koerper = None
        if koerper is not None:
            h["X-Board-Quelle"] = "board"       # sonst merkt das Board die Aenderung nicht als "Jonas aendert"
        anfrage = urllib.request.Request(self.url + pfad, data=koerper, headers=h)
        try:
            with urllib.request.urlopen(anfrage, timeout=zeit) as r:
                return r.status, r.read(), dict(r.headers)
        except urllib.error.HTTPError as f:
            return f.code, f.read(), dict(f.headers)
        except (OSError, ValueError) as f:
            return 0, str(f).encode("utf-8", "replace"), {}

    def aufruf(self, pfad, daten=None, bytes_=None, kopf=None, zeit=20):
        status, k, _ = self.roh(pfad, daten, bytes_, kopf, zeit)
        if status == 0:
            raise QuelleFehler(502, "Das echte Board ist nicht erreichbar.")
        try:
            antwort = json.loads(k.decode("utf-8") or "{}")
        except ValueError:
            antwort = {}
        return status, antwort if isinstance(antwort, dict) else {}

    def aufruf_ok(self, pfad, daten=None, bytes_=None, kopf=None, was=""):
        status, a = self.aufruf(pfad, daten, bytes_, kopf)
        if status != 200:
            raise QuelleFehler(409 if status == 409 else 502,
                               "%s: %s" % (was or pfad, a.get("fehler") or ("Antwort %d" % status)))
        return a

    def daten(self, frisch=False):
        with self.sperre:
            if not frisch and self._daten is not None and time.time() - self._zeit < CACHE_ZEIT:
                return self._daten
            status, k, _ = self.roh("/api/daten", zeit=15)
            if status != 200:
                raise QuelleFehler(503 if status == 0 else 502, "Das echte Board antwortet nicht (%s)." % (status or "keine Verbindung"))
            try:
                d = json.loads(k.decode("utf-8"))
                assert isinstance(d.get("eintraege"), list)
            except (ValueError, AssertionError):
                raise QuelleFehler(502, "Das echte Board liefert keine lesbaren Daten.")
            self._daten, self._zeit, self._gen = d, time.time(), self._gen + 1
            return d

    # ------------------------------------------------------------ Stand und Gesehen (lokal, nie im echten Board)

    def stand_datei(self):
        return self.zustand / "quelle_stand.txt"

    def stand_laden(self):
        try:
            return self.stand_datei().read_text(encoding="utf-8")
        except OSError:
            pass
        try:       # erster Start: der Block aus der alten Kopie, damit "Gesehen" nicht bei null beginnt
            zeilen = self.vorlage.read_text(encoding="utf-8").splitlines()
            i = next(n for n, z in enumerate(zeilen) if z.strip() == KOPF_STAND)
            return "\n".join(zeilen[i:]) + "\n"
        except (OSError, StopIteration):
            return ""

    def stand_speichern(self, text):
        if text == self.stand_laden():
            return
        self.zustand.mkdir(parents=True, exist_ok=True)
        bf.atomar(self.stand_datei(), text.encode("utf-8"))

    def einrichtung_laden(self):
        try:
            d = json.loads((self.zustand / "quelle_einrichtung.json").read_text(encoding="utf-8"))
            return d if isinstance(d, dict) else {}
        except (OSError, ValueError):
            return {}

    def einrichtung_speichern(self, d):
        self.zustand.mkdir(parents=True, exist_ok=True)
        bf.atomar(self.zustand / "quelle_einrichtung.json", json.dumps(d, indent=1, ensure_ascii=False).encode("utf-8"))

    def kurz_karte(self):
        try:
            return json.loads((self.zustand / "quelle_kurz.json").read_text(encoding="utf-8"))
        except (OSError, ValueError):
            return {}

    def kurz_karte_speichern(self, k):
        self.zustand.mkdir(parents=True, exist_ok=True)
        bf.atomar(self.zustand / "quelle_kurz.json", json.dumps(k, indent=1).encode("utf-8"))

    # ------------------------------------------------------------ Lesen: Daten -> Markdown

    def synthese(self, d):
        eig = self.einrichtung_laden()          # was Jonas in der Maske unter "Einrichtung" gespeichert hat, gilt vor dem Echtboard
        kopf = ["# " + (eig.get("titel") or "Aufgaben"), ""]
        namen = eig["namen"] if isinstance(eig.get("namen"), list) else self.namen
        if namen:
            kopf.append("> Namen: " + ", ".join(namen))
        projekte = eig["projekte"] if isinstance(eig.get("projekte"), list) else (d.get("projekte") or [])
        kopf.append("> Projekte: " + ", ".join(projekte))
        if isinstance(eig.get("quests"), list):
            kopf += ["> " + q for q in eig["quests"]]
        else:
            for q in (d.get("quests") or [])[:3]:
                kopf.append("> Quest: %s (%s)" % (re.sub(r"[()]", "", str(q.get("name", ""))), ", ".join(q.get("projekte") or [])))
        kopf.append("> Claude: an")
        if self.inbox:
            kopf.append("> Inbox: " + self.inbox)
        if (d.get("assistent") or {}).get("laeuft"):       # Herzschlag: die Maske zeigt dann "Claude online"
            kopf.append("> Claude online: " + time.strftime("%Y-%m-%d %H:%M"))
        if eig.get("prompt"):
            kopf += ["", "### Prompt"] + list(eig["prompt"])
        kopf += self.kurz_zeilen(d)
        eintraege = [self.eintrag(e) for e in d["eintraege"]]
        text = bf.text_aus(kopf, eintraege, {s: [] for s in bf.STATUS})
        stand = self.stand_laden()
        return text + ("\n" + stand if stand else "")

    def eintrag(self, e):
        """Eine Karte des echten Boards (JSON) als Eintrag der Board-Datei (Notiz samt Anhangszeilen)."""
        x = bf.leer(e.get("status") or "Offen")
        for k in x:
            if k not in ("status", "allein") and e.get(k) is not None:
                x[k] = str(e[k])
        x["allein"] = bool(e.get("allein"))
        anhang = [self.anhang_zeile(e["id"], a) for a in (e.get("anhaenge") or [])]
        x["notiz"] = "\n".join(z for z in [e.get("notiz") or ""] + anhang if z)
        return x

    def archiv_md(self, q="", kennung=""):
        """Archivierte Karten des echten Boards (GET /api/archiv?q=... oder ?id=..., nur lesend) als Markdown, höchstens 50."""
        frage = ("id=" + quote(kennung.lstrip("^"))) if kennung else ("q=" + quote(q[:200]))
        status, a = self.aufruf("/api/archiv?" + frage, zeit=15)
        if status != 200 or not isinstance(a.get("eintraege"), list):
            raise QuelleFehler(502 if status != 404 else 404,
                               "Das echte Board kennt kein Archiv (Antwort %s)." % (status or "keine Verbindung"))
        eintraege = [self.eintrag(e) for e in a["eintraege"][:50] if isinstance(e, dict) and e.get("id")]
        return bf.text_aus(["# Aufgaben", ""], eintraege, {s: [] for s in bf.STATUS}).encode("utf-8")

    @staticmethod
    def anhang_zeile(kid, a):
        try:
            t = datetime.strptime(a.get("zeit") or "", "%Y-%m-%d %H:%M").strftime("%d.%m. %H:%M")
        except ValueError:
            t = "01.01. 00:00"
        von = re.sub(r"[\s()]+", "_", str(a.get("von") or "")) or "unbekannt"
        # alt:true (eingeklappt) und alt:false (immer oben) des echten Boards reisen als letztes Wort in der Klammer mit
        marke = {True: " alt", False: " oben"}.get(a.get("alt"), "")
        return "Anhang: anhaenge/%s/%s (%s %s%s)" % (kid, datei_name(int(a.get("n") or 0), str(a.get("name") or "datei")), von, t, marke)

    def kurz_zeilen(self, d):
        rueck = {v: k for k, v in self.kurz_karte().items()}
        ich = self.personen[0] if self.personen else "Jonas"
        ausgabe = []
        liste = sorted((x for x in d.get("kurz") or [] if re.fullmatch(r"k[0-9a-f]{6}", str(x.get("id", "")))),
                       key=lambda x: (x.get("t", ""), x.get("id", "")))
        if not liste:
            return ausgabe
        ausgabe += ["", "### An Claude"]
        for x in liste:
            kid = rueck.get(x["id"], x["id"])
            text = " ".join(str(x.get("text") or "").split()) or "(leer)"
            karte = " karte:^" + x["karte"] if re.fullmatch(r"[0-9a-z]{4,12}", str(x.get("karte") or "")) else ""
            ausgabe.append("- %s %s: %s%s ^%s" % (x.get("t") or "1970-01-01 00:00", ich, text, karte, kid))
            if x.get("antwort") and x.get("antwort_t"):
                teile = [s.strip() for s in str(x["antwort"]).split("\n") if s.strip()] or ["(leer)"]
                ausgabe.append("  Claude %s: %s" % (x["antwort_t"], teile[0]))
                ausgabe += ["  " + s for s in teile[1:]]
                if x.get("gelesen"):
                    ausgabe.append("  gelesen " + x["antwort_t"])
        return ausgabe

    def board_md(self, frisch=False):
        """(Bytes, ETag) des Boards, wie die Maske es liest."""
        daten, tag, _ = self.board_md_neu(frisch)
        return daten, tag

    def board_md_neu(self, frisch=False):
        """(Bytes, ETag, Neu) des Boards. Neu = Kennungen, die das echte Board fuer Jonas als neu fuehrt (board_gesehen.json
        dort, gleiche Zahl in beiden Boards); der ETag aendert sich auch, wenn nur das Neu wechselt."""
        d = self.daten(frisch)
        schluessel = (self._gen, self.stand_laden(), json.dumps(self.kurz_karte(), sort_keys=True), json.dumps(self.einrichtung_laden(), sort_keys=True))
        with self.sperre:
            if self._letzter and self._letzter[0] == schluessel:
                return self._letzter[1], self._letzter[2], self._letzter[3]
            text = self.synthese(d)
            daten = text.encode("utf-8")
            # Punkt nur, wenn es etwas Neues gibt (Jonas 18.12.2026, ^3a58b7): das echte Board setzt "neu" bei jeder Aenderung
            # von Claude, "antwort_neu" nur bei neuer Notiz. Eine Karte, an der bloss ein Feld oder der Stand wechselte
            # (Wecken, Haken, Notiz nur uebernommen), bekommt hier keinen Punkt.
            neu = ",".join(sorted(str(e["id"]) for e in d["eintraege"] if e.get("neu") and e.get("antwort_neu") and e.get("id")))
            tag = basis.etag(daten + b"\nneu:" + neu.encode("utf-8")) if neu else basis.etag(daten)
            self._texte[tag] = text
            while len(self._texte) > 8:
                self._texte.popitem(last=False)
            self._letzter = (schluessel, daten, tag, neu)
            return daten, tag, neu

    def gesehen(self, ids=None, alle=False):
        """Gesehenes an das echte Board melden (/api/gesehen), dort fuehrt Jonas' Stand; kein Weckruf."""
        daten = {"alle": True} if alle else {"ids": [str(i).lstrip("^") for i in (ids or [])][:500]}
        self.aufruf_ok("/api/gesehen", daten, was="Gesehen")
        self.vergessen()

    def vergessen(self):
        """Nach einem Schreiben: naechste Anfrage liest frisch beim echten Board."""
        with self.sperre:
            self._zeit = 0.0

    def basis_text(self, tag):
        with self.sperre:
            return self._texte.get(tag)

    # ------------------------------------------------------------ Schreiben: Markdown-Unterschied -> Aufrufe

    def uebersetzen(self, alt_text, neu_text):
        """Rechnet den Unterschied zwischen dem gelesenen Stand und dem geschriebenen aus und schickt ihn ans Board.
        Liefert die Zahl der Aufrufe. Wirft QuelleFehler, sobald ein Aufruf scheitert (der Rest bleibt ungeschickt)."""
        ka, ea, _ = bf.lesen_text(alt_text)
        kn, en, _ = bf.lesen_text(neu_text)
        A = {e["id"]: e for e in ea if e["id"]}
        N = {e["id"]: e for e in en if e["id"]}
        weg = [i for i in A if i not in N]
        if len(weg) > 1:
            raise QuelleFehler(409, "Abgelehnt: %d Karten sollten auf einmal entfernt werden. Entfernen geht nur einzeln." % len(weg))
        n = self.kurz_uebersetzen(ka, kn)
        vor, nach = einrichtung_aus(ka), einrichtung_aus(kn)
        geaendert = {k: nach[k] for k in nach if nach[k] != vor[k]}
        if geaendert:                           # das echte Board kennt diese Felder nicht: hier dauerhaft merken
            self.einrichtung_speichern(dict(self.einrichtung_laden(), **geaendert))
        for e in en:
            if e["id"] and e["id"] not in A:
                n += self.karte_neu(e)
        for i in weg:
            self.aufruf_ok("/api/loeschen", {"id": i}, was="Karte entfernen")
            n += 1
        for i, e in N.items():
            if i in A:
                n += self.karte_aendern(A[i], e)
        return n

    def karte_neu(self, e):
        daten = {k: e[k] for k in FELDER if e.get(k) not in ("", None, False)}
        a = self.aufruf_ok("/api/neu", daten, was="Neue Karte")
        kid, n = str(a.get("id") or ""), 1
        if not kid:
            return n
        zusatz = {}
        if e["status"] != "Offen":
            zusatz["status"] = e["status"]
        if e.get("fokus"):
            zusatz["fokus"] = True
        if zusatz:
            zusatz["id"] = kid
            self.aufruf_ok("/api/aendern", zusatz, was="Neue Karte einstellen")
            n += 1
        for z in e["notiz"].split("\n"):
            if z.strip() and not ANHANG_ZEILE.match(z):
                n += self.notiz_zeile(kid, z)
        for z in e["notiz"].split("\n"):
            n += self.anhang_hoch(kid, z)
        return n

    def notiz_zeile(self, kid, z):
        """Eine neue Zeile einer Person unter der Karte: Passt oder Senden. 0, wenn es keine Nachricht ist."""
        m = PERSON_ZEILE.match(z)
        if not m or m.group(1).lower() not in (p.lower() for p in self.personen):
            return 0
        t = m.group(3).strip()
        if VERMERK.match(t):
            return 0
        if not m.group(2) and re.match(r"Passt\b", t):
            art, t = "passt", re.sub(r"^Passt\.?\s*", "", t)
        else:
            art = "senden"
        self.aufruf_ok("/api/antwort", {"id": kid, "art": art, "text": t}, was="Antwort")
        return 1

    def anhang_hoch(self, kid, z):
        m = ANHANG_ZEILE.match(z)
        if not m or not self.anhaenge or (m.group(3) or "").split(" ")[0].lower() not in (p.lower() for p in self.personen):
            return 0
        ordner, name = m.group(1), m.group(2)
        datei = self.anhaenge / ordner / name
        try:
            if datei.resolve().parent.parent != self.anhaenge.resolve():
                return 0
            inhalt = datei.read_bytes()
        except OSError:
            raise QuelleFehler(409, "Anhang %s: Datei nicht gefunden, bitte noch einmal anhaengen." % name)
        self.aufruf_ok("/api/anhang?id=" + kid, bytes_=inhalt, kopf={"X-Dateiname": quote(name)}, was="Anhang " + name)
        return 1

    def karte_aendern(self, a, n):
        kid, schritte = a["id"], 0
        felder = {k: n[k] for k in FELDER if a[k] != n[k]}
        if a["status"] != n["status"]:
            felder["status"] = n["status"]
        if bool(a["fokus"]) != bool(n["fokus"]):
            felder["fokus"] = bool(n["fokus"])
        haken = (n["zuletzt"] and n["zuletzt"] != a["zuletzt"]) or \
                (n["status"] == "Erledigt" and a["status"] != "Erledigt" and not (a["alle"] or n["alle"]))
        if haken:
            self.aufruf_ok("/api/abhaken", {"id": kid}, was="Abhaken")
            schritte += 1
            for k in ("ab", "status", "fokus"):
                felder.pop(k, None)
        elif set(felder) <= {"ab", "fokus"} and "ab" in felder and n["ab"] and not n["fokus"]:
            self.aufruf_ok("/api/verschieben", {"id": kid, "ab": n["ab"]}, was="Verschieben")
            schritte += 1
            felder = {}
        if felder:
            self.aufruf_ok("/api/aendern", dict(felder, id=kid), was="Aendern")
            schritte += 1
        schritte += self.notiz_aendern(a, n)
        return schritte

    def notiz_aendern(self, a, n):
        kid = a["id"]
        la = [z for z in a["notiz"].split("\n") if z.strip()]
        ln = [z for z in n["notiz"].split("\n") if z.strip()]
        if la == ln:
            return 0
        schritte = 0
        # Anhaenge: neue Zeilen einer Person hochladen, entfernte beim Board abziehen
        ohne = lambda zeilen: [z for z in zeilen if not ANHANG_ZEILE.match(z)]
        for z in self.mehr(ln, la):
            schritte += self.anhang_hoch(kid, z) if ANHANG_ZEILE.match(z) else 0
        for z in self.mehr(la, ln):
            m = ANHANG_ZEILE.match(z)
            nr = NAME_N.match(m.group(2)) if m else None
            if nr:
                self.aufruf_ok("/api/anhang_weg", {"id": kid, "n": int(nr.group(1))}, was="Anhang entfernen")
                schritte += 1
        # Notizzeilen: Nachrichten gehen als Antwort, Rest (selten) wird an die Notiz im Board angepasst
        dazu = self.mehr(ohne(ln), ohne(la))
        raus = self.mehr(ohne(la), ohne(ln))
        sonst = []
        for z in dazu:
            m = PERSON_ZEILE.match(z)
            if m and m.group(1).lower() in (p.lower() for p in self.personen):
                schritte += self.notiz_zeile(kid, z)
            else:
                sonst.append(z)
        if sonst or raus:
            e = next((x for x in self.daten(True)["eintraege"] if x["id"] == kid), None)
            if e is None:
                raise QuelleFehler(409, "Die Karte ^%s gibt es im echten Board nicht mehr." % kid)
            zeilen = [z for z in (e.get("notiz") or "").split("\n")]
            for z in raus:
                if z in zeilen:
                    zeilen.remove(z)
            zeilen += sonst
            self.aufruf_ok("/api/aendern", {"id": kid, "notiz": "\n".join(zeilen)}, was="Notiz aendern")
            schritte += 1
        return schritte

    @staticmethod
    def mehr(a, b):
        """Zeilen von a, die in b nicht (oder seltener) vorkommen, in der Reihenfolge von a."""
        rest, aus = Counter(b), []
        for z in a:
            if rest[z] > 0:
                rest[z] -= 1
            else:
                aus.append(z)
        return aus

    def kurz_uebersetzen(self, ka, kn):
        """Neue Kurznachrichten, gelesen-Markierungen und der Inbox-Knopf aus dem Kopf."""
        def lesen(kopf):
            liste, aktuell = {}, None
            if "### An Claude" not in kopf:
                return liste
            for z in kopf[kopf.index("### An Claude") + 1:]:
                m = KURZ_ZEILE.match(z)
                if m:
                    aktuell = m.group(5)
                    liste[aktuell] = {"text": m.group(3), "karte": m.group(4) or "", "gelesen": False}
                elif z.startswith("#"):
                    break
                elif aktuell and GELESEN_ZEILE.match(z):
                    liste[aktuell]["gelesen"] = True
            return liste
        a, n, schritte = lesen(ka), lesen(kn), 0
        karte = self.kurz_karte()
        for kid, x in n.items():
            if kid not in a:
                if x["text"].startswith(INBOX_ZEICHEN) and not x["text"][len(INBOX_ZEICHEN):].lstrip(": ").strip():
                    self.aufruf_ok("/api/inbox", {}, was="Inbox durchsehen")
                else:
                    text = x["text"][len(INBOX_ZEICHEN):].lstrip(": ").strip() if x["text"].startswith(INBOX_ZEICHEN) else x["text"]
                    r = self.aufruf_ok("/api/kurz", {"text": text, "bezug": ""}, was="Nachricht an Claude")
                    if r.get("id"):
                        karte[kid] = r["id"]
                        self.kurz_karte_speichern(karte)
                schritte += 1
            elif x["gelesen"] and not a[kid]["gelesen"]:
                self.aufruf_ok("/api/kurz_gelesen", {"id": karte.get(kid, kid)}, was="Gelesen")
                schritte += 1
        return schritte

    # ------------------------------------------------------------ Anhaenge lesen

    def anhang_holen(self, ordner, name):
        """(Status, Bytes) der Datei name im Ordner ordner (aus dem Board), 404 wenn es sie dort nicht gibt."""
        m = NAME_N.match(name)
        kid = karte_aus_ordner(ordner)
        if not m:
            return 404, b""
        d = self.daten()
        e = next((x for x in d["eintraege"] if x["id"] == kid), None)
        if not e or not any(int(a.get("n") or 0) == int(m.group(1)) for a in e.get("anhaenge") or []):
            return 404, b""
        status, k, _ = self.roh("/anhang/%s/%d" % (kid, int(m.group(1))), zeit=60)
        return (200, k) if status == 200 else (502 if status == 0 else status, b"")

    def anhang_liste(self, ordner):
        kid = karte_aus_ordner(ordner)
        e = next((x for x in self.daten()["eintraege"] if x["id"] == kid), None)
        return [datei_name(int(a.get("n") or 0), str(a.get("name") or "datei")) for a in (e or {}).get("anhaenge") or []]

    def assistent(self):
        return self.aufruf("/api/assistent", {})
