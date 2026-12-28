// Browsertest der gebauten Maske ueber das DevTools-Protokoll (Edge oder Chrome headless). Nur Node 22, keine Pakete.
//   node test/browser.js <version> <bilderordner>
// Startet board_lokal.py mit einer KOPIE von beispiel.md in einem temporaeren Ordner, klickt die wichtigsten Wege durch,
// prueft die Datei danach, sammelt Konsolenfehler, CSP-Verstoesse und Netzanfragen und macht Bildschirmfotos (JPEG).
"use strict";
const {profil} = require("./profil.js");
const {spawn} = require("child_process");
const fs = require("fs"), os = require("os"), path = require("path");

const WURZEL = path.resolve(__dirname, "..");
const VERSION = process.argv[2] || "v1";
const BILDER = path.resolve(process.argv[3] || path.join(os.tmpdir(), "bm_bilder"));
const PORT_DIENST = 8791, PORT_OHNE_INBOX = 8792, PORT_STATIK = 8793, PORT_CDP = 9339;
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "bm_browser_"));
const BOARD = path.join(TMP, "board.md");
fs.copyFileSync(path.join(WURZEL, "src", "beispiel.md"), BOARD);
fs.mkdirSync(BILDER, {recursive: true});

const BROWSER = ["C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe", "C:/Program Files/Google/Chrome/Application/chrome.exe"].find(p => fs.existsSync(p));
const warte = (ms) => new Promise(r => setTimeout(r, ms));
const ergebnisse = [];
const eigene = [];                                  // weitere eigene Dienste dieses Tests
function pruefe(name, ok, info) { ergebnisse.push([name, !!ok]); console.log((ok ? "ok    " : "FEHLT ") + name + (!ok && info ? "  " + info : "")); }

let ws, nr = 0;
const offen = new Map(), ereignisse = [];
function cdp(method, params = {}, sessionId) {
  const id = ++nr;
  ws.send(JSON.stringify({id, method, params, sessionId}));
  return new Promise((ok, nein) => offen.set(id, {ok, nein, method}));
}

