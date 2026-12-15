// Test der Weiterleitung (werkzeuge/board_dienst.py, [weiterleitung]): Kurz, Inbox und Assistent-Start gehen an ein zweites
// Board, dessen Antwort kommt unter die Kurznachricht zurueck. Das zweite Board ist hier ein Attrappen-Server.
//   node test/weiterleitung.js
"use strict";
const {spawn} = require("child_process");
const fs = require("fs"), os = require("os"), path = require("path"), http = require("http");
const PY = path.resolve(__dirname, "..", "werkzeuge", "board_dienst.py");
const PORT = 8796, PORT_ZWEI = 8797;
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "bm_weiter_"));
const BOARD = path.join(TMP, "board.md"), EIN = path.join(TMP, "board.toml");
const warte = (ms) => new Promise(r => setTimeout(r, ms));
const ergebnisse = [];
function pruefe(name, ok, info) { ergebnisse.push(!!ok); console.log((ok ? "ok    " : "FEHLT ") + name + (!ok && info !== undefined ? "  " + info : "")); }
const anfrage = (methode, pfad, kopf = {}, body) => new Promise((ok, nein) => {
  const r = http.request({host: "127.0.0.1", port: PORT, method: methode, path: pfad, headers: kopf}, (res) => {
    const t = []; res.on("data", d => t.push(d)); res.on("end", () => ok({status: res.statusCode, kopf: res.headers, body: Buffer.concat(t).toString("utf8")}));
  });
  r.on("error", nein); r.end(body);
});

