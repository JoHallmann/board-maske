#!/usr/bin/env python3
"""Alias und Zugang hinter einem Proxy (z. B. tailscale serve): python test/alias.py

Alles laeuft nur auf 127.0.0.1 und in einem temporaeren Ordner. Anfragen aus dem Heimnetz und ueber einen Proxy werden
nachgestellt (Absenderadresse im Testserver, X-Forwarded-Koepfe), es geht nichts ins echte Netz.
"""
import http.client
import json
import os
import socket
import struct
import subprocess
import sys
import tempfile
import threading
import time
from pathlib import Path

WURZEL = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(WURZEL / "werkzeuge"))
import board_dienst  # noqa: E402
import board_lokal  # noqa: E402

TMP = Path(tempfile.mkdtemp(prefix="bm_alias_"))
RECHNER = socket.gethostname().split(".")[0].lower()
TS = {"X-Forwarded-For": "100.101.102.103", "X-Forwarded-Proto": "https", "X-Forwarded-Host": "board.example.ts.net"}
TS_HOST = "board.example.ts.net"
ergebnisse = []


def pruefe(name, ok, info=""):
    ergebnisse.append(bool(ok))
    print(("ok    " if ok else "FEHLT ") + name + ("" if ok or info == "" else "  " + str(info)))


def frage(port, methode="GET", pfad="/board.md", host=None, kopf=None, body=None):
    v = http.client.HTTPConnection("127.0.0.1", port, timeout=10)
    try:
        v.putrequest(methode, pfad, skip_host=True)
        v.putheader("Host", host or "127.0.0.1:%d" % port)
        daten = body.encode("utf-8") if isinstance(body, str) else body
        for k, w in (kopf or {}).items():
            v.putheader(k, w)
        if daten is not None:
            v.putheader("Content-Length", str(len(daten)))
        v.endheaders(daten)
        r = v.getresponse()
        return r.status, dict((k.lower(), w) for k, w in r.getheaders()), r.read()
    finally:
        v.close()


def dienst(name, zusatz=""):
    ordner = TMP / name
    ordner.mkdir()
    (ordner / "board.toml").write_text('datei = "board.md"\nport = 0\npersonen = ["Anna"]\nprojekte = ["garten"]\n' + zusatz, encoding="utf-8")
    srv = board_dienst.starten(board_dienst.Einstellungen(ordner / "board.toml"))
    srv.absender = None         # z. B. "192.168.1.20": Anfrage sieht aus, als kaeme sie aus dem Heimnetz
    srv.finish_request = lambda anfrage, adresse: srv.RequestHandlerClass(anfrage, (srv.absender or adresse[0], adresse[1]), srv)
    srv.RequestHandlerClass.log_message = lambda *a: None
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv, srv.server_address[1], ordner / "board.md"


def json_kopf(*mehr):
    k = {"Content-Type": "application/json"}
    for m in mehr:
        k.update(m)
    return k


