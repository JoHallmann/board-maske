// Board-Maske: zwei Fassungen derselben Board-Datei zusammenfuehren (Sync ohne Server, ^dd770f).
// Ein Sync-Programm (Syncthing, Nextcloud, Dropbox ...) legt eine Konfliktkopie an, wenn zwei Geraete die Datei
// gleichzeitig aendern. Diese Funktionen mischen die Kopie Karte fuer Karte zurueck in die Datei:
//   - verschiedene Karten geaendert: beide Aenderungen bleiben
//   - dieselbe Karte geaendert: Felder einzeln (die neuere Datei gewinnt bei echtem Widerspruch), Notizzeilen beider
//     Seiten bleiben, von zwei gleichzeitigen "Stand ..."-Zeilen gewinnt die juengere
//   - Karte auf einer Seite geloescht, auf der anderen unveraendert: geloescht; auf der anderen geaendert: bleibt
// Als Vergleich ("Basis") dient der letzte gemeinsame Stand. Fehlt er, wird nichts geloescht, nur vereinigt.
// Reine Funktionen ohne Browser- und Dateizugriff: laufen in der Maske und unter Node (werkzeuge/board_sync.js).
// Lizenz MIT.
"use strict";
const BMZ = (() => {
  const ABSCHNITT_RE = /^## (.+?)\s*$/;
  const KARTE_RE = /^- \[([ xX-])\] /;
  const ID_RE = /^\^[0-9a-z]{4,12}$/;
  const FELD_RE = /^([a-z]{2,12}):([^\s/]\S*)$/;
  const STAND_ZEILE_RE = /^\s*Stand (\d{1,2})\.(\d{1,2})\.(\d{4})? ?(\d{1,2}):(\d{2})/;
  const STAND_FUSS_RE = /^\^([0-9a-z]{4,12}) (\d{4}-\d{2}-\d{2} \d{2}:\d{2}) [0-9a-f]{8} \S{1,40}\s*$/;
  const GES_FUSS_RE = /^Gesehen ([^:]{1,40}): ab \d{4}-\d{2}-\d{2} \d{2}:\d{2} blick (\d{4}-\d{2}-\d{2} \d{2}:\d{2})/;

  function kartenId(z) {
    if (!KARTE_RE.test(z)) return "";
    const t = z.trim().split(/\s+/);
    for (let i = t.length - 1; i >= 1; i--) if (ID_RE.test(t[i])) return t[i].slice(1);
    return "";
  }

  // Datei -> {eol, nl, kopf: [Zeilen], abschnitte: [{name, kopf, teile: [{k, zeile} | {k, karte: {id, zeilen}}]}]}
  function zerlegen(text) {
    text = text || "";
    const eol = /\r\n/.test(text.slice(0, 4000)) ? "\r\n" : "\n";
    const roh = text.replace(/\r\n/g, "\n");
    const nl = roh.endsWith("\n");
    const zeilen = roh === "" ? [] : (nl ? roh.slice(0, -1) : roh).split("\n");
    const kopf = [], abschnitte = [], ids = new Set();
    let ab = null, karte = null;
    for (const z of zeilen) {
      const ma = ABSCHNITT_RE.exec(z);
      if (ma) { ab = {name: ma[1], kopf: z, teile: []}; abschnitte.push(ab); karte = null; continue; }
      if (!ab) { kopf.push(z); continue; }
      const id = kartenId(z);
      if (id && !ids.has(id)) { ids.add(id); karte = {id, zeilen: [z]}; ab.teile.push({k: "K:" + id, karte}); continue; }
      if (karte && /^[ \t]/.test(z) && z.trim()) { karte.zeilen.push(z); continue; }
      karte = null;
      ab.teile.push({k: "F:" + z, zeile: z});
    }
    return {eol, nl, kopf, abschnitte};
  }

  function karten(d) {
    const m = new Map();
    for (const ab of d.abschnitte) for (const t of ab.teile) if (t.karte) m.set(t.karte.id, {abschnitt: ab.name, zeilen: t.karte.zeilen});
    return m;
  }

  // ---------------------------------------------------------------- Dreiwege-Mischen von Zeilenfolgen
  // Laengste gemeinsame Teilfolge; gibt fuer jede Zeile von x den Index in y oder -1.
  function paare(x, y) {
    const n = x.length, m = y.length, zu = new Array(n).fill(-1);
    let s = 0;
    while (s < n && s < m && x[s] === y[s]) { zu[s] = s; s++; }
    let e = 0;
    while (e < n - s && e < m - s && x[n - 1 - e] === y[m - 1 - e]) { zu[n - 1 - e] = m - 1 - e; e++; }
    const xs = x.slice(s, n - e), ys = y.slice(s, m - e), a = xs.length, b = ys.length;
    if (!a || !b) return zu;
    const w = b + 1, t = new Uint32Array((a + 1) * w);
    for (let i = a - 1; i >= 0; i--) for (let j = b - 1; j >= 0; j--)
      t[i * w + j] = xs[i] === ys[j] ? t[(i + 1) * w + j + 1] + 1 : Math.max(t[(i + 1) * w + j], t[i * w + j + 1]);
    let i = 0, j = 0;
    while (i < a && j < b) {
      if (xs[i] === ys[j]) { zu[s + i] = s + j; i++; j++; }
      else if (t[(i + 1) * w + j] >= t[i * w + j + 1]) i++;
      else j++;
    }
    return zu;
  }
  const gleichFolge = (x, y) => x.length === y.length && x.every((v, i) => v === y[i]);

  // o = Basis, a = neuere Fassung, b = andere Fassung. Widerspruch in einem Stueck: was eine Seite neu geschrieben hat,
  // bleibt (a zuerst); was aus der Basis eine Seite entfernt hat, bleibt weg.
  function mischen3(o, a, b, zaehler) {
    const ma = paare(o, a), mb = paare(o, b), aus = [];
    let i = 0, j = 0, k = 0;
    const stueck = (oi, aj, bk) => {
      const O = o.slice(i, oi), A = a.slice(j, aj), B = b.slice(k, bk);
      if (gleichFolge(A, O)) aus.push(...B);
      else if (gleichFolge(B, O)) aus.push(...A);
      else if (gleichFolge(A, B)) aus.push(...A);
      else {
        if (zaehler) zaehler.n++;
        const oS = new Set(O), aS = new Set(A), bS = new Set(B);
        for (const z of A) if (!(oS.has(z) && !bS.has(z))) aus.push(z);
        for (const z of B) if (!aS.has(z) && !oS.has(z)) aus.push(z);
      }
    };
    for (let p = 0; p < o.length; p++) {
      if (ma[p] < 0 || mb[p] < 0 || ma[p] < j || mb[p] < k) continue;
      stueck(p, ma[p], mb[p]);
      aus.push(o[p]);
      i = p + 1; j = ma[p] + 1; k = mb[p] + 1;
    }
    stueck(o.length, a.length, b.length);
    return aus;
  }

  // ---------------------------------------------------------------- Kartenkopf: Haken, Titel, Felder einzeln
  function kopfZerlegen(z) {
    const m = /^- \[([ xX-])\] ?(.*)$/.exec(z || "");
    if (!m) return null;
    const titel = [], felder = new Map(), reihe = [];
    for (const t of m[2].split(/ +/).filter(Boolean)) {
      let k = "";
      if (ID_RE.test(t)) k = "^";
      else if (/^#\S/.test(t) && !felder.has("#")) k = "#";
      else if (/^@\S/.test(t) && !felder.has("@")) k = "@";
      else { const f = FELD_RE.exec(t); if (f && !felder.has(f[1])) k = f[1]; }
      if (k) { felder.set(k, t); reihe.push(k); } else titel.push(t);
    }
    return {haken: m[1], titel: titel.join(" "), felder, reihe};
  }
  const wahl3 = (o, a, b) => a === b ? a : o === a ? b : o === b ? a : a;
  function kopfMischen(zo, za, zb) {
    if (za === zb) return za;
    if (zo === za) return zb;
    if (zo === zb) return za;
    const o = kopfZerlegen(zo) || {haken: undefined, titel: undefined, felder: new Map(), reihe: []};
    const a = kopfZerlegen(za), b = kopfZerlegen(zb);
    if (!a || !b) return za;
    let haken = wahl3(o.haken, a.haken, b.haken);
    if (o.haken !== a.haken && o.haken !== b.haken && a.haken !== b.haken) haken = a.haken.trim() ? a.haken : b.haken;
    const titel = wahl3(o.titel, a.titel, b.titel);
    const reihe = [...a.reihe, ...b.reihe.filter(k => !a.felder.has(k))].filter(k => k !== "^");
    const teile = [titel];
    for (const k of reihe) {
      const v = wahl3(o.felder.get(k), a.felder.get(k), b.felder.get(k));
      if (v !== undefined) teile.push(v);
    }
    const id = a.felder.get("^") || b.felder.get("^");
    if (id) teile.push(id);
    return "- [" + haken + "] " + teile.filter(Boolean).join(" ");
  }

  // Zwei gleichzeitige "Stand ..."-Zeilen (Notiz ersetzt) in einer Karte: die juengere bleibt, die aeltere samt
  // Folgezeilen (bis zur naechsten Stand-, Beschreibungs- oder Namenszeile) faellt weg.
  function standWert(z, jahrBezug) {
    const m = STAND_ZEILE_RE.exec(z);
    if (!m) return null;
    return [m[3] ? +m[3] : jahrBezug, +m[2], +m[1], +m[4], +m[5]];
  }
  function standVergleich(x, y) {
    // ohne Jahr: Dezember vor Januar, wenn die Monate weit auseinander liegen
    const ax = x.slice(), ay = y.slice();
    if (ax[0] === ay[0] && Math.abs(ax[1] - ay[1]) > 6) { if (ax[1] < ay[1]) ax[0]++; else ay[0]++; }
    for (let i = 0; i < 5; i++) if (ax[i] !== ay[i]) return ax[i] - ay[i];
    return 0;
  }
  const BLOCK_ENDE_RE = /^\s*(Stand \d|Beschreibung:|[^\s:]{1,40} \d{1,2}\.\d{1,2}\.(\d{4})? \d{1,2}:\d{2} \()/;
  function standBereinigen(zeilen, vorher) {
    const zaehle = zz => zz.filter(z => STAND_ZEILE_RE.test(z)).length;
    const n = zaehle(zeilen);
    if (n < 2 || n <= Math.max(...vorher.map(zaehle))) return zeilen;
    const jahr = 2000;
    let best = -1;
    zeilen.forEach((z, i) => { const w = standWert(z, jahr); if (w && (best < 0 || standVergleich(w, standWert(zeilen[best], jahr)) >= 0)) best = i; });
    const aus = [];
    let weg = false;
    zeilen.forEach((z, i) => {
      if (STAND_ZEILE_RE.test(z)) weg = i !== best;
      else if (BLOCK_ENDE_RE.test(z)) weg = false;
      if (!weg) aus.push(z);
    });
    return aus;
  }

  function karteMischen(o, a, b, zaehler) {
    const kopf = kopfMischen(o ? o.zeilen[0] : undefined, a.zeilen[0], b.zeilen[0]);
    let rumpf = mischen3(o ? o.zeilen.slice(1) : [], a.zeilen.slice(1), b.zeilen.slice(1), zaehler);
    rumpf = standBereinigen(rumpf, [a.zeilen, b.zeilen]);
    return [kopf, ...rumpf];
  }

  // Fusszeilen der Maske (Stand und Gesehen): je Karte und je Person nur die juengste Zeile
  function fussBereinigen(zeilen) {
    const neueste = new Map();
    zeilen.forEach((z, i) => {
      let m, key, t;
      if ((m = STAND_FUSS_RE.exec(z))) { key = "s:" + m[1]; t = m[2]; }
      else if ((m = GES_FUSS_RE.exec(z))) { key = "g:" + m[1]; t = m[2]; }
      else return;
      const alt = neueste.get(key);
      if (!alt || t >= alt.t) neueste.set(key, {t, i});
    });
    if (!neueste.size) return zeilen;
    const behalten = new Set([...neueste.values()].map(x => x.i));
    return zeilen.filter((z, i) => !(STAND_FUSS_RE.test(z) || GES_FUSS_RE.test(z)) || behalten.has(i));
  }

  // ---------------------------------------------------------------- Ganze Datei
  // basis darf null sein (dann wird nur vereinigt). a ist die neuere Fassung (bei Syncthing die Datei selbst,
  // b die Konfliktkopie). Rueckgabe {text, bericht: {beide, nurA, nurB, geloescht, behalten, widersprueche}}.
  function zusammenfuehren(basis, a, b) {
    const dO = zerlegen(basis), dA = zerlegen(a), dB = zerlegen(b);
    const ohneBasis = basis === null || basis === undefined;
    const kO = karten(dO), kA = karten(dA), kB = karten(dB);
    const bericht = {beide: [], gemischt: 0, nurA: 0, nurB: 0, geloescht: [], behalten: [], widersprueche: 0, ohneBasis};
    const zaehler = {n: 0};
    const gleichK = (x, y) => !!x && !!y && x.abschnitt === y.abschnitt && gleichFolge(x.zeilen, y.zeilen);

    // je Karte entscheiden: {abschnitt, zeilen} oder null (geloescht)
    const ziel = new Map();
    for (const id of new Set([...kA.keys(), ...kB.keys()])) {
      const o = kO.get(id), x = kA.get(id), y = kB.get(id);
      if (x && y) {
        if (gleichK(x, y)) ziel.set(id, x);
        else if (gleichK(o, x)) { ziel.set(id, y); bericht.nurB++; }
        else if (gleichK(o, y)) { ziel.set(id, x); bericht.nurA++; }
        else {
          const vor = zaehler.n;
          bericht.gemischt++;
          const zeilen = karteMischen(o, x, y, zaehler);
          if (zaehler.n > vor) bericht.beide.push(id);
          ziel.set(id, {abschnitt: wahl3(o && o.abschnitt, x.abschnitt, y.abschnitt), zeilen});
        }
      } else {
        const da = x || y;
        if (o && !ohneBasis && gleichK(o, da)) { ziel.set(id, null); bericht.geloescht.push(id); }
        else { ziel.set(id, da); if (o) bericht.behalten.push(id); x ? bericht.nurA++ : bericht.nurB++; }
      }
    }

    // Abschnitte: Reihenfolge von a, neue aus b hinten an
    const namen = dA.abschnitte.map(s => s.name);
    for (const s of dB.abschnitte) if (!namen.includes(s.name)) namen.push(s.name);
    const finde = (d, n) => d.abschnitte.find(s => s.name === n);
    const folge = (d, n) => { const s = finde(d, n); return s ? s.teile.map(t => t.k) : []; };
    const aus = {};
    for (const n of namen) {
      const sq = mischen3(folge(dO, n), folge(dA, n), folge(dB, n), zaehler);
      const liste = [], gesetzt = new Set();
      for (const k of sq) {
        if (k.startsWith("F:")) { liste.push({k, zeilen: [k.slice(2)]}); continue; }
        const id = k.slice(2), z = ziel.get(id);
        if (!z || z.abschnitt !== n || gesetzt.has(id)) continue;
        gesetzt.add(id);
        liste.push({k, zeilen: z.zeilen});
      }
      aus[n] = {liste, gesetzt};
    }
    // Karten, die die Folge nicht platziert hat (z. B. auf einer Seite verschoben): hinter ihren Vorgaenger
    for (const [id, z] of ziel) {
      if (!z || !aus[z.abschnitt] || aus[z.abschnitt].gesetzt.has(id)) continue;
      const {liste, gesetzt} = aus[z.abschnitt];
      const quelle = (kA.get(id) && kA.get(id).abschnitt === z.abschnitt) ? dA : dB;
      const f = folge(quelle, z.abschnitt), pos = f.indexOf("K:" + id);
      let nach = -1;
      for (let p = pos - 1; p >= 0 && nach < 0; p--) if (f[p].startsWith("K:")) nach = liste.findIndex(t => t.k === f[p]);
      if (nach < 0) nach = liste.findIndex(t => t.k.startsWith("K:")) - 1;
      if (nach < -1) nach = liste.length - 1;
      liste.splice(nach + 1, 0, {k: "K:" + id, zeilen: z.zeilen});
      gesetzt.add(id);
    }

    const zeilen = fussBereinigen(mischen3(dO.kopf, dA.kopf, dB.kopf, zaehler));
    for (const n of namen) {
      const s = finde(dA, n) || finde(dB, n);
      zeilen.push(s.kopf);
      const flach = [];
      for (const t of aus[n].liste) flach.push(...t.zeilen);
      zeilen.push(...fussBereinigen(flach));
    }
    bericht.widersprueche = zaehler.n;
    const text = zeilen.join(dA.eol) + (dA.nl || (!a && dB.nl) ? dA.eol : "");
    return {text, bericht};
  }

  // ---------------------------------------------------------------- Basis aus dem Verlauf waehlen
  // kandidaten: aeltere Fassungen derselben Datei, aelteste zuerst. Gewaehlt wird die, die beiden Seiten am naechsten
  // ist; bei Gleichstand die aeltere (eine zu alte Basis vereinigt eher doppelt, eine zu junge verliert eher etwas).
  function merkmale(text) {
    const d = zerlegen(text), s = new Set();
    for (const z of d.kopf) s.add("H\u0001" + z);
    for (const ab of d.abschnitte) for (const t of ab.teile)
      s.add(t.karte ? "K\u0001" + ab.name + "\u0001" + t.karte.zeilen.join("\n") : "F\u0001" + ab.name + "\u0001" + t.zeile);
    return s;
  }
  function abstand(x, y) {
    let n = 0;
    for (const v of x) if (!y.has(v)) n++;
    for (const v of y) if (!x.has(v)) n++;
    return n;
  }
  function basisWaehlen(kandidaten, a, b) {
    const ma = merkmale(a), mb = merkmale(b);
    let best = null, bestWert = Infinity;
    for (const k of kandidaten || []) {
      if (typeof k !== "string" || k === a || k === b) continue;
      const mk = merkmale(k), w = abstand(mk, ma) + abstand(mk, mb);
      if (w < bestWert) { best = k; bestWert = w; }
    }
    return best;
  }

  // ---------------------------------------------------------------- Konfliktkopien erkennen
  // Syncthing: "Aufgaben.sync-conflict-20261221-101500-ABCDEFG.md"; Nextcloud/ownCloud: "Aufgaben (conflicted copy
  // 2026-12-21 101500).md"; Dropbox: "Aufgaben (Name's conflicted copy 2026-12-21).md"; Seafile: "Aufgaben (SFConflict ...).md".
  function istKonfliktkopie(name, von) {
    const p = von.lastIndexOf("."), stamm = p > 0 ? von.slice(0, p) : von, endung = p > 0 ? von.slice(p) : "";
    if (name === von || !name.startsWith(stamm) || (endung && !name.toLowerCase().endsWith(endung.toLowerCase()))) return false;
    const mitte = name.slice(stamm.length, name.length - endung.length);
    return /^(\.sync-conflict-|[ _]?\([^)]*conflict[^)]*\)|[ _-]conflict)/i.test(mitte);
  }

  return {zerlegen, mischen3, kopfMischen, zusammenfuehren, basisWaehlen, istKonfliktkopie, standBereinigen};
})();
if (typeof module !== "undefined") module.exports = BMZ;
