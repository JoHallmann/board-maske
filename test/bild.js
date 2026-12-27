// Knopf "Bild (Nano Banana)" je Karte: beide Wege (Skript mit Schluessel, sonst Kurznachricht), Eingabepruefung, Fehler,
// Doppelklick. Echtes Board und Bild-Skript sind Attrappen, es geht nichts ins Netz.
//   node test/bild.js [bilderordner]
"use strict";
const {profil} = require("./profil.js");
const {spawn} = require("child_process");
const fs = require("fs"), os = require("os"), path = require("path"), http = require("http");
const WURZEL = path.resolve(__dirname, "..");
const BILDER = path.resolve(process.argv[2] || path.join(os.tmpdir(), "bm_bilder"));
const PORT = 8851, PORT_ECHT = 8852, PORT_CDP = 9355;
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "bm_bild_"));
fs.mkdirSync(BILDER, {recursive: true});
const BROWSER = ["C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe", "C:/Program Files/Google/Chrome/Application/chrome.exe"].find(p => fs.existsSync(p));
const warte = (ms) => new Promise(r => setTimeout(r, ms));
const erg = [];
const pruefe = (n, ok, i) => { erg.push(!!ok); console.log((ok ? "ok    " : "FEHLT ") + n + (!ok && i !== undefined ? "  " + i : "")); };

const karte = (id, text, notiz) => ({id, text, projekt: "vault", wer: "anna", allein: false, ab: "", frist: "", seit: "2026-12-01", erledigt_am: "", verworfen_am: "",
  alle: "", aufwand: "", zuletzt: "", fokus: "", beschreibung: "", notiz, status: "Offen", anhaenge: [], fuer_dich: true});
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAFoAAACgCAIAAAADw+wqAAABPElEQVR4nO3SMRGAMAAEwSTiEBZNCEwFw6Fht/r65ue178FjvQs5/rwj5Ag5Qo6QI+QIOUKOkCPkCDlCjpAj5Ag5Qo6QI+QIOUKOkCPkCDlCjpAj5Ag5Qo6QI+QIOUKOkCPkCDlCjpAj5Ag5Qo6QI+QIOUKOkCPkCDlCjpAj5Ag5Qo6QI+QIOUKOkCPkCDlCjpAj5Ag5Qo6QI+QIOUKOkCPkCDlCjpAj5Ag5Qo6QI+QIOUKOkCPkCDlCjpAj5Ag5Qo6QI+QIOUKOkCPkCDlCjpAj5Ag5Qo6QI+QIOUKOkCPkCDlCjpAj5Ag5Qo6QI+QIOUKOkCPkCDlCjpAj5Ag5Qo6QI+QIOUKOkCPkCDlCjpAj5Ag5Qo6QI+QIOUKOkCPkCDlCjpAj5Ag5Qo6QI+QIOUKOkCPkCDlCjpBjfB0BdAK8RpUANAAAAABJRU5ErkJggg==", "base64");
const STAND = {eintraege: [karte("aaa111", "Plakat fürs Vereinsfest", ""), karte("bbb222", "Geheime Karte", ""), karte("ccc333", "Ohne Vorlage", "")],
  projekte: ["vault", "geheim"], quests: [], kurz: [], assistent: {laeuft: false}};