def hinter_proxy():
    print("\n-- Hinter einem Proxy (tailscale serve): Schluessel und Schnittstelle")
    srv, port, datei = dienst("proxy", 'schluessel = "geheim-123"\napi_netze = ["100.101.102.104/32"]\n')
    keks = {"Cookie": "bm=geheim-123"}
    pruefe("dieser PC braucht keinen Schlüssel", frage(port)[0] == 200)
    pruefe("dieser PC darf die Schnittstelle nutzen", frage(port, pfad="/api/daten")[0] == 200)
    s = frage(port, host=TS_HOST, kopf=TS)[0]
    pruefe("über den Proxy ohne Schlüssel: 403", s == 403, s)
    s = frage(port, pfad="/", host=TS_HOST, kopf=TS)[0]
    pruefe("auch die Seite selbst: 403", s == 403, s)
    s = frage(port, host="127.0.0.1", kopf={"X-Forwarded-For": "100.101.102.103"})[0]
    pruefe("Proxy, der den Host-Kopf umschreibt: 403", s == 403, s)
    s = frage(port, host=TS_HOST)[0]
    pruefe("reine TCP-Weiterleitung mit fremdem Host-Kopf: 403", s == 403, s)
    s = frage(port, pfad="/api/daten", host=TS_HOST, kopf=TS)[0]
    pruefe("Schnittstelle lesen über den Proxy: 403", s == 403, s)
    s = frage(port, pfad="/api/daten", host=TS_HOST, kopf=dict(TS, **keks))[0]
    pruefe("Schnittstelle lesen über den Proxy, auch mit Schlüssel: 403", s == 403, s)
    s = frage(port, "POST", "/api/neu", TS_HOST, json_kopf(TS, keks), json.dumps({"text": "Eingeschleust"}))[0]
    pruefe("Schnittstelle schreiben über den Proxy: 403, keine Karte", s == 403 and "Eingeschleust" not in datei.read_text(encoding="utf-8"), s)
    s, k, _ = frage(port, pfad="/?k=geheim-123", host=TS_HOST, kopf=TS)
    pruefe("Link mit Schlüssel setzt den Keks", s == 303 and "bm=geheim-123" in k.get("set-cookie", ""), s)
    pruefe("falscher Schlüssel: 403", frage(port, pfad="/?k=falsch", host=TS_HOST, kopf=TS)[0] == 403)
    s, k, body = frage(port, host=TS_HOST, kopf=dict(TS, **keks))
    pruefe("mit Schlüssel lesen: 200", s == 200, s)
    s = frage(port, "PUT", "/board.md", TS_HOST, dict(TS, **keks, **{"If-Match": k.get("etag", ""), "Origin": "https://" + TS_HOST}), body)[0]
    pruefe("mit Schlüssel speichern (Seite unter https): 204", s == 204, s)
    s = frage(port, "PUT", "/board.md", TS_HOST, dict(TS, **keks, **{"If-Match": "*", "Origin": "https://boese.example"}), body)[0]
    pruefe("speichern aus einer fremden Seite: 403", s == 403, s)
    vom_geraet = dict(TS, **keks, **{"X-Forwarded-For": "100.101.102.104"})
    s = frage(port, pfad="/api/daten", host=TS_HOST, kopf=vom_geraet)[0]
    pruefe("Gerät aus api_netze darf über den Proxy an die Schnittstelle", s == 200, s)
    s = frage(port, "POST", "/api/anhang_verweis", TS_HOST, json_kopf(vom_geraet), json.dumps({"id": "x", "pfad": str(datei)}))[0]
    pruefe("Dateien dieses PCs hängt auch dieses Gerät nicht an: 403", s == 403, s)
    for name, kopf in (("fremde Adresse", {"X-Forwarded-For": "203.0.113.9"}), ("vorgetäuschte Kette", {"X-Forwarded-For": "127.0.0.1, 203.0.113.9"}),
                       ("Unsinn als Adresse", {"X-Forwarded-For": "unbekannt"}), ("Funnel", {"Tailscale-Funnel-Request": "?1"})):
        s = frage(port, host=TS_HOST, kopf=dict(TS, **keks, **kopf))[0]
        pruefe("aus dem Internet (%s) auch mit Schlüssel: 403" % name, s == 403, s)
    srv.shutdown()