async function main() {
  const gesehen = [];
  const zwei = http.createServer((req, res) => {
    const t = []; req.on("data", d => t.push(d));
    req.on("end", () => {
      const body = Buffer.concat(t).toString("utf8");
      gesehen.push(req.method + " " + req.url + " " + body + (req.headers["x-dateiname"] ? " [Datei " + req.headers["x-dateiname"] + "]" : ""));
      res.setHeader("Content-Type", "application/json");
      if (req.url === "/api/kurz") return res.end(JSON.stringify({ok: true, id: "kaaaaaa"}));
      if (req.url === "/api/daten") return res.end(JSON.stringify({kurz: [{id: "kaaaaaa", antwort: "Erledigt.\nZweite Zeile.", antwort_t: "2026-12-15 08:00"}]}));
      res.end(JSON.stringify({ok: true}));
    });
  }).listen(PORT_ZWEI, "127.0.0.1");
  fs.writeFileSync(EIN, ['datei = "board.md"', "port = " + PORT, 'personen = ["Anna"]', "[weiterleitung]", 'url = "http://127.0.0.1:' + PORT_ZWEI + '"', ""].join("\n"));
  const dienst = spawn("python", [PY, "--einstellungen", EIN], {stdio: "ignore"});
  try {
    let da = false;
    for (let i = 0; i < 50 && !da; i++) { await warte(200); try { da = (await anfrage("GET", "/board.md")).status === 200; } catch (e) { /* noch nicht */ } }
    if (!da) throw new Error("Dienst startet nicht");
    let b = await anfrage("GET", "/board.md");
    const kopf = "\n### An Claude\n- 2026-12-15 07:50 Anna: Bitte prüfen karte:^abc123 ^kbbbbbb\n- 2026-12-15 07:51 Anna: 📥 Inbox durchsehen ^kcccccc\n";
    const neu = b.body.replace(/\n## Offen/, kopf + "\n## Offen");
    const p = await anfrage("PUT", "/board.md", {"If-Match": b.kopf.etag}, neu);
    pruefe("Speichern mit Kurznachricht", p.status === 204 || p.status === 200, p.status + " " + p.body);
    await warte(1500);
    const k = gesehen.find(z => z.startsWith("POST /api/kurz "));
    pruefe("Kurznachricht geht an /api/kurz, mit Karte", !!k && k.includes("Bitte prüfen") && k.includes("^abc123"), JSON.stringify(gesehen));
    pruefe("Inbox-Knopf geht an /api/inbox", gesehen.some(z => z.startsWith("POST /api/inbox ")), JSON.stringify(gesehen));
    pruefe("Inbox-Knopf wird nicht zusätzlich als Kurz geschickt", gesehen.filter(z => z.startsWith("POST /api/kurz ")).length === 1);
    let ok = false, text = "";
    for (let i = 0; i < 35 && !ok; i++) { await warte(1000); text = fs.readFileSync(BOARD, "utf8"); ok = /\n {2}Claude 2026-12-15 08:00: Erledigt\.\n {2}Zweite Zeile\./.test(text); }
    pruefe("Antwort des zweiten Boards steht unter der Kurznachricht", ok, text);
    pruefe("Antwort steht unter der richtigen Zeile", text.indexOf("^kbbbbbb") < text.indexOf("Claude 2026-12-15 08:00") && text.indexOf("Claude 2026-12-15 08:00") < text.indexOf("^kcccccc"));
    // Notizen, Antworten und Anhaenge an Karten gehen an /api/antwort und /api/anhang
    const k2 = "\n- [ ] Waschmaschine #haushalt @Anna ^a1b2c3\n  BRAUCHT ANNA: Welche? Empfehlung: B\n";
    b = await anfrage("GET", "/board.md");
    let p2 = await anfrage("PUT", "/board.md", {"If-Match": b.kopf.etag}, b.body.replace(/\n## Offen\n/, "\n## Offen" + k2));
    fs.mkdirSync(path.join(TMP, "anhaenge", "20261215_waschmaschine_a1b2c3"), {recursive: true});
    fs.writeFileSync(path.join(TMP, "anhaenge", "20261215_waschmaschine_a1b2c3", "foto_1.png"), "PNGDATEN");
    b = await anfrage("GET", "/board.md");
    const mit = b.body.replace("  BRAUCHT ANNA: Welche? Empfehlung: B\n", "  BRAUCHT ANNA: Welche? Empfehlung: B\n  Anna 15.12. 08:00 (Board, Notiz): Gibt es B in Weiß?\n  Anna 15.12. 08:01 (Board): Passt. Aber leise.\n  Anna 15.12. 08:02 (Board): E1 a, E2 ja\n  Anna 15.12. 08:03 (Board): Wieder offen, grund.\n  Anhang: anhaenge/20261215_waschmaschine_a1b2c3/foto%201.png (Anna 15.12. 08:04)\n  Anhang: anhaenge/20261215_waschmaschine_a1b2c3/foto_1.png (Anna 15.12. 08:04)\n");
    p2 = await anfrage("PUT", "/board.md", {"If-Match": b.kopf.etag}, mit);
    await warte(2000);
    const antw = gesehen.filter(z => z.startsWith("POST /api/antwort "));
    pruefe("Notiz geht als senden an /api/antwort", antw.some(z => z.includes('"art": "senden"') && z.includes('"id": "a1b2c3"') && z.includes("Gibt es B in Weiß?")), JSON.stringify(antw));
    pruefe("Passt geht als passt, ohne das Wort Passt im Text", antw.some(z => z.includes('"art": "passt"') && z.includes('"text": "Aber leise."')), JSON.stringify(antw));
    pruefe("Listenantwort geht als senden", antw.some(z => z.includes('"art": "senden"') && z.includes("E1 a, E2 ja")), JSON.stringify(antw));
    pruefe("Vermerk Wieder offen geht nicht hinaus", antw.length === 3 && !antw.some(z => z.includes("Wieder offen")), JSON.stringify(antw));
    pruefe("Anhang geht mit Dateiname und Inhalt an /api/anhang", gesehen.some(z => z.startsWith("POST /api/anhang?id=a1b2c3 ") && z.includes("[Datei foto_1.png]")), JSON.stringify(gesehen));
    pruefe("Anhang ohne Datei: Vermerk an der Karte statt Verlust", /Anhang foto%201\.png nicht ans echte Board weitergegeben/.test(fs.readFileSync(BOARD, "utf8")) || /Anhang foto 1\.png nicht ans echte Board/.test(fs.readFileSync(BOARD, "utf8")), fs.readFileSync(BOARD, "utf8"));
    let a = await anfrage("POST", "/assistent", {"Content-Type": "application/json", Origin: "http://127.0.0.1:" + PORT}, "{}");
    pruefe("Assistent neu starten aus der Maske", a.status === 200 && gesehen.some(z => z.startsWith("POST /api/assistent ")), a.status + " " + a.body);
    a = await anfrage("POST", "/assistent", {"Content-Type": "application/json"}, "{}");
    pruefe("Assistent-Start ohne Herkunft: verboten", a.status === 403);
    a = await anfrage("POST", "/assistent", {"Content-Type": "application/json", Origin: "http://boese.example"}, "{}");
    pruefe("Assistent-Start aus fremder Herkunft: verboten", a.status === 403);
  } finally { dienst.kill(); zwei.close(); }
  const falsch = ergebnisse.filter(x => !x).length;
  console.log(falsch ? "\n" + falsch + " FEHLT" : "\nALLES OK (" + ergebnisse.length + " Prüfungen)");
  process.exitCode = falsch ? 1 : 0;
}
main().catch(e => { console.error(e); process.exit(1); });
