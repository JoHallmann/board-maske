#!/usr/bin/env python3
"""Board-Maske, lokaler Dienst fuer den Zugriff vom Handy ueber das eigene VPN.

Zeigt die Board-Maske (index.html aus demselben Ordner) an und liest und schreibt genau EINE Datei:
die Board-Datei, die beim Start angegeben wird. Nur Python-Standardbibliothek, kein Netzwerkzugriff nach aussen.

  python board_lokal.py --datei "C:\\Pfad\\board.md"                       # nur dieser PC: http://127.0.0.1:8790/
  python board_lokal.py --datei board.md --host 100.101.102.103          # Tailscale-Adresse des PCs
  python board_lokal.py --datei board.md --host 10.77.0.1 --erlaube 10.77.0.0/24   # WireGuard
  python board_lokal.py --datei board.md --host 0.0.0.0 --erlaube 192.168.1.0/24   # Heimnetz: http://board.local:8790/
  python board_lokal.py --datei board.md --inbox                         # zusaetzlich Dateien vom Handy in den Ordner inbox

Alias (--alias, Standard "board"): Ist das Heimnetz erlaubt, meldet sich der Dienst dort per mDNS als board.local. Gibt es
den Namen im Netz schon, nimmt er board-2.local. Ueber Tailscale gibt es kein .local, dort gilt der Rechnername (MagicDNS).

Mit --inbox [ORDNER] (Standard aus) nimmt der Dienst Dateien fuer die Claude-Inbox an (je hoechstens 25 MB) und legt sie
in diesen Ordner (relativ zur Board-Datei, Standard "inbox"). Vorhandene Dateien werden nie ueberschrieben.

Sicherheit:
- Antwortet nur Clients aus 127.0.0.0/8, ::1, Tailscale (100.64.0.0/10, fd7a:115c:a1e0::/48) und --erlaube-Netzen.
- Host-Kopf muss eine IP-Adresse, localhost, ein *.ts.net-Name, der Alias oder der eigene Rechnername sein (Schutz gegen
  DNS-Rebinding).
- Hinter einem Proxy auf diesem PC (z. B. tailscale serve) zaehlt der Absender, den der Proxy nennt, nicht 127.0.0.1.
  Anfragen aus dem Internet (Tailscale Funnel) werden abgelehnt.
- Schreiben nur mit passendem If-Match (sonst 412) und ohne fremden Origin-Kopf; atomar ueber eine Zwischendatei.
- Die ausgelieferte Seite erlaubt Verbindungen nur zu diesem Dienst (connect-src 'self'), sonst nirgendwohin.
- Inbox (nur mit --inbox): Dateiname wird bereinigt, nur direkt in den Inbox-Ordner, nie ueberschreiben, gleiche Pruefungen.

Version @@VERSION@@ · Lizenz MIT · kein Support.
"""
import argparse
import hashlib
import http.server
import ipaddress
import json
from html import escape
import os
import re
import select
import socket
import struct
import sys
import tempfile
import threading
import time
import unicodedata
from pathlib import Path
from urllib.parse import unquote

ORDNER = Path(__file__).resolve().parent
MAX_GROESSE = 20 * 1024 * 1024
MAX_INBOX = 25 * 1024 * 1024
STANDARD_NETZE = ["127.0.0.0/8", "::1/128", "100.64.0.0/10", "fd7a:115c:a1e0::/48"]
TAILSCALE = ipaddress.ip_network("100.64.0.0/10")
PROXY_KOEPFE = ("x-forwarded-", "x-real-ip", "forwarded", "via", "tailscale-")     # Anfaenge, klein geschrieben
SPERRE = threading.Lock()


def etag(daten):
    return '"' + hashlib.sha256(daten).hexdigest()[:32] + '"'