STAND.eintraege[0].anhaenge = [{n: 1, name: "vorlage.png", pfad: "aaa111/vorlage.png", art: "bild", groesse: PNG.length, zeit: "27.12. 10:00", von: "Anna", titel: ""}];
STAND.eintraege[1].projekt = "geheim";
const SKRIPT = `import json, os, sys, time
hier = os.path.dirname(os.path.abspath(__file__))
def lies(n):
    try: return open(os.path.join(hier, n), encoding="utf-8").read().strip()
    except OSError: return ""
if sys.argv[1] == "bereit":
    print(json.dumps({"bereit": lies("modus") != "ohne", "preise": {"1K": 0.06, "2K": 0.08, "4K": 0.14}, "monat": 0.12, "grenze": 5.0, "grund": "kein Schlüssel" if lies("modus") == "ohne" else ""}))
    sys.exit()
with open(os.path.join(hier, "aufrufe.jsonl"), "a", encoding="utf-8") as f:
    f.write(json.dumps({"argv": sys.argv[1:], "basis": os.environ.get("BOARD_BASIS_LOKAL"), "vorlage": [os.path.getsize(x[7:]) for x in sys.argv if x.startswith("--bild=")]}) + "\\n")
time.sleep(2)
if lies("modus") == "fehler": sys.exit("Das Guthaben bei Google ist leer (HTTP 402), nichts berechnet.")
`;
const AUFRUFE = [];
const echt = http.createServer((q, a) => {
  const teile = []; q.on("data", d => teile.push(d));
  q.on("end", () => {
    const b = Buffer.concat(teile).toString();
    let k = "{}";
    if (q.method === "GET" && q.url === "/api/daten") k = JSON.stringify(STAND);
    else if (q.method === "POST") { AUFRUFE.push({pfad: q.url, body: b.startsWith("{") ? JSON.parse(b) : b}); k = '{"ok": true}'; }
    else if (q.url === "/anhang/aaa111/1") { a.writeHead(200, {"Content-Type": "image/png", "Content-Length": PNG.length}); a.end(PNG); return; }
    else if (q.url.startsWith("/api/archiv")) k = '{"eintraege": []}';
    a.writeHead(200, {"Content-Type": "application/json", "Content-Length": Buffer.byteLength(k)}); a.end(k);
  });
}).listen(PORT_ECHT, "127.0.0.1");

let ws, nr = 0; const offen = new Map();
function cdp(method, params = {}, sessionId) { const id = ++nr; ws.send(JSON.stringify({id, method, params, sessionId})); return new Promise((ok, nein) => offen.set(id, {ok, nein, method})); }