def host_kopf():
    print("\n-- Host-Kopf: Alias und Rechnername ja, fremde Namen nein")
    srv, port, _ = dienst("host", 'erlaube = ["192.168.1.0/24"]\n')
    srv.absender = "192.168.1.20"
    for h in ("board", "BOARD:8790", "board.local", "board.local:8790", RECHNER, RECHNER + ".local", "192.168.1.5:8790"):
        s = frage(port, host=h)[0]
        pruefe("erlaubt: %s" % h.replace(RECHNER, "<rechner>"), s == 200, s)
    for h in ("boese.example", "board.boese.example", "board.local.boese.example", "xboard", "board.localx", "ts.net.boese.example", "board:80:80"):
        s = frage(port, host=h)[0]
        pruefe("abgelehnt: %s" % h, s == 403, s)
    srv.absender = "192.168.2.20"
    pruefe("Alias aus einem nicht erlaubten Netz: 403", frage(port, host="board.local")[0] == 403)
    srv.absender = "100.101.102.103"
    s = frage(port, host=RECHNER + ":8790")[0]
    pruefe("Rechnername über Tailscale (MagicDNS): 200", s == 200, s)
    srv.absender = None
    pruefe("Alias, der auf 127.0.0.1 umgebogen wurde (DNS-Rebinding): 403", frage(port, host="board.local")[0] == 403)
    s = frage(port, host="board", kopf=TS)[0]
    pruefe("Alias über den Proxy: 200", s == 200, s)
    srv.shutdown()
    srv, port, _ = dienst("eigen", 'alias = "Aufgaben"\nerlaube = ["192.168.1.0/24"]\n')
    srv.absender = "192.168.1.20"
    s = frage(port, host="aufgaben.local")[0]
    pruefe("eigener Alias aus board.toml: 200", s == 200, s)
    pruefe("dann gilt „board“ nicht mehr: 403", frage(port, host="board.local")[0] == 403)
    srv.shutdown()


def lokal():
    print("\n-- board_lokal.py: dieselben Regeln")
    ordner = TMP / "lokal"
    ordner.mkdir()
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        port = s.getsockname()[1]
    umgebung = dict(os.environ, PYTHONIOENCODING="utf-8", PYTHONUNBUFFERED="1")
    prog = subprocess.Popen([sys.executable, str(WURZEL / "v2" / "board_lokal.py"), "--datei", str(ordner / "board.md"), "--port", str(port)],
                            stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, env=umgebung)
    try:
        for _ in range(50):
            try:
                frage(port)
                break
            except OSError:
                time.sleep(0.1)
        pruefe("dieser PC: 200", frage(port)[0] == 200)
        pruefe("über den Proxy aus dem Tailnet: 200", frage(port, host=TS_HOST, kopf=TS)[0] == 200)
        s = frage(port, host=RECHNER, kopf=TS)[0]
        pruefe("Rechnername über den Proxy: 200", s == 200, s)
        s = frage(port, host=TS_HOST, kopf=dict(TS, **{"X-Forwarded-For": "203.0.113.9"}))[0]
        pruefe("über den Proxy aus dem Internet: 403", s == 403, s)
        pruefe("fremder Name: 403", frage(port, host="boese.example")[0] == 403)
        s = frage(port, "PUT", "/board.md", TS_HOST, dict(TS, **{"If-Match": "*", "Origin": "https://" + TS_HOST}), "# Test\n")[0]
        pruefe("speichern unter https: 204", s == 204, s)
        s = frage(port, "PUT", "/board.md", None, {"If-Match": "*", "Origin": "http://boese.example"}, "# Test\n")[0]
        pruefe("speichern aus fremder Seite: 403", s == 403, s)
    finally:
        prog.terminate()
        aus = prog.communicate(timeout=10)[0].decode("utf-8", "replace")
    pruefe("Start nennt die Adresse für diesen PC", "http://localhost:%d/" % port in aus, aus)


class TestName(board_lokal.HeimnetzName):
    """Wie im Betrieb, aber auf 127.0.0.1 und eigenem Port: im echten Heimnetz ist davon nichts zu sehen."""
    PORT = 15353

    def __init__(self, alias, adresse):
        self.adresse, self.namen = adresse, []
        super().__init__(alias, lambda: {"127.0.0.1": board_lokal.ipaddress.ip_network("127.0.0.0/8")}, self.namen.append)

    def ansage(self, schnittstelle):
        return self.adresse


def warte(bedingung, sekunden=12):
    bis = time.monotonic() + sekunden
    while time.monotonic() < bis:
        if bedingung():
            return True
        time.sleep(0.05)
    return False