def seite_fuer_dienst(html, inbox="", datei=""):
    """Die Seite ist fuer 'kein Netz' gebaut. Fuer den Dienst darf sie genau mit diesem Dienst sprechen."""
    html = html.replace("connect-src 'none'", "connect-src 'self'", 1)
    # Vorschaubilder der Anhaenge direkt vom Dienst (ansicht/), statt jede Datei vorab ganz zu laden. Das leere
    # Symbol haelt den Browser davon ab, mit dem erlaubten 'self' nun /favicon.ico zu holen (404 in der Konsole).
    html = html.replace("img-src data: blob:", "img-src data: blob: 'self'", 1)
    meta = '<meta name="board-server" content="1">\n<link rel="icon" href="data:,">' + ('\n<meta name="board-inbox" content="%s">' % escape(inbox, quote=True) if inbox else "")
    if datei:
        meta += '\n<meta name="board-datei" content="%s">' % escape(datei, quote=True)
    return html.replace("<head>", "<head>\n" + meta, 1)


def sicherer_name(name):
    """Nur ein Dateiname, kein Pfad: Trenner, Steuerzeichen und Windows-Sonderzeichen raus, keine Punkte vorn/hinten."""
    n = unicodedata.normalize("NFC", name)
    n = re.sub(r'[\\/:*?"<>|\x00-\x1f\x7f-\x9f\u2028\u2029]+', "_", n)[:120].strip(" .")
    if not n or re.fullmatch(r"(?i)(con|prn|aux|nul|com[0-9\u00b9\u00b2\u00b3]|lpt[0-9\u00b9\u00b2\u00b3]|conin\$|conout\$)(\..*)?", n):
        n = "datei_" + n
    return n


def freier_name(ordner, name):
    stamm, punkt, endung = name.rpartition(".")
    if not stamm:
        stamm, punkt, endung = name, "", ""
    for i in range(1, 1000):
        n = name if i == 1 else "%s (%d)%s%s" % (stamm, i, punkt, endung)
        if not (ordner / n).exists():
            return n
    raise OSError(17, "zu viele gleichnamige Dateien")


def atomar_schreiben(ziel, daten):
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


# ---------------------------------------------------------------- Namen: Alias, Rechnername, board.local

def alias_pruefen(alias):
    """Klein geschrieben und als Name im Netz brauchbar, "" = aus. Sonst ValueError."""
    a = str(alias).strip().lower()
    if a and (a == "localhost" or not re.fullmatch(r"[a-z0-9](?:[a-z0-9-]{0,48}[a-z0-9])?", a)):
        raise ValueError("Alias %r: nur Buchstaben a bis z, Ziffern und Bindestrich, hoechstens 50 Zeichen" % alias)
    return a


def rechnername():
    """Der eigene Name so, wie ihn Tailscale (MagicDNS) und Router fuehren: klein, ohne Domain, Sonderzeichen als Bindestrich."""
    return re.sub(r"[^a-z0-9-]+", "-", socket.gethostname().split(".")[0].lower()).strip("-")


def eigene_namen(alias):
    """Namen, unter denen der Dienst ohne weitere Angabe erreichbar ist."""
    kurz = {alias, rechnername(), socket.gethostname().split(".")[0].lower()} - {""}
    return kurz | {n + ".local" for n in kurz}


def absende_ip(ziel):
    """Die eigene IPv4-Adresse, von der aus ziel erreicht wuerde. UDP connect sendet nichts. None ohne Weg."""
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
        try:
            s.connect((str(ziel), 9))
            return s.getsockname()[0]
        except OSError:
            return None


def heimnetze(host, erlaube):
    """{eigene IPv4-Adresse: Netz} fuer die mit erlaube geoeffneten privaten Netze, in denen der Dienst auch lauscht.
    Leer, solange nichts geoeffnet ist: ohne Freigabe des Heimnetzes meldet sich der Dienst dort nicht."""
    gefunden = {}
    for n in erlaube:
        netz = ipaddress.ip_network(n, strict=False)
        if netz.version != 4 or not netz.is_private or netz.is_loopback or netz.subnet_of(TAILSCALE):
            continue
        weit = netz if netz.prefixlen <= 24 else netz.supernet(new_prefix=24)      # einzelnes Geraet erlaubt: sein Netz
        ip = absende_ip(netz.network_address + (1 if netz.prefixlen < 31 else 0))
        if ip and ipaddress.ip_address(ip) in weit and host in ("0.0.0.0", ip):
            gefunden[ip] = weit
    return gefunden


