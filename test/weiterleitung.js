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
      gesehen.push(req.method + " " + req.url + " " + body);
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
