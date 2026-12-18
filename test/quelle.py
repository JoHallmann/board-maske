#!/usr/bin/env python3
"""Test des Live-Modus (werkzeuge/board_dienst.py, [quelle]) und der Archiv-Einstellungen ([archiv]).
Das "echte Board" ist hier ein Attrappen-Server mit erfundenen Daten; geprueft wird, welche Aufrufe der Dienst
aus einer Aenderung der Board-Datei macht. Aufruf: python test/quelle.py"""
import json
import os
import subprocess
import sys
import tempfile
import threading
import time
import urllib.error
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

WURZEL = Path(__file__).resolve().parent.parent
DIENST = WURZEL / "werkzeuge" / "board_dienst.py"
sys.path.insert(0, str(WURZEL / "werkzeuge"))
import board_format as bf  # noqa: E402

PORT, PORT_ZWEI = 8798, 8800
ERG = []


def pruefe(name, ok, info=""):
    ERG.append(bool(ok))
    print(("ok    " if ok else "FEHLT ") + name + ("" if ok else "  " + str(info)))


def karte(i, text, status="Offen", **w):
    e = {"id": i, "text": text, "projekt": "haushalt", "wer": "anna", "allein": False, "ab": "", "frist": "", "seit": "2026-12-01",
         "erledigt_am": "", "verworfen_am": "", "alle": "", "aufwand": "", "zuletzt": "", "fokus": "", "beschreibung": "", "notiz": "",
         "status": status, "anhaenge": []}
    e.update(w)
    return e


STAND = {"eintraege": [karte("aaa111", "Fenster putzen", neu=True, antwort_neu="2026-12-17 21:41"), karte("bbb222", "Steuer", neu=True, antwort_neu="2026-12-17 21:42"),
                       karte("ddd444", "Nur Feld geaendert", neu=True, antwort_neu=""), karte("ccc333", "Alt", "Erledigt", erledigt_am="2026-12-10")],
         "projekte": ["haushalt"], "quests": [], "kurz": [], "assistent": {"laeuft": False}}
AUFRUFE = []


class Attrappe(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def do_GET(self):
        if self.path == "/api/daten":
            k = json.dumps(STAND).encode()
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(k)))
            self.end_headers()
            self.wfile.write(k)
        elif self.path.startswith("/api/archiv"):
            AUFRUFE.append((self.path, None, None))
            alle = [karte("eee555", "Alte Gardinen", "Erledigt", erledigt_am="2026-10-01", notiz="Stand 01.10.: Gardinen gewaschen",
                          anhaenge=[{"n": 1, "name": "foto.png", "von": "Anna", "zeit": "2026-10-01 10:00", "alt": True},
                                    {"n": 2, "name": "plan.pdf", "von": "Anna", "zeit": "2026-10-01 10:05", "alt": False},
                                    {"n": 3, "name": "rest.txt", "von": "Anna", "zeit": "2026-10-01 10:06"}]),
                    karte("fff666", "Alter Vertrag", "Verworfen", verworfen_am="2026-09-01", beschreibung="Gardinen Vertrag")]
            if "id=fff666" in self.path:
                alle = alle[1:]
            elif "q=Gardinen" in self.path:
                pass
            else:
                alle = []
            k = json.dumps({"eintraege": alle}).encode()
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(k)))
            self.end_headers()
            self.wfile.write(k)
        else:
            self.send_response(404)
            self.end_headers()

    def do_POST(self):
        n = int(self.headers.get("Content-Length") or 0)
        body = self.rfile.read(n).decode()
        AUFRUFE.append((self.path, json.loads(body) if body.startswith("{") else body, self.headers.get("X-Board-Quelle")))
        k = b'{"ok": true, "id": "ddd444"}'
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(k)))
        self.end_headers()
        self.wfile.write(k)


def anfrage(port, methode, pfad, kopf=None, body=None):
    r = urllib.request.Request("http://127.0.0.1:%d%s" % (port, pfad), data=body, method=methode, headers=kopf or {})
    try:
        with urllib.request.urlopen(r, timeout=10) as a:
            return a.status, a.read().decode("utf-8"), dict(a.headers)
    except urllib.error.HTTPError as f:
        return f.code, f.read().decode("utf-8"), dict(f.headers)