def tailscale_ip():
    ip = absende_ip("100.100.100.100")
    return ip if ip and ipaddress.ip_address(ip) in TAILSCALE else None


def adressen(host, port, alias, erlaube):
    """[(wo, Adresse)]: alle merkbaren Adressen dieses Dienstes, fuer die Ausgabe beim Start."""
    liste, offen, ts = [], host == "0.0.0.0", tailscale_ip()
    if offen or host in ("127.0.0.1", "localhost"):
        liste.append(("Dieser PC", "localhost"))
    netze = heimnetze(host, erlaube)
    if netze:
        liste += [("Heimnetz", alias + ".local")] if alias else []
        liste += [("Heimnetz", ip) for ip in netze]
    if ts and (offen or host == ts):
        liste += [("Tailscale", rechnername()), ("Tailscale", ts)]
    return [(wo, "http://%s:%d/" % (name, port)) for wo, name in liste]


def adressen_text(host, port, alias, erlaube):
    return "\n".join("  %-10s %s" % (wo + ":", url) for wo, url in adressen(host, port, alias, erlaube))


def dns_name(name):
    return b"".join(bytes([len(x)]) + x for x in name.encode("ascii").split(b".")) + b"\0"


def dns_lesen(d):
    """(ID, Antwort?, Fragen [(Name, Typ, Klasse)], Eintraege [(Name, Typ, Klasse, TTL, Daten)]). ValueError bei Unsinn."""
    def name(i):
        teile, ende, spruenge = [], None, 0
        while True:
            n = d[i]
            if n & 0xC0 == 0xC0:
                ende = i + 2 if ende is None else ende
                spruenge += 1
                if spruenge > 20:
                    raise ValueError("Schleife im Namen")
                i = (n & 0x3F) << 8 | d[i + 1]
            elif n == 0:
                return ".".join(teile).lower(), i + 1 if ende is None else ende
            else:
                teile.append(d[i + 1:i + 1 + n].decode("utf-8", "replace"))
                if len(teile) > 40:
                    raise ValueError("Name zu lang")
                i += n + 1
    try:
        kennung, flags, nf, na, nn, nz = struct.unpack_from("!6H", d)
        i, fragen, eintraege = 12, [], []
        for _ in range(nf):
            n, i = name(i)
            fragen.append((n,) + struct.unpack_from("!2H", d, i))
            i += 4
        for _ in range(na + nn + nz):
            n, i = name(i)
            typ, klasse, ttl, laenge = struct.unpack_from("!2HIH", d, i)
            i += 10
            if i + laenge > len(d):
                raise ValueError("abgeschnitten")
            eintraege.append((n, typ, klasse, ttl, d[i:i + laenge]))
            i += laenge
        return kennung, bool(flags & 0x8000), fragen, eintraege
    except (IndexError, struct.error) as f:
        raise ValueError(str(f))


