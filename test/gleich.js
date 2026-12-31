// EINE Maske fuer alle: dieselben Karten einmal mit dem kleinen Dienst und einmal im Live-Modus vor einem
// laufenden Board (Attrappe). Kopfzeile, Leiste, Menue, Kartenknoepfe und Platzhalter muessen gleich sein. Dazu die Liste der
// erlaubten Weichen DIENST_QUELLE: jede neue faellt hier auf.
//   node test/gleich.js [bilderordner]
"use strict";
const {profil} = require("./profil.js");
const {spawn} = require("child_process");
const fs = require("fs"), os = require("os"), path = require("path"), http = require("http");
const WURZEL = path.resolve(__dirname, "..");
const BILDER = path.resolve(process.argv[2] || path.join(os.tmpdir(), "bm_bilder"));
const P_LIVE = 8841, P_ECHT = 8842, P_DATEI = 8843, P_CDP = 9353;
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "bm_gleich_"));
fs.mkdirSync(BILDER, {recursive: true});
const BROWSER = ["C:/Program Files/Google/Chrome/Application/chrome.exe", "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe"].find(p => fs.existsSync(p));
const warte = (ms) => new Promise(r => setTimeout(r, ms));
const erg = [];
const pruefe = (n, ok, i) => { erg.push(!!ok); console.log((ok ? "ok    " : "FEHLT ") + n + (!ok && i !== undefined ? "  " + i : "")); };

// ---- Weichen im Quelltext: Zahl je Funktion, mit technischem Grund
const ERLAUBT = {
  wecken: 1,            // das laufende Board weckt die KI selbst, sonst zweimal
  archivSuchen: 2,      // das Archiv liegt im laufenden Board, nicht als Ordner neben der Datei
  zurueckPruefen: 1,    // Archivkarten und heute abgehakte regelmäßige holt nur das laufende Board zurück (/api/zurueckholen)
  istNeu: 1, besuch: 1, gesehenSetzen: 1, alleGesehen: 1,     // was gesehen ist, fuehrt das laufende Board (sonst die Datei)
  detail: 1,            // fruehere Fragen und Antworten hebt nur das laufende Board auf
};
const js = fs.readFileSync(path.join(WURZEL, "src", "board.js"), "utf8").split(/\r?\n/);
const ist = {}; let fn = "";
for (const z of js) {
  const f = /^  (?:async )?function (\w+)/.exec(z); if (f) fn = f[1];
  if (/const DIENST_QUELLE =/.test(z)) continue;
  const n = (z.replace(/\/\/.*$/, "").match(/DIENST_QUELLE/g) || []).length;
  if (n) ist[fn] = (ist[fn] || 0) + n;
}
const flach = (o) => Object.keys(o).sort().map(k => k + ":" + o[k]).join(" ");
pruefe("Nur die technisch nötigen Weichen DIENST_QUELLE", flach(ist) === flach(ERLAUBT), flach(ist));

const KARTEN = [
  ["aaa111", "Angebot für den Zaun", "Anna", "Offen", "BRAUCHT ANNA: Zaun beim Händler bestellen? Empfehlung: ja, das Angebot gilt bis Freitag."],
  ["bbb222", "Drei Punkte zum Fest", "Anna", "Offen", "BRAUCHT ANNA: Fest, zwei Punkte. Antwort etwa: E1 ja, E2 a\nE1 Zelt mieten? (ja, Regen ist möglich)\nE2 Musik: a Band; b Liste vom Handy (a, die Band hat Zeit)"],
  ["ccc333", "Regal aufbauen", "Anna", "Offen", ""],
  ["ddd444", "Fotos sortieren", "Ben", "Offen", "Entwurf liegt bereit (mailto:eva@example.org?subject=Fotos%20vom%20Fest&body=Hallo%20Eva), danach [Eva fragen](mailto:eva@example.org)."],
  ["eee555", "Altes Fahrrad verkauft", "Anna", "Erledigt", ""]];
