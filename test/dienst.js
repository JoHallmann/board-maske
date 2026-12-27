// Test des Board-Dienstes mit Einstellungsdatei (werkzeuge/board_dienst.py): Schnittstelle, Schutz, Wecker und die Maske davor.
//   node test/dienst.js [bilderordner]
// Alles in einem temporaeren Ordner. Nur Node 22 und Python, keine Pakete.
"use strict";
const {profil} = require("./profil.js");
const {spawn, spawnSync} = require("child_process");
const fs = require("fs"), os = require("os"), path = require("path"), http = require("http");

const WURZEL = path.resolve(__dirname, "..");
const BILDER = path.resolve(process.argv[2] || path.join(os.tmpdir(), "bm_bilder"));
const PORT = 8794, PORT_CDP = 9340;
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "bm_dienst_"));
const BOARD = path.join(TMP, "board.md"), ARCHIV = path.join(TMP, "board-Archiv.md"), EIN = path.join(TMP, "board.toml");
const PY = path.join(WURZEL, "werkzeuge", "board_dienst.py");
fs.mkdirSync(BILDER, {recursive: true});

const BROWSER = ["C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe", "C:/Program Files/Google/Chrome/Application/chrome.exe"].find(p => fs.existsSync(p));
const warte = (ms) => new Promise(r => setTimeout(r, ms));
const ergebnisse = [];
function pruefe(name, ok, info) { ergebnisse.push(!!ok); console.log((ok ? "ok    " : "FEHLT ") + name + (!ok && info !== undefined ? "  " + info : "")); }
const datei = () => fs.readFileSync(BOARD, "utf8");

const anfrage = (methode, pfad, kopf = {}, body) => new Promise((ok, nein) => {
  const r = http.request({host: "127.0.0.1", port: PORT, method: methode, path: pfad, headers: kopf}, (res) => {
    const teile = []; res.on("data", d => teile.push(d));
    res.on("end", () => { const b = Buffer.concat(teile).toString("utf8"); ok({status: res.statusCode, kopf: res.headers, body: b, json: () => JSON.parse(b)}); });
  });
  r.on("error", nein); r.end(body);
});
const post = (pfad, obj, kopf = {}) => anfrage("POST", pfad, Object.assign({"Content-Type": "application/json"}, kopf), JSON.stringify(obj));

let ws, nr = 0, protokoll = "";
const offen = new Map(), ereignisse = [];
function cdp(method, params = {}, sessionId) {
  const id = ++nr;
  ws.send(JSON.stringify({id, method, params, sessionId}));
  return new Promise((ok, nein) => offen.set(id, {ok, nein, method}));
}