class HeimnetzName(threading.Thread):
    """Meldet den Dienst im Heimnetz als <alias>.local (mDNS, RFC 6762), nur mit der Standardbibliothek.

    netze() liefert {eigene Adresse: Netz}. Vor dem Melden wird gefragt, ob es den Namen schon gibt; wenn ja, kommt
    <alias>-2.local und so weiter. gemeldet(name) wird bei jedem neuen Namen gerufen, name = None heisst: aufgegeben."""
    GRUPPE, PORT, VERSUCHE = "224.0.0.251", 5353, 20
    A, NSEC, JEDER = 1, 47, 255

    def __init__(self, alias, netze, gemeldet):
        super().__init__(daemon=True)
        self.alias, self.netze, self.gemeldet = alias, netze, gemeldet
        self.name_lokal, self.aktiv, self.ende, self.sock = "", {}, threading.Event(), None

    def ansage(self, schnittstelle):        # eigene Methode nur fuer den Test
        return schnittstelle

    def beenden(self):
        self.ende.set()
        if self.is_alive():
            self.join(3)

    # ---- Pakete
    def daten(self):
        return {socket.inet_aton(self.ansage(ip)) for ip in self.aktiv}

    def eintrag(self, ip, typ, ttl=120, flush=True):
        n = dns_name(self.name_lokal)
        inhalt = socket.inet_aton(self.ansage(ip)) if typ == self.A else n + b"\0\x01\x40"     # NSEC: es gibt nur A
        return n + struct.pack("!2HIH", typ, 0x8001 if flush else 1, ttl, len(inhalt)) + inhalt

    def an_alle(self, paket_fuer):
        for ip in list(self.aktiv):
            try:
                self.sock.setsockopt(socket.IPPROTO_IP, socket.IP_MULTICAST_IF, socket.inet_aton(ip))
                self.sock.sendto(paket_fuer(ip), (self.GRUPPE, self.PORT))
            except OSError:
                pass

    def melden(self, ttl=120):
        self.an_alle(lambda ip: struct.pack("!6H", 0, 0x8400, 0, 1, 0, 0) + self.eintrag(ip, self.A, ttl))

    def empfangen(self, sekunden):
        """Naechstes brauchbares Paket aus einem der eigenen Netze: (Paket, Absender, eigene Adresse dort) oder None."""
        bis = time.monotonic() + sekunden
        while not self.ende.is_set():
            rest = bis - time.monotonic()
            if rest <= 0 or not select.select([self.sock], [], [], min(rest, 0.5))[0]:
                if rest <= 0:
                    return None
                continue
            try:
                d, absender = self.sock.recvfrom(9000)
                von = ipaddress.ip_address(absender[0])
                hier = next((ip for ip, netz in self.aktiv.items() if von in netz), None)
                if hier:
                    return dns_lesen(d), absender, hier
            except (OSError, ValueError):       # OSError: Windows meldet hier unzustellbare Antworten
                continue
        return None

    def fremde(self, paket):
        """Daten fremder A-Eintraege fuer unseren Namen (Abmeldungen mit TTL 0 zaehlen nicht)."""
        return [x[4] for x in paket[3] if x[0] == self.name_lokal and x[1] == self.A and x[3] and x[4] not in self.daten()]

    # ---- Ablauf
    def oeffnen(self):
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        try:
            s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)        # 5353 teilen sich alle mDNS-Programme
            if hasattr(socket, "SO_REUSEPORT") and not sys.platform.startswith("linux"):
                s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEPORT, 1)
            s.bind(("", self.PORT))
            s.setsockopt(socket.IPPROTO_IP, socket.IP_MULTICAST_TTL, 255)
            s.setsockopt(socket.IPPROTO_IP, socket.IP_MULTICAST_LOOP, 1)
            for ip in self.aktiv:
                s.setsockopt(socket.IPPROTO_IP, socket.IP_ADD_MEMBERSHIP, socket.inet_aton(self.GRUPPE) + socket.inet_aton(ip))
        except OSError:
            s.close()
            raise
        self.sock = s

    def frei(self):
        """Ist der Name frei? Dreimal fragen; fragt gleichzeitig ein anderer, gewinnt die groessere Adresse (RFC 6762, 8.2)."""
        versuch = 0
        while versuch < 3 and not self.ende.is_set():
            versuch += 1
            self.an_alle(lambda ip: struct.pack("!6H", 0, 0, 1, 0, 1, 0) + dns_name(self.name_lokal)
                         + struct.pack("!2H", self.JEDER, 1) + self.eintrag(ip, self.A, flush=False))
            bis = time.monotonic() + 0.25
            while time.monotonic() < bis and not self.ende.is_set():
                x = self.empfangen(max(0.0, bis - time.monotonic()))
                fremd = self.fremde(x[0]) if x else []
                if fremd and x[0][1]:
                    return False
                if fremd and max(fremd) > max(self.daten()):
                    self.ende.wait(1)           # der andere darf zuerst, danach von vorn
                    versuch = 0
                    break
        return not self.ende.is_set()

    def name_finden(self):
        for i in range(1, self.VERSUCHE + 1):
            self.name_lokal = "%s%s.local" % (self.alias, "" if i == 1 else "-%d" % i)
            if self.frei():
                return True
            if self.ende.is_set():
                break
        return False

    def beantworten(self, paket, absender, hier):
        kennung, _, fragen, eintraege = paket
        meine = [f for f in fragen if f[0] == self.name_lokal and f[2] & 0x7FFF in (1, 255)]
        if not meine:
            return
        eigen = socket.inet_aton(self.ansage(hier))
        if any(x[0] == self.name_lokal and x[1] == self.A and x[4] == eigen and x[3] >= 60 for x in eintraege):
            return                              # der Frager kennt die Antwort schon
        alt = absender[1] != self.PORT          # einfacher DNS-Frager: direkte Antwort mit seiner ID und Frage
        ttl = 10 if alt else 120
        a, nsec = self.eintrag(hier, self.A, ttl, not alt), self.eintrag(hier, self.NSEC, ttl, not alt)
        # Auf die Frage nach IPv6 nur "gibt es nicht" (NSEC). Haengt die IPv4-Adresse mit dran, findet Windows den Namen
        # meistens gar nicht, sobald ein Programm nach beiden Adressarten fragt (Browser, curl).
        mit_a = any(f[1] in (self.A, self.JEDER) for f in meine)
        koerper = a + nsec if mit_a else nsec
        if alt:
            f = meine[0]
            kopf = struct.pack("!6H", kennung, 0x8400, 1, 1, 0, int(mit_a)) + dns_name(f[0]) + struct.pack("!2H", f[1], f[2] & 0x7FFF)
        else:
            kopf = struct.pack("!6H", 0, 0x8400, 0, 1, 0, int(mit_a))
        try:
            self.sock.setsockopt(socket.IPPROTO_IP, socket.IP_MULTICAST_IF, socket.inet_aton(hier))
            direkt = alt or all(f[2] & 0x8000 for f in meine)
            self.sock.sendto(kopf + koerper, absender if direkt else (self.GRUPPE, self.PORT))
        except OSError:
            pass

    def betrieb(self):
        """Antworten, bis sich die eigenen Adressen aendern (True) oder ein anderer denselben Namen meldet (False)."""
        self.melden()
        naechste, zweite = time.monotonic() + 30, time.monotonic() + 1
        while not self.ende.is_set():
            x = self.empfangen(1)
            jetzt = time.monotonic()
            if zweite and jetzt >= zweite:
                self.melden()
                zweite = None
            if x and x[0][1] and self.fremde(x[0]):
                self.ende.wait(1)
                return False
            if x and not x[0][1]:
                self.beantworten(*x)
            if jetzt >= naechste:
                naechste = jetzt + 30
                if self.netze() != self.aktiv:
                    return True
        self.melden(ttl=0)                      # abmelden
        return True

    def run(self):
        bekannt = ""
        while not self.ende.is_set():
            self.aktiv = self.netze()
            if not self.aktiv:                  # gerade nicht im Heimnetz
                self.ende.wait(30)
                continue
            try:
                self.oeffnen()
            except OSError as f:
                sys.stderr.write("%s.local im Heimnetz geht nicht: %s\n" % (self.alias, f.strerror or f))
                return self.gemeldet(None)
            try:
                while not self.ende.is_set():
                    if not self.name_finden():
                        if not self.ende.is_set():
                            self.gemeldet(None)
                        return
                    if self.name_lokal != bekannt:
                        bekannt = self.name_lokal
                        self.gemeldet(bekannt)
                    if self.betrieb():
                        break
            finally:
                self.sock.close()