const heute = new Date(Date.now() - new Date().getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
const STAND = {eintraege: KARTEN.map(([id, text, wer, status, notiz]) => ({id, text, projekt: "haus", wer: wer.toLowerCase(), allein: false, ab: "", frist: "", seit: heute,
  erledigt_am: status === "Erledigt" ? heute : "", verworfen_am: "", alle: "", aufwand: "", zuletzt: "", fokus: "", beschreibung: "", notiz: notiz && "Stand " + notiz, status, anhaenge: [], fuer_dich: /BRAUCHT/.test(notiz)})),
  projekte: ["haus"], quests: [], kurz: [], assistent: {laeuft: false}};
const DATEI = ["# Board", "Namen: Anna, Ben", "Projekte: haus", "KI: KI", "Claude: an", "", "## Offen", ...KARTEN.filter(k => k[3] === "Offen").flatMap(([id, t, w, , n]) =>
  ["- [ ] " + t + " #haus @" + w + " seit:" + heute + " ^" + id, ...(n ? ("Stand " + n).split("\n").map(z => "  " + z) : [])]), "", "## Erledigt",
  "- [x] Altes Fahrrad verkauft #haus @Anna seit:" + heute + " erledigt:" + heute + " ^eee555", ""].join("\n");
const echt = http.createServer((q, a) => {
  q.resume(); q.on("end", () => { const k = q.url === "/api/daten" ? JSON.stringify(STAND) : q.url.startsWith("/api/archiv") ? '{"eintraege": []}' : q.method === "POST" ? '{"ok": true}' : "{}";
    a.writeHead(200, {"Content-Type": "application/json", "Content-Length": Buffer.byteLength(k)}); a.end(k); });
}).listen(P_ECHT, "127.0.0.1");

let ws, nr = 0; const offen = new Map();
function cdp(method, params = {}, sessionId) { const id = ++nr; ws.send(JSON.stringify({id, method, params, sessionId})); return new Promise((ok, nein) => offen.set(id, {ok, nein, method})); }

async function main() {
  const kopf = (port, extra) => ['datei = "board.md"', 'seite = "' + path.join(WURZEL, "v2").replace(/\\/g, "/") + '"', "port = " + port, 'personen = ["Anna", "Ben"]', "[[ki]]", 'name = "KI"', "[assistent]", 'name = "KI"',
    "[bausteine]", "archivieren = false", "wecker = false", "waechter = false", ...extra, ""].join("\n");
  const dienste = [];
  for (const [n, port, extra] of [["live", P_LIVE, ["[quelle]", 'url = "http://127.0.0.1:' + P_ECHT + '"']], ["datei", P_DATEI, []]]) {
    const o = path.join(TMP, n); fs.mkdirSync(o);
    fs.writeFileSync(path.join(o, "board.toml"), kopf(port, extra));
    if (n === "datei") fs.writeFileSync(path.join(o, "board.md"), DATEI);
    const d = spawn("python", [path.join(process.env.DIENST_ORDNER || path.join(WURZEL, "werkzeuge"), "board_dienst.py"), "--einstellungen", path.join(o, "board.toml")], {stdio: "ignore"});
    dienste.push(d);
    let da = false;
    for (let i = 0; i < 60 && !da; i++) { await warte(200); try { da = (await fetch("http://127.0.0.1:" + port + "/board.md")).status === 200; } catch (e) { /* noch nicht */ } }
    if (!da) throw new Error("Dienst " + n + " startet nicht");
  }
  const br = spawn(BROWSER, ["--headless=new", "--remote-debugging-port=" + P_CDP, "--user-data-dir=" + profil(TMP), "--no-first-run",
    "--no-default-browser-check", "--disable-extensions", "--disable-sync", "about:blank"], {stdio: "ignore"});
  let info;
  for (let i = 0; i < 200 && !info; i++) { await warte(200); try { info = await (await fetch("http://127.0.0.1:" + P_CDP + "/json/version")).json(); } catch (e) { /* noch nicht */ } }
  ws = new WebSocket(info.webSocketDebuggerUrl); await new Promise(r => ws.addEventListener("open", r));
  ws.addEventListener("message", (e) => { const m = JSON.parse(e.data), o = offen.get(m.id); if (o) { offen.delete(m.id); m.error ? o.nein(new Error(o.method + ": " + m.error.message)) : o.ok(m.result); } });
  const {targetId} = await cdp("Target.createTarget", {url: "about:blank"});
  const {sessionId: S} = await cdp("Target.attachToTarget", {targetId, flatten: true});
  const c = (m, p) => cdp(m, p, S);
  await c("Page.enable"); await c("Runtime.enable");
  const ev = async (x) => { const r = await c("Runtime.evaluate", {expression: x, awaitPromise: true, returnByValue: true}); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 400)); return r.result.value; };
  const foto = async (n) => { const r = await c("Page.captureScreenshot", {format: "jpeg", quality: 75}); fs.writeFileSync(path.join(BILDER, n + ".jpg"), Buffer.from(r.data, "base64")); };
  const SICHT = "const da = (x) => x.getClientRects().length > 0; const t = (s) => [...document.querySelectorAll(s)].filter(da).map(x => (x.textContent.trim() || x.getAttribute('aria-label') || x.title || '?')).join(' | ');";
  const nimm = (s) => ev("(() => {" + SICHT + " return t(" + JSON.stringify(s) + "); })()");

  for (const [w, h] of [[390, 844], [1440, 900]]) for (const sp of ["de", "en"]) {
    const werte = {};
    for (const [n, port] of [["datei", P_DATEI], ["live", P_LIVE]]) {
      const url = "http://127.0.0.1:" + port + "/", v = werte[n] = {};
      await c("Emulation.setDeviceMetricsOverride", {width: w, height: h, deviceScaleFactor: 1, mobile: w < 900});
      const geh = async () => { await c("Page.navigate", {url: "about:blank"}); await warte(100); await c("Page.navigate", {url}); await warte(1300); };
      await geh(); await ev("sessionStorage.clear(); localStorage.setItem('bm.ich', JSON.stringify('Anna')); localStorage.setItem('bm.sprache', JSON.stringify('" + sp + "'))"); await geh(); await geh();
      v.Startansicht = await nimm("#chips .nav.an .nl");
      await ev("document.querySelector('#chips .alleknopf').click()"); await warte(300);
      v.Leiste = (await nimm("#chips .chip")).replace(/^[^|]*/, (x) => x.replace(/\d+/, "n"));       // die Zahl an "Neu" fuehrt jede Quelle selbst
      v.Kopfzeile = await nimm("#kopf > button:not(#speicher):not(.sbtn), header button#neuBtn, #neuBtn, #menuBtn, #kurzBtn");
      v.Abschnitte = await ev("[...document.querySelectorAll('#spalten .spalte')].map(x => x.className + ': ' + x.innerText.trim().split('\\n')[0]).join(' | ')");
      v.Platzhalter = await ev("[...document.querySelectorAll('textarea, input[type=search], #suche')].map(x => x.placeholder).filter(Boolean).join(' | ')");
      await foto("gleich_" + w + "_" + sp + "_" + n + "_alle");
      v.Quer = await ev("String(document.documentElement.scrollWidth <= innerWidth)");
      await ev("document.querySelector('#chips .fuerknopf').click()"); await warte(300);
      v.FuerDich = await ev("[...document.querySelectorAll('#spalten .karte[data-id]')].filter(k => k.offsetParent).map(k => k.dataset.id).sort().join()");
      await foto("gleich_" + w + "_" + sp + "_" + n + "_fuer");
      await ev("document.querySelector('#chips .alleknopf').click()"); await warte(200);
      for (const id of ["aaa111", "bbb222", "ccc333", "eee555"]) {
        await ev("document.querySelectorAll('#spalten details').forEach(d => { d.open = true; })"); await warte(150);
        await ev("document.querySelector('.karte[data-id=\"" + id + "\"]').click()"); await warte(500);
        // Fruehere Fragen und Antworten gibt es nur mit laufendem Board (technisch), Anhaenge haengen an der Faehigkeit des Dienstes
        v["Karte " + id] = await ev("(() => {" + SICHT + " return [...document.querySelectorAll('.panel button, .panel summary')].filter(da).filter(x => !x.closest('.frueher, .verlaufbox')).filter(x => !/Frühere Fragen|Earlier questions/.test(x.textContent)).map(x => x.textContent.trim() || x.title).join(' | '); })()");
        if (id === "ccc333") {
          const r = await ev("JSON.stringify([...document.querySelectorAll('.dfertig button')].map(x => { const b = x.getBoundingClientRect(); return [x.textContent, Math.round(b.top), Math.round(b.width)]; }))");
          const k = JSON.parse(r);
          pruefe(n + " " + w + " " + sp + ": „Erledigt“ und „Bearbeiten“ gleich breit nebeneinander", k.length === 2 && k[0][1] === k[1][1] && Math.abs(k[0][2] - k[1][2]) <= 2, r);
          await ev("document.querySelector('.dfertig').scrollIntoView({block: 'center'})"); await foto("gleich_" + w + "_" + sp + "_" + n + "_karte");
        }
        if (id === "eee555") pruefe(n + " " + w + " " + sp + ": geschlossene Karte hat „Bearbeiten“ genau einmal", (await ev("[...document.querySelectorAll('.panel button')].filter(x => /^(Bearbeiten|Edit)$/.test(x.textContent)).length")) === 1);
        await ev("(document.querySelector('#ebene .zurueckb') || document.querySelector('#ebene .zu-btn')).click()"); await warte(900);
      }
      await ev("document.querySelectorAll('#spalten details').forEach(d => { d.open = true; }); document.querySelector('.karte[data-id=\"ddd444\"]').click()"); await warte(500);
      const mails = await ev("JSON.stringify([...document.querySelectorAll('.panel a[href^=\"mailto:\"]')].map(a => [a.textContent, a.getAttribute('href'), a.target]))");
      pruefe(n + " " + w + " " + sp + ": Mail-Links in der Notiz öffnen das Mailprogramm", mails === JSON.stringify([[sp === "en" ? "✉ Open mail" : "✉ Mail öffnen", "mailto:eva@example.org?subject=Fotos%20vom%20Fest&body=Hallo%20Eva", ""], ["Eva fragen", "mailto:eva@example.org", ""]]), mails);
      await ev("(document.querySelector('#ebene .zurueckb') || document.querySelector('#ebene .zu-btn')).click()"); await warte(900);
      await ev("document.getElementById('menuBtn').click()"); await warte(200);
      v.Menue = (await nimm("#menu button")).replace(/ \| (Assistent neustarten|Restart assistant)/, "");   // braucht einen Dienst, der eine KI-Sitzung starten kann
    }
    for (const k of Object.keys(werte.datei)) pruefe(w + " px " + sp + ": " + k + " gleich", werte.datei[k] === werte.live[k] && werte.datei[k] !== "", "\n   Datei: " + werte.datei[k] + "\n   Live:  " + werte.live[k]);
  }
  // Faellt das laufende Board aus, muss eine Meldung kommen, nie "Dein Board ist noch leer"
  await new Promise(r => { echt.close(r); echt.closeAllConnections(); });
  await ev("localStorage.setItem('bm.sprache', JSON.stringify('de'))"); await c("Page.navigate", {url: "about:blank"}); await warte(100);
  let aus = "";
  const MELDUNG = /antwortet gerade nicht\. Ich versuche es weiter/;
  for (let i = 0; i < 12 && !MELDUNG.test(aus); i++) {        // der Dienst liefert den letzten Stand noch kurz aus dem Zwischenspeicher
    await c("Page.navigate", {url: "http://127.0.0.1:" + P_LIVE + "/"}); await warte(2500);
    aus = await ev("document.body.innerText.replace(/\\s+/g, ' ')");
  }
  await foto("gleich_ausfall");
  pruefe("Laufendes Board aus: eine Meldung, weder „leeres Board“ noch Einrichtung", MELDUNG.test(aus) && !/noch leer|Erste Karte anlegen|Board-Datei öffnen/.test(aus), aus);
  await new Promise(r => echt.listen(P_ECHT, "127.0.0.1", r));   // kommt es zurueck, laedt die Seite ohne Zutun
  let da2 = false;
  for (let i = 0; i < 80 && !da2; i++) { await warte(500); da2 = await ev("document.querySelectorAll('#chips .nav').length > 0 && !document.getElementById('wartetAufBoard')"); }
  pruefe("Laufendes Board wieder da: die Seite lädt es von selbst, ohne Neuladen", da2);
  br.kill(); dienste.forEach(d => d.kill());
  const bad = erg.filter(x => !x).length;
  console.log(bad ? bad + " FEHLT (" + erg.length + " Prüfungen)" : "ALLES OK (" + erg.length + " Prüfungen)");
  process.exit(bad ? 1 : 0);
}
main().catch(e => { console.error(e); process.exit(2); });