def starten(toml, port):
    p = subprocess.Popen([sys.executable, str(DIENST), "--einstellungen", str(toml)], stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
    for _ in range(50):
        time.sleep(0.2)
        try:
            if anfrage(port, "GET", "/board.md")[0] in (200, 502, 503):
                return p
        except OSError:
            pass
    p.kill()
    raise SystemExit("Dienst startet nicht")


def main():
    tmp = Path(tempfile.mkdtemp(prefix="bm_quelle_"))
    zwei = ThreadingHTTPServer(("127.0.0.1", PORT_ZWEI), Attrappe)
    threading.Thread(target=zwei.serve_forever, daemon=True).start()
    toml = tmp / "board.toml"
    toml.write_text('datei = "board.md"\nport = %d\npersonen = ["Anna"]\n[quelle]\nurl = "http://127.0.0.1:%d"\n'
                    '[archiv]\nerledigt_nach_tagen = 3\nverworfen_nach_tagen = -5\npruefen_alle_tage = 7\n' % (PORT, PORT_ZWEI), encoding="utf-8")
    dienst = starten(toml, PORT)
    try:
        st, text, kopf = anfrage(PORT, "GET", "/board.md")
        pruefe("Lesen: Karten des echten Boards", st == 200 and "Fenster putzen" in text and "^bbb222" in text, st)
        pruefe("Lesen: Abschnitte stimmen", "## Offen" in text and "## Erledigt" in text)
        pruefe("Dienst: kein Wecker und kein Archivieren im Live-Modus", anfrage(PORT, "PUT", "/archiv", {"Origin": "http://127.0.0.1:%d" % PORT}, b"x")[0] in (403, 404))
        st, seite, _ = anfrage(PORT, "GET", "/")
        pruefe("Meta: Live-Modus gemeldet", 'name="board-quelle"' in seite)
        pruefe("Meta: Archivfristen aus [archiv] gelten auch im Live-Modus (3 gesetzt, -5 ungueltig ergibt 30)",
               'name="board-archiv-erl" content="3"' in seite and 'name="board-archiv-verw" content="30"' in seite)
        AUFRUFE.clear()
        st, md, kp = anfrage(PORT, "GET", "/archiv?q=Gardinen")
        k2, es2, _ = bf.lesen_text(md)
        pruefe("Archivsuche: Treffer des echten Boards als Markdown, nur lesend", st == 200 and sorted(e["id"] for e in es2) == ["eee555", "fff666"]
               and [a[0] for a in AUFRUFE] == ["/api/archiv?q=Gardinen"], (st, md[:200], AUFRUFE))
        pruefe("Archivsuche: Status und Anhangszeile kommen mit", "Anhang: anhaenge/eee555/1_foto.png" in md and "## Verworfen" in md, md[:300])
        pruefe("Archivsuche: alt und oben des echten Boards reisen als Marke in der Anhangszeile mit",
               "1_foto.png (Anna 01.10. 10:00 alt)" in md and "2_plan.pdf (Anna 01.10. 10:05 oben)" in md and "3_rest.txt (Anna 01.10. 10:06)" in md, md[:500])
        st, md, _ = anfrage(PORT, "GET", "/archiv?id=%5Efff666")
        pruefe("Archivsuche: ?id= liefert genau diese Karte", st == 200 and [e["id"] for e in bf.lesen_text(md)[1]] == ["fff666"], (st, md[:200]))
        st, md, _ = anfrage(PORT, "GET", "/archiv?q=nichtda")
        pruefe("Archivsuche: ohne Treffer leeres Archiv statt Fehler", st == 200 and not bf.lesen_text(md)[1], (st, md[:120]))
        pruefe("Archivsuche: ohne q und id 404 mit Hinweis", anfrage(PORT, "GET", "/archiv")[0] == 404)
        # Neu: das echte Board fuehrt es (board_gesehen.json dort), die Maske rechnet nichts selbst
        st, md, kp = anfrage(PORT, "GET", "/board.md")
        pruefe("Neu: Kopfzeile X-Board-Neu nennt nur Karten mit neuer Notiz (ddd444: nur Feld geaendert, kein Punkt)", kp.get("X-Board-Neu") == "aaa111,bbb222", kp)
        etag1 = kp["ETag"]
        st304 = anfrage(PORT, "GET", "/board.md", {"If-None-Match": etag1})
        pruefe("Neu: unveraendert gibt 304 und die Kopfzeile bleibt", st304[0] == 304 and st304[2].get("X-Board-Neu") == "aaa111,bbb222", st304[0])
        STAND["eintraege"][0]["neu"] = False
        time.sleep(1.8)
        st, md2, kp2 = anfrage(PORT, "GET", "/board.md", {"If-None-Match": etag1})
        pruefe("Neu: wechselt nur das Neu (Text gleich), gibt es einen neuen ETag und die neue Liste",
               st == 200 and md2 == md and kp2["ETag"] != etag1 and kp2.get("X-Board-Neu") == "bbb222", (st, kp2))
        STAND["eintraege"][0]["neu"] = True
        time.sleep(1.8)
        ursprung = {"Origin": "http://127.0.0.1:%d" % PORT, "Content-Type": "application/json"}
        AUFRUFE.clear()
        st = anfrage(PORT, "POST", "/gesehen", ursprung, b'{"ids": ["^aaa111"]}')[0]
        pruefe("Gesehen: geoeffnete Karte geht an /api/gesehen des echten Boards",
               st == 200 and [(a[0], a[1], a[2]) for a in AUFRUFE] == [("/api/gesehen", {"ids": ["aaa111"]}, "board")], (st, AUFRUFE))
        AUFRUFE.clear()
        st = anfrage(PORT, "POST", "/gesehen", ursprung, b'{"alle": true}')[0]
        pruefe("Gesehen: Alle als gesehen geht als alle:true weiter", st == 200 and [a[1] for a in AUFRUFE] == [{"alle": True}], (st, AUFRUFE))
        AUFRUFE.clear()
        pruefe("Gesehen: leere Anfrage ergibt 400, nichts geht weiter",
               anfrage(PORT, "POST", "/gesehen", ursprung, b'{"ids": []}')[0] == 400 and not AUFRUFE)
        pruefe("Gesehen: ohne Herkunft (fremde Seite) verboten", anfrage(PORT, "POST", "/gesehen", {"Content-Type": "application/json"}, b'{"alle": true}')[0] == 403 and not AUFRUFE)
        k, es, f = bf.lesen_text(text)

        def schreiben(aend, etag=None):
            k2, es2, f2 = bf.lesen_text(text)
            aend(es2)
            return anfrage(PORT, "PUT", "/board.md", {"If-Match": etag or kopf["ETag"], "Origin": "http://127.0.0.1:%d" % PORT,
                                                      "Content-Type": "text/markdown"}, bf.text_aus(k2, es2, f2).encode("utf-8"))
        AUFRUFE.clear()
        st = schreiben(lambda es: [e.update(status="Erledigt") for e in es if e["id"] == "aaa111"])[0]
        pruefe("Schreiben: Haken geht an /api/abhaken", st == 204 and [a[0] for a in AUFRUFE] == ["/api/abhaken"], (st, AUFRUFE))
        pruefe("Schreiben: Aufruf kennzeichnet die Maske", all(a[2] == "board" for a in AUFRUFE), AUFRUFE)
        AUFRUFE.clear()
        st = schreiben(lambda es: [e.update(fokus="2026-12-17") for e in es if e["id"] == "bbb222"])[0]
        pruefe("Schreiben: Stern geht an /api/aendern", st == 204 and [a[0] for a in AUFRUFE] == ["/api/aendern"], (st, AUFRUFE))
        AUFRUFE.clear()
        st = schreiben(lambda es: es.__setitem__(slice(None), [e for e in es if e["id"] != "bbb222"]))[0]
        pruefe("Schreiben: eine Karte entfernen geht an /api/loeschen", st == 204 and [a[0] for a in AUFRUFE] == ["/api/loeschen"], (st, AUFRUFE))
        AUFRUFE.clear()
        st, body, _ = schreiben(lambda es: es.__setitem__(slice(None), []))
        pruefe("Schutz: mehrere Karten auf einmal entfernen wird abgelehnt", st == 409 and not AUFRUFE, (st, AUFRUFE))
        AUFRUFE.clear()
        st = schreiben(lambda es: None, '"unbekannt"')[0]
        pruefe("Konflikt: veralteter Stand ergibt 412, nichts wird geschrieben", st == 412 and not AUFRUFE, (st, AUFRUFE))
        # Antworten (Jonas 18.12.2026 07:31): Passt, Liste "E1 ja, E2 ja" und Notiz muessen als /api/antwort ankommen
        def antwort_zeile(txt, art="Board"):
            return "Anna 18.12. 07:31 (%s): %s" % (art, txt)
        for name, zeile, soll in (
                ("Passt", antwort_zeile("Passt."), {"art": "passt", "text": ""}),
                ("Passt mit Zusatz", antwort_zeile("Passt. Danke"), {"art": "passt", "text": "Danke"}),
                ("Liste E1 ja, E2 nein", antwort_zeile("E1 ja, E2 nein (zu teuer). Zusatz"), {"art": "senden", "text": "E1 ja, E2 nein (zu teuer). Zusatz"}),
                ("Nur Notiz", antwort_zeile("Frage dazu", "Board, Notiz"), {"art": "senden", "text": "Frage dazu"})):
            AUFRUFE.clear()
            st = schreiben(lambda es: [e.update(notiz=(e["notiz"] + "\n" if e["notiz"] else "") + zeile) for e in es if e["id"] == "aaa111"],
                           anfrage(PORT, "GET", "/board.md")[2]["ETag"])[0]
            ant = [a[1] for a in AUFRUFE if a[0] == "/api/antwort"]
            pruefe("Antwort (%s): geht als /api/antwort an die richtige Karte" % name,
                   st == 204 and len(ant) == 1 and ant[0].get("id") == "aaa111" and all(ant[0].get(k) == v for k, v in soll.items()), (st, AUFRUFE))
        # Einrichtung (Jonas 18.12.2026): gespeicherte Einstellungen muessen Neuladen UND Neustart des Dienstes ueberleben
        st, txt0, kp0 = anfrage(PORT, "GET", "/board.md")
        k0, es0, f0 = bf.lesen_text(txt0)
        kn = [z for z in k0 if not z.startswith("> Projekte") and not z.startswith("> Namen")]
        kn[kn.index("")] = "> Namen: Anna, Bernd"
        kn.insert(kn.index("> Namen: Anna, Bernd") + 1, "> Projekte: haushalt, garten")
        kn.insert(kn.index("> Projekte: haushalt, garten") + 1, "> Quest: Umzug (haushalt)")
        kn += ["", "### Prompt", "Antworte kurz.", "Zweite Zeile."]
        st = anfrage(PORT, "PUT", "/board.md", {"If-Match": kp0["ETag"], "Origin": "http://127.0.0.1:%d" % PORT, "Content-Type": "text/markdown"},
                     bf.text_aus(kn, es0, f0).encode("utf-8"))[0]
        pruefe("Einrichtung: Speichern wird angenommen", st == 204, st)

        def einr_ok(txt):
            k1 = bf.lesen_text(txt)[0]
            return (bf.kopf_liste(k1, "Namen") == ["Anna", "Bernd"] and bf.kopf_liste(k1, "Projekte") == ["haushalt", "garten"]
                    and "> Quest: Umzug (haushalt)" in k1 and "### Prompt" in k1 and "Antworte kurz." in k1)
        pruefe("Einrichtung: nach dem Neuladen noch da (Namen, Projekte, Quest, Prompt)", einr_ok(anfrage(PORT, "GET", "/board.md")[1]))
        dienst.kill()
        dienst.wait()
        dienst.stderr.close()
        dienst = starten(toml, PORT)
        pruefe("Einrichtung: nach Neustart des Dienstes noch da", einr_ok(anfrage(PORT, "GET", "/board.md")[1]))
        pruefe("Einrichtung: Karten des echten Boards bleiben unberührt", "Fenster putzen" in anfrage(PORT, "GET", "/board.md")[1])
        zwei.shutdown()
        zwei.server_close()
        time.sleep(2)       # so lange hält der Dienst die letzte Antwort im Zwischenspeicher
        st, body, _ = anfrage(PORT, "GET", "/board.md")
        pruefe("Ausfall des echten Boards: lesbare Meldung statt Stille", st in (502, 503) and body.strip(), (st, body))
    finally:
        dienst.kill()
        err = dienst.stderr.read().decode("utf-8", "replace")
        dienst.stderr.close()
    pruefe("Einstellung: Unsinn in [archiv] erzeugt eine Warnung mit Namen der Einstellung", "verworfen_nach_tagen" in err, err[:200])
    # Archivfristen ohne Live-Modus: Standard und eigene Werte
    sys.path.insert(0, str(WURZEL / "werkzeuge"))
    import board_dienst as bd
    t2 = tmp / "zwei.toml"
    t2.write_text('datei = "b.md"\n[archiv]\nerledigt_nach_tagen = 3\nverworfen_nach_tagen = 60\npruefen_alle_tage = 7\n', encoding="utf-8")
    e = bd.Einstellungen(t2)
    pruefe("Einstellung: eigene Fristen", (e.archiv_erl, e.archiv_verw, e.archiv_pruefen) == (3, 60, 7) and not e.warnungen, (e.archiv_erl, e.warnungen))
    pruefe("Einstellung: Archivdatei bleibt neben dem Board", e.archiv.name == "b-Archiv.md", e.archiv)
    t2.write_text('datei = "b.md"\n', encoding="utf-8")
    e = bd.Einstellungen(t2)
    pruefe("Einstellung: Standard 14, 30, täglich", (e.archiv_erl, e.archiv_verw, e.archiv_pruefen) == (14, 30, 1))
    t2.write_text('datei = "b.md"\narchiv = "mein-archiv.md"\n', encoding="utf-8")
    pruefe("Einstellung: archiv = \"Datei\" geht weiter", bd.Einstellungen(t2).archiv.name == "mein-archiv.md")
    t2.write_text('datei = "b.md"\n[archiv]\nerledigt_nach_tagen = "oft"\nverworfen_nach_tagen = 0\npruefen_alle_tage = 1.5\n', encoding="utf-8")
    e = bd.Einstellungen(t2)
    pruefe("Einstellung: Text, 0 und Kommazahl fallen auf den Standard zurück", (e.archiv_erl, e.archiv_verw, e.archiv_pruefen) == (14, 30, 1) and len(e.warnungen) == 3, e.warnungen)
    heute = bf.date(2026, 12, 17)
    es = [{"id": "a", "status": "Erledigt", "erledigt_am": "2026-12-10", "verworfen_am": ""},
          {"id": "b", "status": "Verworfen", "verworfen_am": "2026-12-10", "erledigt_am": ""}]
    pruefe("Archiv: Standard 14/30 lässt eine Woche alte Karten stehen", bf.archiv_faellig(es, heute) == [])
    pruefe("Archiv: eigene Frist 3/5 holt beide", [x["id"] for x in bf.archiv_faellig(es, heute, 3, 5)] == ["a", "b"])
    pruefe("Archiv: eigene Frist 3/30 holt nur Erledigtes", [x["id"] for x in bf.archiv_faellig(es, heute, 3, 30)] == ["a"])
    print("\nALLES OK (%d Prüfungen)" % len(ERG) if all(ERG) else "\nFEHLER (%d von %d)" % (ERG.count(False), len(ERG)))
    sys.exit(0 if all(ERG) else 1)


if __name__ == "__main__":
    main()
