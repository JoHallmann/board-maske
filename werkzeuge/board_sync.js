#!/usr/bin/env node
// Board-Maske, Sync ohne Server (^dd770f): Konfliktkopien einer Board-Datei zurueckmischen.
// Fuer ein Geraet, das immer laeuft (Heimserver, NAS, Raspberry Pi). Die Maske im Browser tut dasselbe, solange sie offen
// ist und der Ordner verbunden ist; dieses Skript sorgt dafuer, dass es auch ohne offene Maske passiert.
//
//   node board_sync.js ORDNER            einmal pruefen und mischen
//   node board_sync.js ORDNER --wache    dauernd (alle 10 s), merkt sich dabei jede Fassung als Vergleichsstand
//   node board_sync.js ORDNER --probe    nur zeigen, was es tun wuerde
//   Optionen: --datei Aufgaben.md (sonst alle .md-Dateien im Ordner), --takt 10, --log DATEI (zusaetzlich dorthin, UTF-8)
//
// Braucht nur Node (ab 18), keine Pakete. Ablage im ORDNER (vom Sync ausgenommen, siehe .stignore):
//   .board-verlauf/<datei>/   die letzten Fassungen (hoechstens 40, je Datei), als Vergleichsstand
//   .board-konflikte/         die eingemischten Konfliktkopien und protokoll.txt; nichts wird geloescht
// Lizenz MIT.
"use strict";
const fs = require("fs"), path = require("path");
let BMZ;
for (const p of [path.join(__dirname, "zusammenfuehren.js"), path.join(__dirname, "..", "src", "zusammenfuehren.js")])
  if (!BMZ && fs.existsSync(p)) BMZ = require(p);
if (!BMZ) { console.error("zusammenfuehren.js fehlt (gehoert neben dieses Skript)."); process.exit(2); }

const arg = process.argv.slice(2);
const opt = (n, d) => { const i = arg.indexOf(n); return i >= 0 ? arg[i + 1] : d; };
const ORDNER = path.resolve(arg.find((a, i) => !a.startsWith("--") && !["--datei", "--takt", "--log"].includes(arg[i - 1])) || ".");
const NUR = opt("--datei", "");
const WACHE = arg.includes("--wache"), PROBE = arg.includes("--probe");
const TAKT = Math.max(2, +opt("--takt", 10)) * 1000;
const VERLAUF = path.join(ORDNER, ".board-verlauf"), ABLAGE = path.join(ORDNER, ".board-konflikte");
const VERLAUF_MAX = 40;

const zeit = () => { const d = new Date(), z = n => String(n).padStart(2, "0"); return d.getFullYear() + "-" + z(d.getMonth() + 1) + "-" + z(d.getDate()) + " " + z(d.getHours()) + ":" + z(d.getMinutes()) + ":" + z(d.getSeconds()); };
const LOG = opt("--log", "");
const log = (t) => {
  console.log(zeit() + " " + t);
  if (LOG) try { fs.mkdirSync(path.dirname(path.resolve(LOG)), {recursive: true}); fs.appendFileSync(LOG, zeit() + " " + t + "\n", "utf8"); } catch (e) { /* weiter */ }
};
const lies = (p) => { try { return fs.readFileSync(p, "utf8"); } catch (e) { return null; } };

function atomar(ziel, text) {
  const tmp = path.join(path.dirname(ziel), "." + path.basename(ziel) + "." + process.pid + ".board-tmp");
  fs.writeFileSync(tmp, text, "utf8");
  fs.renameSync(tmp, ziel);
}
function verlaufOrdner(datei) { return path.join(VERLAUF, datei.replace(/[^\w.-]+/g, "_")); }
function verlauf(datei) {
  const d = verlaufOrdner(datei);
  let namen = [];
  try { namen = fs.readdirSync(d).filter(n => n.endsWith(".md")).sort(); } catch (e) { return []; }
  return namen.map(n => lies(path.join(d, n))).filter(t => t !== null);
}
const zuletzt = new Map();
function merken(datei, text) {
  if (PROBE || !text || zuletzt.get(datei) === text) return;
  const d = verlaufOrdner(datei);
  fs.mkdirSync(d, {recursive: true});
  const namen = fs.readdirSync(d).filter(n => n.endsWith(".md")).sort();
  if (namen.length && lies(path.join(d, namen[namen.length - 1])) === text) { zuletzt.set(datei, text); return; }
  const stempel = new Date().toISOString().replace(/[-:]/g, "").replace(/\..*/, "");
  let name = stempel + ".md", i = 1;
  while (fs.existsSync(path.join(d, name))) name = stempel + "_" + (i++) + ".md";
  atomar(path.join(d, name), text);
  zuletzt.set(datei, text);
  for (const alt of [...namen, name].sort().slice(0, -VERLAUF_MAX)) try { fs.unlinkSync(path.join(d, alt)); } catch (e) { /* weg */ }
}

