// Live-Modus im Browser: Antworten (Passt, Liste, Nur Notiz) an Karten des "echten Boards" (hier eine Attrappe mit
// erfundenen Karten) muessen als /api/antwort dort ankommen.
//   node test/live.js [bilderordner]
"use strict";
const {profil} = require("./profil.js");
const {spawn} = require("child_process");
const fs = require("fs"), os = require("os"), path = require("path"), http = require("http");
const WURZEL = path.resolve(__dirname, "..");
const BILDER = path.resolve(process.argv[2] || path.join(os.tmpdir(), "bm_bilder"));
const PORT = 8805, PORT_ECHT = 8806, PORT_CDP = 9341;
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "bm_live_"));
fs.mkdirSync(BILDER, {recursive: true});
const BROWSER = ["C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe", "C:/Program Files/Google/Chrome/Application/chrome.exe"].find(p => fs.existsSync(p));
const warte = (ms) => new Promise(r => setTimeout(r, ms));
const erg = [];
const pruefe = (n, ok, i) => { erg.push(!!ok); console.log((ok ? "ok    " : "FEHLT ") + n + (!ok && i !== undefined ? "  " + i : "")); };

const karte = (id, text, notiz) => ({id, text, projekt: "vault", wer: "anna", allein: false, ab: "", frist: "", seit: "2026-12-01", erledigt_am: "", verworfen_am: "",
  alle: "", aufwand: "", zuletzt: "", fokus: "", beschreibung: "", notiz, status: "Offen", anhaenge: [], fuer_dich: true});
const STAND = {eintraege: [
  karte("aaa111", "Neues Regal für den Keller", "Stand 18.12. 07:17: BRAUCHT ANNA: Soll das neue Regal das alte ersetzen? Empfehlung: ja, alles geprüft.\nGeprüft: alle Maße.\nNächster Schritt: Nach Deinem Ja: ersetzen."),
  karte("bbb222", "Vereinsfest", "Stand 18.12. 07:12: BRAUCHT ANNA: Vereinsfest, drei Punkte. Antwort etwa: E1 ja, E2 a, E3 ja\nE1 Saal jetzt buchen? (ja, noch frei)\nE2 Reihenfolge: a Musik zuerst; b Essen zuerst (a, Musik ist schneller weg)\nE3 Einladung schreiben? (ja, Pflicht)\nGeprüft: 3 Angebote."),
  karte("ccc333", "Dritte Karte", "Stand 18.12. 07:00: BRAUCHT ANNA: Kurze Frage? Empfehlung: nein, zu früh.")],
  projekte: ["vault"], quests: [], kurz: [], assistent: {laeuft: false}};
const AUFRUFE = [];
const echt = http.createServer((q, a) => {
  const teile = []; q.on("data", d => teile.push(d));
  q.on("end", () => {
    const b = Buffer.concat(teile).toString();
    let k = "{}";
    if (q.method === "GET" && q.url === "/api/daten") k = JSON.stringify(STAND);
    else if (q.method === "POST") { AUFRUFE.push({pfad: q.url, body: b.startsWith("{") ? JSON.parse(b) : b}); k = '{"ok": true}'; }
    else if (q.url.startsWith("/api/archiv")) k = '{"eintraege": []}';
    a.writeHead(200, {"Content-Type": "application/json", "Content-Length": Buffer.byteLength(k)}); a.end(k);
  });
}).listen(PORT_ECHT, "127.0.0.1");

let ws, nr = 0; const offen = new Map();
function cdp(method, params = {}, sessionId) { const id = ++nr; ws.send(JSON.stringify({id, method, params, sessionId})); return new Promise((ok, nein) => offen.set(id, {ok, nein, method})); }

