"""Board-Datei (Markdown) lesen, schreiben und aendern: das Python-Gegenstueck zu src/format.js.

Wird von board_dienst.py benutzt. Gleichheit mit der JavaScript-Fassung prueft
  python test/rundlauf.py --original werkzeuge/board_format.py
Nur Standardbibliothek. Lizenz MIT.
"""
import calendar
import os
import re
import secrets
import tempfile
from datetime import date, timedelta
from pathlib import Path

STATUS = ["Offen", "Wartet auf", "Zurückgestellt", "Erledigt", "Verworfen"]
ZU = ("Erledigt", "Verworfen")
KEIN_FOKUS = ("Erledigt", "Verworfen", "Zurückgestellt")
AUFWAND = ("u5m", "u30m", "u2h", "ab2h")
FOKUS_MAX = 5
TITEL_LANG, TITEL_SCHNITT = 90, 70
NOTIZ_MAX, BESCHR_MAX = 60_000, 20_000
ARCHIV_ERL, ARCHIV_VERW = 14, 30
BESCHR = "Beschreibung:"
FELDER_DATUM = ("ab", "frist", "seit", "zuletzt", "fokus")

ZEILE_RE = re.compile(r"^- \[( |x|X|-)\] (.*)$")
KOPF_RE = re.compile(r"^## (.+?)\s*$")
DATUM_RE = re.compile(r"^(ab|frist|seit|erledigt|verworfen|zuletzt|fokus):(\d{4}-\d{2}-\d{2})$")
ISO_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
ALLE_RE = re.compile(r"^\d{1,3}[twmj]$")
PROJ_RE = re.compile(r"^#([a-zäöüß][a-z0-9äöüß_-]*)$", re.I)
ID_RE = re.compile(r"^\^[0-9a-z]{4,12}$")
CFG_RE = re.compile(r"^(>\s*)?(?:[-*]\s+)?\**(Namen|Projekte)\**\s*:\**\s*(.*)$", re.I)
DATUM_FELD = {"erledigt": "erledigt_am", "verworfen": "verworfen_am"}


def leer(status="Offen"):
    return {"id": "", "text": "", "projekt": "", "wer": "", "allein": False, "ab": "", "frist": "", "seit": "",
            "erledigt_am": "", "verworfen_am": "", "alle": "", "aufwand": "", "zuletzt": "", "fokus": "",
            "beschreibung": "", "notiz": "", "status": status}


def liste(wert):
    teile = (re.sub(r"\.$", "", re.sub(r"^[#@]", "", t.strip())).strip() for t in re.split(r"[,;]", wert))
    return [t for t in teile if t]


def kopf_liste(kopf, wort):
    """Werte der Kopfzeile "Namen:" bzw. "Projekte:" (die letzte gilt, wie in der Maske)."""
    werte = []
    for z in kopf:
        if re.match(r"^#{1,6}\s", z):
            continue
        m = CFG_RE.match(z)
        if m and m.group(2).lower() == wort.lower():
            werte = liste(m.group(3).replace("**", ""))
    return werte


def eintrag_aus(rest, status, projekte=None):
    e, text, toks = leer(status), [], rest.split()

    def ist_projekt(t):
        m = PROJ_RE.match(t)
        return bool(m) and (projekte is None or m.group(1).lower() in projekte)
    pi = wi = -1
    for i, t in enumerate(toks):
        if ist_projekt(t):
            pi = i
        elif t[0] == "@" and len(t) > 1:
            wi = i
    for i, t in enumerate(toks):
        m = DATUM_RE.match(t)
        if t.lower() == "allein:ja":
            e["allein"] = True
        elif ID_RE.match(t):
            e["id"] = t[1:]
        elif i == pi:
            e["projekt"] = t[1:].lower()
        elif i == wi:
            e["wer"] = t[1:].replace("_", " ")
        elif t.startswith("alle:") and ALLE_RE.match(t[5:]):
            e["alle"] = t[5:]
        elif t.startswith("aufwand:") and t[8:] in AUFWAND:
            e["aufwand"] = t[8:]
        elif m:
            e[DATUM_FELD.get(m.group(1), m.group(1))] = m.group(2)
        else:
            text.append(t)
    e["text"] = " ".join(text)
    return e


