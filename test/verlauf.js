// Fruehere Fragen und Antworten: in der geoeffneten Karte unten aufklappen, die alten Staende
// kommen erst dann vom echten Board (api/verlauf). Die Seite laeuft hier wie dort unter der Adresse des echten Boards (Attrappe,
// die "/" an den Dienst weiterreicht). Mit ZIEL=http://127.0.0.1:PORT KARTEN=id,id laeuft derselbe Rahmen nur fuer Fotos.
//   node test/verlauf.js [bilderordner]
"use strict";
const {profil} = require("./profil.js");
const {spawn} = require("child_process");
const fs = require("fs"), os = require("os"), path = require("path"), http = require("http");
const WURZEL = path.resolve(__dirname, "..");
const BILDER = path.resolve(process.argv[2] || path.join(os.tmpdir(), "bm_bilder"));
const PORT = 8817, PORT_ECHT = 8818, PORT_CDP = 9344;
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "bm_verlauf_"));
fs.mkdirSync(BILDER, {recursive: true});
const BROWSER = ["C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe", "C:/Program Files/Google/Chrome/Application/chrome.exe"].find(p => fs.existsSync(p));
const warte = (ms) => new Promise(r => setTimeout(r, ms));
const erg = [];
const pruefe = (n, ok, i) => { erg.push(!!ok); console.log((ok ? "ok    " : "FEHLT ") + n + (!ok && i !== undefined ? "  " + i : "")); };

const karte = (id, text, notiz) => ({id, text, projekt: "vault", wer: "claude", allein: false, ab: "", frist: "", seit: "2026-12-01", erledigt_am: "", verworfen_am: "",
  alle: "", aufwand: "", zuletzt: "", fokus: "", beschreibung: "Worum es geht.", notiz, status: "Offen", anhaenge: [], fuer_dich: false});
const STAND = {eintraege: [
  karte("aaa111", "Karte mit Verlauf", "Stand 18.12. 10:00: LAEUFT. Der dritte Stand."),
  karte("bbb222", "Karte ohne Verlauf", "Stand 18.12. 07:12: LAEUFT. Noch nichts ersetzt."),
  karte("ccc333", "Karte mit Störung", "Stand 18.12. 07:00: LAEUFT. Hier antwortet das Board nicht."),
  karte("ddd444", "Karte mit Frage", "Stand 18.12. 07:00: BRAUCHT ANNA: Kurze Frage? Empfehlung: ja, geprüft.")],
  projekte: ["vault"], quests: [], kurz: [], assistent: {laeuft: false}};
const BOESE = '<img src=x onerror="window.boese=1"> & <b>fett</b>';
const LANG = Array.from({length: 40}, (_, i) => ({zeit: "", ersetzt: "0" + (1 + i % 9) + ".11.2026 08:00", text: "Älterer Stand Nummer " + (40 - i) + " " + "Wort ".repeat(30)}));
const VERLAUF = {aaa111: [
  {zeit: "18.12.2026 09:40", ersetzt: "18.12.2026 10:00", text: "Stand 18.12. 09:40: LAEUFT. Die Lampe ist bestellt.\nGeprüft: " + BOESE},
  {zeit: "18.12.2026 08:31", ersetzt: "18.12.2026 09:40", text: "Stand 18.12. 08:31: LAEUFT. Erster Stand.\nAnna 18.12. 09:38 (Board, Notiz): Welche Farbe hat die Lampe?"}].concat(LANG),
  ddd444: LANG.slice(0, 2)};
const GEHOLT = [];
const echt = http.createServer((q, a) => {
  const teile = []; q.on("data", d => teile.push(d));
  q.on("end", () => {
    const u = new URL(q.url, "http://x"), json = (s, o) => { const k = JSON.stringify(o); a.writeHead(s, {"Content-Type": "application/json", "Content-Length": Buffer.byteLength(k)}); a.end(k); };
    if (u.pathname === "/api/daten") return json(200, STAND);
    if (u.pathname === "/api/verlauf") { const id = u.searchParams.get("id"); GEHOLT.push(id); return id === "ccc333" ? json(500, {fehler: "x"}) : json(200, {staende: VERLAUF[id] || []}); }
    if (u.pathname.startsWith("/api/")) return json(200, {ok: true, eintraege: []});
    const w = http.request({host: "127.0.0.1", port: PORT, method: q.method, path: q.url, headers: Object.assign({}, q.headers, {host: "127.0.0.1:" + PORT}, q.headers.origin ? {origin: "http://127.0.0.1:" + PORT} : {})},
      r => { a.writeHead(r.statusCode, r.headers); r.pipe(a); });
    w.on("error", () => { a.writeHead(502); a.end(); }); w.end(Buffer.concat(teile));
  });
});
const ZIEL = process.env.ZIEL || "http://127.0.0.1:" + PORT_ECHT;
if (!process.env.ZIEL) echt.listen(PORT_ECHT, "127.0.0.1");