async function main() {
  const modus = (m) => fs.writeFileSync(path.join(TMP, "modus"), m);
  const laeufe = () => fs.existsSync(path.join(TMP, "aufrufe.jsonl")) ? fs.readFileSync(path.join(TMP, "aufrufe.jsonl"), "utf8").trim().split("\n").map(z => JSON.parse(z)) : [];
  fs.writeFileSync(path.join(TMP, "skript.py"), SKRIPT); modus("mit");
  const toml = path.join(TMP, "board.toml");
  fs.writeFileSync(toml, ['datei = "board.md"', 'port = ' + PORT, 'personen = ["Anna"]', '[[ki]]', 'name = "Claude"', '[assistent]', 'name = "Assistent"',
    '[bausteine]', 'archivieren = false', 'wecker = false', 'waechter = false', '[quelle]', 'url = "http://127.0.0.1:' + PORT_ECHT + '"', '[bild]', 'skript = "skript.py"', 'sitzung_projekte = ["Geheim"]', ''].join("\n"));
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
  await c("Emulation.setDeviceMetricsOverride", {width: 412, height: 844, deviceScaleFactor: 1, mobile: true});
  await c("Page.navigate", {url: "http://127.0.0.1:" + PORT + "/"});
  await bis("document.readyState === 'complete'"); await ev("localStorage.setItem('bm.ich', JSON.stringify('Anna'))");
  await c("Page.navigate", {url: "http://127.0.0.1:" + PORT + "/"});
  pruefe("Bild: Board lädt mit den Karten des echten Boards", await bis("document.querySelectorAll('.karte').length >= 3"));
  const basis = "http://127.0.0.1:" + PORT, meldung = () => ev("document.getElementById('hinweis').textContent");
  const post = (id, d, kopf) => fetch(basis + "/ordner/" + id + "/.bild", {method: "POST", headers: Object.assign({"Content-Type": "application/json", Origin: basis}, kopf), body: typeof d === "string" ? d : JSON.stringify(d)});
  const auf = async (id) => { await ev("(document.querySelector('.zurueckb, .zu-btn') ? 0 : 0, document.querySelector('.karte[data-id=\"" + id + "\"]').click())"); await bis("!!document.querySelector('.bildauf')"); await klickText(".bildauf", "🍌"); };
  const wegText = () => ev("document.querySelector('.bildweg').textContent");
  const tippe = (text) => ev(`(() => { const t = document.querySelector('.bildform textarea'); t.value = ${JSON.stringify(text)}; t.dispatchEvent(new Event('input', {bubbles: true})); })()`);

  // 1. Mit Schlüssel und Vorlage
  await auf("aaa111");
  pruefe("Bild: der Weg über die Schnittstelle steht mit Preis da", await bis("document.querySelector('.bildweg').textContent.startsWith('Kostet höchstens etwa 0,06 $')"), await wegText());
  pruefe("Bild: Vorlage wählbar", await ev("[...document.querySelectorAll('.bildvz option')].some(o => o.value === 'aaa111/1_vorlage.png')"), await ev("(document.querySelector('.bildvz') || {}).innerHTML"));
  await ev("(() => { const s = document.querySelector('.bildvz select'); s.value = 'aaa111/1_vorlage.png'; s.dispatchEvent(new Event('change')); })()");
  pruefe("Bild: Format richtet sich nach der Vorlage (9:16)", await bis("document.querySelector('.bildform .zeile2 select').value === '9:16'"));
  await tippe("--probe \"Hintergrund\" & blau; $(x)\nzweite Zeile äöü");
  await ev("document.querySelector('.bildform').scrollIntoView({block: 'center'})"); await warte(200);
  await foto("bild_formular");
  pruefe("Bild: nichts breiter als der Schirm", await ev("document.documentElement.scrollWidth <= innerWidth && document.querySelector('.panel').scrollWidth <= document.querySelector('.panel').clientWidth"));
  await klickText(".bildform button", "Bild erstellen");
  pruefe("Bild: Stand „Bild entsteht“ erscheint, Knopf gesperrt", await bis("/^Bild entsteht seit/.test(document.querySelector('.bildstand').textContent) && document.querySelector('.bildform .speichern').disabled"), await meldung());
  await foto("bild_laeuft");
  pruefe("Bild: zweiter Auftrag an derselben Karte wird abgewiesen", (await post("aaa111", {text: "noch eins", weg: "api"})).status === 409);
  pruefe("Bild: danach ist der Knopf wieder frei, ohne Fehler", await bis("document.querySelector('.bildstand').hidden && !document.querySelector('.bildform .speichern').disabled", 9000), await ev("document.querySelector('.bildstand').textContent"));
  const l = laeufe(), v = l[0] ? l[0].argv : [];
  pruefe("Bild: Skript lief genau einmal, Text unverändert hinter „--“", l.length === 1 && v[v.length - 2] === "--" && v[v.length - 1] === "--probe \"Hintergrund\" & blau; $(x)\nzweite Zeile äöü", JSON.stringify(l));
  pruefe("Bild: Karte, Format, Vorlage und Vergleich gehen mit, Ziel ist das Attrappen-Board", v.includes("--karte=aaa111") && v.includes("--format=9:16") && v.some(x => x.startsWith("--vergleich=")) && l[0].vorlage[0] === PNG.length && l[0].basis.endsWith(":" + PORT_ECHT), JSON.stringify(l));
  pruefe("Bild: Kopie der Vorlage ist wieder weg", !fs.readdirSync(path.join(TMP, "zustand", "bilder")).some(n => n.startsWith("vorlage_")));
  pruefe("Bild: keine Kurznachricht auf diesem Weg", !AUFRUFE.some(a => a.pfad === "/api/kurz"));

  // 2. Fehler des Skripts kommt lesbar an
  modus("fehler"); await klickText(".bildform button", "Bild erstellen");
  pruefe("Bild: Fehler steht lesbar an der Karte", await bis("/Guthaben bei Google ist leer/.test(document.querySelector('.bildstand').textContent)", 9000));
  await foto("bild_fehler");

  // 3. Eingaben und Herkunft
  const vorher = laeufe().length;
  for (const [n, id, d, soll, kopf] of [["leerer Text", "ccc333", {text: " ", weg: "api"}, 400], ["zu lang", "ccc333", {text: "x".repeat(1201), weg: "api"}, 400], ["Format", "ccc333", {text: "Bild", format: "7:7", weg: "api"}, 400],
    ["Größe", "ccc333", {text: "Bild", groesse: "8K", weg: "api"}, 400], ["Vorlage fremder Karte", "ccc333", {text: "Bild", vorlage: "aaa111/1_vorlage.png", weg: "api"}, 400],
    ["Vorlage mit ..", "aaa111", {text: "Bild", vorlage: "aaa111/../x.png", weg: "api"}, 400], ["Vorlage fehlt", "aaa111", {text: "Bild", vorlage: "aaa111/weg.png", weg: "api"}, 404], ["kein JSON", "ccc333", "hallo", 400],
    ["unbekannte Karte", "zzz999", {text: "Bild", weg: "api"}, 404], ["fremde Herkunft", "ccc333", {text: "Bild", weg: "api"}, 403, {Origin: "http://boese.example"}], ["zu groß", "ccc333", "x".repeat(17000), 413],
    ["anderer Weg als angezeigt", "bbb222", {text: "Bild", weg: "api"}, 409]]) {
    const s = await post(id, d, kopf).then(r => r.status, () => 413); pruefe("Bild: " + n + " gibt " + soll, s === soll, s);
  }
  pruefe("Bild: keine dieser Anfragen hat das Skript gestartet", laeufe().length === vorher);

  // 4. Sitzungsweg: Projekt aus sitzung_projekte, auch mit Schlüssel; dann ganz ohne Schlüssel
  modus("mit"); AUFRUFE.length = 0;
  await auf("bbb222");
  pruefe("Bild: gesperrtes Projekt geht kostenlos über eine Sitzung", await bis("/^Kostenlos\\. Assistent startet/.test((document.querySelector('.bildweg') || {}).textContent)"), await wegText());
  modus("ohne"); await auf("ccc333");
  pruefe("Bild: ohne Schlüssel kostenloser Weg", await bis("/^Kostenlos\\./.test((document.querySelector('.bildweg') || {}).textContent)"), await wegText());
  await tippe("Ein blauer Ball");
  await ev("document.querySelector('.bildform').scrollIntoView({block: 'center'})"); await foto("bild_sitzung");
  await klickText(".bildform button", "Bild erstellen");
  pruefe("Bild: Auftrag bestätigt, Feld leer", await bis("/^Bild beauftragt um/.test(document.querySelector('.bildstand').textContent) && document.querySelector('.bildform textarea').value === ''"), await meldung());
  const k = AUFRUFE.filter(a => a.pfad === "/api/kurz");
  pruefe("Bild: genau eine Kurznachricht mit Karte und Wunsch", k.length === 1 && /\^ccc333 \(Anna\)/.test(k[0].body.text) && /Ein blauer Ball/.test(k[0].body.text), JSON.stringify(AUFRUFE));
  pruefe("Bild: derselbe Auftrag gleich nochmal wird abgewiesen", (await post("ccc333", {text: "Ein blauer Ball", weg: "sitzung"})).status === 409);
  pruefe("Bild: kein weiterer Skriptlauf", laeufe().length === vorher);

  // 5. Englisch und dunkel
  await c("Emulation.setEmulatedMedia", {features: [{name: "prefers-color-scheme", value: "dark"}]});
  await ev("localStorage.setItem('bm.sprache', JSON.stringify('en'))"); modus("mit");
  await c("Page.navigate", {url: basis + "/"}); await bis("document.querySelectorAll('.karte').length >= 3"); await auf("aaa111");
  await bis("!/…$/.test(document.querySelector('.bildweg').textContent)"); await warte(300);
  await ev("document.querySelector('.bildform').scrollIntoView({block: 'center'})"); await foto("bild_en_dunkel");
  if (await ev("document.documentElement.lang === 'en'")) pruefe("Bild: Formular ganz auf Englisch", /^Costs at most about \$0\.06/.test(await wegText()) && !(await ev("/[äöüß]|Größe|Vorlage/.test(document.querySelector('.bildform').innerText.replace('1_vorlage.png', ''))")), await ev("document.querySelector('.bildform').innerText"));
  else pruefe("Bild: Sprache umgeschaltet", false, await ev("document.documentElement.lang"));
  await cdp("Browser.close").catch(() => {}); await warte(500);      // br.kill() allein liess Edge stehen
  br.kill(); dienst.kill(); echt.close();
  const bad = erg.filter(x => !x).length;
  console.log(bad ? bad + " FEHLT (" + erg.length + " Prüfungen)" : "ALLES OK (" + erg.length + " Prüfungen)");
  process.exit(bad ? 1 : 0);
}
main().catch(e => { console.error(e); process.exit(2); });