def lesen_text(roh, projekte=None):
    """(kopf, eintraege, frei). projekte: Menge der Projekte, sonst die Kopfzeile, sonst jedes #wort."""
    kopf, eintraege, frei = [], [], {s: [] for s in STATUS}
    aktuell, letzte, menge = None, None, None
    for z in roh.splitlines():
        m = KOPF_RE.match(z)
        if m and m.group(1) in STATUS:
            if aktuell is None:
                if projekte is not None:
                    menge = {p.lower() for p in projekte}
                else:
                    menge = {p.lower() for p in kopf_liste(kopf, "Projekte")} or None
            aktuell, letzte = m.group(1), None
            continue
        if aktuell is None:
            kopf.append(z)
            continue
        mz = ZEILE_RE.match(z)
        if mz:
            e = eintrag_aus(mz.group(2), aktuell, menge)
            if mz.group(1) in ("x", "X") and aktuell != "Erledigt":
                e["status"] = "Erledigt"
            elif mz.group(1) == "-" and aktuell != "Verworfen":
                e["status"] = "Verworfen"
            eintraege.append(e)
            letzte = e
        elif letzte is not None and z[:1] in (" ", "\t") and z.strip():
            s = z.strip()
            if s.startswith(BESCHR):
                feld, s = "beschreibung", s[len(BESCHR):].strip()
            else:
                feld = "notiz"
            letzte[feld] += ("\n" if letzte[feld] else "") + s
        elif z.strip():
            frei[aktuell].append(z)
            letzte = None
    return kopf, eintraege, frei


def zeile_aus(e):
    t = [e["text"].strip() or "(ohne Text)"]
    if e.get("projekt"):
        t.append("#" + e["projekt"])
    if e.get("wer"):
        t.append("@" + e["wer"].strip().replace(" ", "_"))
    if e.get("allein"):
        t.append("allein:ja")
    if e.get("alle"):
        t.append("alle:" + e["alle"])
    if e.get("aufwand"):
        t.append("aufwand:" + e["aufwand"])
    t += [f"{k}:{e[k]}" for k in FELDER_DATUM if e.get(k)]
    if e.get("erledigt_am"):
        t.append("erledigt:" + e["erledigt_am"])
    if e.get("verworfen_am"):
        t.append("verworfen:" + e["verworfen_am"])
    t.append("^" + e["id"])
    box = {"Erledigt": "x", "Verworfen": "-"}.get(e["status"], " ")
    return f"- [{box}] " + " ".join(t)


def text_aus(kopf, eintraege, frei, crlf=False, nur_belegte=False):
    z = list(kopf)
    while z and not z[-1].strip():
        z.pop()
    for s in STATUS:
        if nur_belegte and not any(e["status"] == s for e in eintraege) and not frei.get(s):
            continue
        z += ["", "## " + s]
        for e in eintraege:
            if e["status"] != s:
                continue
            z.append(zeile_aus(e))
            z += ["  " + BESCHR + " " + b for b in (e.get("beschreibung") or "").split("\n") if b.strip()]
            z += ["  " + ("(Notiz) " + n.strip() if n.strip().startswith(BESCHR) else n)
                  for n in (e.get("notiz") or "").split("\n") if n.strip()]
        z += frei.get(s, [])
    ende = "\r\n" if crlf else "\n"
    return ende.join(z) + ende


def atomar(ziel, daten):
    ziel = Path(ziel)
    fd, tmp = tempfile.mkstemp(prefix="." + ziel.name + ".", suffix=".tmp", dir=str(ziel.parent))
    try:
        with os.fdopen(fd, "wb") as f:
            f.write(daten)
            f.flush()
            os.fsync(f.fileno())
        os.replace(tmp, ziel)
    except BaseException:
        try:
            os.unlink(tmp)
        except OSError:
            pass
        raise


def roh_lesen(pfad):
    """Text ohne Umwandlung der Zeilenenden; fehlende Datei = leer."""
    try:
        return Path(pfad).read_bytes().decode("utf-8")
    except FileNotFoundError:
        return ""


def laden(pfad, projekte=None):
    roh = roh_lesen(pfad)
    kopf, eintraege, frei = lesen_text(roh or "# Board\n", projekte)
    return kopf, eintraege, frei, "\r\n" in roh[:4000]


def speichern(pfad, kopf, eintraege, frei, crlf=False, nur_belegte=False):
    atomar(pfad, text_aus(kopf, eintraege, frei, crlf, nur_belegte).encode("utf-8"))


# ---------------------------------------------------------------- Regeln

def neue_id(belegt):
    while True:
        k = secrets.token_hex(3)
        if k not in belegt:
            return k