let ws, nr = 0; const offen = new Map();
function cdp(method, params = {}, sessionId) { const id = ++nr; ws.send(JSON.stringify({id, method, params, sessionId})); return new Promise((ok, nein) => offen.set(id, {ok, nein, method})); }

async function main() {
  let dienst = null;
  if (!process.env.ZIEL) {
  const toml = path.join(TMP, "board.toml");
  fs.writeFileSync(toml, ['datei = "board.md"', 'port = ' + PORT, 'personen = ["Anna"]', '[[ki]]', 'name = "Claude"', '[assistent]', 'name = "Assistent"',
    '[bausteine]', 'archivieren = false', 'wecker = false', 'waechter = false', '[quelle]', 'url = "http://127.0.0.1:' + PORT_ECHT + '"', ''].join("\n"));
  dienst = spawn("python", [path.join(WURZEL, "werkzeuge", "board_dienst.py"), "--einstellungen", toml], {stdio: ["ignore", "ignore", "pipe"]});
  let log = ""; dienst.stderr.on("data", d => { log += d; });
  let da = false;
  for (let i = 0; i < 50 && !da; i++) { await warte(200); try { da = (await fetch("http://127.0.0.1:" + PORT + "/board.md")).status === 200; } catch (e) { /* noch nicht */ } }
  if (!da) throw new Error("Dienst startet nicht: " + log);
  }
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
  const foto = async (n) => { const r = await c("Page.captureScreenshot", {format: "jpeg", quality: 70}); fs.writeFileSync(path.join(BILDER, n + ".jpg"), Buffer.from(r.data, "base64")); };


  const laden = async () => {
    await c("Page.navigate", {url: ZIEL + "/"}); await bis("document.readyState === 'complete'");
    await ev("localStorage.setItem('bm.ich', JSON.stringify('Anna'))");
    await c("Page.navigate", {url: ZIEL + "/"}); return bis("document.querySelectorAll('.karte').length >= 3");
  };
  const oeffnen = async (id) => { await ev("location.hash = ''"); await ev("location.hash = '#" + id + "'"); return bis("document.querySelector('.panel.feld .dfrueher') && document.querySelector('.panel.feld').getAttribute('aria-label')"); };
  const auf = () => ev("(() => { const s = document.querySelector('.dfrueher > summary'); s.scrollIntoView({block: 'center'}); s.click(); })()");
  const text = () => ev("(document.querySelector('.dfrueher .fliste') || {}).textContent || ''");
  // Tipp in die Mitte der Zeile muss die Zeile treffen, nicht die feste Leiste unten
  const frei = (sel) => ev(`(() => { const x = [...document.querySelectorAll(${JSON.stringify(sel)})].pop(); if (!x) return "fehlt"; const p = document.querySelector('.panel.feld'); p.scrollTop = p.scrollHeight;
    const r = x.getBoundingClientRect(), t = document.elementFromPoint(r.left + 20, r.bottom - 6); return t && (t === x || x.contains(t)) ? "ok" : "verdeckt von " + (t && (t.className || t.tagName)); })()`);
  await c("Emulation.setDeviceMetricsOverride", {width: 412, height: 844, deviceScaleFactor: 1, mobile: true});

  if (process.env.ZIEL) {
    pruefe("Foto: Board lädt", await laden());
    for (const id of (process.env.KARTEN || "").split(",").filter(Boolean)) {
      pruefe(id + ": Karte offen mit Bereich", await oeffnen(id));
      await ev("document.querySelector('.dfrueher').scrollIntoView({block: 'center'})"); await warte(400); await foto(id + "_zu");
      const t0 = Date.now(); await auf(); await bis("!/^Lädt/.test(document.querySelector('.dfrueher .fliste').textContent)"); const ms = Date.now() - t0;
      await ev("document.querySelector('.dfrueher').scrollIntoView({block: 'start'})"); await warte(400); await foto(id + "_auf");
      const n = await ev("document.querySelectorAll('.fstand').length");
      pruefe(id + ": " + n + " Stände in " + ms + " ms, unter 1 Sekunde", ms < 1000);
      pruefe(id + ": nichts ragt seitlich heraus", await ev("(() => { const p = document.querySelector('.panel.feld'); return p.scrollWidth <= p.clientWidth + 1; })()"));
      if (process.env.SUCHE && id === process.env.KARTEN.split(",")[0]) pruefe(id + ": Suchtext lesbar", (await text()).includes(process.env.SUCHE), (await text()).slice(0, 300));
    }
  } else {
    pruefe("Verlauf: Board lädt", await laden());
    await oeffnen("aaa111");
    pruefe("Verlauf: Bereich ist zugeklappt, noch nichts geholt", await ev("!document.querySelector('.dfrueher').open") && GEHOLT.length === 0, GEHOLT.join());
    await foto("verlauf_zu");
    pruefe("Verlauf: Zeile ist antippbar, nicht von der Leiste verdeckt", (await frei(".dfrueher > summary")) === "ok", await frei(".dfrueher > summary"));
    await auf();
    pruefe("Verlauf: 42 Stände da", await bis("document.querySelectorAll('.fstand').length === 42"), await text());
    pruefe("Verlauf: neueste zuerst, mit Datum und Uhrzeit", (await ev("[...document.querySelectorAll('.fzeit')].slice(0, 3).map(x => x.textContent).join('|')")) === "Stand 18.12.2026 09:40|Stand 18.12.2026 08:31|Ersetzt am 01.11.2026 08:00", await ev("[...document.querySelectorAll('.fzeit')].slice(0, 3).map(x => x.textContent).join('|')"));
    pruefe("Verlauf: eigene Frage hervorgehoben", await ev("(document.querySelector('.fstand .vz.person.ich') || {}).textContent === 'Anna 18.12. 09:38 (Board, Notiz): Welche Farbe hat die Lampe?'"));
    pruefe("Verlauf: HTML im Text bleibt Text", (await text()).includes(BOESE) && await ev("!window.boese && !document.querySelector('.dfrueher img, .fstand b')"));
    await ev("document.querySelector('.dfrueher').scrollIntoView({block: 'start'})"); await warte(300); await foto("verlauf_auf");
    pruefe("Verlauf: letzter Stand nicht verdeckt", (await frei(".fstand .vz")) === "ok", await frei(".fstand .vz"));
    pruefe("Verlauf: nichts ragt seitlich heraus", await ev("(() => { const p = document.querySelector('.panel.feld'); return p.scrollWidth <= p.clientWidth + 1; })()"));
    // neue Notiz bei offener Karte: Bereich bleibt offen und holt neu
    VERLAUF.aaa111.unshift({zeit: "18.12.2026 10:00", ersetzt: "18.12.2026 11:00", text: STAND.eintraege[0].notiz});
    STAND.eintraege[0].notiz = "Stand 18.12. 11:00: LAEUFT. Der vierte Stand.";
    pruefe("Verlauf: neue Notiz bei offener Karte, Bereich bleibt offen und zeigt den ersetzten Stand", await bis("(document.querySelector('.dfrueher[open] .fstand') || {textContent: ''}).textContent.includes('Der dritte Stand')", 15000), (await text()).slice(0, 80));
    await oeffnen("bbb222"); await warte(300);
    pruefe("Verlauf: andere Karte startet zugeklappt", await ev("!document.querySelector('.dfrueher').open"));
    await auf();
    pruefe("Verlauf: Karte ohne Verlauf sagt das", await bis("document.querySelector('.dfrueher .fliste').textContent.startsWith('Zu dieser Karte gibt es noch keine')"), await text());
    await oeffnen("ccc333"); await warte(300); await auf();
    pruefe("Verlauf: Störung gibt einen ruhigen Satz", await bis("document.querySelector('.dfrueher .fliste').textContent.startsWith('Gerade nicht erreichbar')"), await text());
    await oeffnen("ddd444"); await warte(300);
    pruefe("Verlauf: auch bei offener Frage antippbar", (await frei(".dfrueher > summary")) === "ok", await frei(".dfrueher > summary"));
    await auf(); pruefe("Verlauf: Stände bei offener Frage", await bis("document.querySelectorAll('.fstand').length === 2")); await foto("verlauf_frage");
  }
  br.kill(); if (dienst) dienst.kill(); echt.close();
  const bad = erg.filter(x => !x).length;
  console.log(bad ? bad + " FEHLT (" + erg.length + " Prüfungen)" : "ALLES OK (" + erg.length + " Prüfungen)");
  process.exit(bad ? 1 : 0);
}
main().catch(e => { console.error(e); process.exit(2); });