def mdns_socket(port=0):
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    if port and hasattr(socket, "SO_REUSEPORT") and not sys.platform.startswith("linux"):
        s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEPORT, 1)
    s.bind(("", port) if port else ("127.0.0.1", 0))
    s.setsockopt(socket.IPPROTO_IP, socket.IP_MULTICAST_IF, socket.inet_aton("127.0.0.1"))
    if port:
        s.setsockopt(socket.IPPROTO_IP, socket.IP_ADD_MEMBERSHIP, socket.inet_aton(TestName.GRUPPE) + socket.inet_aton("127.0.0.1"))
    s.settimeout(1)
    return s


def mdns_frage(name, typ=1, roh=None):
    """Fragt wie ein einfacher DNS-Client und liefert die gelesene Antwort oder None."""
    with mdns_socket() as s:
        s.sendto(roh or struct.pack("!6H", 4711, 0, 1, 0, 0, 0) + board_lokal.dns_name(name) + struct.pack("!2H", typ, 1), (TestName.GRUPPE, TestName.PORT))
        try:
            return board_lokal.dns_lesen(s.recvfrom(9000)[0])
        except OSError:
            return None


def a_daten(antwort):
    return [socket.inet_ntoa(e[4]) for e in antwort[3] if e[1] == 1] if antwort else []


def heimnetz():
    print("\n-- board.local im Heimnetz (mDNS, nachgestellt auf 127.0.0.1)")
    eins, zwei = TestName("board", "192.168.1.10"), TestName("board", "192.168.1.11")
    eins.start()
    pruefe("der Erste heißt board.local", warte(lambda: eins.namen) and eins.namen == ["board.local"], eins.namen)
    r = mdns_frage("board.local")
    pruefe("Frage nach board.local: richtige Adresse, mit ID und Frage", a_daten(r) == ["192.168.1.10"] and r[0] == 4711 and r[2] == [("board.local", 1, 1)], r)
    pruefe("Groß geschrieben geht auch", a_daten(mdns_frage("Board.Local")) == ["192.168.1.10"])
    r = mdns_frage("board.local", 28)
    pruefe("Frage nach IPv6: ausdrücklich „gibt es nicht“ (NSEC)", r and r[3][0][1] == 47, r)
    pruefe("und ohne IPv4-Adresse dabei, sonst findet Windows den Namen nicht", r and [e[1] for e in r[3]] == [47], r)
    pruefe("andere Namen bleiben unbeantwortet", mdns_frage("drucker.local") is None)
    mdns_frage("", roh=b"\0\0\0\0\0\1\0\0\0\0\0\0\xc0\x0c")
    mdns_frage("", roh=os.urandom(60))
    pruefe("kaputte Pakete stören nicht", a_daten(mdns_frage("board.local")) == ["192.168.1.10"])
    zwei.start()
    pruefe("zweites Board im selben Netz: board-2.local", warte(lambda: zwei.namen) and zwei.namen == ["board-2.local"], zwei.namen)
    pruefe("beide sind erreichbar", a_daten(mdns_frage("board.local")) == ["192.168.1.10"] and a_daten(mdns_frage("board-2.local")) == ["192.168.1.11"])
    with mdns_socket(TestName.PORT) as s:
        eins.beenden()
        abmeldung = False
        try:
            for _ in range(10):
                abmeldung = abmeldung or any(e[0] == "board.local" and e[3] == 0 for e in board_lokal.dns_lesen(s.recvfrom(9000)[0])[3])
        except OSError:
            pass
    pruefe("beim Beenden meldet er sich ab", abmeldung and not eins.is_alive())
    zwei.beenden()
    gleich = [TestName("board", "192.168.1.%d" % n) for n in (20, 21)]
    for g in gleich:
        g.start()
    warte(lambda: all(g.namen for g in gleich))
    time.sleep(1.5)
    namen = sorted(g.namen[-1] if g.namen else "" for g in gleich)
    pruefe("gleichzeitig gestartet: trotzdem zwei Namen", namen == ["board-2.local", "board.local"], namen)
    for g in gleich:
        g.beenden()