def im_heimnetz_melden(klasse, host, port, alias, erlaube):
    """Startet die Ansage von <alias>.local, wenn das Heimnetz geoeffnet ist; sonst None."""
    if not alias or not heimnetze(host, erlaube):
        return None

    def gemeldet(name):
        if name is None:
            print("Im Heimnetz gibt es keinen freien Namen %s.local, bitte Rechnername oder IP-Adresse nehmen." % alias, flush=True)
            return
        klasse.rechner = klasse.rechner | {name, name[:-len(".local")]}
        zusatz = "" if name == alias + ".local" else "  (%s.local gehört schon einem anderen Gerät; eigener Name: Einstellung alias)" % alias
        print("Im Heimnetz gemeldet: http://%s:%d/%s" % (name, port, zusatz), flush=True)
    faden = HeimnetzName(alias, lambda: heimnetze(host, erlaube), gemeldet)
    faden.start()
    return faden


class Dienst(http.server.BaseHTTPRequestHandler):
    server_version = "BoardLokal/1"
    sys_version = ""
    protocol_version = "HTTP/1.1"
    datei = None
    inbox = None
    inbox_name = ""
    netze = []
    namen = set()       # mit --name erlaubt
    rechner = set()     # Alias und Rechnername, siehe eigene_namen()

    def log_message(self, fmt, *args):     # nur Methode, Pfad und Status, nie Inhalte
        sys.stderr.write("%s %s\n" % (self.address_string(), fmt % args))

    # Zugang. Ein Proxy auf diesem PC (tailscale serve) verbindet sich von 127.0.0.1, die Anfrage kommt aber von einem
    # anderen Geraet. "Dieser PC" ist deshalb nur, wer direkt und unter localhost oder 127.0.0.1 kommt.
    def verbindung(self):
        try:
            ip = ipaddress.ip_address(self.client_address[0].split("%")[0])
        except ValueError:
            return None
        return ip.ipv4_mapped if ip.version == 6 and ip.ipv4_mapped else ip

    def ueber_proxy(self):
        v = self.verbindung()
        return v is not None and v.is_loopback and any(k.lower().startswith(PROXY_KOEPFE) for k in self.headers.keys())

    def ip(self):
        """Adresse des Geraets, das fragt. Hinter einem Proxy die letzte in X-Forwarded-For (die setzt der Proxy selbst),
        None, wenn sie fehlt oder die Anfrage ueber Funnel aus dem Internet kommt."""
        if not self.ueber_proxy():
            return self.verbindung()
        if self.headers.get("Tailscale-Funnel-Request"):
            return None
        try:
            return ipaddress.ip_address((self.headers.get_all("X-Forwarded-For") or [""])[-1].rsplit(",", 1)[-1].strip())
        except ValueError:
            return None

    def host_name(self):
        """Name oder Adresse aus dem Host-Kopf ohne Port, "" wenn er unbrauchbar ist."""
        m = re.match(r"^\[([0-9a-f:.]+)\](?::\d+)?$|^([^:]+)(?::\d+)?$", (self.headers.get("Host") or "").strip().lower())
        return (m.group(1) or m.group(2) or "") if m else ""

    def direkt_lokal(self):
        v = self.verbindung()
        return v is not None and v.is_loopback and not self.ueber_proxy()

    def dieser_pc(self):
        name = self.host_name()
        try:
            return self.direkt_lokal() and (name == "localhost" or ipaddress.ip_address(name).is_loopback)
        except ValueError:
            return False

    def erlaubt(self):
        ip = self.ip()
        if ip is None or not any(ip in n for n in self.netze if n.version == ip.version):
            return False
        name = self.host_name()
        try:
            ipaddress.ip_address(name)
            return True
        except ValueError:
            if name == "localhost" or name.endswith(".ts.net") or name in self.namen:
                return True
        # Alias und Rechnername zeigen nie auf 127.0.0.1. Kommt so eine Anfrage direkt von dort, hat jemand im Netz den
        # Namen umgebogen (DNS-Rebinding).
        return name in self.rechner and not self.direkt_lokal()

    def gleiche_herkunft(self, pflicht=False):
        """Origin ist diese Seite selbst (hinter einem Proxy unter https). Ohne pflicht darf der Kopf fehlen."""
        herkunft, host = (self.headers.get("Origin") or "").lower(), (self.headers.get("Host") or "").lower()
        return herkunft in ("http://" + host, "https://" + host) if herkunft else not pflicht

    def senden(self, status, daten=b"", typ="text/plain; charset=utf-8", kopf=None):
        self.send_response(status)
        self.send_header("Content-Type", typ)
        self.send_header("Content-Length", str(len(daten)))
        kopf = dict(kopf or {})
        self.send_header("Cache-Control", kopf.pop("Cache-Control", "no-store"))
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("X-Frame-Options", "DENY")
        self.send_header("Cross-Origin-Resource-Policy", "same-origin")
        for k, v in (kopf or {}).items():
            self.send_header(k, v)
        if self.command == "PUT" and status >= 400:     # Koerper evtl. ungelesen: Verbindung nicht wiederverwenden
            self.send_header("Connection", "close")
            self.close_connection = True
        self.end_headers()
        if self.command != "HEAD" and daten:
            self.wfile.write(daten)

    def do_HEAD(self):
        self.do_GET()

    def do_GET(self):
        if not self.erlaubt():
            return self.senden(403, b"verboten\n")
        pfad = self.path.split("?", 1)[0]
        if pfad in ("/", "/index.html"):
            html = (ORDNER / "index.html").read_text(encoding="utf-8")
            return self.senden(200, seite_fuer_dienst(html, self.inbox_name if self.inbox is not None else "", self.datei.name).encode("utf-8"), "text/html; charset=utf-8")
        if pfad == "/handy.html" and (ORDNER / "handy.html").is_file():
            return self.senden(200, (ORDNER / "handy.html").read_bytes(), "text/html; charset=utf-8")
        if pfad == "/board.md":
            with SPERRE:
                daten = self.datei.read_bytes() if self.datei.exists() else b""
            tag = etag(daten)
            if self.headers.get("If-None-Match") == tag:
                return self.senden(304, kopf={"ETag": tag})
            return self.senden(200, daten, "text/markdown; charset=utf-8", {"ETag": tag})
        return self.senden(404, b"nicht gefunden\n")

    def do_PUT(self):
        if not self.erlaubt():
            return self.senden(403, b"verboten\n")
        pfad = self.path.split("?", 1)[0]
        inbox = pfad.startswith("/inbox/") and self.inbox is not None
        if pfad != "/board.md" and not inbox:
            return self.senden(404, b"nicht gefunden\n")
        if not self.gleiche_herkunft():
            return self.senden(403, b"fremde Herkunft\n")
        try:
            laenge = int(self.headers.get("Content-Length") or "-1")
        except ValueError:
            laenge = -1
        if inbox:
            return self.inbox_ablegen(pfad, laenge)
        if laenge < 0 or laenge > MAX_GROESSE:
            return self.senden(413, b"zu gross oder ohne Laenge\n")
        daten = self.rfile.read(laenge)
        try:
            daten.decode("utf-8")
        except UnicodeDecodeError:
            return self.senden(400, b"kein UTF-8\n")
        with SPERRE:
            alt = self.datei.read_bytes() if self.datei.exists() else b""
            erwartet = self.headers.get("If-Match")
            if not erwartet or (erwartet != "*" and erwartet != etag(alt)):
                return self.senden(412, b"Datei wurde inzwischen geaendert\n", kopf={"ETag": etag(alt)})
            try:
                atomar_schreiben(self.datei, daten)
            except OSError as e:
                return self.senden(503, ("Schreiben fehlgeschlagen: %s\n" % e.strerror).encode("utf-8"))
            self.geschrieben(alt, daten)
        return self.senden(204, kopf={"ETag": etag(daten)})

    def geschrieben(self, alt, neu):     # Haken fuer board_dienst.py (Ereignisse fuer den Wecker)
        pass

    def inbox_ablegen(self, pfad, laenge):
        if laenge < 0 or laenge > MAX_INBOX:
            return self.senden(413, b"zu gross oder ohne Laenge\n")
        roh = unquote(pfad[len("/inbox/"):], errors="replace") if "/" not in pfad[len("/inbox/"):] else ""
        name = sicherer_name(roh) if roh else ""
        if not name:
            return self.senden(400, b"Dateiname fehlt\n")
        daten = self.rfile.read(laenge)
        if len(daten) != laenge:
            return self.senden(400, b"unvollstaendig\n")
        with SPERRE:
            try:
                self.inbox.mkdir(parents=True, exist_ok=True)
                name = freier_name(self.inbox, name)
                atomar_schreiben(self.inbox / name, daten)
            except OSError as e:
                return self.senden(503, ("Ablegen fehlgeschlagen: %s\n" % (e.strerror or e)).encode("utf-8"))
        return self.senden(201, json.dumps({"name": name}).encode("utf-8"), "application/json")


