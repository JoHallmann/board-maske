// Startansicht: nach jedem (Neu-)Laden steht die Leiste auf "Neu", Anker (#fuer-dich,
// #jetzt, #^Kennung) fuehren weiter an ihr Ziel, "‹ Liste" bleibt in der Ansicht. Board-Attrappe mit erfundenen Karten.
//   node test/start.js [bilderordner]
"use strict";
const {profil} = require("./profil.js");
const {spawn} = require("child_process");
const fs = require("fs"), os = require("os"), path = require("path"), http = require("http");
const WURZEL = path.resolve(__dirname, "..");
const BILDER = path.resolve(process.argv[2] || path.join(os.tmpdir(), "bm_bilder"));
const PORT = 8807, PORT_ECHT = 8808, PORT_CDP = 9342;
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "bm_start_"));
fs.mkdirSync(BILDER, {recursive: true});
const BROWSER = ["C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe", "C:/Program Files/Google/Chrome/Application/chrome.exe"].find(p => fs.existsSync(p));
const warte = (ms) => new Promise(r => setTimeout(r, ms));
const erg = [];
const pruefe = (n, ok, i) => { erg.push(!!ok); console.log((ok ? "ok    " : "FEHLT ") + n + (!ok && i !== undefined ? "  " + i : "")); };

const karte = (id, text, notiz, extra) => Object.assign({id, text, projekt: "vault", wer: "anna", allein: false, ab: "", frist: "", seit: "2026-12-01", erledigt_am: "", verworfen_am: "",
  alle: "", aufwand: "", zuletzt: "", fokus: "", beschreibung: "", notiz, status: "Offen", anhaenge: [], fuer_dich: false}, extra);