def normalisieren(eintraege, heute=None, archiviert=()):
    """Fehlende oder doppelte Kennungen, Erledigt-/Verworfen-Datum, Stern weg bei Abgeschlossenem."""
    heute = heute or date.today().isoformat()
    geaendert, gesehen = False, set()
    alle = {e["id"] for e in eintraege if e["id"]} | set(archiviert)
    for e in eintraege:
        if not e["id"] or e["id"] in gesehen:
            e["id"] = neue_id(alle | gesehen)
            geaendert = True
        gesehen.add(e["id"])
        for status, feld in (("Erledigt", "erledigt_am"), ("Verworfen", "verworfen_am")):
            if e["status"] == status and not e[feld]:
                e[feld], geaendert = heute, True
            if e["status"] != status and e[feld]:
                e[feld], geaendert = "", True
        if e["fokus"] and e["status"] in KEIN_FOKUS:
            e["fokus"], geaendert = "", True
    return geaendert


def datum(s):
    try:
        return date.fromisoformat(s) if s else None
    except ValueError:
        return None


def naechstes(von, alle):
    """von plus Rhythmus wie "2w"; das Monatsende wird gekappt."""
    n, einheit = int(alle[:-1]), alle[-1]
    if einheit == "t":
        return von + timedelta(days=n)
    if einheit == "w":
        return von + timedelta(weeks=n)
    m = von.month - 1 + (n if einheit == "m" else 12 * n)
    jahr, monat = von.year + m // 12, m % 12 + 1
    return date(jahr, monat, min(von.day, calendar.monthrange(jahr, monat)[1]))


def karte_abhaken(e, heute=None):
    """Regelmaessig: springt weiter und liefert das neue ab. Sonst Erledigt und ""."""
    heute = heute or date.today()
    if e["alle"] and e["status"] not in ZU:
        neu_ab = naechstes(heute, e["alle"])
        frist, alt_ab = datum(e["frist"]), datum(e["ab"]) or datum(e["frist"])
        if frist and alt_ab:
            e["frist"] = (neu_ab + timedelta(days=max((frist - alt_ab).days, 0))).isoformat()
        e["ab"], e["zuletzt"], e["fokus"] = neu_ab.isoformat(), heute.isoformat(), ""
        return e["ab"]
    e["status"] = "Erledigt"
    return ""


def karte_verschieben(e, um="", ab="", heute=None):
    """Liefert das neue ab oder None, wenn weder Datum noch Zeitraum taugt."""
    heute = heute or date.today()
    ziel = datum(ab)
    if not ziel:
        um = str(um).strip().lower()
        if not (ALLE_RE.match(um) and int(um[:-1]) > 0):
            return None
        ziel = naechstes(max(heute, datum(e["ab"]) or heute), um)
    e["ab"], e["fokus"] = ziel.isoformat(), ""
    return e["ab"]


def titel_kurz(t):
    kopf = t[:TITEL_SCHNITT + 1].rsplit(" ", 1)[0] if len(t) > TITEL_SCHNITT else t
    return kopf.rstrip(" ,;:(-") + " …"


def einzeilig(s):
    return " ".join(str(s or "").split())


def mehrzeilig(s):
    return "\n".join(z for z in (einzeilig(z) for z in str(s or "").replace("\r", "").split("\n")) if z)


def bereinigen(daten, projekte=None):
    """Eingaben der API auf erlaubte Felder und Formen bringen. ValueError bei zu lang oder unbekannt."""
    out = {}
    if "text" in daten:
        t = einzeilig(daten["text"])
        if len(t) > TITEL_LANG:
            out["text"], out["_lang"] = titel_kurz(t), t
        elif t:
            out["text"] = t
    if "allein" in daten:
        a = daten["allein"]
        out["allein"] = a is True or (not isinstance(a, bool) and str(a).strip().lower() in ("1", "true", "ja", "on", "yes"))
    for feld, hoechstens in (("beschreibung", BESCHR_MAX), ("notiz", NOTIZ_MAX)):
        if feld in daten:
            out[feld] = mehrzeilig(daten[feld])
            if len(out[feld]) > hoechstens:
                raise ValueError(f"{feld} zu lang ({len(out[feld])} Zeichen, höchstens {hoechstens})")
    if "projekt" in daten:
        p = einzeilig(daten["projekt"]).lstrip("#").lower().replace(" ", "-")
        if projekte and p not in projekte:
            p = ""
        out["projekt"] = p if not p or PROJ_RE.match("#" + p) else ""
    if "wer" in daten:
        out["wer"] = einzeilig(daten["wer"])[:40]
    for k in ("ab", "frist"):
        if k in daten:
            v = str(daten[k]).strip()
            out[k] = v if datum(v) else ""
    if "alle" in daten:
        v = str(daten["alle"]).strip().lower()
        out["alle"] = v if ALLE_RE.match(v) and int(v[:-1]) > 0 else ""
    if "aufwand" in daten:
        v = str(daten["aufwand"] or "").strip().lower()
        if v and v not in AUFWAND:
            raise ValueError("Aufwand unbekannt, erlaubt: " + ", ".join(AUFWAND) + " oder leer")
        out["aufwand"] = v
    if "fokus" in daten:
        out["fokus"] = date.today().isoformat() if daten["fokus"] in (True, 1, "1", "true") else ""
    if daten.get("status") in STATUS:
        out["status"] = daten["status"]
    return out


