// Browsertest Sync ohne Server: die gebaute Maske findet eine Konfliktkopie neben der Board-Datei, mischt sie
// Karte fuer Karte zurueck und legt die Kopie nach .board-konflikte. Edge oder Chrome headless, Node 22, keine Pakete.
//   node test/sync_browser.js [version]
// Dateien liegen im privaten Browser-Speicher (OPFS); die Datei- und Ordnerwahl sind darauf umgebogen.
"use strict";
const {profil} = require("./profil.js");
const {spawn} = require("child_process");
const fs = require("fs"), os = require("os"), path = require("path");

const WURZEL = path.resolve(__dirname, "..");
const VERSION = process.argv[2] || "v2";
const PORT_STATIK = 8796, PORT_CDP = 9341;
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "bm_sync_"));
const BROWSER = ["C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe", "C:/Program Files/Google/Chrome/Application/chrome.exe", "/usr/bin/chromium", "/usr/bin/google-chrome"].find(p => fs.existsSync(p));
const warte = (ms) => new Promise(r => setTimeout(r, ms));
let fehl = 0, gut = 0;
function pruefe(name, ok, info) { ok ? gut++ : fehl++; console.log((ok ? "ok    " : "FEHLT ") + name + (!ok && info ? "  " + info : "")); }

const BASIS = fs.readFileSync(path.join(WURZEL, "src", "beispiel.md"), "utf8");
const ID = [...BASIS.matchAll(/^- \[ \] .*\^([0-9a-z]{6})\s*$/gm)].map(m => m[1]);
if (ID.length < 3) throw new Error("Beispiel hat zu wenig offene Karten");
const zeile = (id) => BASIS.split("\n").find(z => z.startsWith("- [") && z.trimEnd().endsWith("^" + id));

let ws, nr = 0;
const offen = new Map();
function cdp(method, params = {}, sessionId) {
  const id = ++nr;
  ws.send(JSON.stringify({id, method, params, sessionId}));
  return new Promise((ok, nein) => offen.set(id, {ok, nein, method}));
}