def adressen():
    print("\n-- Wann meldet er sich, und was steht beim Start da")
    echt = board_lokal.absende_ip
    board_lokal.absende_ip = lambda z: "100.101.102.103" if str(z).startswith("100.") else "192.168.1.5" if str(z).startswith("192.168.1.") else "192.168.9.9"
    try:
        zu, heim, ts = ["127.0.0.1", "::1"], ["127.0.0.1", "192.168.1.0/24"], ["127.0.0.1", "100.64.0.0/10"]
        pruefe("Standard (nur dieser PC): keine Ansage", board_lokal.heimnetze("127.0.0.1", zu) == {} and board_lokal.heimnetze("0.0.0.0", zu) == {})
        pruefe("Heimnetz erlaubt, lauscht aber nur auf 127.0.0.1: keine Ansage", board_lokal.heimnetze("127.0.0.1", heim) == {})
        pruefe("nur Tailscale erlaubt: keine Ansage", board_lokal.heimnetze("0.0.0.0", ts) == {})
        pruefe("öffentliches Netz erlaubt: keine Ansage", board_lokal.heimnetze("0.0.0.0", ["8.8.8.0/24", "0.0.0.0/0"]) == {})
        pruefe("erlaubtes Netz, in dem dieser PC nicht ist: keine Ansage", board_lokal.heimnetze("0.0.0.0", ["10.0.0.0/24"]) == {})
        pruefe("Heimnetz erlaubt: Ansage dort", list(board_lokal.heimnetze("0.0.0.0", heim)) == ["192.168.1.5"])
        pruefe("nur ein Handy erlaubt: Ansage in seinem Netz", list(board_lokal.heimnetze("0.0.0.0", ["192.168.1.77"])) == ["192.168.1.5"])
        pruefe("ohne Alias keine Ansage", board_lokal.im_heimnetz_melden(None, "0.0.0.0", 1, "", heim) is None)
        urls = [u for _, u in board_lokal.adressen("0.0.0.0", 8790, "board", heim + ts)]
        soll = ["http://%s:8790/" % n for n in ("localhost", "board.local", "192.168.1.5", board_lokal.rechnername(), "100.101.102.103")]
        pruefe("alle Adressen beim Start", urls == soll, urls)
        pruefe("Standard nennt nur localhost", [u for _, u in board_lokal.adressen("127.0.0.1", 8790, "board", zu)] == ["http://localhost:8790/"])
        urls = [u for _, u in board_lokal.adressen("100.101.102.103", 8790, "board", zu)]
        pruefe("nur an Tailscale gebunden: Rechnername und Tailscale-Adresse", urls == soll[3:], urls)
    finally:
        board_lokal.absende_ip = echt
    for a in ("board.local", "mein board", "-board", "localhost", "bücher", "a" * 51):
        try:
            board_lokal.alias_pruefen(a)
            pruefe("ungültiger Alias %r abgelehnt" % a[:12], False)
        except ValueError:
            pruefe("ungültiger Alias %r abgelehnt" % a[:12], True)
    pruefe("Alias wird klein geschrieben, leer heißt aus", board_lokal.alias_pruefen(" Board ") == "board" and board_lokal.alias_pruefen("") == "")
    ordner = TMP / "warnung"
    ordner.mkdir()
    (ordner / "board.toml").write_text('datei = "board.md"\nalias = "mein board"\n', encoding="utf-8")
    c = board_dienst.Einstellungen(ordner / "board.toml")
    pruefe("board.toml mit ungültigem Alias: Warnung, Dienst läuft ohne", c.alias == "" and any("Alias" in w for w in c.warnungen), c.warnungen)


def main():
    hinter_proxy()
    host_kopf()
    lokal()
    heimnetz()
    adressen()
    schlecht = ergebnisse.count(False)
    print("\n%d FEHLT" % schlecht if schlecht else "\nALLES OK (%d Prüfungen)" % len(ergebnisse))
    sys.exit(1 if schlecht else 0)


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    main()