def archiv_faellig(eintraege, heute=None, erl=None, verw=None):
    heute = heute or date.today()
    erl = ARCHIV_ERL if erl is None else erl
    verw = ARCHIV_VERW if verw is None else verw

    def alt(e, status, feld, tage):
        d = datum(e[feld])
        return e["status"] == status and d and (heute - d).days >= tage
    return [e for e in eintraege if alt(e, "Erledigt", "erledigt_am", erl) or alt(e, "Verworfen", "verworfen_am", verw)]


def archiv_name(board_name):
    return re.sub(r"\.(md|markdown|txt)$", "", board_name, flags=re.I) + "-Archiv.md"


def archivieren(board, archiv, projekte=None, trocken=False, heute=None, erl=None, verw=None):
    """Faellige Karten ins Archiv: erst dort schreiben, dann aus dem Board nehmen. Liefert die Kennungen."""
    kopf, eintraege, frei, crlf = laden(board, projekte)
    faellig = [e for e in archiv_faellig(eintraege, heute, erl, verw) if e["id"]]
    if not faellig or trocken:
        return [e["id"] for e in faellig]
    if roh_lesen(archiv).strip():
        akopf, alt, afrei, acrlf = laden(archiv, projekte)
    else:
        name = Path(board).name
        akopf = ["# " + archiv_name(name)[:-3], "",
                 f"> Von der Board-Maske archivierte Karten aus „{name}“: Erledigt nach {ARCHIV_ERL if erl is None else erl} Tagen, Verworfen nach {ARCHIV_VERW if verw is None else verw} Tagen.",
                 "> Nur lesen. Die Suche der Maske findet sie hier."]
        alt, afrei, acrlf = [], {s: [] for s in STATUS}, False
    da = {e["id"] for e in alt}
    speichern(archiv, akopf, alt + [e for e in faellig if e["id"] not in da], afrei, acrlf)
    weg = {e["id"] for e in faellig}
    speichern(board, kopf, [e for e in eintraege if e["id"] not in weg], frei, crlf)
    return sorted(weg)


# ---------------------------------------------------------------- Schnittstelle fuer test/rundlauf.py
# Der Abgleich laedt dieses Modul wie ein Original: Datei aus BOARD_DATEI, Projekte aus ihrem Kopf.

DATEI = Path(os.environ.get("BOARD_DATEI") or "board.md")
PROJEKTE = kopf_liste(roh_lesen(DATEI).split("\n## ", 1)[0].splitlines(), "Projekte") if DATEI.is_file() else []


def lesen():
    return lesen_text(roh_lesen(DATEI), PROJEKTE or None)


def schreiben(kopf, eintraege, frei):
    speichern(DATEI, kopf, eintraege, frei)


def _auf_datei(daten, tun):
    """Wie im Original: eine Karte per ID in DATEI aendern. None, wenn es sie nicht gibt."""
    kopf, eintraege, frei = lesen()
    for e in eintraege:
        if e["id"] == daten.get("id"):
            r = tun(e)
            if r is not None:
                normalisieren(eintraege)
                schreiben(kopf, eintraege, frei)
            return r
    return None


def abhaken(daten):
    return _auf_datei(daten, karte_abhaken)


def verschieben(daten):
    """(neues ab, bisherige Frist) oder None."""
    def tun(e):
        frist = e["frist"]
        neu = karte_verschieben(e, daten.get("um", ""), daten.get("ab", ""))
        return None if neu is None else (neu, frist)
    return _auf_datei(daten, tun)