function boardDateien(namen) {
  const md = namen.filter(n => /\.md$/i.test(n) && !n.startsWith("."));
  const haupt = md.filter(n => !md.some(m => m !== n && BMZ.istKonfliktkopie(n, m)));
  return NUR ? haupt.filter(n => n === NUR) : haupt;
}

function runde() {
  let namen;
  try { namen = fs.readdirSync(ORDNER); } catch (e) { log("Ordner nicht lesbar: " + e.message); return 0; }
  let n = 0;
  for (const datei of boardDateien(namen)) {
    const ziel = path.join(ORDNER, datei);
    const kopien = namen.filter(k => BMZ.istKonfliktkopie(k, datei)).sort();
    if (!kopien.length) { merken(datei, lies(ziel)); continue; }
    for (const k of kopien) {
      const pk = path.join(ORDNER, k);
      const kopie = lies(pk), haupt = lies(ziel);
      if (kopie === null || haupt === null) continue;
      const neuer = fs.statSync(ziel).mtimeMs >= fs.statSync(pk).mtimeMs;
      const [a, b] = neuer ? [haupt, kopie] : [kopie, haupt];
      const basis = BMZ.basisWaehlen(verlauf(datei), a, b);
      const r = BMZ.zusammenfuehren(basis, a, b);
      const ber = r.bericht;
      const text = (PROBE ? "PROBE " : "") + datei + " + " + k + ": " + (basis ? "mit Vergleichsstand" : "ohne Vergleichsstand (nur vereinigt)")
        + ", Karten von der Datei " + ber.nurA + ", von der Kopie " + ber.nurB + ", von beiden " + ber.gemischt
        + (ber.geloescht.length ? ", entfernt " + ber.geloescht.map(i => "^" + i).join(" ") : "")
        + (ber.behalten.length ? ", behalten (geändert gegen gelöscht) " + ber.behalten.map(i => "^" + i).join(" ") : "")
        + (ber.beide.length ? ", bitte ansehen (beide Fassungen behalten) " + ber.beide.map(i => "^" + i).join(" ") : "");
      log(text);
      if (PROBE) { n++; continue; }
      if (lies(ziel) !== haupt) { log(datei + " hat sich eben geändert, nächste Runde."); break; }
      if (r.text !== haupt) atomar(ziel, r.text);
      fs.mkdirSync(ABLAGE, {recursive: true});
      let ablage = path.join(ABLAGE, k), i = 1;
      while (fs.existsSync(ablage)) ablage = path.join(ABLAGE, k.replace(/(\.[^.]+)$/, "_" + (i++) + "$1"));
      fs.renameSync(pk, ablage);
      fs.appendFileSync(path.join(ABLAGE, "protokoll.txt"), zeit() + " " + text + "\n", "utf8");
      merken(datei, r.text);
      n++;
    }
  }
  return n;
}

if (!fs.existsSync(ORDNER)) { console.error("Ordner fehlt: " + ORDNER); process.exit(2); }
if (WACHE) {
  log("wache über " + ORDNER + (NUR ? " (" + NUR + ")" : "") + ", alle " + TAKT / 1000 + " s");
  const lauf = () => { try { runde(); } catch (e) { log("Fehler: " + (e && e.message)); } };
  lauf();
  setInterval(lauf, TAKT);
} else {
  const n = runde();
  if (!n) log("keine Konfliktkopie gefunden" + (PROBE ? "" : ", Fassung gemerkt"));
}