async function main() {
  const dienst = spawn("python", [path.join(WURZEL, VERSION, "board_lokal.py"), "--datei", BOARD, "--port", String(PORT_DIENST), "--inbox"], {stdio: ["ignore", "pipe", "pipe"]});
  const ohneInbox = spawn("python", [path.join(WURZEL, VERSION, "board_lokal.py"), "--datei", BOARD, "--port", String(PORT_OHNE_INBOX)], {stdio: "ignore"});
  const statik = spawn("python", ["-m", "http.server", String(PORT_STATIK), "--bind", "127.0.0.1", "--directory", path.join(WURZEL, VERSION)], {stdio: "ignore"});
  let dienstLog = "";
  dienst.stderr.on("data", d => { dienstLog += d; });
  const profilOrt = profil(TMP);
  const br = spawn(BROWSER, ["--headless=new", "--remote-debugging-port=" + PORT_CDP, "--user-data-dir=" + profilOrt, "--no-first-run",
    "--no-default-browser-check", "--disable-extensions", "--disable-sync", "--disable-background-networking", "--disable-component-update", "about:blank"], {stdio: "ignore"});
  let info;
  for (let i = 0; i < 50 && !info; i++) { await warte(200); try { info = await (await fetch("http://127.0.0.1:" + PORT_CDP + "/json/version")).json(); } catch (e) { /* noch nicht */ } }
  ws = new WebSocket(info.webSocketDebuggerUrl);
  await new Promise(r => ws.addEventListener("open", r));
  ws.addEventListener("message", (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && offen.has(m.id)) { const o = offen.get(m.id); offen.delete(m.id); m.error ? o.nein(new Error(o.method + ": " + m.error.message)) : o.ok(m.result); }
    else if (m.method) ereignisse.push(m);
  });

  const {targetId} = await cdp("Target.createTarget", {url: "about:blank"});
  const {sessionId: S} = await cdp("Target.attachToTarget", {targetId, flatten: true});
  const c = (m, p) => cdp(m, p, S);
  await c("Page.enable"); await c("Runtime.enable"); await c("Log.enable"); await c("Network.enable");
  // Beim Laden steht die Maske auf Neu; die folgenden Pruefungen gehen von der Uebersicht aus (test/start.js prueft den echten Start)
  await c("Page.addScriptToEvaluateOnNewDocument", {source: "sessionStorage.setItem('bm.zurueck', JSON.stringify({chip: '', ansicht: ''}))"});
  const ev = async (expr) => {
    const r = await c("Runtime.evaluate", {expression: expr, awaitPromise: true, returnByValue: true});
    if (r.exceptionDetails) throw new Error("JS: " + (r.exceptionDetails.exception && r.exceptionDetails.exception.description || r.exceptionDetails.text));
    return r.result.value;
  };
  const bis = async (expr, ms = 6000) => { for (let t = 0; t < ms; t += 100) { if (await ev(expr)) return true; await warte(100); } return false; };
  const geh = async (url) => { await c("Page.navigate", {url}); await warte(300); await bis("document.readyState === 'complete'"); await warte(400); };
  const groesse = (w, h, mobil) => c("Emulation.setDeviceMetricsOverride", {width: w, height: h, deviceScaleFactor: 1, mobile: !!mobil});
  const farbe = (dunkel) => c("Emulation.setEmulatedMedia", {features: [{name: "prefers-color-scheme", value: dunkel ? "dark" : "light"}]});
  const foto = async (name) => {
    const r = await c("Page.captureScreenshot", {format: "jpeg", quality: 78});
    fs.writeFileSync(path.join(BILDER, name + ".jpg"), Buffer.from(r.data, "base64"));
  };
  const klick = (sel) => ev(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return false; e.click(); return true; })()`);
  const neuKarte = async () => { await ev("document.getElementById('menuBtn').click()"); await warte(150); await klickText("#menu button", "Neue Karte"); };
  const klickText = (sel, text) => ev(`(() => { const e = [...document.querySelectorAll(${JSON.stringify(sel)})].find(x => x.textContent.trim().startsWith(${JSON.stringify(text)})); if (!e) return false; e.click(); return true; })()`);
  const datei = () => fs.readFileSync(BOARD, "utf8");
  const zwei = (n) => String(n).padStart(2, "0");
  const jetzt = () => { const d = new Date(); return d.getFullYear() + "-" + zwei(d.getMonth() + 1) + "-" + zwei(d.getDate()) + " " + zwei(d.getHours()) + ":" + zwei(d.getMinutes()); };
  const roh = (opt, body) => new Promise((ok, nein) => {
    const r = require("http").request(Object.assign({host: "127.0.0.1", port: PORT_DIENST, method: "PUT"}, opt), (res) => {
      let b = ""; res.on("data", d => { b += d; }); res.on("end", () => ok({status: res.statusCode, body: b}));
    });
    r.on("error", nein); r.end(body);
  });

  // ---------------- A: Datei-Variante (file://) mit dem Beispiel
  await groesse(1280, 800); await farbe(false);
  await c("Emulation.setLocaleOverride", {locale: "de-DE"});   // wie ein deutscher Browser; Englisch wird unten eigens geprüft
  const dateiUrl = "file:///" + path.join(WURZEL, VERSION, "index.html").replace(/\\/g, "/");
  await geh(dateiUrl);
  pruefe("Sprache folgt dem Browser, wenn nichts gewählt ist", await ev("document.documentElement.lang === (/^de/i.test(navigator.language) ? 'de' : 'en')"));
  await ev("localStorage.setItem('bm.sprache', JSON.stringify('de'))"); await geh(dateiUrl);
  pruefe("Startseite zeigt drei Knöpfe", await ev("['oeffnenBtn','anlegenBtn','beispielBtn'].every(id => !document.getElementById(id).hidden)"));
  await foto("pc_start_hell");
  await klick("#beispielBtn");
  pruefe("Beispiel lädt (Karten sichtbar)", await bis("document.querySelectorAll('.karte').length >= 7"));
  pruefe("Neu bleibt in der Leiste, auch ohne Namen und ohne neue Karten", await ev("[...document.querySelectorAll('.chip.neuchip')].length === 1"));
  await ev("localStorage.setItem('bm.ich', JSON.stringify('Anna')); localStorage.setItem('bm.sprache', JSON.stringify(localStorage.getItem('bm.sprache') ? JSON.parse(localStorage.getItem('bm.sprache')) : 'de'))");
  await geh(dateiUrl);
  pruefe("Beispiel bleibt nach Neuladen", await bis("document.querySelectorAll('.karte').length >= 7"));
  pruefe("Leiste „Für Dich 1“", await ev("[...document.querySelectorAll('.chip')].some(c => c.textContent.startsWith('❓ Für Dich 1'))"));
  pruefe("Liste in einer Spalte, Gruppen Für Dich vor Offen", await ev("(() => { const g = [...document.querySelectorAll('#spalten .spalte')].filter(s => s.offsetParent); return g.length >= 2 && g[0].classList.contains('s-fuer') && new Set(g.map(s => Math.round(s.getBoundingClientRect().left))).size === 1; })()"));
  await foto("pc_board_hell");
  // Abschnitte klappen per Tipp auf die ganze Überschrift auf und zu, mit Anzahl; die Wahl überlebt das Neuladen
  const klappPruefen = async (name) => {
    const kopf = "document.querySelector('.klapp:has(.s-offen) .klappkopf')";
    pruefe("Abschnitte (" + name + "): Offen hat Pfeil, Anzahl und ist standardmäßig offen", await ev("(() => { const k = " + kopf + "; return !!k && k.getAttribute('aria-expanded') === 'true' && /^\\d+$/.test(k.querySelector('.kanzahl').textContent) && k.querySelector('.pfeil').getBoundingClientRect().width >= 14 && k.getBoundingClientRect().height >= 40; })()"));
    const breit = await ev("(() => { const k = " + kopf + ".getBoundingClientRect(), l = document.querySelector('.s-offen .liste').getBoundingClientRect(); return Math.abs(k.width - l.width) < 6; })()");
    pruefe("Abschnitte (" + name + "): die ganze Überschriftszeile ist der Knopf", breit);
    const kartenVor = await ev(kopf + ".querySelector('.kanzahl').textContent");
    await ev(kopf + ".click()"); await warte(300);
    pruefe("Abschnitte (" + name + "): Tipp klappt Offen zu, Karten nicht mehr sichtbar, Anzahl bleibt", await ev("(() => { const k = " + kopf + "; return k.getAttribute('aria-expanded') === 'false' && !document.querySelector('.s-offen .karte')?.offsetParent && k.querySelector('.kanzahl').textContent === '" + kartenVor + "'; })()"));
    await foto(name + "_abschnitt_zu");
    await ev("location.reload()"); await warte(600); await bis("document.readyState === 'complete' && document.querySelectorAll('.klappkopf').length > 3");
    pruefe("Abschnitte (" + name + "): zugeklappt bleibt nach Neuladen", await ev("" + kopf + ".getAttribute('aria-expanded') === 'false'"));
    await ev(kopf + ".click()"); await warte(300);
    pruefe("Abschnitte (" + name + "): zweiter Tipp klappt wieder auf", await ev(kopf + ".getAttribute('aria-expanded') === 'true' && !!document.querySelector('.s-offen .karte')?.offsetParent"));
  };
  await klappPruefen("pc");
  await farbe(true); await warte(200); await foto("pc_board_dunkel"); await farbe(false);

  // Filter: Projekt-Chip, Suche
  const alleKarten = await ev("document.querySelectorAll('#spalten .karte').length");
  await klickText(".pchip", "garten"); await warte(150);
  const gefiltert = await ev("document.querySelectorAll('#spalten .karte').length");
  pruefe("Projektfilter verkleinert die Liste", gefiltert > 0 && gefiltert < alleKarten, alleKarten + " -> " + gefiltert);
  await klickText(".pchip", "garten"); await warte(100);
  await ev("(() => { const s = document.getElementById('suche'); s.value = 'zzzzunbekannt'; s.dispatchEvent(new Event('input')); })()"); await warte(100);
  pruefe("Suche ohne Treffer zeigt Hinweis", await ev("document.querySelector('.s-offen .leer') !== null"));
  await ev("(() => { const s = document.getElementById('suche'); s.value = ''; s.dispatchEvent(new Event('input')); })()");

  // Detail mit Entscheidungsliste
  await klick('.karte[data-id="d4e5f6"]');
  pruefe("Detail mit Entscheidungsliste (3 Punkte)", await bis("document.querySelectorAll('.entliste .ent').length === 3"));
  pruefe("Karte öffnet als Seitenfeld rechts, Zeile markiert", await ev("(() => { const p = document.querySelector('#ebene.seite .panel.feld'); if (!p) return false; const r = p.getBoundingClientRect(); return innerWidth - r.right <= 20 && r.width < innerWidth / 2 && !!document.querySelector('.spalten .karte.gewaehlt[data-id=\"d4e5f6\"]'); })()"));
  pruefe("Seitenfeld zeigt Felder Status, Zuständig, Projekt, Frist; Dateien nur, wo Anhänge gehen", await ev("[...document.querySelectorAll('.dfelder .fl')].map(x => x.textContent).join() === 'Status,Zuständig,Projekt,Frist'"));
  await foto("pc_detail_hell");
  // Breite des Seitenfelds per Maus am linken Rand
  {
    const g = await ev("(() => { const g = document.querySelector('.feldgriff'); if (!g) return null; const r = g.getBoundingClientRect(); return [Math.round(r.left + r.width / 2), Math.round(r.top + 200)]; })()");
    pruefe("Seitenfeld hat einen Griff am linken Rand", !!g);
    if (g) {
      const vorher = await ev("Math.round(document.querySelector('.panel.feld').getBoundingClientRect().width)");
      await c("Input.dispatchMouseEvent", {type: "mousePressed", x: g[0], y: g[1], button: "left", clickCount: 1});
      for (const dx of [40, 80, 120]) await c("Input.dispatchMouseEvent", {type: "mouseMoved", x: g[0] - dx, y: g[1], button: "left", buttons: 1});
      await c("Input.dispatchMouseEvent", {type: "mouseReleased", x: g[0] - 120, y: g[1], button: "left", clickCount: 1});
      await warte(150);
      const nachher = await ev("Math.round(document.querySelector('.panel.feld').getBoundingClientRect().width)");
      pruefe("Ziehen nach links macht die Karte um 120 px breiter, Rand bleibt rechts", Math.abs(nachher - vorher - 120) <= 3 && await ev("innerWidth - document.querySelector('.panel.feld').getBoundingClientRect().right <= 20"), vorher + " -> " + nachher);
      pruefe("Breite wird gemerkt", await ev("JSON.parse(localStorage.getItem('bm.feldbreite')) === " + nachher));
      await c("Input.dispatchMouseEvent", {type: "mousePressed", x: g[0] - 120, y: g[1], button: "left", clickCount: 1});
      await c("Input.dispatchMouseEvent", {type: "mouseMoved", x: 5, y: g[1], button: "left", buttons: 1});
      await c("Input.dispatchMouseEvent", {type: "mouseReleased", x: 5, y: g[1], button: "left", clickCount: 1});
      await warte(150);
      pruefe("Breite hat eine Obergrenze, die Liste bleibt sichtbar", await ev("document.querySelector('.panel.feld').getBoundingClientRect().left >= 256 + 270"));
      await ev("document.querySelector('.feldgriff').dispatchEvent(new MouseEvent('dblclick', {bubbles: true}))"); await warte(100);
      pruefe("Doppelklick setzt die Breite auf 440 zurück", await ev("Math.round(document.querySelector('.panel.feld').getBoundingClientRect().width) === 440"));
    }
  }
  // Menü klappt am PC unter dem Knopf in der linken Seitenleiste auf
  await ev("document.getElementById('menuBtn').click()"); await warte(150);
  pruefe("Menü am PC öffnet links unter dem Knopf", await ev("(() => { const m = document.getElementById('menu').getBoundingClientRect(), b = document.getElementById('menuBtn').getBoundingClientRect(); return !document.getElementById('menu').hidden && m.left < 260 && m.right >= b.left && m.top >= b.bottom - 2; })()"));
  await ev("document.body.click()"); await warte(100);
  // Kompakte Kartenfelder (Menü): Chips statt fünf Zeilen; Höhe vorher/nachher, Wahl bleibt nach Neuladen
  const kompaktPruefen = async (name, maxH) => {      // die Chips sind der Standard, die Liste ist die Wahl im Menü
    const h1 = await ev("document.querySelector('.dfelder').getBoundingClientRect().height");
    pruefe("Kartenfelder (" + name + "): Chips sind der Standard", await ev("document.body.classList.contains('kompaktfelder')") && h1 <= maxH, "Chips " + Math.round(h1) + " px");
    await ev("document.getElementById('menuBtn').click()"); await warte(150);
    const gef = await klickText("#menu button", "Kartenfelder als Liste"); await warte(250);
    const h0 = await ev("document.querySelector('.dfelder').getBoundingClientRect().height");
    pruefe("Kartenfelder (" + name + "): Menüpunkt „als Liste“ vorhanden, Chips deutlich niedriger", gef && h1 < h0 * 0.62, "Liste " + Math.round(h0) + " px, Chips " + Math.round(h1) + " px");
    await foto(name + "_detail_liste");
    await ev("document.getElementById('menuBtn').click()"); await warte(150);
    await klickText("#menu button", "Kartenfelder kompakt"); await warte(250);
    pruefe("Kartenfelder (" + name + "): alle vier Felder als Chips, Beschriftung nur für Vorlesegeräte", await ev("document.querySelectorAll('.dfelder .dfeld').length === 4 && [...document.querySelectorAll('.dfelder .dfeld')].every(c => c.getBoundingClientRect().height <= 44) && document.documentElement.scrollWidth <= innerWidth + 1"));
    pruefe("Kartenfelder (" + name + "): zurück zu den Chips", Math.abs((await ev("document.querySelector('.dfelder').getBoundingClientRect().height")) - h1) < 2);
    await foto(name + "_detail_kompakt");
  };
  await kompaktPruefen("pc", 120);
  await ev("history.state && history.state.ebene ? history.back() : document.querySelector('.zu-btn').click()"); await warte(300);
  pruefe("Zurück schließt das Popup", await ev("document.getElementById('ebene').hidden"));

  // Fokus und Quests im Beispiel
  pruefe("E1: Frist ≤ 7 Tage zählt als Fokus (Tag „★ Frist bald“, Chip zählt mit)", await ev("document.querySelector('.karte[data-id=\"beef01\"] .tag.autof') !== null")
    && await ev("[...document.querySelectorAll('.chip')].some(c => /^★ Fokus [3-9]$/.test(c.textContent))"), await ev("[...document.querySelectorAll('.chip')].map(c => c.textContent).join('|')"));
  pruefe("E1: Tag „unverändert N T“ an liegengebliebener Karte", await ev("/unverändert \\d+ T/.test((document.querySelector('.karte[data-id=\"abcdef\"] .tag.unv') || {}).textContent || '')"));
  pruefe("Für Dich: Zeile sagt, was zu tun ist", await ev("(document.querySelector('.s-fuer .karte[data-id=\"d4e5f6\"] .fragetag') || {}).textContent === '3 Punkte'"));
  await ev("(() => { const s = document.getElementById('suche'); s.value = 'Winterreifen'; s.dispatchEvent(new Event('input')); })()"); await warte(150);
  pruefe("E1: Suche klappt den Abschnitt mit Treffer auf", await ev("document.querySelector('.karte[data-id=\"aa11bb\"]') !== null && document.querySelector('.karte[data-id=\"aa11bb\"]').offsetParent !== null"));
  await ev("document.body.dispatchEvent(new KeyboardEvent('keydown', {key: 'Escape', bubbles: true}))"); await warte(150);
  pruefe("E1: Esc leert die Suche", await ev("document.getElementById('suche').value === '' && document.querySelectorAll('.s-fuer .karte, .s-laeuft .karte, .s-offen .karte').length >= 7"));
  await klick('.karte[data-id="d4e5f6"]'); await bis("document.querySelectorAll('.entliste .ent').length === 3");
  pruefe("E1: Beschreibung eingeklappt", await ev("document.querySelector('.dbeschrbox') !== null && !document.querySelector('.dbeschrbox').open"));
  pruefe("E2: Notiz-Stand als Schild (Braucht Dich)", await ev("(document.querySelector('.nstand .nschild') || {}).textContent === '❓ Braucht Dich'"));
  await ev("document.querySelector('.zu-btn').click()"); await warte(200);
  await klick('.karte[data-id="a1b2c3"]'); await warte(200); await ev("document.querySelector('.zu-btn').click()"); await warte(150);
  await ev("document.getElementById('menuBtn').click()"); await warte(150);
  await klickText("#menu button", "Zuletzt geöffnet"); await warte(200);
  pruefe("E1: Zuletzt geöffnet zeigt die letzten Karten, neueste zuerst", await ev("[...document.querySelectorAll('.panel .karte')].map(k => k.dataset.id).slice(0, 2).join(',') === 'a1b2c3,d4e5f6'"));
  await ev("document.querySelector('.zu-btn').click()"); await warte(150);
  await ev("document.getElementById('menuBtn').click()"); await warte(150);
  pruefe("Menü ohne „Jetzt: eins nach dem anderen“, dafür Filter „KI arbeitet“ in der Leiste", await ev("![...document.querySelectorAll('#menu button')].some(x => x.textContent.includes('Jetzt')) && [...document.querySelectorAll('#chips .chip')].some(x => /KI arbeitet/.test(x.textContent))"));

  // ---------------- B: Dienst-Variante (board_lokal.py) mit Datei-Kopie
  const dienstUrl = "http://127.0.0.1:" + PORT_DIENST + "/";
  await geh(dienstUrl);
  await ev("localStorage.setItem('bm.ich', JSON.stringify('Anna')); localStorage.setItem('bm.sprache', JSON.stringify(localStorage.getItem('bm.sprache') ? JSON.parse(localStorage.getItem('bm.sprache')) : 'de'))");
  await geh(dienstUrl);
  pruefe("Dienst: Board lädt", await bis("document.querySelectorAll('.karte').length >= 7"));
  pruefe("Dienst: Menü nennt den PC als Speicherort, oben „+ Neue Karte“, kein Sicherungsknopf", await ev("(() => { document.getElementById('menuBtn').click(); const t = document.querySelector('#menu .mtext').textContent; const ok = t.includes('PC') && [...document.querySelectorAll('#menu button')].some(b => b.textContent.startsWith('Sicherung aller Karten')) && !document.getElementById('neuBtn').hidden && document.getElementById('speicherBtn').hidden; document.getElementById('menuBtn').click(); return ok; })()"));
  pruefe("E5: Besuch legt Stand-Abschnitt und „Gesehen Anna“ in der Datei an", await bis("true", 10) && (await warte(1200), /\n### Board-Maske: Stand und Gesehen \(nicht bearbeiten\)\n(\^[0-9a-z]+ \d{4}-\d\d-\d\d \d\d:\d\d [0-9a-f]{8} \S+\n)+Gesehen Anna: ab \d{4}-\d\d-\d\d \d\d:\d\d blick /.test(datei())));

  // Abhaken einer einfachen und einer wiederkehrenden Aufgabe
  pruefe("Offene Karte hat in der Liste keinen Erledigt-Knopf", await ev(`document.querySelector('.karte[data-id="abcdef"]') !== null && document.querySelector('.karte[data-id="abcdef"] button.haken') === null`));
  await ev(`document.querySelector('.karte[data-id="abcdef"]').click()`);
  await bis(`document.querySelector('.dfertig .erl') !== null`);
  pruefe("Geöffnete Karte bietet „✓ Erledigt“ an, ohne Haken-Kreis neben dem Titel", await ev(`document.querySelector('.dfertig .erl').textContent.includes('Erledigt') && document.querySelector('.dtitel button.haken') === null`));
  await ev(`document.querySelector('.dfertig .erl').click()`);
  pruefe("Abhaken schreibt [x] und erledigt:", await bis(`/- \\[x\\] .*erledigt:\\d{4}-\\d{2}-\\d{2}.*\\^abcdef/.test(${JSON.stringify("")} + '')`, 10) || (await warte(1200), /- \[x\] .*erledigt:\d{4}-\d{2}-\d{2}.*\^abcdef/.test(datei())));
  await warte(600);
  await ev(`document.querySelector('.karte[data-id="f1f2f3"]').click()`); await bis(`document.querySelector('.dfertig .erl') !== null`);
  await ev(`document.querySelector('.dfertig .erl').click()`); await warte(1200);
  const f3 = datei().split("\n").find(z => z.includes("^f1f2f3")) || "";
  pruefe("Wiederkehrende Aufgabe springt weiter (ab:, zuletzt:, bleibt offen)", /^- \[ \] .*ab:\d{4}.*zuletzt:\d{4}/.test(f3) && !/fokus:/.test(f3), f3);

  // Notizfeld auf jeder Karte: schreiben, Senden, Verlauf, Rueckgaengig, Fremdaenderung bei offenem Popup
  const zeilenVon = (id) => { const z = datei().split("\n"), i = z.findIndex(x => x.endsWith("^" + id)); const r = [z[i]]; for (let k = i + 1; k < z.length && /^  /.test(z[k]); k++) r.push(z[k]); return r; };
  const tippe = (sel, text) => ev(`(() => { const t = document.querySelector(${JSON.stringify(sel)}); t.focus(); t.value = ${JSON.stringify(text)}; t.dispatchEvent(new Event('input')); return true; })()`);
  await klick('.karte[data-id="beef01"]');
  pruefe("Notizfeld: jede Karte hat Feld und Senden", await bis("document.querySelector('.nbox textarea') !== null && [...document.querySelectorAll('.nbox button')].some(b => b.textContent === '➤ Senden')"));
  await klickText(".nbox button", "➤ Senden"); await warte(200);
  pruefe("Notizfeld: leer senden zeigt Hinweis, schreibt nichts", await ev("!document.querySelector('.nbox .fehltext').hidden") && !/\(Board, Notiz\)/.test(zeilenVon("beef01").join("\n")));
  await tippe(".nbox textarea", "Pfarrsaal hat am 19.12. frei,\nbitte dort anfragen");
  await klickText(".nbox button", "➤ Senden"); await warte(1200);
  const nz = zeilenVon("beef01").find(z => /\(Board, Notiz\)/.test(z)) || "";
  pruefe("Notizfeld: Zeile „Anna TT.MM. HH:MM (Board, Notiz): …“ einzeilig in der Notiz", /^  Anna \d\d\.\d\d\. \d\d:\d\d \(Board, Notiz\): Pfarrsaal hat am 19\.12\. frei, bitte dort anfragen$/.test(nz), nz);
  pruefe("Notizfeld: Popup bleibt offen, Feld leer, Zeile im Verlauf als eigene", await ev("!document.getElementById('ebene').hidden && document.querySelector('.nbox textarea').value === '' && [...document.querySelectorAll('.verlauf .vz.person.ich')].some(v => v.textContent.includes('Pfarrsaal'))"));
  pruefe("Notizfeld: Karte bleibt bei @Ben, Status Offen", /^- \[ \] Vereinsfeier.* @Ben /.test(zeilenVon("beef01")[0]), zeilenVon("beef01")[0]);
  await foto("pc_notiz_gesendet");
  // Rückgängig-Einblendung deutlich größer, Knopf gut tippbar (PC und Handy 412)
  const hinweisMass = "(() => { const h = document.getElementById('hinweis'), b = h.querySelector('button'); const rb = b.getBoundingClientRect(), rh = h.getBoundingClientRect();"
    + " return !h.hidden && rb.height >= 44 && rb.width >= 100 && parseFloat(getComputedStyle(h).fontSize) >= 16 && rh.left >= 0 && rh.right <= innerWidth; })()";
  pruefe("Rückgängig-Einblendung: Knopf ≥ 44 px hoch, Schrift ≥ 16 px, ganz im Bild (PC)", await ev(hinweisMass), await ev("JSON.stringify(document.querySelector('#hinweis button').getBoundingClientRect())"));
  await groesse(412, 800, true); await warte(400);
  pruefe("Rückgängig-Einblendung: Knopf ≥ 44 px hoch, ganz im Bild (Handy 412)", await ev(hinweisMass), await ev("JSON.stringify(document.getElementById('hinweis').getBoundingClientRect())"));
  await foto("handy_rueckgaengig");
  await groesse(1280, 800); await warte(400);
  await klickText("#hinweis button", "Rückgängig"); await warte(1200);
  pruefe("Notizfeld: Rückgängig nimmt die Zeile zurück, Text wieder im Feld", !/\(Board, Notiz\)/.test(zeilenVon("beef01").join("\n"))
    && await ev("document.querySelector('.nbox textarea').value.includes('Pfarrsaal')"));
  await ev("(() => { const t = document.querySelector('.nbox textarea'); t.dispatchEvent(new KeyboardEvent('keydown', {key: 'Enter', ctrlKey: true, bubbles: true})); })()"); await warte(1200);
  pruefe("Notizfeld: Strg+Enter sendet", zeilenVon("beef01").some(z => /\(Board, Notiz\): Pfarrsaal/.test(z)));
  await tippe(".nbox textarea", "Doppelt geklickt");
  await ev("(() => { const b = [...document.querySelectorAll('.nbox button')].find(x => x.textContent === '➤ Senden'); b.click(); b.click(); })()"); await warte(1200);
  pruefe("Notizfeld: Doppelklick schreibt die Zeile nur einmal", zeilenVon("beef01").filter(z => /Doppelt geklickt/.test(z)).length === 1);
  await tippe(".nbox textarea", "Entwurf, noch nicht gesendet");
  fs.writeFileSync(BOARD, datei().replace(/(\^beef01(?:\n  .*)*)/, "$1\n  KI 30.11. 12:00: Pfarrsaal angefragt, **Antwort kommt morgen**."));
  pruefe("Notizfeld: Antwort der KI erscheint im offenen Popup", await bis("[...document.querySelectorAll('.verlauf .vz')].some(v => v.textContent.includes('Antwort kommt morgen'))", 9000));
  pruefe("E2: Markdown im Verlauf (fett)", await ev("[...document.querySelectorAll('.verlauf .vz b')].some(b => b.textContent === 'Antwort kommt morgen')"));
  pruefe("Notizfeld: Entwurf und Fokus überleben das Neuzeichnen", await ev("document.querySelector('.nbox textarea').value === 'Entwurf, noch nicht gesendet' && document.activeElement === document.querySelector('.nbox textarea')"));
  await foto("pc_notiz_verlauf");
  await farbe(true); await warte(200); await foto("pc_notiz_verlauf_dunkel"); await farbe(false);
  // Verschieben auf Datum mit Warnung, allein umschalten. Tage zählen ab heute, sonst scheitert der Test, sobald sie vorbei sind
  const tagIn = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); };
  await ev(`(() => { const d = document.querySelector('.datumwahl input'); d.value = '${tagIn(7)}'; d.dispatchEvent(new Event('change')); d.dispatchEvent(new Event('blur')); })()`); await warte(1200);
  pruefe("Verschieben auf Datum schreibt ab: und warnt vor der Frist", zeilenVon("beef01")[0].includes("ab:" + tagIn(7)) && await ev("document.getElementById('hinweis').textContent.includes('Frist 05.12.')"), zeilenVon("beef01")[0]);
  await ev(`(() => { const d = document.querySelector('.datumwahl input'); d.value = '${tagIn(-1)}'; d.dispatchEvent(new Event('change')); d.dispatchEvent(new Event('blur')); })()`); await warte(1200);
  pruefe("Datum: Tag vor heute wird nicht übernommen", zeilenVon("beef01")[0].includes("ab:" + tagIn(7)) && await ev("document.querySelector('.datumwahl input').value === '" + tagIn(7) + "'"), zeilenVon("beef01")[0]);
  await klickText(".dklein button", "allein: nein"); await warte(1200);
  pruefe("allein umschalten in der Karte", /allein:ja/.test(zeilenVon("beef01")[0]) && await ev("[...document.querySelectorAll('.dklein button')].some(b => b.textContent === 'allein: ja')"), zeilenVon("beef01")[0]);
  await ev("document.querySelector('.zu-btn').click()"); await warte(300);
  // Rueckfrage in der Fragebox: Senden haengt Notiz an, Frage bleibt offen
  await klick('.karte[data-id="d4e5f6"]');
  await bis("document.querySelectorAll('.entliste .ent').length === 3");
  pruefe("Detail: die Frage steht nur einmal da (nicht in Kasten, Antwortfeld und Verlauf)", await ev("(() => { const t = document.querySelector('.panel').innerText; return (t.match(/Welche nehmen wir\\?/g) || []).length === 1 && (t.match(/Modell B, leiser und 3 Jahre Garantie/g) || []).length === 1; })()"),
    await ev("document.querySelector('.panel').innerText.slice(0, 900)"));
  await tippe(".fdbox textarea", "Gibt es Modell B auch in Weiß?");
  await klickText(".fdbox button", "💬 Nur Notiz senden"); await warte(1200);
  pruefe("Fragebox: Senden schreibt (Board, Notiz), Frage bleibt offen", zeilenVon("d4e5f6").some(z => /^  Anna \d\d\.\d\d\. \d\d:\d\d \(Board, Notiz\): Gibt es Modell B auch in Weiß\?$/.test(z))
    && await ev("document.querySelectorAll('.entliste .ent').length === 3 && document.querySelector('.fdnotiz') && document.querySelector('.fdnotiz').textContent.includes('Deine Notiz: Gibt es Modell B')"));
  await foto("pc_frage_mit_notiz");

  // Frage beantworten: Rest wie empfohlen, Alle senden
  await klick('.karte[data-id="d4e5f6"]');
  await bis("document.querySelectorAll('.entliste .ent').length === 3");
  // Festes Antwortfeld an der Fragekarte: durchklicken und ueberspringen
  const barMass = "(() => { const b = document.querySelector('.panel.feld > .fdbar'); if (!b) return null; const r = b.getBoundingClientRect(); return {pos: getComputedStyle(b).position, unten: Math.round(window.innerHeight - r.bottom), hoch: Math.round(r.height), breit: Math.round(r.width), st: (b.querySelector('.fdstepnr') || {}).textContent || ''}; })()";
  for (const [name, w, h, mob] of [["pc", 1280, 800, false], ["handy", 412, 800, true]]) {
    await groesse(w, h, mob); await warte(300);
    await klick('.karte[data-id="d4e5f6"]'); await bis("document.querySelectorAll('.entliste .ent').length === 3"); await warte(200);
    await ev("document.querySelector('.panel').scrollTop = 0");
    let m = await ev(barMass);
    pruefe(name + ": Fragekarte hat das feste Antwortfeld unten (sticky, am Rand)", !!m && m.pos === "sticky" && m.unten <= 2 && m.hoch < h * 0.65, JSON.stringify(m));
    pruefe(name + ": Antwortfeld startet bei E1 von 3", !!m && /^E1 · 1 von 3 · 0 gewählt/.test(m.st), JSON.stringify(m));
    await foto(name + "_frage_antwortfeld");
    await ev("[...document.querySelectorAll('.fdopts button')].find(b => b.dataset.w === 'b').click()");
    m = await ev(barMass);
    pruefe(name + ": Tipp wählt E1=b und bleibt bei E1 (kein Auto-Sprung)", /^E1 · 1 von 3 · 1 gewählt/.test(m.st) && await ev("document.querySelector('.entliste .ent .entkn button.an').dataset.w === 'b'"), JSON.stringify(m));
    await foto(name + "_frage_gewaehlt_bleibt");
    await ev("document.querySelector('.fdpfeil[aria-label=\"Nächste Möglichkeit\"]').click()");
    m = await ev(barMass);
    pruefe(name + ": Nächste-Pfeil führt zu E2", /^E2 · 2 von 3 · 1 gewählt/.test(m.st), JSON.stringify(m));
    await ev("[...document.querySelectorAll('.fdopts button')].find(b => b.dataset.w === 'ja').click()");
    m = await ev(barMass);
    pruefe(name + ": Wahl bei E2 springt ebenfalls nicht weiter", /^E2 · 2 von 3 · 2 gewählt/.test(m.st), JSON.stringify(m));
    await ev("[...document.querySelectorAll('.fdopts button')].find(b => b.dataset.w === 'ja').click()");  // E2 wieder offen
    await ev("document.querySelector('.fdpfeil[aria-label=\\\"Nächste Möglichkeit\\\"]').click()");
    m = await ev(barMass);
    pruefe(name + ": Pfeil lässt E2 offen und zeigt E3, dort gesperrt, kein Skip-Knopf", /^E3 · 3 von 3 · 1 gewählt/.test(m.st) && await ev("!document.querySelector('.fdskip') && !/Überspringen|Skip/.test(document.querySelector('.fdstep').innerText) && document.querySelector('.fdpfeil[aria-label=\\\"Nächste Möglichkeit\\\"]').disabled === true && document.querySelectorAll('.entliste .ent.ok').length === 1"), JSON.stringify(m));
    await foto(name + "_frage_ueberspringen");
    await ev("document.querySelector('.fdpfeil').click()"); await ev("document.querySelector('.fdpfeil').click()");
    m = await ev(barMass);
    pruefe(name + ": Pfeil zurück erreicht E1 wieder", /^E1 · 1 von 3/.test(m.st), JSON.stringify(m));
    await ev("[...document.querySelectorAll('.fdopts button')].find(b => b.dataset.w === 'b').click()");  // abwaehlen
    // bei E3 schliessen, wieder oeffnen: das Antwortfeld steht wieder bei E1
    await ev("document.querySelector('.fdpfeil[aria-label=\"Nächste Möglichkeit\"]').click()"); await ev("document.querySelector('.fdpfeil[aria-label=\"Nächste Möglichkeit\"]').click()");
    await ev("document.querySelector('.zu-btn').click()"); await warte(300);
    await klick('.karte[data-id="d4e5f6"]'); await bis("document.querySelectorAll('.entliste .ent').length === 3"); await warte(200);
    m = await ev(barMass);
    await foto(name + "_frage_wieder_geoeffnet");
    pruefe(name + ": Wieder geöffnet startet das Antwortfeld bei E1", /^E1 · 1 von 3/.test(m.st), JSON.stringify(m));
    await ev("document.querySelector('.panel').scrollTop = 99999");
    m = await ev(barMass);
    pruefe(name + ": Antwortfeld bleibt beim Scrollen unten stehen", !!m && m.unten <= 2, JSON.stringify(m));
    await ev("document.querySelector('.zu-btn').click()"); await warte(300);
  }
  await groesse(1280, 800, false); await warte(300);
  await klick('.karte[data-id="d4e5f6"]');
  await bis("document.querySelectorAll('.entliste .ent').length === 3");
  await ev("[...document.querySelectorAll('.entkn button')].find(b => b.dataset.w === 'a').click()");
  await klickText(".fdbox button", "Rest wie empfohlen");
  await ev("[...document.querySelectorAll('.fdopts button')].length"); await ev("(() => { const i = document.querySelector('.fdstep > input'); i.value = 'aber günstig'; i.dispatchEvent(new Event('input')); })()");
  await foto("pc_detail_ausgefuellt");
  pruefe("Kein Feld „Danach zuständig“ (der Assistent weist zu)", await ev("!document.querySelector('.fdbox select') && !/Danach zuständig/.test(document.querySelector('.fdbox').innerText)"));
  await klickText(".fdbox button", "Alle senden"); await warte(1200);
  const d6 = datei().split("\n"), i6 = d6.findIndex(z => z.includes("^d4e5f6"));
  const antwort = d6.slice(i6, i6 + 20).find(z => /Anna \d\d\.\d\d\. \d\d:\d\d \(Board\):/.test(z)) || "";
  pruefe("Antwortzeile in der Notiz", /E1 a \(aber günstig\), E2 ja, E3 nein/.test(antwort), antwort);
  pruefe("Zuständigkeit bleibt unverändert (der Assistent weist selbst zu)", /@Anna\b/.test(d6[i6]), d6[i6]);
  pruefe("Frage gilt danach als beantwortet", await ev("[...document.querySelectorAll('.chip')].some(c => c.textContent.startsWith('❓ Für Dich 0'))"));

  // Neue Aufgabe
  await neuKarte(); await bis("document.querySelector('.panel form') !== null");
  await ev(`(() => { const f = document.querySelector('.panel form'); const i = f.querySelectorAll('input'); i[0].value = 'Testaufgabe aus dem Browser'; i[1].value = 'garten'; f.querySelector('select[aria-label=Aufwand]').value = 'u30m'; f.requestSubmit(); })()`);
  await warte(1200);
  const neu = datei().split("\n").find(z => z.includes("Testaufgabe aus dem Browser")) || "";
  pruefe("Neue Aufgabe mit #projekt, aufwand, seit, ^id", /^- \[ \] Testaufgabe aus dem Browser #garten @Anna aufwand:u30m seit:\d{4}-\d{2}-\d{2} \^[0-9a-f]{6}$/.test(neu), neu);
  // Beim Anlegen direkt an die KI geben, Wer per Knopf
  await neuKarte(); await bis("document.querySelector('.panel form') !== null");
  pruefe("Formular zeigt Wer-Knöpfe (Anna markiert) und „An KI“", await ev("[...document.querySelectorAll('.werwahl button')].map(b => b.textContent + (b.classList.contains('an') ? '*' : '')).join(',').startsWith('Anna*,Ben,KI') && (document.querySelector('.knoepfe .anki') || {}).textContent === 'An KI'"),
    await ev("[...document.querySelectorAll('.werwahl button')].map(b => b.textContent).join(',')"));
  await foto("pc_neu_an_ki");
  await klick(".knoepfe .anki"); await warte(300);
  pruefe("„An KI“ ohne Titel legt nichts an, sagt warum und lässt Wer stehen", await ev("!document.querySelector('.panel .fehltext').hidden && document.querySelector('.panel form') !== null && document.querySelector('.panel input[aria-label=Wer]').value === 'Anna' && !document.querySelector('.panel input[type=checkbox]').checked"));
  await ev(`(() => { const i = document.querySelector('.panel form input'); i.value = 'Für die KI angelegt'; })()`);
  await ev("(() => { const b = document.querySelector('.knoepfe .anki'); b.click(); b.click(); })()"); await warte(1200);
  pruefe("Doppelklick auf „An KI“ legt nur einmal an", datei().split("\n").filter(z => z.includes("Für die KI angelegt")).length === 1);
  const neuKi = datei().split("\n").find(z => z.includes("Für die KI angelegt")) || "";
  pruefe("„An KI“ legt mit @KI und allein:ja an", /^- \[ \] Für die KI angelegt @KI allein:ja seit:\d{4}-\d{2}-\d{2} \^[0-9a-f]{6}$/.test(neuKi), neuKi);
  await neuKarte(); await bis("document.querySelector('.panel form') !== null");
  await klickText(".werwahl button", "Ben");
  pruefe("Wer-Knopf setzt den Namen ins Feld", await ev("document.querySelector('.panel input[aria-label=Wer]').value === 'Ben' && document.querySelector('.werwahl button.an').textContent === 'Ben'"));
  await ev("document.querySelector('.zu-btn').click()"); await warte(200);
  // Geschlossene Karte mit alter Frage wieder oeffnen, Notizfeld muss da sein
  fs.writeFileSync(BOARD, datei().replace("## Erledigt\n", "## Erledigt\n- [x] Alte Frage an Anna #arbeit @Anna erledigt:2026-11-20 ^fe0003\n  Stand 20.11. 10:00: BRAUCHT ANNA: Welche Farbe? Empfehlung: Blau\n"));
  await bis(`document.querySelector('.karte[data-id="fe0003"]') !== null`, 9000);
  await klick('.karte[data-id="fe0003"]'); await warte(300);
  await klickText(".dhaupt button", "Wieder öffnen"); await warte(1200);
  pruefe("Wieder öffnen zeigt das Notizfeld, nicht die alte Frage", await ev("document.querySelector('.nbox textarea') !== null && !document.querySelector('.fdbox:not(.nbox)')"),
    await ev("(document.querySelector('.panel') || {}).innerText.slice(0, 300)"));
  pruefe("Wieder öffnen schreibt Offen und die Erledigt-Zeile zur alten Frage", /^- \[ \] Alte Frage an Anna/.test(zeilenVon("fe0003")[0]) && /^  Anna \d\d\.\d\d\. \d\d:\d\d \(Board\): Wieder geöffnet, die Frage von davor ist erledigt\.$/.test(zeilenVon("fe0003").pop()), zeilenVon("fe0003").join(" | "));
  await foto("pc_wieder_offen_notiz");
  await klickText(".dhaupt button", "✓ Erledigt"); await warte(1200);
  await klick('.karte[data-id="fe0003"]'); await warte(300);
  await klickText(".panel .mreihe button", "Offen"); await warte(200);
  await klickText(".panel button", "Status ändern"); await warte(1200);
  pruefe("Auch über Status „Offen“ bleibt das Notizfeld", await ev("document.querySelector('.nbox textarea') !== null") && zeilenVon("fe0003").filter(z => /Wieder geöffnet/.test(z)).length === 1, zeilenVon("fe0003").join(" | "));
  await ev("document.querySelector('.zu-btn').click()"); await warte(200);
  // Frage an eine andere Person (Ben), Anna oeffnet wieder: Vermerk trotzdem, sonst lebt Bens Frage bei ihm wieder auf
  fs.writeFileSync(BOARD, datei().replace("## Erledigt\n", "## Erledigt\n- [x] Alte Frage an Ben #arbeit @Ben erledigt:2026-11-20 ^fe0004\n  Stand 20.11. 10:00: BRAUCHT BEN: Welche Größe? Empfehlung: M\n"));
  await bis(`document.querySelector('.karte[data-id="fe0004"]') !== null`, 9000);
  await klick('.karte[data-id="fe0004"]'); await warte(300);
  await klickText(".dhaupt button", "Wieder öffnen"); await warte(1200);
  pruefe("Wieder öffnen beendet auch die Frage an eine andere Person", /^  Anna \d\d\.\d\d\. \d\d:\d\d \(Board\): Wieder geöffnet, die Frage von davor ist erledigt\.$/.test(zeilenVon("fe0004").pop()), zeilenVon("fe0004").join(" | "));
  await ev("document.querySelector('.zu-btn').click()"); await warte(200);

  // Erster Besuch: nichts ist neu, "ab" ist der Besuchszeitpunkt (auf die Minute). Erst eine Aenderung in einer SPAETEREN Minute ist neu.
  await warte((61 - new Date().getSeconds()) * 1000);
  // Fremde Aenderung waehrend die Seite offen ist (KI schreibt in die Datei), dann eigene Aenderung: nichts geht verloren
  fs.writeFileSync(BOARD, datei().replace("## Wartet auf", "- [ ] Von der KI eingetragen #arbeit @KI ^fe0001\n- [ ] KI ist dran #arbeit @KI ^fe0002\n  Stand 30.11. 12:00: LAEUFT: Ich sortiere **September**. Nächster Schritt: Oktober.\n\n## Wartet auf"));
  pruefe("Fremde Änderung erscheint ohne Neuladen", await bis(`document.querySelector('.karte[data-id="fe0001"]') !== null`, 9000));
  pruefe("E5: fremde neue Karte trägt den Neu-Punkt, Chip „Neu“ zählt", await ev(`document.querySelector('.karte[data-id="fe0001"] .npunkt') !== null && [...document.querySelectorAll('.chip.neuchip')].some(c => /Neu [1-9]/.test(c.textContent))`));
  // v2: jede Antwort setzt den Punkt, auch LAEUFT (wie im Original)
  pruefe("E2: unter „Läuft“ mit Zwischenstand und Neu-Punkt (v2)", await ev(`!!document.querySelector('.s-laeuft .karte[data-id="fe0002"] .laeuftzeile') && !!document.querySelector('.karte[data-id="fe0002"] .npunkt')`));
  await klick(".chip.neuchip"); await warte(300);
  pruefe("Neu: eine Liste über alle Status, Überschrift, Knopf „Alle als gesehen markieren“ (wie das Original)", await ev(`!!document.querySelector('.s-neu') && /^Neu seit Deinem letzten Blick · [1-9]/.test(document.querySelector('.s-neu h2').textContent) && !!document.querySelector('.s-neu .karte[data-id="fe0001"]') && !!document.querySelector('.s-neu .karte[data-id="fe0002"]') && !document.querySelector('.s-neu .karte:not(:has(.npunkt))') && !!document.querySelector('.gesehen') && document.querySelectorAll('.spalte').length === 1`));
  pruefe("Neu: Punkt ist blau (Akzentfarbe), nicht rot", await ev(`(() => { const p = document.querySelector('.s-neu .npunkt'); const a = getComputedStyle(document.documentElement).getPropertyValue('--akzent').trim().toLowerCase(); const c = getComputedStyle(p).backgroundColor; const probe = document.createElement('i'); probe.style.color = a; document.body.append(probe); const ok = getComputedStyle(probe).color === c; probe.remove(); return ok; })()`));
  await foto("pc_neu_liste");
  await klick(".chip.neuchip"); await warte(300);
  pruefe("Neu: zweiter Tipp schaltet die Ansicht aus", await ev("!document.querySelector('.s-neu') && document.querySelectorAll('.spalte').length > 1"));
  await foto("pc_neu_hell");
  await ev(`document.querySelector('.karte[data-id="c0ffee"] .stern').click()`); await warte(1200);
  pruefe("Eigene Änderung danach behält die fremde Zeile", datei().includes("^fe0001") && /fokus:\d{4}-\d{2}-\d{2} \^c0ffee/.test(datei()));
  pruefe("E5: Stand hält eigene Änderung mit Wer Anna, fremde mit Datei", /^\^c0ffee \d{4}-\d\d-\d\d \d\d:\d\d [0-9a-f]{8} Anna$/m.test(datei()) && /^\^fe0001 \d{4}-\d\d-\d\d \d\d:\d\d [0-9a-f]{8} Datei$/m.test(datei()));
  await klick('.karte[data-id="fe0001"]'); await warte(1200);
  pruefe("E5: Öffnen merkt die Karte als gesehen (Datei und Punkt)", /^Gesehen Anna: .* fe0001=[0-9a-f]{8}/m.test(datei()) && await ev(`!document.querySelector('.karte[data-id="fe0001"] .npunkt')`));
  await ev("document.querySelector('.zu-btn').click()"); await warte(200);
  // Statuswechsel fragt nach einer Notiz
  await klick('.karte[data-id="fe0001"]'); await warte(200);
  await klickText(".panel .mreihe button", "Wartet auf"); await warte(200);
  await tippe(".panel textarea", "Warte auf Belege von Ben");
  await klickText(".panel button", "Status ändern"); await warte(1200);
  pruefe("E1: Statuswechsel mit Notiz", datei().split("## Wartet auf")[1].split("## Zurückgestellt")[0].includes("^fe0001") && /\^fe0001\n  Anna \d\d\.\d\d\. \d\d:\d\d \(Board, Notiz\): Status Wartet auf: Warte auf Belege von Ben\n/.test(datei()), zeilenVon("fe0001").join(" | "));
  await ev("document.querySelector('.zu-btn') && document.querySelector('.zu-btn').click()"); await warte(200);
  await ev("document.getElementById('menuBtn').click()"); await warte(150);
  await klickText("#menu button", "Bilanz"); await warte(200);
  pruefe("E2: Bilanz zeigt erledigt, offen und Liegengebliebenes", await ev("/^\\d+ erledigt · \\d+ offen · \\d+ liegen/.test((document.querySelector('.bzahl') || {}).textContent || '')"));
  await foto("pc_bilanz_hell");
  await ev("document.querySelector('.zu-btn').click()"); await warte(150);

  // Einrichtung: Projekte ergaenzen
  await ev("document.getElementById('menuBtn').click()"); await warte(150);
  await klickText("#menu button", "Einrichtung");
  await bis("document.querySelector('.panel form') !== null");
  await foto("pc_einrichtung");
  await ev(`(() => { const f = document.querySelector('.panel form'); const i = f.querySelectorAll('input'); i[3].value = i[3].value + ', urlaub'; f.requestSubmit(); })()`);
  await warte(1200);
  pruefe("Einrichtung schreibt Projekte in den Kopf", /^Projekte: .*urlaub/m.test(datei().split("## Offen")[0]));
  await ev("document.getElementById('menuBtn').click()"); await warte(150);
  await klickText("#menu button", "Einrichtung");
  await bis("document.querySelector('.panel form') !== null");
  await ev(`(() => { const f = document.querySelector('.panel form'); f.querySelector('[aria-label="Quest 1"]').value = 'Garten fertig'; f.querySelector('[aria-label="Projekte zu Quest 1"]').value = 'garten'; f.requestSubmit(); })()`);
  await warte(1200);
  pruefe("E2: Quest steht im Kopf", /^Quest: Garten fertig \(garten\)$/m.test(datei().split("## Offen")[0]), datei().split("## Offen")[0].slice(-400));
  pruefe("E2: Quest-Chip und Streifen an Garten-Karten, Rest unter „Ohne Quest“", await bis("document.querySelector('.chip.qchip') !== null && document.querySelector('.karte.q.q0') !== null && document.querySelector('.ohneq') !== null"));
  await foto("pc_quest_hell");
  await farbe(true); await warte(200); await foto("pc_quest_dunkel"); await farbe(false);

  // ---------------- C: Claude-Anbindung (Standard aus, einschalten, Kurz, Antwort, Gelesen, Inbox)
  pruefe("Claude: Standard aus (kein Knopf, kein Menüpunkt)", await ev("document.getElementById('claudeBtn').hidden")
    && !(await ev("document.getElementById('menuBtn').click(), [...document.querySelectorAll('#menu button')].some(b => b.textContent.startsWith('Kurz an Assistent'))")));
  await ev("document.getElementById('menuBtn').click()"); await warte(100);
  await ev("document.getElementById('menuBtn').click()"); await warte(150);
  await klickText("#menu button", "Einrichtung");
  await bis("document.querySelector('.panel form') !== null");
  await ev(`(() => { const f = document.querySelector('.panel form'); const c = [...f.querySelectorAll('input[type=checkbox]')].pop(); c.click(); })()`);
  await warte(150);
  await foto("pc_einrichtung_claude");
  await ev("document.querySelector('.panel form').requestSubmit()"); await warte(1200);
  const kopfC = datei().split("## Offen")[0];
  pruefe("Claude: Einrichtung schreibt „Claude: an“ und „Inbox: inbox“", /^Claude: an$/m.test(kopfC) && /^Inbox: inbox$/m.test(kopfC), kopfC.slice(-300));
  // Im Dienstbetrieb legt der Dienst die Inbox fest, auch als ganzer Pfad (board.toml). Speichern darf daran nicht scheitern;
  // eingetippte Vollpfade und „..“ bleiben ohne Dienst-Inbox verboten.
  fs.writeFileSync(BOARD, datei().replace(/^Inbox: inbox$/m, "Inbox: C:/Users/x/OneDrive/ClaudeInbox"));
  await ev("location.reload()"); await warte(600); await bis("document.readyState === 'complete' && document.querySelectorAll('.karte').length > 3");
  await ev("document.getElementById('menuBtn').click()"); await warte(150);
  await klickText("#menu button", "Einrichtung");
  await bis("document.querySelector('.panel form') !== null");
  pruefe("Inbox: im Dienstbetrieb nur Anzeige, ganzer Pfad steht drin", await ev("(() => { const i = [...document.querySelectorAll('.panel form .claudefelder input')][0]; return !!i && i.readOnly && i.value === 'C:/Users/x/OneDrive/ClaudeInbox'; })()"));
  await ev("document.querySelector('.panel form').requestSubmit()"); await warte(1200);
  pruefe("Inbox: Speichern mit ganzem Inbox-Pfad klappt, Pfad bleibt", !(await ev("!!document.querySelector('.panel form') && !document.querySelector('.panel .fehltext').hidden"))
    && /^Inbox: C:\/Users\/x\/OneDrive\/ClaudeInbox$/m.test(datei().split("## Offen")[0]), datei().split("## Offen")[0].slice(-200));
  await ev("document.querySelector('meta[name=\"board-inbox\"]').remove()");
  const getippt = async (wert) => {
    await ev("document.getElementById('menuBtn').click()"); await warte(150);
    await klickText("#menu button", "Einrichtung");
    await bis("document.querySelector('.panel form .claudefelder input') !== null");
    await ev(`(() => { const f = document.querySelector('.panel form'); f.querySelector('.claudefelder input').value = ${JSON.stringify(wert)}; f.requestSubmit(); })()`); await warte(400);
    const abgelehnt = await ev("!!document.querySelector('.panel form') && !document.querySelector('.panel .fehltext').hidden");
    await ev("document.querySelector('.zu-btn') && document.querySelector('.zu-btn').click()"); await warte(200);
    return abgelehnt;
  };
  pruefe("Inbox: ohne Dienst-Inbox wird eingetipptes „../x“ abgelehnt", await getippt("../x"));
  pruefe("Inbox: ohne Dienst-Inbox wird eingetippter ganzer Pfad abgelehnt", await getippt("D:/anderswo"));
  pruefe("Inbox: Datei unverändert nach abgelehnter Eingabe", /^Inbox: C:\/Users\/x\/OneDrive\/ClaudeInbox$/m.test(datei().split("## Offen")[0]));
  fs.writeFileSync(BOARD, datei().replace(/^Inbox: C:\/Users\/x\/OneDrive\/ClaudeInbox$/m, "Inbox: inbox"));
  await ev("location.reload()"); await warte(600); await bis("document.readyState === 'complete' && document.querySelectorAll('.karte').length > 3");
  pruefe("Claude: Knopf zeigt „Assistent offline“", await bis("!document.getElementById('claudeBtn').hidden && document.getElementById('claudeBtn').title.startsWith('Assistent ist offline')"));
  await klick("#claudeBtn");
  pruefe("Claude: Kurz-Fenster mit Grenze und Ablage", await bis("document.querySelector('.panel textarea') !== null && document.querySelector('.hilfe.grenze') !== null && document.querySelector('.ablage') !== null"));
  await ev(`(() => { const t = document.querySelector('.panel textarea'); t.value = 'Bitte die Gartenliste prüfen'; t.dispatchEvent(new Event('input')); })()`);
  await klickText(".panel button", "Senden"); await warte(1200);
  const kz = datei().split("\n").find(z => z.includes("Bitte die Gartenliste prüfen")) || "";
  const kid = (/\^(k[0-9a-f]{6})$/.exec(kz) || [])[1];
  pruefe("Claude: Kurznachricht steht unter „### An Claude“ im Kopf", /^- \d{4}-\d{2}-\d{2} \d{2}:\d{2} Anna: Bitte die Gartenliste prüfen \^k[0-9a-f]{6}$/.test(kz)
    && /### An Claude\n/.test(datei().split("## Offen")[0]), kz);
  pruefe("Claude: Textfeld nach dem Senden leer", await ev("document.querySelector('.panel textarea').value === ''"));
  // Inbox ueber den Dienst: Datei waehlen wie ein Mensch (DOM.setFileInputFiles), zweimal gleicher Name
  const probe = path.join(TMP, "notiz.txt"); fs.writeFileSync(probe, "Inhalt der Notiz\n");
  const {root} = await c("DOM.getDocument", {depth: -1});
  const {nodeId} = await c("DOM.querySelector", {nodeId: root.nodeId, selector: ".ablage input[type=file]"});
  await c("DOM.setFileInputFiles", {nodeId, files: [probe]}); await warte(1500);
  const {nodeId: n2} = await c("DOM.querySelector", {nodeId: (await c("DOM.getDocument", {depth: -1})).root.nodeId, selector: ".ablage input[type=file]"});
  await c("DOM.setFileInputFiles", {nodeId: n2, files: [probe]}); await warte(1500);
  const inboxOrdner = path.join(TMP, "inbox");
  const inboxDateien = fs.existsSync(inboxOrdner) ? fs.readdirSync(inboxOrdner).sort() : [];
  pruefe("Claude: Inbox legt Dateien ab, ohne zu überschreiben", inboxDateien.join("|") === "notiz (2).txt|notiz.txt"
    && fs.readFileSync(path.join(inboxOrdner, "notiz.txt"), "utf8") === "Inhalt der Notiz\n", inboxDateien.join("|"));
  pruefe("Claude: Inbox-Anstoß in der Datei", /Anna: 📥 Inbox durchsehen: 1 Datei neu in „inbox“ \(notiz\.txt\) \^k/.test(datei())
    && /Anna: 📥 Inbox durchsehen: 1 Datei neu in „inbox“ \(notiz \(2\)\.txt\) \^k/.test(datei()), (datei().match(/.*Inbox durchsehen.*/g) || []).join(" / "));
  await foto("pc_kurz_hell");
  await ev("document.querySelector('.zu-btn').click()"); await warte(200);
  // Suche und Chatzeile sind EIN Feld unten; beim Tippen erscheinen passende Karten zum Antippen
  const tippeChat = (t) => ev("(() => { const c = document.getElementById('chatText'); c.focus(); c.value = " + JSON.stringify(t) + "; c.dispatchEvent(new Event('input')); })()");
  const treffer = () => ev("(() => { const b = document.getElementById('chatTreffer'); return b.hidden ? -1 : b.querySelectorAll('.treffer').length; })()");
  const hatKI = await ev("!document.getElementById('claudeBtn').hidden");
  if (hatKI) {
    pruefe("Chatsuche: eigenes Suchfeld und der Knopf 'Das an Claude schicken' sind weg", await ev("document.getElementById('suchzeile').hidden && !document.getElementById('anClaude')"));
    await tippeChat(""); await warte(150);
    pruefe("Chatsuche: leeres Feld = keine Trefferliste", (await treffer()) === -1);
    await tippeChat("Waschmaschine"); await warte(200);
    pruefe("Chatsuche: Wort mit Treffern zeigt Karten zum Antippen", (await treffer()) >= 1);
    await foto("pc_chatsuche_treffer");
    pruefe("Chatsuche: Liste sitzt direkt ueber der Chatleiste, nicht ausserhalb des Bildschirms", await ev("(() => { const t = document.getElementById('chatTreffer').getBoundingClientRect(), b = document.getElementById('chatbar').getBoundingClientRect(); return Math.abs(t.bottom - b.top) < 2 && t.top >= 0 && t.right <= innerWidth + 1; })()"));
    pruefe("Chatsuche: Liste filtert die Hauptliste nicht", await ev("document.querySelectorAll('.karte').length > 3"));
    await tippeChat("das ist ein ganzer Satz mit mehr als vier Woertern"); await warte(200);
    pruefe("Chatsuche: ganzer Satz = keine Liste, der Text bleibt zum Senden", (await treffer()) === -1 && await ev("document.getElementById('chatText').value.startsWith('das ist ein ganzer Satz')"));
    await tippeChat("Waschmaschine"); await warte(200);
    await ev("document.querySelector('#chatTreffer .treffer').click()"); await warte(400);
    pruefe("Chatsuche: Antippen oeffnet die Karte, der getippte Text bleibt im Feld", await ev("!document.getElementById('ebene').hidden && document.getElementById('chatText').value === 'Waschmaschine'"));
    await ev("document.querySelector('.zu-btn') && document.querySelector('.zu-btn').click()"); await warte(300);
    pruefe("Chatsuche: nach dem Schliessen ist die Liste weg, bis das Feld wieder Fokus hat", (await treffer()) === -1);
    await ev("(() => { const c = document.getElementById('chatText'); c.value = ''; c.dispatchEvent(new Event('input')); c.blur(); })()");
    await ev("localStorage.removeItem('kurzEntwurf')");
  } else console.log("hinweis: Claude-Anbindung im Test aus, Chatsuche nicht geprueft");
  // Chat unten: Text, Anhang, Schalter „Karte daraus machen“, Verlauf-Knopf
  pruefe("Chat: Leiste fest am unteren Rand, Verlauf-Knopf darin, Knopf im Kopf weg", await ev("(() => { const b = document.getElementById('chatbar'), r = b.getBoundingClientRect(); return !b.hidden && Math.abs(r.bottom - innerHeight) < 2 && b.contains(document.getElementById('claudeBtn')) && !document.querySelector('#kopf #claudeBtn'); })()"));
  await foto("pc_chat_ruhe");
  // die feste Leiste darf das Scrollen der Liste nicht einschränken
  const wische = async (x, y) => {      // Finger von (x,y) 300 px nach oben ziehen, in kleinen Schritten
    await c("Input.dispatchTouchEvent", {type: "touchStart", touchPoints: [{x, y}]});
    for (let i = 1; i <= 15; i++) { await c("Input.dispatchTouchEvent", {type: "touchMove", touchPoints: [{x, y: y - i * 20}]}); await warte(16); }
    await c("Input.dispatchTouchEvent", {type: "touchEnd", touchPoints: []});
  };
  const scrollPruefen = async (name, touch) => {
    await ev("window.scrollTo(0, 0)"); await warte(200);
    const p = await ev("(r => ({y: Math.round(r.top + 4), voll: document.documentElement.scrollHeight > innerHeight + 50, h: document.documentElement.scrollHeight, ih: innerHeight, y2: r.top}))(document.getElementById('chatbar').getBoundingClientRect())");
    if (touch) await wische(4, p.y);
    else await c("Input.dispatchMouseEvent", {type: "mouseWheel", x: 4, y: p.y, deltaX: 0, deltaY: 300});
    await warte(600);
    if (touch) {         // Gegenprobe: tut die Wischgeste überhaupt etwas, wenn sie mitten auf der Liste beginnt?
      const y0 = await ev("window.scrollY");
      await ev("window.scrollTo(0, 0)"); await warte(150);
      await wische(200, 300); await warte(600);
      p.kontrolle = await ev("window.scrollY"); p.leiste = y0;
      await ev("window.scrollTo(0, 0)"); await warte(150);
    }
    pruefe("Chat (" + name + "): " + (touch ? "Wischen" : "Mausrad") + " über der Leiste scrollt die Liste dahinter", p.voll && (touch ? p.leiste > 60 : await ev("window.scrollY > 60")), "scrollY " + await ev("window.scrollY") + " " + JSON.stringify(p));
    await ev("window.scrollTo(0, 1e6)"); await warte(250);
    pruefe("Chat (" + name + "): letzter Eintrag liegt ganz über der Leiste", await ev("document.getElementById('spalten').getBoundingClientRect().bottom <= document.getElementById('chatbar').getBoundingClientRect().top + 1"));
    pruefe("Chat (" + name + "): Seite nicht gesperrt (kein Scroll-Stopp, keine abgefangenen Ereignisse)", await ev("getComputedStyle(document.body).overflowY !== 'hidden' && getComputedStyle(document.getElementById('chatbar')).touchAction.includes('pan-y') || getComputedStyle(document.getElementById('chatbar')).touchAction === 'auto'"));
    await ev("window.scrollTo(0, 0)"); await warte(150);
  };
  await scrollPruefen("PC", false);
  await ev("document.getElementById('chatText').focus()"); await warte(200);
  pruefe("Chat: beim Fokus erscheinen Schalter und Anhangszeile", await ev("!document.getElementById('chatextra').hidden"));
  await ev(`(() => { const t = document.getElementById('chatText'); t.value = 'Chat-Test mit Karte'; t.dispatchEvent(new Event('input')); document.getElementById('chatKarte').click(); })()`);
  const chatDatei = path.join(TMP, "chat.txt"); fs.writeFileSync(chatDatei, "Chat-Anhang\n");
  const rootC = (await c("DOM.getDocument", {depth: -1})).root.nodeId;
  const {nodeId: nC} = await c("DOM.querySelector", {nodeId: rootC, selector: "#chatWahl"});
  await c("DOM.setFileInputFiles", {nodeId: nC, files: [chatDatei]}); await warte(400);
  pruefe("Chat: Anhang als Chip, Schalter an", await ev("document.querySelectorAll('.chatdatei').length === 1 && document.getElementById('chatKarte').getAttribute('aria-pressed') === 'true'"));
  await foto("pc_chat_offen");
  await klick("#chatSend"); await warte(1500);
  const chatZeile = datei().split("\n").find(z => z.includes("Chat-Test mit Karte")) || "";
  pruefe("Chat: Nachricht mit Karten-Marke und Anhang steht im Kopf", /Anna: 🗂 Karte anlegen: Chat-Test mit Karte \[Anhang in „inbox“: chat\.txt\] \^k[0-9a-f]{6}$/.test(chatZeile), chatZeile);
  pruefe("Chat: Datei liegt in der Inbox", fs.existsSync(path.join(TMP, "inbox", "chat.txt")));
  pruefe("Chat: mit Schalter zeigt die Gesendet-Meldung keinen Knopf „Als Karte anlegen“", await ev("!document.getElementById('hinweis').hidden && !document.querySelector('#hinweis button')"));
  pruefe("Chat: Feld, Schalter und Anhang nach dem Senden zurückgesetzt", await ev("document.getElementById('chatText').value === '' && document.querySelectorAll('.chatdatei').length === 0 && document.getElementById('chatKarte').getAttribute('aria-pressed') === 'false'"));
  pruefe("Chat: leeres Feld = kein Löschknopf", await ev("document.getElementById('chatLeeren').hidden"));
  await ev(`(() => { const t = document.getElementById('chatText'); t.focus(); t.value = 'Weg und zurück'; t.dispatchEvent(new Event('input')); t.setSelectionRange(3, 3); document.getElementById('chatLeeren').click(); })()`); await warte(200);
  pruefe("Chat: Löschen leert Feld und Entwurf", await ev("document.getElementById('chatText').value === '' && document.getElementById('chatLeeren').hidden && !(localStorage.getItem('bm.kurzEntwurf') || '').includes('Weg')"));
  await ev("document.querySelector('#hinweis button').click()"); await warte(200);
  pruefe("Chat: Rückgängig holt Text und Schreibmarke zurück", await ev("(t => t.value === 'Weg und zurück' && t.selectionStart === 3 && document.activeElement === t)(document.getElementById('chatText'))"));
  await ev(`(() => { const t = document.getElementById('chatText'); t.value = ''; t.dispatchEvent(new Event('input')); })()`);
  await ev(`(() => { const t = document.getElementById('chatText'); t.value = 'Ohne Karte'; t.dispatchEvent(new Event('input')); })()`);
  await ev("document.getElementById('chatText').dispatchEvent(new KeyboardEvent('keydown', {key: 'Enter', ctrlKey: true, bubbles: true, cancelable: true}))"); await warte(400);
  pruefe("Chat: Strg+Enter bricht die Zeile um und sendet NICHT", !datei().includes("Ohne Karte") && await ev("document.getElementById('chatText').value === 'Ohne Karte\\n'"));
  await ev("document.getElementById('chatText').dispatchEvent(new KeyboardEvent('keydown', {key: 'Enter', shiftKey: true, bubbles: true, cancelable: true}))"); await warte(400);
  pruefe("Chat: Umschalt+Enter sendet nicht", !datei().includes("Ohne Karte"));
  await ev("document.getElementById('chatText').value = 'Ohne Karte'");
  await ev("document.getElementById('chatText').dispatchEvent(new KeyboardEvent('keydown', {key: 'Enter', bubbles: true, cancelable: true}))"); await warte(1200);
  pruefe("Chat: Enter sendet am Rechner, ohne Schalter keine Karten-Marke", /Anna: Ohne Karte \^k[0-9a-f]{6}$/m.test(datei()));
  // die Gesendet-Meldung bietet „Als Karte anlegen“ an, gleicher Weg wie der Schalter
  pruefe("Chat: Gesendet-Meldung zeigt den Knopf „Als Karte anlegen“", await ev("!document.getElementById('hinweis').hidden && /geschickt/.test(document.getElementById('hinweis').textContent) && (document.querySelector('#hinweis button') || {}).textContent === '🗂 Als Karte anlegen'"));
  await foto("pc_chat_gesendet_karte");
  await klick("#hinweis button"); await warte(1200);
  pruefe("Chat: Knopf schickt dieselbe Nachricht mit Karten-Marke nach", /Anna: 🗂 Karte anlegen: Ohne Karte \^k[0-9a-f]{6}$/m.test(datei()) && /Anna: Ohne Karte \^k[0-9a-f]{6}$/m.test(datei()));
  pruefe("Chat: nach dem Knopf kein zweiter Knopf in der Meldung", await ev("!document.querySelector('#hinweis button')"));
  await klick("#claudeBtn");
  pruefe("Chat: Verlauf-Knopf öffnet den Verlauf mit beiden Nachrichten", await bis("document.querySelector('.kurzliste') !== null && document.querySelector('.kurzliste').textContent.includes('Chat-Test mit Karte') && document.querySelector('.kurzliste').textContent.includes('Ohne Karte')"));
  await ev("document.querySelector('.zu-btn').click()"); await warte(200);
  // Claude antwortet: Herzschlag + Antwort in die Datei (so wie die Claude-Code-Sitzung)
  fs.writeFileSync(BOARD, datei().replace(/^(Inbox: inbox)$/m, "$1\nClaude online: " + jetzt())
    .replace(kz, kz + "\n  Claude " + jetzt() + ": Geprüft, drei Pflanzen fehlen. Steht jetzt in der Karte.\n  Zweite Zeile mit Details, die so lang ist, dass die Anzeige sie früher nach 280 Zeichen abgeschnitten hat: Wir tragen Basilikum, Thymian, Petersilie, Schnittlauch, Rosmarin, Salbei, Oregano und Minze ein, prüfen die Mengen noch einmal gegen die Einkaufsliste und melden uns, sobald alles drin ist. Letzter Satz ENDEMARKE."));
  pruefe("Claude: Online-Anzeige und „1 neu“", await bis("/^(Verlauf|History) · 1$/.test(document.getElementById('claudeBtn').textContent)", 9000),
    await ev("document.getElementById('claudeBtn').textContent"));
  pruefe("Claude: Antwort erscheint als Hinweis oben", await ev("[...document.querySelectorAll('.banner.claude')].some(b => b.textContent.includes('drei Pflanzen fehlen'))"));
  pruefe("Claude: lange Antwort steht vollständig im Hinweis (nicht abgeschnitten) und ist aufklappbar",
    await ev("(() => { const b = document.querySelector('.banner.claude .bantwort'); return !!b && b.textContent.includes('ENDEMARKE') && b.classList.contains('eingeklappt') && !!document.querySelector('.banner.claude .bmehr'); })()"));
  await foto("pc_claude_antwort_hell");
  await groesse(412, 800, true); await warte(400);
  await foto("handy_claude_antwort_zu");
  await ev("document.querySelector('.banner.claude .bmehr').click()"); await warte(200);
  pruefe("Claude (Handy): „mehr“ klappt die ganze Antwort auf, ohne waagerechte Scrollleiste",
    await ev("(() => { const b = document.querySelector('.banner.claude .bantwort'); return !b.classList.contains('eingeklappt') && b.scrollHeight <= b.clientHeight + 1 && document.documentElement.scrollWidth <= innerWidth && document.querySelector('.banner.claude .bmehr').textContent === 'weniger'; })()"));
  await foto("handy_claude_antwort_auf");
  await ev("document.querySelector('.banner.claude .bmehr').click()");
  await groesse(1280, 800, false); await warte(300);
  await farbe(true); await warte(200); await foto("pc_claude_antwort_dunkel"); await farbe(false);
  await ev("[...document.querySelectorAll('.banner.claude button')].find(b => b.textContent === 'Gelesen').click()"); await warte(1200);
  const nachG = datei().split("\n"), iG = nachG.findIndex(z => z.endsWith("^" + kid));
  pruefe("Claude: „Gelesen“ schreibt gelesen-Zeile unter die Antwort", iG >= 0 && /^  gelesen \d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(nachG[iG + 3] || ""), nachG.slice(iG, iG + 4).join(" | "));
  pruefe("Claude: Hinweis danach weg", await bis("document.querySelectorAll('.banner.claude').length === 0"));
  // Aus einer Karte heraus
  await klick('.karte[data-id="c0ffee"]'); await warte(300);
  await klickText(".panel button", "An Assistent zu dieser Karte"); await warte(300);
  await ev(`(() => { const t = document.querySelector('.panel textarea'); t.value = 'Frage zur Karte'; })()`);
  await klickText(".panel button", "Senden"); await warte(1200);
  pruefe("Claude: Nachricht zur Karte trägt karte:id", /Anna: Frage zur Karte karte:c0ffee \^k[0-9a-f]{6}$/m.test(datei()));
  await ev("document.querySelector('.zu-btn') && document.querySelector('.zu-btn').click()"); await warte(200);
  // Dienst-Pruefungen fuer die Inbox
  const pr1 = await roh({path: "/inbox/" + encodeURIComponent("../boese.txt"), headers: {"Content-Length": 2}}, "xx");
  pruefe("Dienst: Inbox-Name mit ../ bleibt im Inbox-Ordner", pr1.status === 201 && !fs.existsSync(path.join(TMP, "boese.txt")) && fs.existsSync(path.join(inboxOrdner, JSON.parse(pr1.body).name)), pr1.status + " " + pr1.body);
  const pr2 = await roh({path: "/inbox/a/b.txt", headers: {"Content-Length": 1}}, "x");
  pruefe("Dienst: Inbox-Unterpfad bekommt 400", pr2.status === 400, String(pr2.status));
  const pr3 = await roh({path: "/inbox/x.txt", headers: {"Content-Length": 1, "Origin": "http://evil.example"}}, "x");
  pruefe("Dienst: Inbox mit fremdem Origin bekommt 403", pr3.status === 403, String(pr3.status));
  const pr4 = await roh({path: "/inbox/gross.bin", headers: {"Content-Length": 26 * 1024 * 1024}}, "").catch(() => ({status: 413}));
  pruefe("Dienst: Inbox über 25 MB bekommt 413", pr4.status === 413, String(pr4.status));
  const pr5 = await roh({port: PORT_OHNE_INBOX, path: "/inbox/x.txt", headers: {"Content-Length": 1}}, "x");
  const seiteOhne = await (await fetch("http://127.0.0.1:" + PORT_OHNE_INBOX + "/")).text();
  pruefe("Dienst ohne --inbox: kein Inbox-Ablegen, kein Meta", pr5.status === 404 && !seiteOhne.includes('<meta name="board-inbox"') && seiteOhne.includes('<meta name="board-server"'), String(pr5.status));

  // Konflikt: Datei wird zwischen Lesen und Schreiben geaendert -> Dienst lehnt ab (412)
  const r1 = await fetch(dienstUrl + "board.md"); const tag = r1.headers.get("etag"); await r1.text();
  fs.writeFileSync(BOARD, datei() + "\n");
  const r2 = await fetch(dienstUrl + "board.md", {method: "PUT", body: "kaputt", headers: {"If-Match": tag}});
  pruefe("Dienst: veraltetes If-Match bekommt 412", r2.status === 412, String(r2.status));
  const r3 = await fetch(dienstUrl + "board.md", {method: "PUT", body: "x", headers: {"If-Match": "*", "Origin": "http://evil.example"}});
  pruefe("Dienst: fremder Origin bekommt 403", r3.status === 403, String(r3.status));
  // fetch() verwirft den Host-Kopf still, deshalb http.request
  const r4 = await new Promise((ok, nein) => require("http").get({host: "127.0.0.1", port: PORT_DIENST, path: "/board.md", headers: {Host: "evil.example"}}, (r) => { r.resume(); ok(r.statusCode); }).on("error", nein));
  pruefe("Dienst: fremder Host-Kopf bekommt 403", r4 === 403, String(r4));
  pruefe("Datei nicht überschrieben", !datei().startsWith("kaputt") && datei() !== "x");

  // ---------------- D: Anhaenge in der Datei-Variante. showOpenFilePicker/showDirectoryPicker liefern Ordner aus dem
  // privaten Browser-Speicher (OPFS). Wie Chrome lehnt die Ordnerwahl ohne frischen Klick ab; die Wahl liefert den Ordner
  // "anhaenge" (so wie bei einer Datei in Downloads, wo Chrome den ganzen Ordner sperrt).
  const statikUrl = "http://127.0.0.1:" + PORT_STATIK + "/index.html";
  const {identifier: stubId} = await c("Page.addScriptToEvaluateOnNewDocument", {source: `(() => {
    const wurzel = () => navigator.storage.getDirectory();
    window.__ordnerWahl = 0;
    window.showOpenFilePicker = async () => [await (await wurzel()).getFileHandle("board.md")];
    window.showDirectoryPicker = async () => {
      window.__ordnerWahl++;
      if (!navigator.userActivation.isActive) throw new DOMException("Must be handling a user gesture to show a file picker.", "SecurityError");
      return (await wurzel()).getDirectoryHandle("anhaenge", {create: true});
    };
  })();`});
  await geh(statikUrl);
  await ev(`(async () => { const r = await navigator.storage.getDirectory(); const w = await (await r.getFileHandle("board.md", {create: true})).createWritable(); await w.write(${JSON.stringify(fs.readFileSync(path.join(WURZEL, "src", "beispiel.md"), "utf8"))}); await w.close(); localStorage.setItem('bm.ich', JSON.stringify('Anna')); localStorage.setItem('bm.sprache', JSON.stringify(localStorage.getItem('bm.sprache') ? JSON.parse(localStorage.getItem('bm.sprache')) : 'de')); return true; })()`);
  await geh(statikUrl);
  await klick("#oeffnenBtn");
  pruefe("Anhang: Datei-Variante lädt (Chrome-Dateizugriff)", await bis("document.querySelectorAll('.karte').length >= 7"));
  const echtKlick = async (sel) => {
    const r = await ev(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return null; e.scrollIntoView({block: 'center'}); const b = e.getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2]; })()`);
    if (!r) return false;
    for (const type of ["mousePressed", "mouseReleased"]) await c("Input.dispatchMouseEvent", {type, x: r[0], y: r[1], button: "left", clickCount: 1});
    return true;
  };
  await klick('.karte[data-id="beef01"]'); await bis("document.querySelector('.anhplus') !== null");
  pruefe("Anhang: Knopf und Ordner-Hilfe sichtbar", await bis("!document.querySelector('.anhaenge .hilfe').hidden"));
  await c("Page.setInterceptFileChooserDialog", {enabled: true});
  const waehler = () => ereignisse.filter(e => e.method === "Page.fileChooserOpened");
  await echtKlick(".anhplus"); await warte(800);
  pruefe("Anhang: erster Klick verbindet den Ordner im Klick", await ev("window.__ordnerWahl === 1 && document.getElementById('hinweis').textContent.startsWith('Ordner verbunden')"),
    await ev("window.__ordnerWahl + ' ' + document.getElementById('hinweis').textContent"));
  const vorher = waehler().length;
  await echtKlick("#hinweis button"); await warte(500);
  pruefe("Anhang: „Datei wählen“ öffnet die Dateiwahl", waehler().length === vorher + 1);
  const bild = path.join(TMP, "foto 1.png");
  fs.writeFileSync(bild, Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64"));
  if (waehler().length > vorher) await c("DOM.setFileInputFiles", {files: [bild], backendNodeId: waehler().pop().params.backendNodeId});
  await warte(1500);
  const opfs = await ev(`(async () => { const r = await navigator.storage.getDirectory(); const t = await (await (await r.getFileHandle("board.md")).getFile()).text();
    let da = false, ordner = ""; try { const a = await r.getDirectoryHandle("anhaenge"); for await (const [n, h] of a.entries()) if (h.kind === "directory" && n.endsWith("_beef01")) ordner = n;
      await (await a.getDirectoryHandle(ordner)).getFileHandle("foto_1.png"); da = true; } catch (e) { da = false; }
    let marke = ""; try { marke = await (await (await (await r.getDirectoryHandle("anhaenge")).getFileHandle(".board-maske")).getFile()).text(); } catch (e) {}
    return {zeile: (t.match(/^  Anhang: .*$/m) || [""])[0], da, marke}; })()`);
  pruefe("Anhang: Ordner „anhaenge“ trägt die Marke mit dem Board-Namen", opfs.marke.trim() === "board.md", JSON.stringify(opfs.marke));
  pruefe("Anhang (v2): Datei liegt in anhaenge/JJJJMMTT_titel_beef01, Zeile in der Notiz", opfs.da && /^  Anhang: anhaenge\/\d{8}_[a-z0-9-]+_beef01\/foto_1\.png \(Anna \d\d\.\d\d\. \d\d:\d\d\)$/.test(opfs.zeile), JSON.stringify(opfs));
  pruefe("Anhang: Bild erscheint in der Karte", await bis("document.querySelector('.anhliste .anh img') !== null"));
  await foto("pc_anhang");
  const vorher2 = waehler().length;
  await echtKlick(".anhplus"); await warte(500);
  pruefe("Anhang: danach öffnet ein Klick direkt die Dateiwahl", waehler().length === vorher2 + 1 && await ev("window.__ordnerWahl === 1"));
  // Vorschau in der Karte (Bild, PDF), Herunterladen bleibt
  const pdf = path.join(TMP, "brief.pdf");
  fs.writeFileSync(pdf, "%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj 2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj 3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 300 200]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n");
  if (waehler().length > vorher2) await c("DOM.setFileInputFiles", {files: [pdf], backendNodeId: waehler().pop().params.backendNodeId});
  pruefe("Vorschau: PDF ist angehängt", await bis("document.querySelectorAll('.anhliste .anh').length === 2"));
  await echtKlick(".anhliste .anh img"); await warte(500);
  pruefe("Vorschau: Bild öffnet sich groß in der Karte, mit Herunterladen", await ev("!!document.querySelector('.anhvorschau:not([hidden]) img') && (document.querySelector('.anhvorschau a[download]') || {}).getAttribute('download') === 'foto_1.png'"));
  await echtKlick(".anhvorschau button"); await warte(300);
  pruefe("Vorschau: schließt wieder", await ev("document.querySelector('.anhvorschau').hidden && !document.querySelector('.anh.offen')"));
  await ev("[...document.querySelectorAll('.anhliste a.anh')].find(x => x.querySelector('.anhname').textContent === 'brief.pdf').click()"); await warte(1200);  // neueste zuerst: Reihenfolge nicht annehmen
  pruefe("Vorschau: PDF öffnet sich eingebettet (Typ application/pdf)", await ev("(() => { const f = document.querySelector('.anhvorschau:not([hidden]) iframe'); return !!f && f.getAttribute('title') === 'brief.pdf' && (f.contentDocument || {}).contentType === 'application/pdf'; })()"),
    await ev("(() => { const f = document.querySelector('.anhvorschau iframe'); return f ? f.getAttribute('title') + ' ' + (f.contentDocument || {}).contentType : 'kein iframe'; })()"));
  await foto("pc_anhang_vorschau_pdf");
  // Review: Vorschau bleibt nach Neuaufbau der Karte (eigene Notiz) offen
  await tippe(".nbox textarea", "PDF angesehen"); await ev("document.activeElement.blur()"); await klickText(".nbox button", "➤ Senden"); await warte(1500);
  pruefe("Vorschau: bleibt offen, wenn die Karte neu gebaut wird", await bis("(() => { const f = document.querySelector('.anhvorschau:not([hidden]) iframe'); return !!f && f.getAttribute('title') === 'brief.pdf' && document.querySelectorAll('.anh.offen').length === 1; })()"));
  // Text, HTML und SVG: Text als Vorschau, HTML und SVG nur Download
  fs.writeFileSync(path.join(TMP, "notiz.txt"), "Zeile eins\n<b>kein HTML</b>\n");
  fs.writeFileSync(path.join(TMP, "seite.html"), "<script>parent.__boese = 1</script>");
  fs.writeFileSync(path.join(TMP, "bild.svg"), '<svg xmlns="http://www.w3.org/2000/svg"><script>parent.__boese = 1</script></svg>');
  const vorher3 = waehler().length;
  await echtKlick(".anhplus"); await warte(500);
  if (waehler().length > vorher3) await c("DOM.setFileInputFiles", {files: ["notiz.txt", "seite.html", "bild.svg"].map(n => path.join(TMP, n)), backendNodeId: waehler().pop().params.backendNodeId});
  pruefe("Vorschau: Text, HTML und SVG sind angehängt", await bis("document.querySelectorAll('.anhliste .anh').length === 5"));
  const kachel = (n) => `[...document.querySelectorAll('.anhliste a.anh')].find(x => x.querySelector('.anhname').textContent === ${JSON.stringify(n)})`;
  pruefe("Vorschau: HTML und SVG ohne Vorschau, nur Download", await ev(`["seite.html", "bild.svg"].every(n => { const k = ${kachel("NAME")}; return k && !/Vorschau/.test(k.title) && k.hasAttribute('download'); })`.replace(/"NAME"/g, "n")));
  await ev(`${kachel("notiz.txt")}.click()`); await warte(500);
  pruefe("Vorschau: Wechsel von PDF zu Text zeigt den Text, nur eine Kachel markiert", await ev("(() => { const v = document.querySelector('.anhvorschau:not([hidden])'); return !!v && !v.querySelector('iframe') && (v.querySelector('pre') || {}).textContent === 'Zeile eins\\n<b>kein HTML</b>\\n' && !v.querySelector('pre b') && document.querySelectorAll('.anh.offen').length === 1; })()"),
    await ev("(document.querySelector('.anhvorschau pre') || {}).textContent"));
  await klickText(".anhvorschau button", "Vorschau schließen"); await warte(300);
  await ev(`(() => { const k = ${kachel("notiz.txt")}; k.click(); k.click(); })()`); await warte(500);
  pruefe("Vorschau: Doppelklick auf Text bleibt stimmig (auf, gleich wieder zu)", await ev("document.querySelector('.anhvorschau').hidden && !document.querySelector('.anh.offen')"));
  await ev(`${kachel("notiz.txt")}.click()`); await warte(500);
  await klickText(".anhvorschau button", "Vorschau schließen"); await warte(300);
  pruefe("Vorschau: danach öffnet und schließt sie normal, nichts ausgeführt", await ev("document.querySelector('.anhvorschau').hidden && !document.querySelector('.anh.offen') && !window.__boese"));
  // ---------------- v2: Anhaenge neueste zuerst, aeltere Schuebe eingeklappt, "alt" und "oben" wie im echten Board
  {
    const st = (tage, min) => { const d = new Date(Date.now() - tage * 86400000 - min * 60000); const z2 = (n) => String(n).padStart(2, "0"); return z2(d.getDate()) + "." + z2(d.getMonth() + 1) + ". " + z2(d.getHours()) + ":" + z2(d.getMinutes()); };
    const zeilen = [["a_zwei1.png", st(2, 0)], ["a_zwei2.png", st(2, 4)], ["a_fuenf.png", st(5, 0)], ["a_alt.png", st(0, 0) + " alt"], ["a_oben.png", st(10, 0) + " oben"]]
      .map(([n, t]) => "  Anhang: anhaenge/20251201_vereinsfeier_beef01/" + n + " (Anna " + t + ")").join("\n");
    await ev(`(async () => { const r = await navigator.storage.getDirectory(); const fh = await r.getFileHandle("board.md"); const t = await (await fh.getFile()).text();
      const z = t.split("\\n"); const i = z.findIndex(x => x.includes("_beef01/foto_1.png")); if (i < 0) return false; z.splice(i + 1, 0, ${JSON.stringify(zeilen)}); const neu = z.join("\\n");
      const w = await fh.createWritable(); await w.write(neu); await w.close(); return neu !== t; })()`);
    pruefe("Anhänge gruppiert: Karte zeigt „Ältere Anhänge (4)“ mit drei eingeklappten Schüben", await bis("(document.querySelector('.anhaltkopf') || {}).textContent === 'Ältere Anhänge (4)' && document.querySelectorAll('details.anhalt').length === 3", 12000),
      await ev("(document.querySelector('.anhaltkopf') || {}).textContent + ' ' + document.querySelectorAll('details.anhalt').length"));
    const namenOffen = await ev("[...document.querySelectorAll('.anhaenge > .anhliste > *')].map(x => x.textContent).join(',')");
    pruefe("Anhänge gruppiert: offen stehen der neueste Schub und „oben“, neueste zuerst; „alt“ nicht", /a_oben\.png/.test(namenOffen) && !/a_alt|a_zwei|a_fuenf/.test(namenOffen) && namenOffen.split(",").length === 6, namenOffen);
    const sum = await ev("[...document.querySelectorAll('details.anhalt > summary')].map(x => x.textContent.replace(/\\s+/g, ' ').trim()).join(' | ')");
    pruefe("Anhänge gruppiert: Schübe mit Anzahl, neuester zuerst, alle zu", /^\d\d\.\d\d\. \d\d:\d\d · 1 Anhang\s?a_alt\.png \| .* · 2 Anhänge\s?a_zwei1\.png, a_zwei2\.png \| .* · 1 Anhang\s?a_fuenf\.png$/.test(sum) && await ev("![...document.querySelectorAll('details.anhalt')].some(d => d.open)"), sum);
    pruefe("Anhänge gruppiert: eingeklappte Schübe laden erst beim Aufklappen", await ev("document.querySelectorAll('details.anhalt .anhk, details.anhalt .anh').length === 0"));
    await ev("document.querySelectorAll('details.anhalt')[1].open = true"); await warte(600);
    pruefe("Anhänge gruppiert: Aufklappen zeigt die Anhänge des Schubs", await bis("document.querySelectorAll('details.anhalt')[1].querySelectorAll('.anh').length === 2"));
    await ev("document.querySelectorAll('details.anhalt')[1].open = false; document.querySelector('.anhaltkopf').scrollIntoView({block: 'center'})"); await warte(300);
    await foto("pc_anhang_gruppiert");
    await ev("document.querySelectorAll('details.anhalt')[1].open = true; document.querySelector('.anhaltkopf').scrollIntoView({block: 'start'})"); await warte(500);
    await foto("pc_anhang_gruppiert_offen");
    const dlMass = "(() => { const ks = [...document.querySelectorAll('.anhk')].filter(k => k.querySelector('img')); if (!ks.length) return false;       return ks.every(k => { const d = k.querySelector('.anhdl'), im = k.querySelector('img'); if (!d || !d.querySelector('svg')) return false; const rd = d.getBoundingClientRect(), ri = im.getBoundingClientRect();         return rd.width >= 30 && rd.height >= 30 && rd.left >= ri.left && rd.right <= ri.right + 1 && rd.top >= ri.top && rd.bottom <= ri.bottom && !/⬇/.test(d.textContent) && d.querySelector('svg').getBoundingClientRect().width >= 16; }); })()";
    pruefe("Download-Knopf: rund, mit Symbol, liegt auf der Vorschau (PC)", await ev(dlMass));
    pruefe("Download-Knopf: kein eigener Platz unter dem Namen (Kachel nur Bild + Name hoch)", await ev("[...document.querySelectorAll('.anhk')].filter(k => k.querySelector('img')).every(k => k.getBoundingClientRect().height < 125)"), await ev("[...document.querySelectorAll('.anhk')].map(k => Math.round(k.getBoundingClientRect().height)).join(',')"));
    await ev("document.querySelector('.anhk').scrollIntoView({block: 'center'})"); await warte(300);
    await foto("pc_anhang_download");
    await groesse(412, 800, true); await warte(500);
    await ev("document.querySelector('.anhaltkopf').scrollIntoView({block: 'start'})"); await warte(500);
    pruefe("Anhänge gruppiert: Handy 412 ohne waagerechte Scrollleiste", await ev("document.documentElement.scrollWidth <= innerWidth + 1"), await ev("document.documentElement.scrollWidth"));
    await foto("handy_anhang_gruppiert");
    pruefe("Download-Knopf: liegt auf der Vorschau (Handy 412)", await ev(dlMass));
    await ev("document.querySelector('.anhk').scrollIntoView({block: 'center'})"); await warte(300);
    await foto("handy_anhang_download");
    await groesse(1280, 800);
  }
  // ---------------- v2: Filter "KI arbeitet" statt "Jetzt: eins nach dem anderen"
  {
    await ev("document.querySelector('.zu-btn') && document.querySelector('.zu-btn').click()"); await warte(200);
    const st2 = () => { const d = new Date(); const z2 = (n) => String(n).padStart(2, "0"); return z2(d.getDate()) + "." + z2(d.getMonth() + 1) + ". " + z2(d.getHours()) + ":" + z2(d.getMinutes()); };
    // c0ffee (@KI): Anna schreibt eine Nachricht, die KI hat noch nicht geantwortet = die KI ist dran. a1b2c3 (@Anna) bleibt draussen.
    await ev(`(async () => { const r = await navigator.storage.getDirectory(); const fh = await r.getFileHandle("board.md"); const t = await (await fh.getFile()).text();
      const z = t.split("\\n"); const i = z.findIndex(x => x.includes("^c0ffee")); if (i < 0) return false; let j = i + 1; while (j < z.length && /^\\s/.test(z[j])) j++;
      z.splice(j, 0, "  Anna ${st2()} (Board, Notiz): Bitte auch die Rechnungen von 2025 ansehen."); const neu = z.join("\\n");
      const w = await fh.createWritable(); await w.write(neu); await w.close(); return neu !== t; })()`);
    await ev("location.reload()"); await warte(600); await bis("document.readyState === 'complete' && document.querySelectorAll('#chips .chip').length > 3");
    await foto("pc_ki_vorher");
    pruefe("KI-Filter: Knopf mit Zähler 1 (c0ffee)", await ev("[...document.querySelectorAll('#chips .chip')].some(x => /KI arbeitet\\s*1$/.test(x.textContent.trim()))"), await ev("[...document.querySelectorAll('#chips .chip')].map(x => x.textContent.trim()).join('|')"));
    await klick(".kichip"); await warte(300);
    const sichtbar = await ev("[...document.querySelectorAll('.karte')].map(k => k.dataset.id).join(',')");
    pruefe("KI-Filter: zeigt nur c0ffee, keine Anna-Karten", sichtbar === "c0ffee", sichtbar);
    await foto("pc_ki_filter");
    await groesse(412, 800, true); await warte(500);
    pruefe("KI-Filter Handy 412: Filter an, ohne waagerechte Scrollleiste", await ev("document.documentElement.scrollWidth <= innerWidth + 1 && [...document.querySelectorAll('.karte')].map(k => k.dataset.id).join(',') === 'c0ffee'"));
    await foto("handy_ki_filter");
    await klick(".kichip"); await warte(300);
    pruefe("KI-Filter: nochmal tippen hebt ihn auf", await ev("document.querySelectorAll('.karte').length > 3"));
    await groesse(1280, 800);
  }
  // ---------------- v2: X im Suchfeld bleibt sichtbar und klickbar, auch ohne Fokus
  {
    await ev("document.querySelector('.zu-btn') && document.querySelector('.zu-btn').click()"); await warte(200);
    const xPruefen = "(() => { const x = document.getElementById('suchx'), s = document.getElementById('suche'); const r = x.getBoundingClientRect(), rs = s.getBoundingClientRect();"
      + " const mitte = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !x.hidden && r.width >= 32 && r.height >= 32 && r.right <= rs.right + 1 && r.left > rs.left && (mitte === x) && document.activeElement !== s; })()";
    pruefe("Suchfeld: leer = kein X", await ev("document.getElementById('suchx').hidden === true"));
    await foto("pc_suche_leer");
    await ev("(() => { const s = document.getElementById('suche'); s.focus(); s.value = 'Waschmaschine'; s.dispatchEvent(new Event('input')); s.blur(); })()"); await warte(200);
    pruefe("Suchfeld: X steht mit Text auch ohne Fokus, ist ≥ 32 px und liegt oben (PC)", await ev(xPruefen));
    await foto("pc_suche_x_ohne_fokus");
    await groesse(412, 800, true); await warte(500);
    pruefe("Suchfeld: X steht auch am Handy 412 ohne Fokus, ohne waagerechte Scrollleiste", await ev(xPruefen) && await ev("document.documentElement.scrollWidth <= innerWidth + 1"));
    await foto("handy_suche_x_ohne_fokus");
    await ev("document.getElementById('suchx').click()"); await warte(300);
    pruefe("Suchfeld: Klick auf X leert das Feld, die Suche und blendet das X aus", await ev("document.getElementById('suche').value === '' && document.getElementById('suchx').hidden && document.querySelectorAll('.karte').length > 3"));
    await ev("(() => { const s = document.getElementById('suche'); s.value = 'x'; s.dispatchEvent(new Event('input')); })()"); await warte(150);
    await ev("document.body.dispatchEvent(new KeyboardEvent('keydown', {key: 'Escape', bubbles: true}))"); await warte(150);
    pruefe("Suchfeld: Esc leert und blendet das X aus", await ev("document.getElementById('suche').value === '' && document.getElementById('suchx').hidden"));
    await groesse(1280, 800);
  }
  // ---------------- v2: Wecken (WARTET BIS erreicht) und Archiv in eigener Datei
  await ev("document.querySelector('.zu-btn') && document.querySelector('.zu-btn').click()"); await warte(300);
  await ev(`(async () => { const r = await navigator.storage.getDirectory(); const fh = await r.getFileHandle("board.md"); const t = await (await fh.getFile()).text();
    const neu = t.replace("## Erledigt\\n", "## Erledigt\\n- [x] Uralt erledigt #arbeit @Anna erledigt:2025-01-05 ^a0a001\\n")
      .replace("## Wartet auf\\n", "## Wartet auf\\n- [ ] Wartet auf den Saal #arbeit @Ben ^a0a002\\n  Stand 01.12.2025 10:00: WARTET BIS 02.12.2025: Antwort vom Saal\\n- [ ] Wartet noch #arbeit @Ben ^a0a003\\n  Stand 01.12.2025 10:00: WARTET BIS 02.12.2099: später\\n");
    const w = await fh.createWritable(); await w.write(neu); await w.close(); return true; })()`);
  const opfsText = (n) => ev(`(async () => { try { const r = await navigator.storage.getDirectory(); const teile = ${JSON.stringify(n)}.split("/"); let d = r;
    for (const x of teile.slice(0, -1)) d = await d.getDirectoryHandle(x); return await (await (await d.getFileHandle(teile.pop())).getFile()).text(); } catch (e) { return ""; } })()`);
  const abschnitt = (t, id) => { let s = ""; for (const z of t.split("\n")) { if (z.startsWith("## ")) s = z.slice(3); if (z.includes("^" + id)) return s; } return ""; };
  pruefe("Wecken (v2): WARTET BIS erreicht holt die Karte nach Offen, mit Notizzeile", await bis(`document.querySelector('#spalten .s-offen .karte[data-id="a0a002"]') !== null`, 12000));
  const nachWecken = await opfsText("board.md");
  pruefe("Wecken (v2): Datei trägt Offen und genau eine Zeile „Wieder offen“", abschnitt(nachWecken, "a0a002") === "Offen" && (nachWecken.match(/\(Board\): Wieder offen, WARTET BIS ist erreicht\./g) || []).length === 1, abschnitt(nachWecken, "a0a002"));
  pruefe("Wecken (v2): WARTET BIS in der Zukunft bleibt wartend", abschnitt(nachWecken, "a0a003") === "Wartet auf");
  await klick("#menuBtn"); await warte(200);
  pruefe("Archiv (v2): Menüpunkt „Archivieren“", await klickText("#menu button", "Archivieren")); await warte(1500);
  const nachArchiv = await opfsText("board.md"), archiv = await opfsText("anhaenge/board-Archiv.md");
  pruefe("Archiv (v2): alte Erledigte stehen in board-Archiv.md und nicht mehr im Board", !nachArchiv.includes("^a0a001") && !nachArchiv.includes("^aa11bb") && archiv.includes("^a0a001") && archiv.includes("^aa11bb") && /^## Erledigt$/m.test(archiv),
    archiv.slice(0, 300));
  pruefe("Archiv (v2): Verworfenes nach 30 Tagen unter ## Verworfen im Archiv, Offenes bleibt", abschnitt(archiv, "ee33ff") === "Verworfen" && !archiv.includes("^a0a002") && nachArchiv.includes("^a0a002"));
  // ---------------- v2: genannte Kartenkennungen sind Links
  await ev(`(async () => { const r = await navigator.storage.getDirectory(); const fh = await r.getFileHandle("board.md"); const t = await (await fh.getFile()).text();
    const neu = t.replace("## Offen\\n", "## Offen\\n- [ ] Verweis auf a0a002 und a0a003 #arbeit @Anna ^b1b1b1\\n  Anna 18.12. 10:00 (Board, Notiz): Siehe ^a0a001, dazu a0a003, aber nicht fe0099 und ^aaaaaa.\\n");
    const w = await fh.createWritable(); await w.write(neu); await w.close(); return true; })()`);
  pruefe("Kartenlink: Karte mit Verweisen erscheint", await bis(`document.querySelector('.karte[data-id="b1b1b1"]') !== null`, 12000));
  pruefe("Kartenlink: Kennungen im Titel der Liste sind Links (ohne ^, nur existierende; ^ im Titel liest das Format als Kennung der Karte)", await ev(`[...document.querySelectorAll('.karte[data-id="b1b1b1"] .ktext a.kartenlink')].map(a => a.dataset.kid).join() === 'a0a002,a0a003'`));
  await klick('.karte[data-id="b1b1b1"] .ktext a.kartenlink'); await warte(500);
  pruefe("Kartenlink: Tipp im Listentitel öffnet die genannte Karte, nicht die eigene", await ev("document.querySelector('.dtext') && document.querySelector('.dtext').textContent.startsWith('Wartet auf den Saal')"));
  await ev("document.querySelector('.zu-btn').click()"); await warte(200);
  await klick('.karte[data-id="b1b1b1"]'); await warte(500);
  pruefe("Kartenlink: im Titel und in der Notiz (Verlauf); ^ immer, ohne ^ nur bei vorhandener Karte", await ev(`(() => { const k = (sel) => [...document.querySelectorAll(sel + ' a.kartenlink')].map(a => a.dataset.kid).join();
    return k('.dtext') === 'a0a002,a0a003' && [k('.dnotiz'), k('.nstand')].some(x => x === 'a0a001,a0a003,aaaaaa') && document.querySelector('.panel').textContent.includes('fe0099'); })()`));
  await foto("pc_kartenlink");
  await ev(`[...document.querySelectorAll('.panel .dnotiz a.kartenlink, .panel .nstand a.kartenlink')].find(a => a.dataset.kid === 'a0a003').click()`); await warte(500);
  pruefe("Kartenlink: Tipp in der Notiz öffnet die Karte (Wartet noch)", await ev("document.querySelector('.dtext').textContent.startsWith('Wartet noch')"));
  await ev("document.querySelector('.zu-btn').click()"); await warte(200);
  await klick('.karte[data-id="b1b1b1"]'); await warte(400);
  await ev(`[...document.querySelectorAll('.panel a.kartenlink')].find(a => a.dataset.kid === 'a0a001').click()`); await warte(900);
  pruefe("Kartenlink: archivierte Karte öffnet sich aus dem Archiv, offen und nur lesend", await ev("[...document.querySelectorAll('.panel .archivkarte[open] summary')].some(s => s.textContent.includes('Uralt erledigt'))"));
  await foto("pc_kartenlink_archiv");
  await ev("document.querySelector('.zu-btn').click()"); await warte(200);
  await klick('.karte[data-id="b1b1b1"]'); await warte(400);
  await ev(`[...document.querySelectorAll('.panel a.kartenlink')].find(a => a.dataset.kid === 'aaaaaa').click()`); await warte(900);
  pruefe("Kartenlink: unbekannte Kennung meldet sich ehrlich als nicht gefunden", await ev("document.querySelector('.panel').textContent.includes('gibt es weder im Board noch im Archiv')"));
  await ev("document.querySelector('.zu-btn').click()"); await warte(200);
  await groesse(412, 800, true); await warte(400);
  await klick('.karte[data-id="b1b1b1"]'); await warte(500);
  pruefe("Handy: Kartenlinks im Titel, Antippfläche mindestens 24 px hoch, keine waagerechte Scrollleiste", await ev(`(() => { const a = document.querySelector('.panel .dtext a.kartenlink'); const r = a.getBoundingClientRect();
    return r.height >= 24 && document.documentElement.scrollWidth <= innerWidth + 1; })()`));
  await foto("handy_kartenlink");
  await ev("document.querySelector('.zu-btn').click()"); await warte(200);
  await groesse(1280, 800, false); await warte(300);
  await tippe("#suche", "Winterreifen"); await warte(400);
  pruefe("Archiv (v2): Suche bietet „Auch im Archiv suchen“", await klickText("#spalten .banner button", "Auch im Archiv suchen")); await warte(800);
  pruefe("Archiv (v2): Archivsuche zeigt den Treffer nur lesend", await ev("[...document.querySelectorAll('.panel .archivkarte summary')].some(s => s.textContent.includes('Winterreifen'))"));
  await foto("pc_archiv_suche");
  await ev("document.querySelector('.zu-btn') && document.querySelector('.zu-btn').click()"); await tippe("#suche", ""); await warte(300);
  await c("Page.setInterceptFileChooserDialog", {enabled: false});
  await c("Page.removeScriptToEvaluateOnNewDocument", {identifier: stubId});
  await ev("document.querySelector('.zu-btn') && document.querySelector('.zu-btn').click()"); await warte(200);

  // ---------------- Handy-Breite
  await groesse(390, 844, true); await farbe(false);
  await geh(dienstUrl);
  await bis("document.querySelectorAll('.karte').length >= 5");
  pruefe("Handy: Reiter oben, Projekte zugeklappt", await ev("(() => { const n = [...document.querySelectorAll('#chips .chip.nav')]; return n.length === 6 && new Set(n.map(x => Math.round(x.getBoundingClientRect().top))).size === 1 && getComputedStyle(document.getElementById('mehr')).display === 'none'; })()"));
  await klick(".chip.mehrknopf"); await warte(100); await klickText(".chip", "☻ Mir zugeteilt"); await warte(100); await klickText(".chip", "≡ Alle"); await warte(100);
  await klick(".chip.mehrknopf"); await warte(150);
  pruefe("Handy: „Filter ▾“ klappt die Projekte auf", await ev("(document.querySelector('.pchip') || {}).offsetParent !== null"));
  await klick(".chip.mehrknopf"); await warte(150);
  pruefe("Handy: keine waagerechte Scrollleiste", await ev("document.documentElement.scrollWidth <= innerWidth + 1"), await ev("document.documentElement.scrollWidth"));
  pruefe("Handy: Claude-Knopf sichtbar", await ev("!document.getElementById('claudeBtn').hidden && document.getElementById('claudeBtn').getBoundingClientRect().right <= innerWidth"));
  pruefe("Handy: Chat-Leiste unten, ohne waagerechten Rand, Liste bleibt erreichbar", await ev("(() => { const b = document.getElementById('chatbar').getBoundingClientRect(); const l = document.querySelector('.karte:last-of-type'); const hauptPad = parseFloat(getComputedStyle(document.querySelector('main')).paddingBottom); return b.height <= 70 && b.right <= innerWidth && b.left >= 0 && hauptPad >= b.height && document.documentElement.scrollWidth <= innerWidth + 1; })()"));
  await foto("handy_chat_ruhe");
  await scrollPruefen("Handy", true);
  await klappPruefen("handy");
  await ev("document.getElementById('chatText').focus()"); await ev(`(() => { const t = document.getElementById('chatText'); t.value = 'Bitte aus dieser Nachricht eine Karte machen, mit einem etwas längeren Text, der in zwei Zeilen läuft.'; t.dispatchEvent(new Event('input')); document.getElementById('chatKarte').click(); })()`); await warte(300);
  pruefe("Handy: Chat offen, Leiste höchstens 190 px hoch und ohne waagerechten Rand", await ev("(() => { const b = document.getElementById('chatbar').getBoundingClientRect(); return b.height <= 190 && b.width <= innerWidth && document.documentElement.scrollWidth <= innerWidth + 1; })()"));
  await foto("handy_chat_offen");
  await farbe(true); await warte(200); await foto("handy_chat_dunkel"); await farbe(false);
  await ev(`(() => { const t = document.getElementById('chatText'); t.value = ''; t.dispatchEvent(new Event('input')); document.getElementById('chatKarte').click(); document.activeElement.blur(); })()`); await warte(400);
  await klick("#claudeBtn"); await bis("document.querySelector('.panel textarea') !== null");
  pruefe("Handy: Kurz-Fenster ohne waagerechte Scrollleiste", await ev("document.documentElement.scrollWidth <= innerWidth + 1 && document.querySelector('.panel').scrollWidth <= document.querySelector('.panel').clientWidth + 1"));
  await foto("handy_kurz_hell");
  await farbe(true); await warte(200); await foto("handy_kurz_dunkel"); await farbe(false);
  await ev("document.querySelector('.zu-btn').click()"); await warte(200);
  await foto("handy_board_hell");
  await farbe(true); await warte(200); await foto("handy_board_dunkel"); await farbe(false);
  // Frage im Beispiel ist beantwortet; fuer das Handyfoto die Frage-Karte aus dem file://-Beispiel nehmen
  await geh(dateiUrl);
  await bis("document.querySelectorAll('.karte').length >= 5");
  await klick('.karte[data-id="d4e5f6"]'); await bis("document.querySelectorAll('.entliste .ent').length === 3");
  await foto("handy_detail_hell");
  await kompaktPruefen("handy", 130);
  await ev("document.querySelector('.zu-btn').click()"); await warte(200);
  await klick('.karte[data-id="beef01"]'); await bis("document.querySelector('.nbox textarea') !== null");
  pruefe("Handy zeigt bei Anhängen einen Hinweis statt nichts", await ev("/nur am PC in Chrome oder Edge/.test((document.querySelector('.anhaenge .hilfe') || {}).textContent || '')"));
  pruefe("Handy: Notizfeld ohne waagerechte Scrollleiste", await ev("document.querySelector('.panel').scrollWidth <= document.querySelector('.panel').clientWidth + 1"));
  await ev("document.querySelector('.nbox').scrollIntoView({block: 'center'})"); await warte(150);
  await foto("handy_notiz_hell");
  await farbe(true); await warte(200); await foto("handy_notiz_dunkel"); await farbe(false);
  await ev("document.querySelector('.zu-btn').click()"); await warte(200);
  await klick('.karte[data-id="d4e5f6"]'); await bis("document.querySelectorAll('.entliste .ent').length === 3");
  await farbe(true); await warte(200); await foto("handy_detail_dunkel"); await farbe(false);
  await ev("document.querySelector('.zu-btn').click()"); await warte(200);
  await klick('.karte[data-id="d4e5f6"]'); await bis("document.querySelector('.panel.feld') !== null");
  pruefe("Handy: Seitenfeld füllt den Bildschirm", await ev("Math.round(document.querySelector('.panel.feld').getBoundingClientRect().width) === innerWidth"));
  await klick(".zurueckb"); await warte(300);
  pruefe("Handy: „‹ Liste“ führt zurück", await ev("document.getElementById('ebene').hidden"));
  pruefe("Leiste ohne eigene Reiter Wartet und Erledigt", await ev("![...document.querySelectorAll('#chips .chip')].some(c => /^(⏳|✓) /.test(c.textContent))"));
  if (!(await ev("document.querySelector('.klapp:has(.s-erledigt)').classList.contains('offen')"))) { await klick(".klapp:has(.s-erledigt) .klappkopf"); await warte(150); }
  pruefe("Handy: Abschnitt „Erledigt“ zeigt erledigte Karten", await ev("[...document.querySelectorAll('#spalten .karte.zu')].filter(k => k.offsetParent).length >= 2"));
  await geh("file:///" + path.join(WURZEL, VERSION, "handy.html").replace(/\\/g, "/"));
  await foto("handy_vpn_seite");

  // ---------------- Sprache Englisch (v2)
  if (VERSION !== "v1") {
    const DE_REST = `(() => { const r = new Set(); const g = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      for (let n = g.nextNode(); n; n = g.nextNode()) { const p = n.parentElement; if (!p || p.closest('[translate="no"], textarea, script, style, [hidden]') || !p.getClientRects().length) continue;
        const t = n.nodeValue.trim(); if (/[äöüßÄÖÜ]|\\b(und|oder|nicht|mit|für|bitte|noch|alle|Aufgabe|Datei|Notiz|Frage|Stand|neu|Tage?|seit|ab|allein|ja|nein|Frist|Dann)\\b/.test(t)) r.add(t.slice(0, 70)); }
      for (const e of document.querySelectorAll('[title],[placeholder],[aria-label]')) { if (e.closest('[translate="no"]') || e.matches('[data-id], [role=dialog]')) continue;
        for (const a of ['title','placeholder','aria-label']) { const v = e.getAttribute(a); if (v && /[äöüßÄÖÜ]|\\b(und|oder|nicht|mit|für|bitte|Aufgabe|Datei|Notiz)\\b/.test(v)) r.add(a + ': ' + v.slice(0, 60)); } }
      return [...r]; })()`;
    await groesse(1280, 800);
    await geh(dateiUrl); await ev("localStorage.removeItem('bm.ich')");
    await ev("localStorage.setItem('bm.sprache', JSON.stringify('en'))"); await geh(dateiUrl); await warte(300);
    await ev("localStorage.setItem('bm.ich', JSON.stringify('Anna')); localStorage.setItem('bm.sprache', JSON.stringify(localStorage.getItem('bm.sprache') ? JSON.parse(localStorage.getItem('bm.sprache')) : 'de'))"); await geh(dateiUrl);
    await bis("document.querySelectorAll('.karte').length >= 7"); await warte(300);
    const rest = [];
    rest.push(...await ev(DE_REST));
    pruefe("EN: Board ohne deutsche Oberflächentexte", rest.length === 0, rest.join(" | "));
    pruefe("EN: Karteninhalte bleiben unübersetzt", await ev("[...document.querySelectorAll('.karte .ktext')].some(k => /Winterreifen/.test(k.textContent))"));
    await foto("pc_board_en");
    await klick('.karte[data-id="d4e5f6"]'); await bis("document.querySelectorAll('.entliste .ent').length === 3"); await warte(200);
    const restD = await ev(DE_REST);
    pruefe("EN: Detail ohne deutsche Oberflächentexte", restD.length === 0, restD.join(" | "));
    await foto("pc_detail_en");
    await ev("document.querySelector('.zu-btn').click()"); await warte(200);
    await ev("document.getElementById('menuBtn').click()"); await warte(150);
    const restM = await ev(DE_REST);
    pruefe("EN: Menü ohne deutsche Oberflächentexte", restM.length === 0, restM.join(" | "));
    await foto("pc_menu_en");
    await klickText("#menu button", "Close board"); await warte(400);
    pruefe("EN: Startseite englisch", await ev("document.documentElement.lang === 'en' && !document.querySelector('.lead[data-sprache=en]').hidden && document.querySelector('.lead[data-sprache=de]').hidden && /your own Markdown file/.test(document.body.innerText)"));
    const restS = await ev(DE_REST);
    pruefe("EN: Startseite ohne deutsche Oberflächentexte", restS.length === 0, restS.join(" | "));
    await foto("pc_start_en");
    await klick("#beispielBtn"); await bis("document.querySelectorAll('.karte').length >= 7"); await warte(200);
    await ev("document.getElementById('menuBtn').click()"); await warte(150);
    await ev("[...document.querySelectorAll('.sprachwahl button')].find(b => b.textContent === 'Deutsch').click()"); await warte(300);
    pruefe("EN→DE: zurück auf Deutsch ohne Neuladen", await ev("document.documentElement.lang === 'de' && [...document.querySelectorAll('.chip')].some(c => c.textContent.startsWith('❓ Für Dich'))"));
    await ev("document.body.dispatchEvent(new KeyboardEvent('keydown', {key: 'Escape', bubbles: true}))");
    await ev("localStorage.setItem('bm.sprache', JSON.stringify('en'))");
    await groesse(390, 844); await geh(dateiUrl); await bis("document.querySelectorAll('.karte').length >= 1"); await warte(300);
    await foto("handy_board_en");
    await farbe(true); await warte(200); await foto("handy_board_en_dunkel"); await farbe(false);
    await ev("localStorage.setItem('bm.sprache', JSON.stringify('de'))");
  }

  // ---------------- Filterleiste: Neu, Für Dich, KI arbeitet, Fokus, Filter ohne seitliches Scrollen
  if (VERSION !== "v1") {
    const PORT_L = 8794, lUrl = "http://127.0.0.1:" + PORT_L + "/", lBoard = path.join(TMP, "leiste.md");
    const tag = (n) => { const d = new Date(Date.now() + n * 86400000); return d.getFullYear() + "-" + zwei(d.getMonth() + 1) + "-" + zwei(d.getDate()); };
    const LANG = "haushaltundgartenundverein";
    fs.writeFileSync(lBoard, ["# Leiste", "", "Namen: Anna, Ben, KI", "Projekte: " + LANG + ", garten, arbeit", "Quest: Haus (garten)", "", "## Offen",
      "- [ ] Mein Stück #" + LANG + " @Anna aufwand:u30m seit:2026-11-01 ^aaa111",
      "- [ ] Bens Stück #garten @Ben aufwand:u5m seit:2026-11-02 ^bbb222",
      "- [ ] Mit Frist #arbeit @Ben frist:" + tag(2) + " seit:2026-11-03 ^ccc333",
      "- [ ] Von der KI #arbeit @KI allein:ja seit:2026-11-04 ^ddd444",
      "", "## Erledigt", "- [x] Heute geschafft #arbeit @Ben seit:2026-11-05 erledigt:" + tag(0) + " ^eee555", ""].join("\n"));
    const ld = spawn("python", [path.join(WURZEL, VERSION, "board_lokal.py"), "--datei", lBoard, "--port", String(PORT_L)], {stdio: "ignore"});
    eigene.push(lUrl);
    for (let i = 0; i < 40; i++) { try { await fetch(lUrl); break; } catch (e) { await warte(150); } }
    const MASS = "(() => { const l = document.getElementById('chips'), lr = l.getBoundingClientRect(), k = [...l.querySelectorAll('.chip')].filter(x => x.offsetParent); return {" +
      "passt: l.scrollWidth <= l.clientWidth && document.documentElement.scrollWidth <= innerWidth && k.every(x => { const r = x.getBoundingClientRect(); return r.left >= lr.left - 0.5 && r.right <= lr.right + 0.5 && r.right <= innerWidth; })," +
      "ganz: k.every(x => x.scrollWidth <= x.clientWidth + 1 && x.querySelector('.nl').getBoundingClientRect().right <= x.getBoundingClientRect().right)," +
      "zeilen: new Set(k.map(x => Math.round(x.getBoundingClientRect().top))).size, hoehe: Math.min(...k.map(x => x.getBoundingClientRect().height))," +
      "texte: k.map(x => x.querySelector('.nl').textContent.trim()).join('|'), maße: l.scrollWidth + '/' + l.clientWidth}; })()";
    const SOLL = {de: "Neu|Alle|Für Dich|KI arbeitet|Fokus|Filter ▾", en: "New|All|For you|AI at work|Focus|Filter ▾"};
    const setze = async (sp, ich) => {
      await ev("localStorage.setItem('bm.sprache', JSON.stringify('" + sp + "')); " + (ich ? "localStorage.setItem('bm.ich', JSON.stringify('Anna'))" : "localStorage.removeItem('bm.ich')"));
      await geh(lUrl); await bis("document.querySelectorAll('#chips .chip').length >= 5");
    };
    await groesse(390, 844, true); await geh(lUrl);
    for (const [w, h] of [[360, 740], [390, 844]]) for (const sp of ["de", "en"]) {
      await groesse(w, h, true); await setze(sp, true);
      const n = "Leiste " + w + " px " + sp + ": ";
      let m = await ev(MASS);
      pruefe(n + "Reihenfolge", m.texte === SOLL[sp], m.texte);
      pruefe(n + "eine Zeile, ohne seitliches Scrollen, Beschriftungen ganz, Tippfläche ab 40 px", m.passt && m.ganz && m.zeilen === 1 && m.hoehe >= 40, JSON.stringify(m));
      await ev("document.querySelectorAll('#chips .chip b').forEach((b, i) => { b.textContent = ['128', '456', '139', '112', '999'][i] || b.textContent; })");
      m = await ev(MASS);
      pruefe(n + "passt auch mit dreistelligen Zahlen", m.passt && m.ganz && m.zeilen === 1, JSON.stringify(m));
      await setze(sp, true);
      await klick(".chip.mehrknopf"); await warte(100);
      await klickText(".pchip", LANG); await warte(150);
      m = await ev(MASS);
      pruefe(n + "passt auch mit langem Projektfilter, Filter markiert", m.passt && m.ganz && m.zeilen === 1 && await ev("document.querySelector('.mehrknopf').classList.contains('an')"), JSON.stringify(m));
      await foto("handy_leiste_" + w + "_" + sp);
    }
    // alle bisherigen Filter über „Filter“ erreichbar
    const ids = () => ev("[...document.querySelectorAll('#spalten .karte')].filter(k => k.offsetParent && !k.classList.contains('zu')).map(k => k.dataset.id).sort().join()");
    const sichtbar = (sel, text) => ev(`[...document.querySelectorAll(${JSON.stringify(sel)})].some(x => x.textContent.trim().startsWith(${JSON.stringify(text)}) && x.getClientRects().length > 0)`);
    const markiert = () => ev("document.querySelector('.mehrknopf').classList.contains('an')");
    const auf = async () => { if (!(await ev("document.getElementById('kopf').classList.contains('auf')"))) await klick(".chip.mehrknopf"); await warte(100); };
    const weitere = async () => { await auf(); await ev("document.getElementById('filterbox').open = true"); await warte(50); };
    await groesse(360, 740, true); await setze("de", true);
    const alle = await ids();
    pruefe("Filter: ohne Auswahl nicht markiert, Inhalt zugeklappt", !(await markiert()) && !(await sichtbar(".chip", "☻ Mir zugeteilt")) && !(await sichtbar(".pchip", "garten")), alle);
    const weg = async (name, vorbereiten, sel, text, soll) => {
      await vorbereiten();
      const da = await sichtbar(sel, text);
      await klickText(sel, text); await warte(150);
      const ist = await ids(), an = await markiert();
      pruefe("Filter: " + name + " erreichbar und wirkt", da && an && (soll === null ? true : ist === soll), "sichtbar " + da + ", markiert " + an + ", Karten " + ist);
      await setze("de", true);
    };
    await weg("Mir zugeteilt", auf, "#ichchips .chip", "☻ Mir zugeteilt", "aaa111");
    await weg("Projekt", auf, ".pchip", "garten", "bbb222");
    await weg("Quest", auf, ".qchip", "◆ Haus", "bbb222");
    await weg("Frist", weitere, "#fchips .chip", "Frist", "ccc333");
    await weg("Heute", weitere, "#fchips .chip", "✓ Heute", null);
    await weg("Angefasst", weitere, "#fchips .chip", "↕ Angefasst", null);
    await weg("Person", weitere, "#fchips .perschip", "BBen", "bbb222,ccc333");
    await weg("Aufwand", weitere, "#aufwand .afw", "≤ 5 Min", "bbb222");
    await auf(); await klickText("#ichchips .chip", "☻ Mir zugeteilt"); await warte(100);
    await klickText("#chips .chip", "≡ Alle"); await warte(150);
    pruefe("Filter: „Alle“ setzt wieder auf alles zurück", !(await markiert()) && await ids() === alle);
    await setze("de", false);
    await auf();
    pruefe("Filter: ohne Namen steht „Wer bist Du?“ hinter „Filter“", await sichtbar("#ichchips .chip", "☻ Wer bist Du?") && (await ev(MASS)).passt);
    await groesse(1280, 800); await setze("de", true);
    pruefe("Leiste PC: gleiche Reihenfolge links, „Mir zugeteilt“ und Projekte ohne Aufklappen sichtbar", (await ev(MASS)).texte === "Neu|Alle|Für Dich|KI arbeitet|Fokus" && await sichtbar("#ichchips .chip", "☻ Mir zugeteilt") && await sichtbar(".pchip", "garten"));
    ld.kill();
  }

  // ---------------- Auswertung Konsole, CSP, Netz
  const fehler = ereignisse.filter(e => (e.method === "Runtime.exceptionThrown") || (e.method === "Log.entryAdded" && e.params.entry.level === "error")
    || (e.method === "Runtime.consoleAPICalled" && e.params.type === "error"));
  pruefe("Keine Konsolenfehler und keine CSP-Verstöße", !fehler.length, JSON.stringify(fehler.map(e => e.params.entry ? e.params.entry.text : e.params.exceptionDetails ? e.params.exceptionDetails.text : e.params.args)).slice(0, 600));
  const fremd = ereignisse.filter(e => e.method === "Network.requestWillBeSent").map(e => e.params.request.url)
    .filter(u => !u.startsWith("file:") && !u.startsWith("data:") && !u.startsWith("blob:") && !u.startsWith("about:") && !u.startsWith(dienstUrl) && u !== statikUrl && !eigene.some(x => u.startsWith(x)));
  pruefe("Keine Netzanfragen außer Datei und eigenem Dienst", !fremd.length, fremd.join(", "));

  // ---------------- Nutzung der KIs (board_dienst.py, [nutzung]): ruhige Anzeige am Fuß der Leiste, Prognose, Sparmodus
  {
    const jetztS = Math.floor(Date.now() / 1000), stand = path.join(TMP, "ratelimit_stand.json"), toml = path.join(TMP, "nutzung.toml"), PORT_N = 8807;
    const SPAR = path.join(TMP, "spar.json"), ZUST = path.join(TMP, "zustand_n"), fw = (p) => p.replace(/\\/g, "/");
    const schreibe = (alterMin) => fs.writeFileSync(stand, JSON.stringify({gemessen_epoch: jetztS - alterMin * 60, five_hour: {prozent: 17, resets_at: jetztS + 3 * 3600}, seven_day: {prozent: 76, resets_at: jetztS + 2 * 86400}}));
    schreibe(5);
    fs.mkdirSync(ZUST, {recursive: true});
    fs.writeFileSync(path.join(ZUST, "nutzung_verlauf.json"), JSON.stringify([[jetztS - 35 * 60, 2, jetztS + 3 * 3600, 76, jetztS + 2 * 86400]]));   // 5 Std: 2 % -> 17 % in 30 Min, wäre vor dem Reset voll; Woche: gleichbleibend 76 %
    fs.writeFileSync(toml, ['datei = "' + fw(BOARD) + '"', "port = " + PORT_N, 'personen = ["Anna", "Ben"]', 'zustand = "' + fw(ZUST) + '"',
      "[nutzung]", 'claude = "' + fw(stand) + '"', 'sparmodus = "' + fw(SPAR) + '"', ""].join("\n"));
    const nd = spawn("python", [path.join(WURZEL, "werkzeuge", "board_dienst.py"), "--einstellungen", toml], {stdio: "ignore"});
    const nUrl = "http://127.0.0.1:" + PORT_N + "/";
    let da = false;
    for (let i = 0; i < 50 && !da; i++) { await warte(200); try { da = (await fetch(nUrl + "nutzung")).ok; } catch (e) { /* noch nicht */ } }
    pruefe("Nutzung: Dienst liefert /nutzung", da);
    if (da) {
      const roh = await (await fetch(nUrl + "nutzung")).json(), z5 = roh.quellen[0].zeilen[0], z7 = roh.quellen[0].zeilen[1];
      pruefe("Nutzung: Prognose 5 Std = voll vor dem Reset, Woche reicht bis Reset", typeof z5.voll === "number" && z5.voll < jetztS + 3 * 3600 && /^voll ca\./.test(z5.prognose) && z7.voll === null && /reicht bis Reset/.test(z7.prognose), JSON.stringify([z5, z7]));
      pruefe("Nutzung: Sparmodus ohne Herkunft (Origin) wird abgelehnt, Datei bleibt aus", (await fetch(nUrl + "sparmodus", {method: "POST", body: JSON.stringify({an: true, wege: ["modell"]})})).status === 403 && !fs.existsSync(SPAR));
      await groesse(1280, 800, false); await geh(nUrl); await bis("document.getElementById('nutzBtn') && !document.getElementById('nutzBtn').hidden");
      pruefe("Nutzung: Panel ist zu, Knopf oben zeigt beide Claude-Fenster mit Sollmarker", await ev("(() => { const b = document.getElementById('nutzBtn'), x = document.getElementById('nutzbox'); return x.hidden && b.getAttribute('aria-expanded') === 'false' && b.querySelectorAll('.nm').length === 2 && b.querySelectorAll('.nmb b.soll').length === 2 && /17 %/.test(b.innerText) && /76 %/.test(b.innerText); })()"), await ev("document.getElementById('nutzBtn').innerText"));
      const mk = await ev("[...document.querySelectorAll('#nutzBtn .nmb b.soll')].map(m => parseFloat(m.style.left))");
      pruefe("Nutzung: Sollmarker 5 Std = 40 % (3 von 5 Std übrig), Woche = 71 % (2 von 7 Tagen übrig)", Math.abs(mk[0] - 40) <= 1.5 && Math.abs(mk[1] - 71.4) <= 1.5, JSON.stringify(mk));
      pruefe("Nutzung: Woche 76 % über Soll 71 % gelb, 5 Std (Prognose voll vor Reset) rot, Knopf rot", await ev("(() => { const n = document.querySelectorAll('#nutzBtn .nm'); return n[1].classList.contains('hoch') && n[0].classList.contains('voll') && document.getElementById('nutzBtn').classList.contains('voll'); })()"));
      pruefe("Nutzung: Knopf sitzt zwischen Titel und Menü", await ev("(() => { const t = document.getElementById('titel').getBoundingClientRect(), b = document.getElementById('nutzBtn').getBoundingClientRect(), m = document.getElementById('menuBtn').getBoundingClientRect(); return b.width > 60 && (b.top < t.bottom + 2 ? b.left >= t.right - 2 && b.right <= m.left + 2 || m.right <= b.left + 2 : b.top >= t.top); })()"));
      await ev("document.getElementById('nutzBtn').click()"); await warte(150);
      const sicht = await ev("(() => { const b = document.querySelector('#nutzbox'); return {t: b.innerText.replace(/\\s+/g, ' '), ph: [...b.querySelectorAll('.nutzbalken i')].map(i => i.style.width)}; })()");
      pruefe("Nutzung (PC): 5 Std 17 %, Woche 76 %, je mit Rücksetzzeit", /Claude/.test(sicht.t) && /(5 Std|5 h) 17 %/.test(sicht.t) && /(Woche|Week) 76 %/.test(sicht.t) && (sicht.t.match(/(bis|until) /g) || []).length >= 2 && sicht.ph.join() === "17%,76%" && /(Soll jetzt|Target now) 40 %/.test(sicht.t) && /(Soll jetzt|Target now) 71 %/.test(sicht.t) && /5 % (über Soll|over target)/.test(sicht.t) && (await ev("document.querySelectorAll('#nutzbox b.soll').length")) === 2, JSON.stringify(sicht));
      pruefe("Nutzung (PC): Prognose „voll ca.“ beim 5-Stunden-Fenster, Woche reicht bis Reset", /(voll ca\.|full about) \d\d:\d\d/.test(sicht.t) && /(reicht bis Reset|lasts until reset)/.test(sicht.t), sicht.t);
      pruefe("Nutzung: Sparmodus ist zu Beginn aus (kein ⚡ im Knopf)", await ev("!document.getElementById('nutzBtn').classList.contains('spar') && !document.querySelector('#nutzBtn .nsp')"));
      await ev("document.querySelector('#nutzbox details.spar summary').click()"); await warte(150);
      await foto("pc_nutzung");
      await ev("document.querySelector('#nutzbox .sparknopf').click()");
      pruefe("Sparmodus: Nutzung-Knopf zeigt ⚡ und Reset-Zeit im Tooltip, wenn an", await bis("document.getElementById('nutzBtn').classList.contains('spar') && !!document.querySelector('#nutzBtn .nsp') && /(bis|until)/.test(document.getElementById('nutzBtn').title)", 6000), await ev("document.getElementById('nutzBtn').title"));
      const sp = fs.existsSync(SPAR) ? JSON.parse(fs.readFileSync(SPAR, "utf8")) : {};
      pruefe("Sparmodus: schreibt nur sparmodus.json (an, drei Wege, bis = Reset des 5-Std-Fensters)", sp.an === true && sp.wege.join() === "zurueckstellen,modell,effort" && sp.bis === jetztS + 3 * 3600, JSON.stringify(sp));
      await foto("pc_sparmodus_an");
      await groesse(412, 800, true); await warte(400);
      pruefe("Nutzung/Sparmodus (Handy 412): Knopf in Zeile 1 zwischen Titel und Menü, keine waagerechte Scrollleiste", await ev("(() => { const t = document.getElementById('titel').getBoundingClientRect(), b = document.getElementById('nutzBtn').getBoundingClientRect(), m = document.getElementById('menuBtn').getBoundingClientRect(); return !document.getElementById('nutzBtn').hidden && b.left >= t.right - 2 && b.right <= m.left + 2 && Math.abs((b.top + b.bottom) / 2 - (t.top + t.bottom) / 2) < 30 && document.documentElement.scrollWidth <= innerWidth; })()"), await ev("JSON.stringify(['titel','nutzBtn','menuBtn'].map(i => { const r = document.getElementById(i).getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top), Math.round(r.right), Math.round(r.bottom)]; }))"));
      await foto("handy_sparmodus_an");
      for (const w of [360, 390]) for (const sp of ["de", "en"]) {
        await ev("localStorage.setItem('bm.sprache', JSON.stringify('" + sp + "'))"); await groesse(w, 800, true); await geh(nUrl);
        await bis("!document.getElementById('nutzBtn').hidden", 6000);
        const r = await ev("JSON.stringify([...document.querySelectorAll('.kopf > *')].filter(x => x.getClientRects().length).map(x => { const b = x.getBoundingClientRect(); return [x.id, Math.round(b.top + b.height / 2), Math.round(b.left), Math.round(b.right)]; }))"), l = JSON.parse(r);
        pruefe("Kopfzeile " + w + " px " + sp + ": Titel, Nutzung, „+“ und Menü in einer Zeile, nichts ragt hinaus", ["titel", "nutzBtn", "neuBtn", "menuBtn"].every(i => l.some(x => x[0] === i)) && Math.max(...l.map(x => x[1])) - Math.min(...l.map(x => x[1])) <= 4 && l.every(x => x[2] >= 0 && x[3] <= w), r);
        pruefe("Kopfzeile " + w + " px " + sp + ": Nutzungsanzeige (mit ⚡) bleibt in ihrem Knopf", await ev("(() => { const k = document.getElementById('nutzBtn'), r = k.getBoundingClientRect(); return !!k.querySelector('.nsp') && [...k.querySelectorAll('*')].filter(x => x.getClientRects().length).every(x => { const b = x.getBoundingClientRect(); return b.right <= r.right && b.left >= r.left; }); })()"));
        await foto("kopf_nutzung_" + w + "_" + sp);
      }
      await ev("localStorage.setItem('bm.sprache', JSON.stringify('de'))"); await groesse(412, 800, true); await geh(nUrl); await bis("!document.getElementById('nutzBtn').hidden", 6000);
      await ev("document.getElementById('nutzbox').hidden && document.getElementById('nutzBtn').click()");
      pruefe("Nutzung (Handy 412): Tippen auf den Knopf klappt das Panel zu und wieder auf", await ev("(document.getElementById('nutzBtn').click(), document.getElementById('nutzbox').hidden && document.getElementById('nutzBtn').getAttribute('aria-expanded') === 'false')") && (await ev("(document.getElementById('nutzBtn').click(), !document.getElementById('nutzbox').hidden && document.getElementById('nutzBtn').getAttribute('aria-expanded') === 'true')")));
      await warte(300);
      await foto("handy_nutzung");
      await ev("document.querySelector('#nutzbox .sparknopf').click()");
      pruefe("Sparmodus: beenden schreibt an=false und nimmt das ⚡ weg", await bis("!document.getElementById('nutzBtn').classList.contains('spar')", 6000) && JSON.parse(fs.readFileSync(SPAR, "utf8")).an === false);
      await groesse(1280, 800, false);
      schreibe(60);
      const alt = await (await fetch(nUrl + "nutzung")).json();
      const qa = alt.quellen[0];
      pruefe("Nutzung: Messwert älter als 45 Min bleibt mit Messzeit sichtbar, als alt markiert, ohne Prognose", qa.bekannt === true && qa.alt === true && qa.gemessen === jetztS - 3600 && qa.alter_min >= 60 && qa.alter_min <= 65 && qa.zeilen.map(z => z.prozent).join() === "17,76" && qa.zeilen.every(z => !z.prognose), JSON.stringify(qa));
      const uhr = (s) => new Date(s * 1000).toTimeString().slice(0, 5);
      await geh(nUrl); await bis("!document.getElementById('nutzBtn').hidden", 6000);
      const ak = await ev("document.getElementById('nutzBtn').innerText");
      pruefe("Nutzung (alt): Knopf zeigt 17 %, 76 % und „Stand“ mit Uhrzeit der Messung, ohne Sollmarker", /17 %/.test(ak) && /76 %/.test(ak) && ak.includes("Stand ") && ak.includes(uhr(jetztS - 3600)) && await ev("[...document.querySelectorAll('#nutzBtn b.soll')].every(m => m.hidden)"), ak);
      await ev("document.getElementById('nutzbox').hidden && document.getElementById('nutzBtn').click()"); await warte(150);
      const ab = await ev("document.getElementById('nutzbox').innerText.replace(/\\s+/g, ' ')");
      pruefe("Nutzung (alt): Panel nennt Stand und Werte, kein Soll, kein „unbekannt“", ab.includes("Stand ") && ab.includes(uhr(jetztS - 3600)) && /17 %/.test(ab) && !/Soll jetzt|unbekannt|Prognose/.test(ab), ab);
      await foto("pc_nutzung_alt");
      for (const w of [360, 412]) for (const sp of ["de", "en"]) {
        await ev("localStorage.setItem('bm.sprache', JSON.stringify('" + sp + "'))"); await groesse(w, 800, true); schreibe(20 * 60); await geh(nUrl); await bis("!document.getElementById('nutzBtn').hidden", 6000);
        pruefe("Nutzung (alt, " + w + " px " + sp + "): Stand mit Datum passt in den Knopf, Kopf bleibt einzeilig", await ev("(() => { const k = document.getElementById('nutzBtn'), r = k.getBoundingClientRect(), s = k.querySelector('.nmstand'), g = document.createRange(); g.selectNodeContents(s); const b = g.getBoundingClientRect(), m = document.getElementById('menuBtn').getBoundingClientRect(); return /^" + (sp === "de" ? "Stand" : "As of") + " /.test(s.innerText) && b.right <= r.right && b.left >= r.left && r.right <= m.left + 2 && r.height <= 50 && document.documentElement.scrollWidth <= innerWidth; })()"), await ev("(() => { const k = document.getElementById('nutzBtn'), r = k.getBoundingClientRect(); return k.innerText + ' ' + r.width + 'x' + r.height + ' ' + k.title; })()"));
        await foto("kopf_nutzung_alt_" + w + "_" + sp);
      }
      await ev("localStorage.setItem('bm.sprache', JSON.stringify('de'))"); await groesse(1280, 800, false);
      fs.writeFileSync(stand, JSON.stringify({gemessen_epoch: jetztS - 3 * 3600, five_hour: {prozent: 95, resets_at: jetztS - 3600}, seven_day: {prozent: 40, resets_at: jetztS + 86400}}));
      await geh(nUrl); await bis("!document.getElementById('nutzBtn').hidden", 6000); await ev("document.getElementById('nutzbox').hidden && document.getElementById('nutzBtn').click()"); await warte(150);
      const az = await ev("document.getElementById('nutzbox').innerText.replace(/\\s+/g, ' ')");
      pruefe("Nutzung (alt): zurückgesetztes 5-Std-Fenster zeigt 0 % und „zurückgesetzt“, Woche bleibt 40 %", /5 Std 0 % zurückgesetzt/.test(az) && /Woche 40 %/.test(az), az);
      pruefe("Sparmodus: ohne frischen Messwert (Reset unbekannt) kein Einschalten", await ev("fetch('sparmodus', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({an: true, wege: ['modell']})}).then(r => r.status)") === 400);
    }
    nd.kill();
  }

  // ---------------- Codex als zweite Quelle ([nutzung] codex = Ordner der Sitzungsdateien): nur Anzeige
  {
    const jetztS = Math.floor(Date.now() / 1000), dir = path.join(TMP, "codex_n"), tag = path.join(dir, "2026", "12", "27"), PORT_C = 8808;
    const stand = path.join(dir, "claude.json"), SPAR = path.join(dir, "spar.json"), ZUST = path.join(dir, "zustand"), fw = (p) => p.replace(/\\/g, "/");
    fs.mkdirSync(tag, {recursive: true});
    const claude = () => fs.writeFileSync(stand, JSON.stringify({gemessen_epoch: Math.floor(Date.now() / 1000) - 60, five_hour: {prozent: 3, resets_at: jetztS + 3 * 3600}, seven_day: {prozent: 23, resets_at: jetztS + 2 * 86400}}));
    const zeile = (vorS, p5, pw, r5, rw, id = "codex") => JSON.stringify({timestamp: new Date((jetztS - vorS) * 1000).toISOString(), type: "event_msg", payload: {type: "token_count", rate_limits: {limit_id: id,
      primary: {used_percent: p5, window_minutes: 300, resets_at: r5}, secondary: {used_percent: pw, window_minutes: 10080, resets_at: rw}}}}) + "\n";
    const inhalt = JSON.stringify({type: "response_item", payload: {content: "GEHEIMINHALT steht neben \"rate_limits\""}}) + "\n";
    const codex = (vorS, p5, r5 = jetztS + 4 * 3600) => fs.writeFileSync(path.join(tag, "rollout-a.jsonl"), inhalt + zeile(vorS + 100, 1, 1, r5, jetztS + 6 * 86400) + zeile(vorS, p5, 10, r5, jetztS + 6 * 86400) + zeile(vorS - 5, 88, 88, r5, r5, "anderes_limit"));
    claude(); codex(60, 62);
    fs.writeFileSync(path.join(tag, "rollout-b.jsonl"), inhalt);      // neuere Datei ohne Messwert: die ältere zählt
    const starte = async (name, port, ordner) => {
      const toml = path.join(dir, name + ".toml");
      fs.writeFileSync(toml, ['datei = "' + fw(BOARD) + '"', "port = " + port, 'personen = ["Anna"]', 'zustand = "' + fw(ZUST) + '"',
        "[nutzung]", 'claude = "' + fw(stand) + '"', 'codex = "' + fw(ordner) + '"', 'sparmodus = "' + fw(SPAR) + '"', ""].join("\n"));
      const d = spawn("python", [path.join(WURZEL, "werkzeuge", "board_dienst.py"), "--einstellungen", toml], {stdio: "ignore"});
      for (let i = 0; i < 50; i++) { await warte(200); try { if ((await fetch("http://127.0.0.1:" + port + "/nutzung")).ok) break; } catch (e) { /* noch nicht */ } }
      return d;
    };
    const cd = await starte("mit", PORT_C, dir), cUrl = "http://127.0.0.1:" + PORT_C + "/";
    const lies = async () => (await fetch(cUrl + "nutzung")).text();
    let t = await lies(), q = JSON.parse(t).quellen;
    pruefe("Codex: Dienst liefert Claude und Codex, jüngster Messwert, keine Sitzungsinhalte", q.map(x => x.name).join() === "Claude,Codex" && q[1].zeilen.map(z => z.label + " " + z.prozent).join() === "5 Std 62,Woche 10" && q[1].gemessen === jetztS - 60 && !/GEHEIM/.test(t), t);
    const passt = () => ev("(() => { const k = document.getElementById('nutzBtn'), r = k.getBoundingClientRect(), m = document.getElementById('menuBtn').getBoundingClientRect(), ti = document.getElementById('titel').getBoundingClientRect(); return b() && (innerWidth >= 600 || (r.right <= m.left + 2 && r.left >= ti.right - 2)) && r.height <= 50 && document.documentElement.scrollWidth <= innerWidth; function b() { return [...k.querySelectorAll('.nmkopf, .nmp, .nml, .nsp')].every(x => { const g = document.createRange(); g.selectNodeContents(x); const c = g.getBoundingClientRect(); return c.right <= r.right && c.left >= r.left && x.scrollWidth <= x.clientWidth + 1; }); } })()");
    const masse = () => ev("(() => { const k = document.getElementById('nutzBtn'), r = k.getBoundingClientRect(); return r.width + 'x' + r.height + ' ' + [...k.querySelectorAll('.nmkopf, .nmb')].map(x => x.textContent + '=' + Math.round(x.getBoundingClientRect().width) + '/' + x.scrollWidth).join(' '); })()");
    const zeige = async (w, h, sp = "de") => { await ev("localStorage.setItem('bm.sprache', JSON.stringify('" + sp + "'))"); await groesse(w, h, w < 600); await geh(cUrl); await bis("!document.getElementById('nutzBtn').hidden", 6000); };
    await ev("location.href = '" + cUrl + "'"); await warte(600);
    await zeige(1280, 800);
    pruefe("Codex (PC): Knopf mit beschrifteten Spalten Claude und Codex, vier Balken mit Sollmarker", await ev("(() => { const k = document.getElementById('nutzBtn'); return [...k.querySelectorAll('.nmkopf')].map(x => x.textContent).join() === 'Claude,Codex' && k.querySelectorAll('.nmb b.soll:not([hidden])').length === 4 && /3 %[\\s\\S]*62 %[\\s\\S]*23 %[\\s\\S]*10 %/.test(k.innerText); })()"), await ev("document.getElementById('nutzBtn').innerText"));
    await ev("document.getElementById('nutzbox').hidden && document.getElementById('nutzBtn').click()"); await warte(150);
    const pn = await ev("document.getElementById('nutzbox').innerText.replace(/\\s+/g, ' ')");
    pruefe("Codex (PC): eigene Gruppe im Panel mit Stand, Werten, Soll und Rücksetzzeit", /Codex Stand \d\d:\d\d 5 Std 62 % bis .*Soll jetzt 20 % · 42 % über Soll.*Woche 10 % bis .*Soll jetzt 14 %/.test(pn), pn);
    await foto("codex_pc");
    for (const w of [360, 412]) for (const sp of ["de", "en"]) {
      await zeige(w, 800, sp);
      pruefe("Codex (" + w + " px " + sp + "): Knopf bleibt in der Kopfzeile, nichts abgeschnitten", await passt(), await masse());
      await foto("codex_kopf_" + w + "_" + sp);
    }
    await zeige(412, 800); await ev("document.getElementById('nutzbox').hidden && document.getElementById('nutzBtn').click()"); await warte(300);
    await foto("codex_handy_panel");
    await farbe(true); await zeige(412, 800); await foto("codex_handy_dunkel"); await farbe(false);
    codex(3 * 3600, 62);
    t = await lies(); q = JSON.parse(t).quellen;
    pruefe("Codex (alt): Wert bleibt mit Messzeit stehen, Claude bleibt frisch", q[1].alt === true && q[1].zeilen[0].prozent === 62 && q[1].gemessen === jetztS - 3 * 3600 && q[0].alt === false, t);
    const uhr = new Date((jetztS - 3 * 3600) * 1000);
    for (const w of [360, 412, 1280]) {
      await zeige(w, 800);
      const kopf = await ev("[...document.querySelectorAll('#nutzBtn .nmkopf')].map(x => x.textContent).join('|')");
      const soll = uhr.toDateString() === new Date().toDateString() ? uhr.toTimeString().slice(0, 5) : String(uhr.getDate()).padStart(2, "0") + "." + String(uhr.getMonth() + 1).padStart(2, "0") + ".";
      pruefe("Codex (alt, " + w + " px): Spaltenkopf nennt die Messzeit, Sollmarker bleibt, alles passt", kopf === "Claude|Codex " + soll && await ev("document.querySelectorAll('#nutzBtn .nmb b.soll:not([hidden])').length === 4") && await passt(), kopf + " " + await masse());
      if (w === 412) await foto("codex_handy_alt");
    }
    codex(6 * 3600, 95, jetztS - 3600);
    q = JSON.parse(await lies()).quellen;
    pruefe("Codex: nach dem Rücksetzen 0 %", q[1].zeilen[0].prozent === 0 && q[1].zeilen[1].prozent === 10, JSON.stringify(q[1]));
    codex(60, 99);
    await lies();
    const sp = await fetch(cUrl + "sparmodus", {method: "POST", headers: {Origin: cUrl.slice(0, -1), "Content-Type": "application/json"}, body: JSON.stringify({an: true, wege: ["modell"]})});
    const spd = fs.existsSync(SPAR) ? JSON.parse(fs.readFileSync(SPAR, "utf8")) : {};
    const verlauf = JSON.parse(fs.readFileSync(path.join(ZUST, "nutzung_verlauf.json"), "utf8"));
    pruefe("Codex: fließt nicht in Sparmodus und Verlauf ein", sp.status === 200 && spd.bis === jetztS + 3 * 3600 && verlauf.every(v => v[1] === 3 && v[3] === 23), sp.status + " " + JSON.stringify([spd, verlauf]));
    cd.kill();
    fs.rmSync(SPAR, {force: true});
    const od = await starte("ohne", PORT_C + 1, path.join(dir, "gibt_es_nicht"));
    const o = JSON.parse(await (await fetch("http://127.0.0.1:" + (PORT_C + 1) + "/nutzung")).text());
    await groesse(1280, 800, false); await geh("http://127.0.0.1:" + (PORT_C + 1) + "/"); await bis("!document.getElementById('nutzBtn').hidden", 6000);
    pruefe("Codex: ohne Quelle keine Codex-Gruppe, Claude-Anzeige wie bisher", o.quellen.map(x => x.name).join() === "Claude" && await ev("(() => { const k = document.getElementById('nutzBtn'); return !k.querySelector('.nmgrid') && k.querySelectorAll('.nm').length === 2 && !/Codex/.test(document.getElementById('nutzbox').textContent); })()"));
    od.kill();
  }

  await cdp("Browser.close").catch(() => {});
  dienst.kill();
  ohneInbox.kill();
  statik.kill();
  await warte(500);
  try { fs.rmSync(TMP, {recursive: true, force: true}); } catch (e) { /* Profil evtl. noch gesperrt */ }
  const schlecht = ergebnisse.filter(e => !e[1]);
  console.log("\n" + (schlecht.length ? schlecht.length + " FEHLER" : "ALLES OK") + " (" + ergebnisse.length + " Prüfungen), Bilder in " + BILDER);
  process.exit(schlecht.length ? 1 : 0);
}
main().catch(e => { console.error(e); process.exit(2); });