const STAND = {eintraege: [
  karte("aaa111", "Frage an Dich", "Stand 18.12. 07:17: BRAUCHT ANNA: Kurze Frage? Empfehlung: ja, geprüft.", {fuer_dich: true}),
  karte("bbb222", "Alter Konnektor", ""),
  karte("ccc333", "Frisch beantwortet", "Stand 18.12. 07:00: LAEUFT: in Arbeit.", {neu: true, antwort_neu: true})],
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
  const ev = async (expr) => { const r = await c("Runtime.evaluate", {expression: expr, awaitPromise: true, returnByValue: true});
    if (r.exceptionDetails) throw new Error("JS: " + (r.exceptionDetails.exception && r.exceptionDetails.exception.description || r.exceptionDetails.text)); return r.result.value; };
  const bis = async (expr, ms = 6000) => { for (let t = 0; t < ms; t += 100) { if (await ev(expr)) return true; await warte(100); } return false; };
  const foto = async (n) => { const r = await c("Page.captureScreenshot", {format: "jpeg", quality: 70}); fs.writeFileSync(path.join(BILDER, n + ".jpg"), Buffer.from(r.data, "base64")); };
  const klick = (sel) => ev(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return false; e.click(); return true; })()`);
  const URL_ = "http://127.0.0.1:" + PORT + "/";
  const bereit = () => bis("document.readyState === 'complete' && !!document.querySelector('#chips .neuchip')");
  const geh = async (anker) => { await c("Page.navigate", {url: "about:blank"}); await warte(150); await c("Page.navigate", {url: URL_ + (anker || "")}); await warte(250); await bereit(); await warte(400); };
  const neuLaden = async () => { await ev("window.__alt = 1"); await c("Page.reload"); await bis("!window.__alt"); await bereit(); await warte(400); };
  const aktiv = () => ev("[...document.querySelectorAll('#chips .nav.an')].map(x => x.classList.contains('neuchip') ? 'neu' : x.classList.contains('alleknopf') ? 'alle' : x.classList.contains('fuerknopf') ? 'fuer' : x.classList.contains('kichip') ? 'ki' : x.classList.contains('fokusknopf') ? 'fokus' : 'filter').join()");
  const karten = () => ev("[...new Set([...document.querySelectorAll('#spalten .karte[data-id]')].filter(k => k.offsetParent).map(k => k.dataset.id))].sort().join()");
  const offeneKarte = () => ev("(() => { const e = document.getElementById('ebene'); return e.hidden ? '' : (e.querySelector('.panel') || {getAttribute: () => ''}).getAttribute('aria-label') || ''; })()");
  const suche = (t) => ev("(() => { const s = document.getElementById('suche'); s.value = '" + t + "'; s.dispatchEvent(new Event('input')); })()");

  await c("Page.navigate", {url: URL_}); await bereit();
  for (const [br_, hoch, mobil, sp] of [[390, 844, true, "de"], [390, 844, true, "en"], [1280, 800, false, "de"], [1280, 800, false, "en"]]) {
    const n = " (" + br_ + " px, " + sp + ")";
    await c("Emulation.setDeviceMetricsOverride", {width: br_, height: hoch, deviceScaleFactor: 1, mobile: mobil});
    await ev("localStorage.setItem('bm.ich', JSON.stringify('Anna')); localStorage.setItem('bm.sprache', JSON.stringify('" + sp + "')); sessionStorage.clear()");
    STAND.eintraege[2].neu = true; await warte(2000);
    await geh();
    pruefe("Laden: Neu ist aktiv, nur die neue Karte steht da" + n, (await aktiv()) === "neu" && (await karten()) === "ccc333", (await aktiv()) + " | " + (await karten()));
    await foto("start_neu_" + br_ + "_" + sp);
    await klick("#chips .fokusknopf"); await warte(200);
    pruefe("Fokus gewählt" + n, (await aktiv()) === "fokus", await aktiv());
    await neuLaden();
    pruefe("Neu laden nach Fokus: wieder Neu" + n, (await aktiv()) === "neu", await aktiv());
    await geh("#fuer-dich");
    pruefe("#fuer-dich öffnet Für Dich" + n, (await aktiv()) === "fuer" && (await karten()).includes("aaa111") && (await ev("location.hash")) === "", (await aktiv()) + " | " + (await karten()));
    await neuLaden();
    pruefe("Danach neu laden: Neu" + n, (await aktiv()) === "neu", await aktiv());
    await geh("#jetzt");
    pruefe("#jetzt öffnet KI arbeitet" + n, (await aktiv()) === "ki", await aktiv());
    for (const anker of ["#^bbb222", "#bbb222"]) {
      await geh(anker);
      pruefe("Kartenanker " + anker + " öffnet die Karte" + n, (await offeneKarte()) === "Alter Konnektor", await offeneKarte());
      await ev("history.back()"); await warte(500);
      pruefe("Zurück schließt sie, darunter Neu" + n, (await offeneKarte()) === "" && (await aktiv()) === "neu", (await offeneKarte()) + " | " + (await aktiv()));
    }
    await geh("#^999999");
    pruefe("Unbekannte Karte: Hinweis, Neu bleibt" + n, (await aktiv()) === "neu" && await ev("document.body.textContent.includes('^999999')"), await aktiv());
    await geh();
    await ev("location.hash = '#fuer-dich'"); await warte(500);
    pruefe("Offene Seite, Anker #fuer-dich: Für Dich" + n, (await aktiv()) === "fuer" && (await ev("location.hash")) === "", await aktiv());
    await ev("location.hash = '#^bbb222'"); await warte(500);
    pruefe("Offene Seite, Kartenanker: Karte offen" + n, (await offeneKarte()) === "Alter Konnektor", await offeneKarte());
    await ev("location.hash = '#fuer-dich'"); await warte(600);
    pruefe("Offene Karte, Anker #fuer-dich: Karte zu, Für Dich" + n, (await offeneKarte()) === "" && (await aktiv()) === "fuer", (await offeneKarte()) + " | " + (await aktiv()));
    await geh();
    await suche("Konnektor"); await warte(300);
    pruefe("Suche direkt nach dem Laden findet eine nicht neue Karte" + n, (await karten()) === "bbb222", await karten());
    await geh("#fuer-dich");
    await klick('.karte[data-id="aaa111"]'); await warte(400);
    await ev("window.__alt = 1"); await klick("#ebene .zurueckb"); await bis("!window.__alt"); await bereit(); await warte(400);
    pruefe("„‹ Liste“ aus Für Dich bleibt in Für Dich" + n, (await aktiv()) === "fuer" && (await offeneKarte()) === "", await aktiv());
    await neuLaden();
    pruefe("… und das nächste Neuladen zeigt Neu" + n, (await aktiv()) === "neu", await aktiv());
    await klick('.karte[data-id="ccc333"]'); await warte(400);
    await ev("window.__alt = 1"); await klick("#ebene .zurueckb"); await bis("!window.__alt"); await bereit(); await warte(400);
    pruefe("„‹ Liste“ aus Neu bleibt in Neu" + n, (await aktiv()) === "neu", await aktiv());
    STAND.eintraege[2].neu = false;
    await warte(1200); await neuLaden();
    const leer = sp === "de" ? "Nichts Neues, Du bist auf dem Stand." : "Nothing new, you're all caught up.";
    const knopf = sp === "de" ? "Zu „Für Dich“" : "Go to “For you”";
    pruefe("Leeres Neu: freundlicher Text und Knopf" + n, (await aktiv()) === "neu" && await ev("(() => { const l = document.querySelector('.s-neu .leer'); return !!l && l.querySelector('p').textContent === " + JSON.stringify(leer) + " && l.querySelector('button').textContent === " + JSON.stringify(knopf) + "; })()"),
      await ev("(document.querySelector('.s-neu .leer') || {}).textContent"));
    pruefe("Keine waagerechte Scrollleiste" + n, await ev("document.documentElement.scrollWidth <= innerWidth"));
    await foto("start_leer_" + br_ + "_" + sp);
    await klick(".s-neu .zufuerdich"); await warte(300);
    pruefe("Knopf führt zu Für Dich" + n, (await aktiv()) === "fuer", await aktiv());
  }

  // Datei-Variante (file://): ohne Namen bleibt die Uebersicht, mit Namen steht Neu
  const datei = "file:///" + path.join(WURZEL, "v2", "index.html").replace(/\\/g, "/");
  const dgeh = async (anker) => { await c("Page.navigate", {url: "about:blank"}); await warte(150); await c("Page.navigate", {url: datei + (anker || "")}); await warte(1200); };
  await dgeh(); await ev("localStorage.removeItem('bm.ich'); localStorage.setItem('bm.sprache', JSON.stringify('de'))"); await dgeh();
  await klick("#beispielBtn"); await bis("document.querySelectorAll('.karte').length >= 7");
  await dgeh();
  pruefe("Datei ohne Namen: Alle, nicht Neu", (await aktiv()) === "alle" && (await karten()).length > 0, await aktiv());
  await ev("localStorage.setItem('bm.ich', JSON.stringify('Anna'))"); await dgeh();
  pruefe("Datei, erster Besuch mit Namen: Alle, denn was neu ist, weiß noch niemand", (await aktiv()) === "alle" && (await karten()).length > 0, await aktiv());
  await dgeh("#fuer-dich");
  pruefe("Datei mit #fuer-dich: Für Dich", (await aktiv()) === "fuer", await aktiv());
  await dgeh("#beispiel");
  pruefe("#beispiel zeigt das Beispiel mit allen Karten", (await aktiv()) === "alle" && (await karten()).length > 0, await aktiv());
  br.kill(); dienst.kill(); echt.close();
  const bad = erg.filter(x => !x).length;
  console.log(bad ? bad + " FEHLT (" + erg.length + " Prüfungen)" : "ALLES OK (" + erg.length + " Prüfungen)");
  process.exit(bad ? 1 : 0);
}
main().catch(e => { console.error(e); process.exit(2); });