def main():
    ap = argparse.ArgumentParser(description="Board-Maske lokal bereitstellen (eine Datei, nur eigenes Netz).")
    ap.add_argument("--datei", required=True, help="Pfad zur Board-Datei (Markdown)")
    ap.add_argument("--host", default="127.0.0.1", help="Adresse, auf der gelauscht wird (Standard 127.0.0.1)")
    ap.add_argument("--port", type=int, default=8790)
    ap.add_argument("--erlaube", action="append", default=[], metavar="NETZ", help="weiteres erlaubtes Netz, z. B. 10.77.0.0/24")
    ap.add_argument("--name", action="append", default=[], help="weiterer erlaubter Hostname, z. B. pc.heimnetz")
    ap.add_argument("--alias", default="board", help="Name im Heimnetz, dort <alias>.local (Standard board, \"\" = aus)")
    ap.add_argument("--inbox", nargs="?", const="inbox", default=None, metavar="ORDNER",
                    help="Dateien fuer die Claude-Inbox annehmen (Standard aus; Ordner relativ zur Board-Datei, Standard inbox)")
    a = ap.parse_args()
    try:
        alias = alias_pruefen(a.alias)
    except ValueError as f:
        sys.exit(str(f))
    datei = Path(a.datei).expanduser().resolve()
    if not datei.parent.is_dir():
        sys.exit("Ordner fehlt: %s" % datei.parent)
    if not (ORDNER / "index.html").is_file():
        sys.exit("index.html fehlt neben board_lokal.py")
    if a.host in ("0.0.0.0", "::"):
        print("Hinweis: lauscht auf allen Netzen; Anfragen von ausserhalb der erlaubten Netze bekommen 403.")
    Dienst.datei = datei
    if a.inbox is not None:
        Dienst.inbox = (datei.parent / a.inbox).resolve()
        Dienst.inbox_name = a.inbox.replace("\\", "/").strip("/") or "inbox"
        print("Inbox: %s" % Dienst.inbox)
    Dienst.netze = [ipaddress.ip_network(n, strict=False) for n in STANDARD_NETZE + a.erlaube]
    Dienst.namen = {n.lower() for n in a.name}
    Dienst.rechner = eigene_namen(alias)
    klasse = http.server.ThreadingHTTPServer
    if ":" in a.host:
        class V6(http.server.ThreadingHTTPServer):
            address_family = socket.AF_INET6
        klasse = V6
    srv = klasse((a.host, a.port), Dienst)
    print("Board-Maske: http://%s:%d/  Datei: %s" % ("[" + a.host + "]" if ":" in a.host else a.host, a.port, datei))
    merkbar = adressen_text(a.host, a.port, alias, a.erlaube)
    if merkbar:
        print(merkbar)
    if not datei.exists():
        print("Die Datei gibt es noch nicht. Sie entsteht, sobald Du im Browser das Board einrichtest.")
    print("Beenden mit Strg+C.")
    sys.stdout.flush()
    ansage = im_heimnetz_melden(Dienst, a.host, a.port, alias, a.erlaube)
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        if ansage:
            ansage.beenden()


if __name__ == "__main__":
    main()