async function main() {
  fs.writeFileSync(EIN, ['datei = "board.md"', 'inbox = "inbox"', 'sprache = "de"', 'port = ' + PORT, 'personen = ["Anna", "Ben"]', 'projekte = ["garten", "haushalt"]',
    '[[ki]]', 'name = "Claude"', '[[ki]]', 'name = "Laptop KI"', '[assistent]', 'name = "Assistent"', '[bausteine]', 'archivieren = true', 'wecker = true', 'waechter = true', ''].join("\n"));
  const dienst = spawn("python", [PY, "--einstellungen", EIN], {stdio: ["ignore", "pipe", "pipe"]});
  dienst.stderr.on("data", d => { protokoll += d; }); dienst.stdout.on("data", d => { protokoll += d; });
  let da = false;
  for (let i = 0; i < 50 && !da; i++) { await warte(200); try { da = (await anfrage("GET", "/board.md")).status === 200; } catch (e) { /* noch nicht */ } }
  if (!da) throw new Error("Dienst startet nicht");
  const seiteS = await anfrage("GET", "/");
  pruefe("Seite trägt die Sprachvorgabe aus board.toml", seiteS.status === 200 && seiteS.body.includes('<meta name="board-sprache" content="de">'), String(seiteS.status));
  pruefe("neue Board-Datei mit Namen und Projekten aus den Einstellungen", /> Namen: Anna, Ben, Claude, Laptop KI, Assistent/.test(datei()) && /> Projekte: garten, haushalt/.test(datei()), datei());

  // ---------------- Schnittstelle
  let r = await post("/api/neu", {text: "Hecke schneiden", projekt: "garten", wer: "Claude", beschreibung: "Bis zum Zaun."});
  const hecke = r.json().id;
  pruefe("neu legt eine Karte an", r.status === 200 && datei().includes("Hecke schneiden") && datei().includes("^" + hecke), r.body);
  r = await post("/api/aendern", {id: hecke, notiz: "Stand 01.03. 10:00: BRAUCHT Anna: Welche Höhe? Empfehlung: 1,50 m"});
  let d = (await anfrage("GET", "/api/daten")).json();
  let k = d.eintraege.find(e => e.id === hecke);
  pruefe("Frage gibt die Karte an die Person zurück", r.status === 200 && k.wer === "Anna" && k.fuer_dich && k.empfehlung === "1,50 m", JSON.stringify(k));
  fs.writeFileSync(path.join(TMP, "plan.png"), Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64"));
  r = await post("/api/anhang_verweis", {id: hecke, pfad: path.join(TMP, "plan.png")});
  pruefe("Anhang von diesem Rechner", r.status === 200 && r.json().n === 1 && fs.existsSync(r.json().pfad), r.body);
  const ordnerPfad = r.json().pfad.split(/[\\/]/).slice(-2).join("/");
  fs.writeFileSync(path.join(TMP, "bericht.html"), "<h1>Bericht</h1><script>1</script>");
  const bk = (await post("/api/neu", {text: "Bericht lesen", projekt: "garten"})).json().id;
  const hr = await post("/api/anhang_verweis", {id: bk, pfad: path.join(TMP, "bericht.html")});
  const htmlPfad = hr.json().pfad.split(/[\\/]/).slice(-2).join("/");
  let a1 = await anfrage("GET", "/ansicht/" + ordnerPfad);
  pruefe("Ansicht: Bild kommt mit Bildtyp und ohne Download-Zwang", a1.status === 200 && a1.kopf["content-type"] === "image/png" && /^inline/.test(a1.kopf["content-disposition"] || ""), JSON.stringify(a1.kopf));
  a1 = await anfrage("GET", "/ansicht/" + htmlPfad);
  pruefe("Ansicht: HTML nur in einer Sandbox ohne Herkunft", a1.status === 200 && /^text\/html/.test(a1.kopf["content-type"]) && /sandbox allow-scripts$/.test(a1.kopf["content-security-policy"] || "") && !/allow-same-origin/.test(a1.kopf["content-security-policy"]), JSON.stringify(a1.kopf));
  pruefe("Ansicht: Pfad aus dem Anhang-Ordner heraus: 404", (await anfrage("GET", "/ansicht/..%2F..%2Fboard.toml")).status === 404);
  r = await post("/api/aendern", {id: hecke, notiz: "Stand 01.03. 11:00: LAEUFT"});
  pruefe("Anhang-Zeile überlebt das Ersetzen der Notiz", /Anhang: anhaenge\/\d{8}_hecke-schneiden_[0-9a-z]+\/plan\.png/.test(datei()) && !datei().includes("Welche Höhe"));
  fs.writeFileSync(path.join(TMP, "id_rsa"), "x");
  pruefe("Zugangsdaten werden nicht angehängt", (await post("/api/anhang_verweis", {id: hecke, pfad: path.join(TMP, "id_rsa")})).status === 400);
  r = await post("/api/verschieben", {id: hecke, um: "2w"});
  pruefe("verschieben setzt ab", r.status === 200 && /^\d{4}-\d\d-\d\d$/.test(r.json().ab), r.body);
  r = await post("/api/neu", {text: "Müll rausbringen", projekt: "haushalt"});
  const muell = r.json().id;
  await post("/api/abhaken", {id: muell});
  pruefe("abhaken setzt Erledigt", (await anfrage("GET", "/api/daten")).json().eintraege.find(e => e.id === muell).status === "Erledigt");
  pruefe("unbekannte Karte: 404", (await post("/api/abhaken", {id: "gibtsnicht"})).status === 404);
  pruefe("unbekannte Aktion: 404", (await post("/api/lesen", {})).status === 404);

  // ---------------- Schutz
  pruefe("Schnittstelle nicht aus einer Webseite", (await post("/api/neu", {text: "x"}, {Origin: "http://boese.example"})).status === 403);
  pruefe("Schnittstelle nur mit JSON-Typ", (await anfrage("POST", "/api/neu", {"Content-Type": "text/plain"}, "{}")).status === 403);
  pruefe("fremder Host: 403", (await anfrage("GET", "/board.md", {Host: "boese.example"})).status === 403);
  pruefe("Pfad aus dem Anhang-Ordner heraus: nichts", (await anfrage("GET", "/ordner/..%2F..%2Fboard.toml")).status === 404
    && (await anfrage("GET", "/ordner/aaaaaa/..%5C..%5Cboard.toml")).status === 404);
  pruefe("PUT außerhalb eines Kartenordners: 400", (await anfrage("PUT", "/ordner/boese.txt", {}, "x")).status === 400);
  const stand = await anfrage("GET", "/board.md");
  await post("/api/aendern", {id: hecke, allein: true});
  pruefe("veraltetes Speichern: 412", (await anfrage("PUT", "/board.md", {"If-Match": stand.kopf.etag}, stand.body)).status === 412);
  pruefe("Archiv ohne passenden Stand: 412", (await anfrage("PUT", "/archiv", {"If-Match": '"falsch"'}, "x")).status === 412);

  // ---------------- Wecker: nur Speichern aus der Maske weckt, die Schnittstelle nicht
  const erg = path.join(TMP, "zustand", "ereignisse.jsonl");
  pruefe("Schnittstelle schreibt keine Ereignisse", !fs.existsSync(erg));
  const jetzt = await anfrage("GET", "/board.md");
  await anfrage("PUT", "/board.md", {"If-Match": jetzt.kopf.etag, "Content-Type": "text/plain"}, jetzt.body.replace("Hecke schneiden", "Hecke und Rosen schneiden"));
  pruefe("Speichern aus der Maske wird protokolliert", fs.existsSync(erg) && fs.readFileSync(erg, "utf8").includes('"art": "text"'));
  const warteCli = (art) => spawnSync("python", [path.join(WURZEL, "werkzeuge", "board_warte.py"), art, "--einstellungen", EIN, "--ruhe", "0.5"], {encoding: "utf8", timeout: 20000});
  let w = warteCli("wecker");
  pruefe("Wecker meldet die Änderung", w.status === 0 && w.stdout.includes("Hecke und Rosen"), w.stdout + w.stderr);
  fs.mkdirSync(path.join(TMP, "zustand"), {recursive: true});
  fs.appendFileSync(path.join(TMP, "zustand", "fertig.log"), "01.03. 12:00, abc, fertig\n");
  w = warteCli("waechter");
  pruefe("Wächter meldet fertig", w.status === 0 && w.stdout.includes("abc, fertig"), w.stdout + w.stderr);
  const p = spawnSync("python", [PY, "--einstellungen", EIN, "--prompt"], {encoding: "utf8"});
  pruefe("Einrichtungstext nennt Assistent, KIs und Wecker", p.stdout.includes("Assistent: Assistent") && p.stdout.includes("Laptop KI") && p.stdout.includes("Wecker"), p.stderr);

  // ---------------- Die Maske davor
  const alt = new Date(Date.now() - 40 * 86400000).toISOString().slice(0, 10);
  fs.writeFileSync(BOARD, datei().replace("## Erledigt", "## Erledigt\n\n- [x] Alter Kram #garten erledigt:" + alt + " ^alt111"));
  const br = spawn(BROWSER, ["--headless=new", "--remote-debugging-port=" + PORT_CDP, "--user-data-dir=" + profil(TMP), "--no-first-run",
    "--no-default-browser-check", "--disable-extensions", "--disable-sync", "--disable-background-networking", "--disable-component-update", "about:blank"], {stdio: "ignore"});
  try {
    let info;
    for (let i = 0; i < 50 && !info; i++) { await warte(200); try { info = await (await fetch("http://127.0.0.1:" + PORT_CDP + "/json/version")).json(); } catch (e) { /* noch nicht */ } }
    ws = new WebSocket(info.webSocketDebuggerUrl);
    await new Promise(ok => ws.addEventListener("open", ok));
    ws.addEventListener("message", (e) => {
      const m = JSON.parse(e.data);
      if (m.id && offen.has(m.id)) { const o = offen.get(m.id); offen.delete(m.id); m.error ? o.nein(new Error(o.method + ": " + m.error.message)) : o.ok(m.result); }
      else if (m.method) ereignisse.push(m);
    });
    const {targetId} = await cdp("Target.createTarget", {url: "about:blank"});
    const {sessionId: S} = await cdp("Target.attachToTarget", {targetId, flatten: true});
    const c = (m, q) => cdp(m, q, S);
    await c("Page.enable"); await c("Runtime.enable"); await c("Log.enable"); await c("DOM.enable");
    // Beim Laden steht die Maske auf Neu; die folgenden Pruefungen gehen von der Uebersicht aus (test/start.js prueft den echten Start)
    await c("Page.addScriptToEvaluateOnNewDocument", {source: "sessionStorage.setItem('bm.zurueck', JSON.stringify({chip: '', ansicht: ''}))"});
    const ev = async (expr) => {
      const x = await c("Runtime.evaluate", {expression: expr, awaitPromise: true, returnByValue: true});
      if (x.exceptionDetails) throw new Error("JS: " + (x.exceptionDetails.exception && x.exceptionDetails.exception.description || x.exceptionDetails.text));
      return x.result.value;
    };
    const bis = async (expr, ms = 8000) => { for (let t = 0; t < ms; t += 100) { if (await ev(expr)) return true; await warte(100); } return false; };
    const foto = async (name) => { const x = await c("Page.captureScreenshot", {format: "jpeg", quality: 78}); fs.writeFileSync(path.join(BILDER, name + ".jpg"), Buffer.from(x.data, "base64")); };
    await c("Emulation.setDeviceMetricsOverride", {width: 1280, height: 800, deviceScaleFactor: 1, mobile: false});
    await c("Page.navigate", {url: "http://127.0.0.1:" + PORT + "/"});
    await bis("document.querySelectorAll('.karte').length > 0");
    await ev("localStorage.setItem('bm.ich', JSON.stringify('Anna')); localStorage.setItem('bm.sprache', JSON.stringify('de'))");
    await c("Page.reload"); await warte(600);
    pruefe("Maske lädt vom Dienst", await bis("document.querySelectorAll('.karte').length > 0"));
    pruefe("Archivieren läuft von selbst", await (async () => { for (let i = 0; i < 60; i++) { if (fs.existsSync(ARCHIV) && !datei().includes("Alter Kram")) return true; await warte(100); } return false; })()
      && fs.readFileSync(ARCHIV, "utf8").includes("Alter Kram"));
    await ev(`document.querySelector('.karte[data-id="${hecke}"]').click()`);
    pruefe("Anhang wird als Bild gezeigt", await bis("!!document.querySelector('.anh img') && document.querySelector('.anh img').naturalWidth === 1"));
    pruefe("Anhang-Zeilen stehen nur unter Anhänge, nicht noch im Text", await ev(`(() => { const t = [...document.querySelectorAll('.nstand, .verlauf')]; return t.length > 0 && t.every(x => !x.textContent.includes('anhaenge/')); })()`));
    await foto("dienst_karte");
    fs.writeFileSync(path.join(TMP, "liste.txt"), "Schere\nHandschuhe\n");
    const {root} = await c("DOM.getDocument", {});
    const {nodeId} = await c("DOM.querySelector", {nodeId: root.nodeId, selector: ".anhaenge input[type=file]"});
    await c("DOM.setFileInputFiles", {nodeId, files: [path.join(TMP, "liste.txt")]});
    pruefe("Hochladen aus der Maske", await (async () => { for (let i = 0; i < 60; i++) { if (/Anhang: anhaenge\/[^\s]+\/liste\.txt \(Anna /.test(datei())) return true; await warte(100); } return false; })(), datei());
    pruefe("beide Anhänge an der Karte", await bis("document.querySelectorAll('.anh:not(.fehlt)').length === 2"));
    await c("Page.reload"); await bis("document.querySelectorAll('.karte').length > 0");
    await ev("document.getElementById('menuBtn').click()"); await warte(150);
    await ev("[...document.querySelectorAll('#menu button')].find(b => b.textContent.trim().startsWith('Neue Karte')).click()");
    pruefe("Personen und KIs aus den Einstellungen sind wählbar", await bis("['Ben', 'Claude', 'Laptop KI'].every(n => !!document.querySelector('.werwahl [data-wer=\"' + n + '\"]'))"),
      await ev("[...document.querySelectorAll('[data-wer]')].map(b => b.dataset.wer).join(', ')"));
    const fehler = ereignisse.filter(m => m.method === "Runtime.exceptionThrown" || (m.method === "Log.entryAdded" && m.params.entry.level === "error" && !/404/.test(m.params.entry.text)));
    pruefe("keine Fehler in der Konsole", !fehler.length, JSON.stringify(fehler.slice(0, 3)));
  } finally {
    br.kill(); dienst.kill();
  }
}

main().catch(e => { console.error(e); console.error(protokoll.slice(-3000)); ergebnisse.push(false); }).finally(() => {
  const n = ergebnisse.filter(x => !x).length;
  console.log(n ? "\n" + n + " FEHLT" : "\nALLES OK (" + ergebnisse.length + " Prüfungen)");
  setTimeout(() => process.exit(n ? 1 : 0), 500);
});