async function main() {
  const toml = path.join(TMP, "board.toml");
  fs.writeFileSync(toml, ['datei = "board.md"', 'port = ' + PORT, 'personen = ["Anna"]', '[[ki]]', 'name = "Claude"', '[assistent]', 'name = "Assistent"',
    '[bausteine]', 'archivieren = false', 'wecker = false', 'waechter = false', '[quelle]', 'url = "http://127.0.0.1:' + PORT_ECHT + '"', ''].join("\n"));
  const dienst = spawn("python", [path.join(WURZEL, "werkzeuge", "board_dienst.py"), "--einstellungen", toml], {stdio: ["ignore", "ignore", "pipe"]});
  let log = ""; dienst.stderr.on("data", d => { log += d; });
  let da = false;
  for (let i = 0; i < 50 && !da; i++) { await warte(200); try { da = (await fetch("http://127.0.0.1:" + PORT + "/board.md")).status === 200; } catch (e) { /* noch nicht */ } }
  if (!da) throw new Error("Dienst startet nicht: " + log);
  const br = spawn(BROWSER, ["--headless=new", "--remote-debugging-port=" + PORT_CDP, "--user-data-dir=" + profil(TMP), "--no-first-run",
    "--no-default-browser-check", "--disable-extensions", "--disable-sync", "--lang=de-DE", "about:blank"], {stdio: "ignore"});
  let info;
  for (let i = 0; i < 50 && !info; i++) { await warte(200); try { info = await (await fetch("http://127.0.0.1:" + PORT_CDP + "/json/version")).json(); } catch (e) { /* noch nicht */ } }
  ws = new WebSocket(info.webSocketDebuggerUrl);
  await new Promise(r => ws.addEventListener("open", r));
  ws.addEventListener("message", (ev) => { const m = JSON.parse(ev.data); if (m.id && offen.has(m.id)) { const o = offen.get(m.id); offen.delete(m.id); m.error ? o.nein(new Error(o.method + ": " + m.error.message)) : o.ok(m.result); } });
  const {targetId} = await cdp("Target.createTarget", {url: "about:blank"});
  const {sessionId: S} = await cdp("Target.attachToTarget", {targetId, flatten: true});
  const c = (m, p) => cdp(m, p, S);
  await c("Page.enable"); await c("Runtime.enable"); await c("Emulation.setLocaleOverride", {locale: "de-DE"}); await c("Network.setExtraHTTPHeaders", {headers: {"Accept-Language": "de-DE,de"}});
  // Beim Laden steht die Maske auf Neu; die folgenden Pruefungen gehen von der Uebersicht aus (test/start.js prueft den echten Start)
  await c("Page.addScriptToEvaluateOnNewDocument", {source: "sessionStorage.setItem('bm.zurueck', JSON.stringify({chip: '', ansicht: ''}))"});
  const ev = async (expr) => { const r = await c("Runtime.evaluate", {expression: expr, awaitPromise: true, returnByValue: true});
    if (r.exceptionDetails) throw new Error("JS: " + (r.exceptionDetails.exception && r.exceptionDetails.exception.description || r.exceptionDetails.text)); return r.result.value; };
  const bis = async (expr, ms = 6000) => { for (let t = 0; t < ms; t += 100) { if (await ev(expr)) return true; await warte(100); } return false; };
  const klickText = (sel, text) => ev(`(() => { const e = [...document.querySelectorAll(${JSON.stringify(sel)})].find(x => x.textContent.trim().startsWith(${JSON.stringify(text)})); if (!e) return false; e.click(); return true; })()`);
  const foto = async (n) => { const r = await c("Page.captureScreenshot", {format: "jpeg", quality: 70}); fs.writeFileSync(path.join(BILDER, n + ".jpg"), Buffer.from(r.data, "base64")); };
  const sichtbar = (text) => ev(`(() => { const b = [...document.querySelectorAll('button')].filter(x => x.textContent.trim().startsWith(${JSON.stringify(text)})).pop();
    if (!b) return "fehlt"; const r = b.getBoundingClientRect(), t = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return b === t || b.contains(t) ? "ok" : "verdeckt von " + (t && (t.className || t.tagName)); })()`);
  const antworten = () => AUFRUFE.filter(a => a.pfad === "/api/antwort");

  await c("Emulation.setDeviceMetricsOverride", {width: 412, height: 844, deviceScaleFactor: 1, mobile: true});
  await c("Page.navigate", {url: "http://127.0.0.1:" + PORT + "/"});
  await bis("document.readyState === 'complete'"); await ev("localStorage.setItem('bm.ich', JSON.stringify('Anna'))");
  await c("Page.navigate", {url: "http://127.0.0.1:" + PORT + "/"});
  pruefe("Live: Board lädt mit den Karten des echten Boards", await bis("document.querySelectorAll('.karte').length >= 3"));
  pruefe("Live: Knopf „+ Neue Karte“ steht wie überall oben, kein Einstiegsbereich", await ev("!document.getElementById('neuBtn').hidden && !document.querySelector('.erste')"));
  const meldung = () => ev("(document.querySelector('#hinweis, .hinweis, [role=status], [role=alert]') || {}).textContent || ''");

  // 1. Passt (Ja/Nein-Frage)
  await ev("document.querySelector('.karte[data-id=\"aaa111\"]').click()");
  pruefe("Live: Frage zeigt Passt", await bis("[...document.querySelectorAll('button')].some(b => b.textContent.trim() === 'Passt')"));
  await foto("live_passt_vor");
  if (process.env.DEBUG_LIVE) { console.log((await ev("fetch('board.md').then(r => r.text())")).slice(0, 2200)); console.log(await ev("JSON.stringify(Object.keys(localStorage).map(k => [k, localStorage[k].slice(0, 80)]))")); }
  pruefe("Live: Passt ist antippbar (nicht von der Chat-Leiste verdeckt)", (await sichtbar("Passt")) === "ok", await sichtbar("Passt"));
  await klickText("button.passt", "Passt"); await warte(1500);
  await foto("live_passt_nach");
  const a1 = antworten();
  pruefe("Live: nach Passt öffnet sich keine nächste Karte", !(await ev("!!document.querySelector('.fdbox')")), await ev("(document.querySelector('.fdbox') || {}).textContent"));
  pruefe("Live: Passt kommt als /api/antwort (art passt) an der richtigen Karte an", a1.length === 1 && a1[0].body.id === "aaa111" && a1[0].body.art === "passt", JSON.stringify(AUFRUFE) + " | " + await meldung());

  // 2. Liste: Rest wie empfohlen, Alle senden
  AUFRUFE.length = 0;
  await bis("document.querySelector('.karte[data-id=\"bbb222\"]')");
  await ev("(document.querySelector('.karte[data-id=\"bbb222\"]') || {click(){}}).click()");
  pruefe("Live: Liste zeigt E1 bis E3", await bis("document.querySelectorAll('.entliste .ent').length === 3"));
  await klickText(".fdbox button", "Rest wie empfohlen");
  await foto("live_liste_vor");
  pruefe("Live: Alle senden ist antippbar", (await sichtbar("Alle senden")) === "ok", await sichtbar("Alle senden"));
  await klickText(".fdbox button", "Alle senden"); await warte(1500);
  await foto("live_liste_nach");
  const a2 = antworten();
  pruefe("Live: nach Alle senden öffnet sich keine nächste Karte", !(await ev("!!document.querySelector('.fdbox')")), await ev("(document.querySelector('.fdbox') || {}).textContent"));
  pruefe("Live: Liste kommt als /api/antwort (art senden) mit E1 bis E3 an", a2.length === 1 && a2[0].body.id === "bbb222" && a2[0].body.art === "senden" && /E1 ja, E2 a, E3 ja/.test(a2[0].body.text), JSON.stringify(AUFRUFE) + " | " + await meldung());

  // 3. Nur Notiz
  AUFRUFE.length = 0;
  await ev("(document.querySelector('.karte[data-id=\"ccc333\"]') || {click(){}}).click()"); await warte(500);
  await ev("(() => { const t = document.querySelector('.fdbox textarea'); t.value = 'Rückfrage dazu'; t.dispatchEvent(new Event('input', {bubbles: true})); })()");
  pruefe("Live: Nur Notiz senden ist antippbar", (await sichtbar("💬")) === "ok", await sichtbar("💬"));
  await klickText(".fdbox button", "💬"); await warte(1500);
  const a3 = antworten();
  pruefe("Live: Nur Notiz kommt als /api/antwort (art senden) an", a3.length === 1 && a3[0].body.id === "ccc333" && a3[0].body.art === "senden" && /Rückfrage dazu/.test(a3[0].body.text), JSON.stringify(AUFRUFE) + " | " + await meldung());

  // andere Breiten: Passt und die Chat-Leiste bleiben beide antippbar (Seitenfeld 700 bis 1099 px, PC)
  for (const [w, h] of [[800, 800], [1280, 800]]) {
    await c("Emulation.setDeviceMetricsOverride", {width: w, height: h, deviceScaleFactor: 1, mobile: false});
    await c("Page.navigate", {url: "http://127.0.0.1:" + PORT + "/"});
    await bis("document.querySelectorAll('.karte').length >= 3");
    await ev("document.querySelector('.karte[data-id=\"aaa111\"]').click()"); await warte(600);
    await foto("live_breit_" + w);
    pruefe("Live " + w + " px: Passt antippbar", (await sichtbar("Passt")) === "ok", await sichtbar("Passt"));
    pruefe("Live " + w + " px: Chat-Senden antippbar", (await sichtbar("➤")) === "ok" || (await sichtbar("Senden")) === "ok", await sichtbar("➤"));
  }
  br.kill(); dienst.kill(); echt.close();
  const bad = erg.filter(x => !x).length;
  console.log(bad ? bad + " FEHLT (" + erg.length + " Prüfungen)" : "ALLES OK (" + erg.length + " Prüfungen)");
  process.exit(bad ? 1 : 0);
}
main().catch(e => { console.error(e); process.exit(2); });