async function main() {
  const statik = spawn("python", ["-m", "http.server", String(PORT_STATIK), "--bind", "127.0.0.1", "--directory", path.join(WURZEL, VERSION)], {stdio: "ignore"});
  const br = spawn(BROWSER, ["--headless=new", "--remote-debugging-port=" + PORT_CDP, "--user-data-dir=" + profil(TMP), "--no-first-run",
    "--no-default-browser-check", "--disable-extensions", "--disable-sync", "--disable-background-networking", "--disable-component-update", "about:blank"], {stdio: "ignore"});
  try {
    let info;
    for (let i = 0; i < 150 && !info; i++) { await warte(200); try { info = await (await fetch("http://127.0.0.1:" + PORT_CDP + "/json/version")).json(); } catch (e) { /* noch nicht */ } }
    ws = new WebSocket(info.webSocketDebuggerUrl);
    await new Promise(r => ws.addEventListener("open", r));
    const konsole = [];
    ws.addEventListener("message", (e) => {
      const m = JSON.parse(e.data);
      if (m.id && offen.has(m.id)) { const o = offen.get(m.id); offen.delete(m.id); m.error ? o.nein(new Error(o.method + ": " + m.error.message)) : o.ok(m.result); }
      else if (m.method === "Runtime.exceptionThrown" || (m.method === "Log.entryAdded" && m.params.entry.level === "error")) konsole.push(JSON.stringify(m.params).slice(0, 300));
    });
    const {targetId} = await cdp("Target.createTarget", {url: "about:blank"});
    const {sessionId: S} = await cdp("Target.attachToTarget", {targetId, flatten: true});
    const c = (m, p) => cdp(m, p, S);
    await c("Page.enable"); await c("Runtime.enable"); await c("Log.enable");
    const ev = async (expr) => {
      const r = await c("Runtime.evaluate", {expression: expr, awaitPromise: true, returnByValue: true});
      if (r.exceptionDetails) throw new Error("JS: " + (r.exceptionDetails.exception && r.exceptionDetails.exception.description || r.exceptionDetails.text));
      return r.result.value;
    };
    const bis = async (expr, ms = 8000) => { for (let t = 0; t < ms; t += 200) { if (await ev(expr)) return true; await warte(200); } return false; };
    const geh = async (url) => { await c("Page.navigate", {url}); await warte(300); await bis("document.readyState === 'complete'"); await warte(400); };
    const schreib = (name, text) => ev(`(async () => { const r = await navigator.storage.getDirectory(); const w = await (await r.getFileHandle(${JSON.stringify(name)}, {create: true})).createWritable(); await w.write(${JSON.stringify(text)}); await w.close(); return true; })()`);
    const lies = (name, unter) => ev(`(async () => { try { let r = await navigator.storage.getDirectory(); ${unter ? `r = await r.getDirectoryHandle(${JSON.stringify(unter)});` : ""} return await (await (await r.getFileHandle(${JSON.stringify(name)})).getFile()).text(); } catch (e) { return null; } })()`);

    await c("Page.addScriptToEvaluateOnNewDocument", {source: `(() => {
      const wurzel = () => navigator.storage.getDirectory();
      window.showOpenFilePicker = async () => [await (await wurzel()).getFileHandle("Aufgaben.md")];
      window.showDirectoryPicker = async () => wurzel();
    })();`});
    const url = "http://127.0.0.1:" + PORT_STATIK + "/index.html";
    await geh(url);
    await schreib("Aufgaben.md", BASIS);
    await ev("localStorage.setItem('bm.ich', JSON.stringify('Anna')); localStorage.setItem('bm.sprache', JSON.stringify('de'))");
    await geh(url);
    await ev("document.getElementById('oeffnenBtn').click()");
    pruefe("Board öffnet", await bis("document.querySelectorAll('.karte').length >= 5"));
    // ganzen Ordner verbinden (wie Menue "Ordner verbinden")
    await ev("document.getElementById('menuBtn').click()"); await warte(200);
    await ev(`(() => { const b = [...document.querySelectorAll('#menu button')].find(x => x.textContent.startsWith('Ordner verbinden')); if (b) b.click(); return !!b; })()`);
    pruefe("Ordner verbunden", await bis("/Ordner verbunden/.test(document.getElementById('hinweis').textContent)"));
    const basisJetzt = await lies("Aufgaben.md");
    pruefe("Verlauf: Maske merkt sich die geladene Fassung", await bis("new Promise(ok => { const r = indexedDB.open('board-maske', 1); r.onsuccess = () => { const g = r.result.transaction('kv').objectStore('kv').get('verlauf:Aufgaben.md'); g.onsuccess = () => ok(Array.isArray(g.result) && g.result.length >= 1); }; })"));

    // Geraet A (diese Datei) und Geraet B (Konfliktkopie) aendern gleichzeitig verschiedene Karten und dieselbe Karte
    const [k1, k2, k3] = ID;
    const a = basisJetzt.replace(zeile(k1), zeile(k1).replace(" ^" + k1, " von-A ^" + k1))
      .replace(zeile(k3), zeile(k3).replace(" ^" + k3, " #a-feld ^" + k3));
    const b = basisJetzt.replace(zeile(k2), zeile(k2).replace("- [ ]", "- [x]"))
      .replace(zeile(k3), zeile(k3).replace(" ^" + k3, " frist:2027-01-31 ^" + k3) + "\n  B 21.12. 12:00 (Board, Notiz): von B");
    const kopie = "Aufgaben.sync-conflict-20261221-120000-BBBBBBB.md";
    await schreib(kopie, b);
    await warte(40);      // kurz: sucht die Maske genau dazwischen, überschriebe die nächste Zeile das schon Zusammengeführte (Fehler nur im Test)
    await schreib("Aufgaben.md", a);
    pruefe("Kopie wird übernommen", await bis(`(async () => { const r = await navigator.storage.getDirectory(); try { await r.getFileHandle(${JSON.stringify(kopie)}); return false; } catch (e) { return true; } })()`, 20000));
    const erg = await lies("Aufgaben.md");
    pruefe("Datei: Änderung von A da", new RegExp("^- \\[ \\] .*von-A.*\\^" + k1, "m").test(erg), erg.split("\n").filter(z => z.includes(k1)).join(" | "));
    pruefe("Datei: Änderung von B da (erledigt)", new RegExp("^- \\[x\\] .*\\^" + k2, "m").test(erg));
    pruefe("Datei: dieselbe Karte von beiden Seiten gemischt", new RegExp("#a-feld.*frist:2027-01-31.*\\^" + k3 + "|frist:2027-01-31.*#a-feld.*\\^" + k3).test(erg) && erg.includes("(Board, Notiz): von B"),
      erg.split("\n").filter(z => z.includes(k3)).join(" | "));
    pruefe("Konfliktkopie weg", (await lies(kopie)) === null);
    pruefe("Konfliktkopie in .board-konflikte aufbewahrt", (await lies(kopie, ".board-konflikte")) === b);
    pruefe("Maske zeigt die gemischte Fassung", await bis(`[...document.querySelectorAll('.karte')].some(k => k.textContent.includes('von-A'))`));
    // ohne Konfliktkopie passiert nichts weiter
    const vorher = await lies("Aufgaben.md");
    await warte(13000);
    pruefe("ohne Kopie keine weitere Änderung", (await lies("Aufgaben.md")) === vorher);
    pruefe("keine Konsolenfehler", konsole.length === 0, konsole.join("\n"));
  } finally {
    try { ws && ws.close(); } catch (e) { /* zu */ }
    br.kill(); statik.kill();
    await warte(500);
    try { fs.rmSync(TMP, {recursive: true, force: true}); } catch (e) { /* Browser haelt noch */ }
  }
  console.log(gut + " ok, " + fehl + " fehlt");
  process.exit(fehl ? 1 : 0);
}
main().catch(e => { console.error(e); process.exit(2); });
