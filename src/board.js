// Board-Maske: Oberflaeche. Braucht format.js (BM) und die Konstante BEISPIEL (vom Bauskript eingesetzt).
// Kein Netzwerk: die Seite liest und schreibt nur die Datei, die Du waehlst. Lizenz MIT.
"use strict";
(() => {
  const $ = (id) => document.getElementById(id);
  const SERVER = !!document.querySelector('meta[name="board-server"]') && location.protocol.startsWith("http");
  const KANN_DATEI = typeof window.showOpenFilePicker === "function";
  const KI_NAMEN = /^(ki|ai|claude|agent|assistent|assistant|bot|chatgpt|gpt|gemini|copilot)$/i;

  // ------------------------------------------------------------------ Hilfen
  function el(tag, props, ...kinder) {
    const e = document.createElement(tag);
    if (props) for (const [k, v] of Object.entries(props)) {
      if (v === undefined || v === null || v === false) continue;
      if (k === "class") e.className = v;
      else if (k === "text") e.textContent = v;
      else if (k === "value") e.value = v;
      else if (k === "checked") e.checked = !!v;
      else if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
      else e.setAttribute(k, v === true ? "" : String(v));
    }
    for (const k of kinder.flat(3)) if (k !== null && k !== undefined && k !== false) e.append(k instanceof Node ? k : String(k));
    return e;
  }
  const zwei = (n) => String(n).padStart(2, "0");
  function heute() { const d = new Date(); return d.getFullYear() + "-" + zwei(d.getMonth() + 1) + "-" + zwei(d.getDate()); }
  function stempel() { const d = new Date(); return zwei(d.getDate()) + "." + zwei(d.getMonth() + 1) + ". " + zwei(d.getHours()) + ":" + zwei(d.getMinutes()); }
  const zufall = (n) => crypto.getRandomValues(new Uint8Array(n));
  function kurz(iso) {
    if (!iso) return "";
    const [j, m, t] = iso.split("-");
    return t + "." + m + "." + (j !== heute().slice(0, 4) ? j.slice(2) : "");
  }
  const ALLE_TEXT = {"1t": "täglich", "1w": "wöchentlich", "2w": "alle 2 Wochen", "1m": "monatlich", "3m": "vierteljährlich", "1j": "jährlich"};
  function alleText(a) {
    if (ALLE_TEXT[a]) return ALLE_TEXT[a];
    const n = parseInt(a, 10), w = {t: ["Tag", "Tage"], w: ["Woche", "Wochen"], m: ["Monat", "Monate"], j: ["Jahr", "Jahre"]}[a.slice(-1)];
    return "alle " + n + " " + (n === 1 ? w[0] : w[1]);
  }
  const AUFWAND_TEXT = {u5m: "≤ 5 Min", u30m: "≤ 30 Min", u2h: "≤ 2 Std", ab2h: "> 2 Std"};
  const KURZ_STATUS = {"Offen": "Offen", "Wartet auf": "Wartet", "Zurückgestellt": "Zurück", "Erledigt": "Erledigt", "Verworfen": "Verw."};
  const URL_RE = /https?:\/\/[^\s<>"'`]+[^\s<>"'`.,;:!?)\]]/g;
  function mitLinks(text) {
    const teile = [];
    let pos = 0;
    for (const m of text.matchAll(URL_RE)) {
      teile.push(text.slice(pos, m.index));
      teile.push(el("a", {href: m[0], target: "_blank", rel: "noopener noreferrer", class: "lnk", text: m[0]}));
      pos = m.index + m[0].length;
    }
    teile.push(text.slice(pos));
    return teile;
  }
  function escRe(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); }

  let hinweisZeit = 0;
  function hinweis(text, aktion) {
    const h = $("hinweis");
    h.replaceChildren(text);
    if (aktion) h.append(" ", el("button", {class: "mehr", type: "button", text: aktion.text, onclick: () => { h.hidden = true; aktion.tun(); }}));
    h.hidden = false;
    clearTimeout(hinweisZeit);
    hinweisZeit = setTimeout(() => { h.hidden = true; }, aktion ? 7000 : 3500);
  }
  function fehler(err) {
    console.error(err);
    zustand.fehler = true;
    renderSpeicher();
    let t = err && err.message ? err.message : String(err);
    if (err && err.name === "NotAllowedError") { t = "Kein Schreibrecht mehr für die Datei. Oben auf den Speicherstand tippen und erlauben."; zustand.recht = false; }
    if (err && err.name === "NotFoundError") t = "Die Datei ist nicht mehr da (umbenannt oder verschoben?). Bitte neu öffnen.";
    hinweis("Fehler: " + t);
  }

  // ------------------------------------------------------------------ Speicher im Browser (IndexedDB)
  const DB = {
    db: null, ersatz: new Map(),
    async oeffnen() {
      if (this.db) return this.db;
      this.db = await new Promise((ok, nein) => {
        const r = indexedDB.open("board-maske", 1);
        r.onupgradeneeded = () => r.result.createObjectStore("kv");
        r.onsuccess = () => ok(r.result);
        r.onerror = () => nein(r.error);
      });
      return this.db;
    },
    async tx(modus, fn) {
      try {
        const db = await this.oeffnen();
        return await new Promise((ok, nein) => {
          const t = db.transaction("kv", modus), r = fn(t.objectStore("kv"));
          t.oncomplete = () => ok(r && r.result);
          t.onerror = () => nein(t.error);
          t.onabort = () => nein(t.error);
        });
      } catch (e) { return undefined; }
    },
    async get(k) { const v = await this.tx("readonly", s => s.get(k)); return v === undefined ? this.ersatz.get(k) : v; },
    async set(k, v) { this.ersatz.set(k, v); await this.tx("readwrite", s => s.put(v, k)); },
    async del(k) { this.ersatz.delete(k); await this.tx("readwrite", s => s.delete(k)); },
  };
  const LS = {
    get(k, d) { try { const v = localStorage.getItem("bm." + k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem("bm." + k, JSON.stringify(v)); } catch (e) { /* privat */ } },
  };

  // ------------------------------------------------------------------ Zustand
  const zustand = {
    m: null, text: "", recht: true, fehler: false,
    suche: "", chip: "", projekt: "", aufwand: "", tab: "Offen",
    klapp: LS.get("klapp", {}), mehrErledigt: 40, detailId: "",
  };
  let Q = null;  // Quelle: {art: "handle"|"kopie"|"server", name, handle, lastMod, etag, ungesichert, beispiel}

  // ------------------------------------------------------------------ Quelle lesen und schreiben
  async function rechtSichern(fragen) {
    if (!Q || Q.art !== "handle") return true;
    let r = await Q.handle.queryPermission({mode: "readwrite"});
    if (r !== "granted" && fragen) r = await Q.handle.requestPermission({mode: "readwrite"});
    zustand.recht = r === "granted";
    return zustand.recht;
  }
  async function quelleLesen() {
    if (Q.art === "handle") { const f = await Q.handle.getFile(); Q.lastMod = f.lastModified; return await f.text(); }
    if (Q.art === "kopie") { const k = await DB.get("kopie"); return k ? k.text : ""; }
    const r = await fetch("board.md", {cache: "no-store"});
    if (!r.ok) throw new Error("Der Board-Dienst antwortet mit " + r.status);
    Q.etag = r.headers.get("ETag");
    return await r.text();
  }
  async function quelleSchreiben(text) {
    if (Q.art === "handle") {
      const w = await Q.handle.createWritable();   // schreibt in eine Zwischendatei, ersetzt erst beim Schliessen
      await w.write(text);
      await w.close();
      Q.lastMod = (await Q.handle.getFile()).lastModified;
    } else if (Q.art === "kopie") {
      await DB.set("kopie", {name: Q.name, text, ungesichert: !Q.beispiel, beispiel: !!Q.beispiel});
      Q.ungesichert = !Q.beispiel;
    } else {
      const r = await fetch("board.md", {method: "PUT", cache: "no-store", body: text,
        headers: {"Content-Type": "text/markdown; charset=utf-8", "If-Match": Q.etag || "*"}});
      if (r.status === 412) { const e = new Error("Die Datei wurde gerade woanders geändert."); e.konflikt = true; throw e; }
      if (!r.ok) throw new Error("Speichern fehlgeschlagen (" + r.status + ")");
      Q.etag = r.headers.get("ETag");
    }
    zustand.fehler = false;
  }

  function setzeModell(m, text) {
    zustand.m = m;
    zustand.text = text;
    render();
    detailNachziehen();
  }

  // Jede Aenderung: Datei frisch lesen, Aenderung per Kennung anwenden, zurueckschreiben. So geht nichts verloren,
  // was jemand anderes (z. B. Deine KI) inzwischen in die Datei geschrieben hat.
  let kette = Promise.resolve();
  function aendern(fn, okText) {
    const lauf = kette.then(async () => {
      if (!(await rechtSichern(true))) { hinweis("Ohne Schreibrecht kann ich nichts speichern."); renderSpeicher(); return false; }
      for (let versuch = 0; versuch < 3; versuch++) {
        const text = await quelleLesen();
        const m = BM.lesen(text);
        BM.normalisieren(m, heute(), zufall);
        const erg = fn(m);
        if (erg === false) { setzeModell(m, text); return false; }
        BM.normalisieren(m, heute(), zufall);
        const neu = BM.schreiben(m);
        try { if (neu !== text) await quelleSchreiben(neu); }
        catch (err) { if (err.konflikt && versuch < 2) continue; throw err; }
        setzeModell(m, neu);
        if (okText) typeof okText === "function" ? okText(erg) : hinweis(okText);
        return erg;
      }
      return false;
    }).catch(err => { fehler(err); return false; });
    kette = lauf.catch(() => {});
    return lauf;
  }
  function mitEintrag(id, fn, okText) {
    return aendern(m => {
      const e = m.eintraege.find(x => x.id === id);
      if (!e) { hinweis("Die Aufgabe ^" + id + " steht nicht mehr in der Datei."); return false; }
      const r = fn(e, m);
      return r === undefined ? e : r;
    }, okText);
  }

  const ABSCHNITT_RE = /^## (Offen|Wartet auf|Zurückgestellt|Erledigt|Verworfen)\s*$/m;
  async function laden() {
    const text = await quelleLesen();
    if (text.trim() && !ABSCHNITT_RE.test(text)) {
      const ja = await frage("Noch kein Board",
        "In „" + Q.name + "“ stehen noch keine Board-Abschnitte (## Offen, ## Erledigt …). Soll ich sie unten anfügen? Der bisherige Inhalt bleibt oben stehen.",
        [["Ja, als Board nutzen", "ja"], ["Abbrechen", ""]]);
      if (ja !== "ja") { await schliessen(true); return; }
    }
    const m = BM.lesen(text);
    if (!text.trim()) {
      zeigeBoard(m, text);
      einrichtung(true);
      return;
    }
    if (BM.normalisieren(m, heute(), zufall) || !ABSCHNITT_RE.test(text)) {
      const neu = BM.schreiben(m);
      if (await rechtSichern(true)) {
        await quelleSchreiben(neu);
        hinweis("Fehlende Kennungen oder Abschnitte ergänzt und gespeichert.");
        zeigeBoard(m, neu);
        return;
      }
    }
    zeigeBoard(m, text);
  }
  function zeigeBoard(m, text) {
    $("start").hidden = true;
    $("kopf").hidden = false;
    $("spalten").hidden = false;
    zustand.fehler = false;
    setzeModell(m, text);
  }

  // Fremde Aenderungen (z. B. Deine KI schreibt in die Datei) alle 4 Sekunden nachladen
  let pruefeLaeuft = false;
  setInterval(async () => {
    if (!Q || !zustand.m || document.hidden || Q.art === "kopie" || pruefeLaeuft) return;
    pruefeLaeuft = true;
    try {
      if (Q.art === "handle") {
        if ((await Q.handle.queryPermission({mode: "read"})) !== "granted") return;
        const f = await Q.handle.getFile();
        if (f.lastModified === Q.lastMod) return;
        await kette;
        const text = await quelleLesen();
        if (text !== zustand.text) setzeModell(BM.lesen(text), text);
      } else {
        const r = await fetch("board.md", {cache: "no-store", headers: {"If-None-Match": Q.etag || ""}});
        if (r.status !== 200) return;
        await kette;
        const text = await quelleLesen();
        if (text !== zustand.text) setzeModell(BM.lesen(text), text);
      }
    } catch (e) { /* naechster Versuch */ } finally { pruefeLaeuft = false; }
  }, 4000);

  // ------------------------------------------------------------------ Ableitungen
  function cfg() { return zustand.m ? zustand.m.cfg : {titel: "", namen: [], projekte: [], prompt: ""}; }
  function ich() { return LS.get("ich", ""); }
  function projekte() {
    const p = [...cfg().projekte];
    for (const e of zustand.m.eintraege) if (e.projekt && !p.includes(e.projekt)) p.push(e.projekt);
    return p;
  }
  function namen() {
    const n = [...cfg().namen];
    const zahl = {};
    for (const e of zustand.m.eintraege) if (e.wer && !BM.ZU(e.status)) zahl[e.wer] = (zahl[e.wer] || 0) + 1;
    for (const w of Object.keys(zahl).sort((a, b) => zahl[b] - zahl[a])) if (!n.some(x => x.toLowerCase() === w.toLowerCase())) n.push(w);
    return n;
  }
  function farbe(p) {
    const i = cfg().projekte.indexOf(p);
    if (i >= 0) return "pc" + (i % 12);
    let h = 0;
    for (const c of p) h = (h * 31 + c.charCodeAt(0)) >>> 0;
    return "pc" + (h % 12);
  }
  const gleich = (a, b) => !!a && !!b && a.toLowerCase() === b.toLowerCase();

  // Offene Frage an mich: letzte Zeile "BRAUCHT <ich>" in der Notiz, danach noch keine Antwortzeile von mir.
  const ENT_ZEILE = /^\s*(?:[-*]\s+)?([A-Z]{0,2}\d{1,3})[.):]?\s+(\S.*)$/;
  function frageInfo(e) {
    const name = ich();
    if (!name || BM.ZU(e.status) || !e.notiz) return null;
    const z = e.notiz.split("\n");
    const braucht = new RegExp("\\bbraucht\\s+" + escRe(name) + "\\b\\s*:?", "i");
    const antwort = new RegExp("^" + escRe(name) + "\\s+\\d{2}\\.\\d{2}\\.\\s+\\d{2}:\\d{2}\\s+\\(Board\\)", "i");
    let i = -1;
    for (let k = z.length - 1; k >= 0; k--) if (braucht.test(z[k])) { i = k; break; }
    if (i < 0) return null;
    for (let k = i + 1; k < z.length; k++) if (antwort.test(z[k])) return null;
    const nach = z[i].slice(z[i].search(braucht)).replace(braucht, "").trim();
    const ep = nach.search(/Empfehlung\s*:/i);
    const info = {frage: (ep >= 0 ? nach.slice(0, ep) : nach).trim(), empf: ep >= 0 ? nach.slice(ep).replace(/^Empfehlung\s*:\s*/i, "").trim() : "", liste: [], notizen: []};
    const eigen = new RegExp("^" + escRe(name) + "\\s+\\d{2}\\.\\d{2}\\.\\s+\\d{2}:\\d{2}\\s+\\(Board, Notiz\\):\\s*", "i");
    for (let k = i + 1; k < z.length; k++) if (eigen.test(z[k])) info.notizen.push(z[k].replace(eigen, ""));
    for (let k = i + 1; k < z.length; k++) {
      const m = ENT_ZEILE.exec(z[k]);
      if (m) info.liste.push(entPunkt(m[1], m[2]));
    }
    if (info.liste.length < 2) info.liste = [];
    return info;
  }
  function entPunkt(schluessel, rest) {
    let text = rest.trim(), empf = "";
    const k = /\(([^()]*)\)\s*$/.exec(text);
    if (k) { empf = k[1].trim(); text = text.slice(0, k.index).trim(); }
    let optionen = [];
    const teile = text.split(/;\s*/);
    const erst = /^(.*?:)?\s*a\s+(.+)$/.exec(teile[0]);
    if (teile.length >= 2 && erst && /^b\s+/.test(teile[1])) {
      optionen = [["a", erst[2].trim()]];
      for (const t of teile.slice(1)) { const m = /^([a-e])\s+(.+)$/.exec(t.trim()); if (m) optionen.push([m[1], m[2].trim()]); else if (optionen.length) optionen[optionen.length - 1][1] += "; " + t; }
      text = (erst[1] || "").replace(/:$/, "").trim();
    }
    let empfWahl = "";
    const ew = /^([a-e]|ja|nein)\b/i.exec(empf);
    if (ew && (optionen.length ? optionen.some(o => o[0] === ew[1].toLowerCase()) : /^(ja|nein)$/i.test(ew[1]))) empfWahl = ew[1].toLowerCase();
    return {schluessel, text, optionen, empf, empfWahl};
  }

  function passtFilter(e, info) {
    const q = zustand.suche.trim().toLowerCase();
    if (q) {
      const heu = [e.text, e.beschreibung, e.notiz, "#" + e.projekt, "@" + e.wer, "^" + e.id].join(" ").toLowerCase();
      if (!q.split(/\s+/).every(w => heu.includes(w))) return false;
    }
    if (zustand.projekt && e.projekt !== zustand.projekt) return false;
    if (zustand.aufwand && (e.aufwand || "ohne") !== zustand.aufwand) return false;
    const c = zustand.chip;
    if (c === "frage" && !info) return false;
    if (c === "meine" && !gleich(e.wer, ich())) return false;
    if (c === "fokus" && !e.fokus) return false;
    if (c === "frist" && !(e.frist && BM.tageBis(e.frist, heute()) <= 7)) return false;
    if (c.startsWith("wer:") && !gleich(e.wer, c.slice(4))) return false;
    return true;
  }

  // ------------------------------------------------------------------ Darstellung
  function render() {
    if (!zustand.m) return;
    const c = cfg();
    $("titel").textContent = c.titel || (Q && Q.name) || "Board";
    document.title = (c.titel || "Board") + " · Board-Maske";
    renderSpeicher();
    renderClaude();
    renderLeisten();
    renderSpalten();
  }

  function renderSpeicher() {
    const b = $("speicherBtn");
    if (!Q) return;
    let cls = "sbtn ok", t = Q.name || "Board";
    if (zustand.fehler) { cls = "sbtn fehler"; t = "Fehler beim Speichern"; }
    else if (Q.art === "handle" && !zustand.recht) { cls = "sbtn warn"; t = "Zugriff erlauben"; }
    else if (Q.art === "kopie" && Q.beispiel) { cls = "sbtn warn"; t = "Beispiel, nur im Browser"; }
    else if (Q.art === "kopie" && Q.ungesichert) { cls = "sbtn warn"; t = "Nicht gesichert: herunterladen"; }
    else if (Q.art === "kopie") t = "Kopie im Browser";
    else if (Q.art === "server") t = "Board über Deinen PC";
    b.className = cls;
    b.textContent = t;
    b.title = Q.art === "handle" ? "Gespeichert direkt in " + Q.name : t;
  }

  function chip(text, an, klick, extra) {
    return el("button", {type: "button", class: "chip" + (an ? " an" : "") + (extra ? " " + extra : ""), "aria-pressed": an ? "true" : "false", text, onclick: klick});
  }
  function umschalten(feld, wert) { zustand[feld] = zustand[feld] === wert ? "" : wert; render(); }

  function renderLeisten() {
    const alle = zustand.m.eintraege, aktiv = alle.filter(e => !BM.ZU(e.status) && e.status !== "Zurückgestellt");
    const name = ich(), fragen = aktiv.filter(e => frageInfo(e)).length;
    const chips = [];
    if (name) {
      chips.push(chip("Fragen an mich " + fragen, zustand.chip === "frage", () => umschalten("chip", "frage"), fragen ? "frage" : ""));
      chips.push(chip("Meine " + aktiv.filter(e => gleich(e.wer, name)).length, zustand.chip === "meine", () => umschalten("chip", "meine")));
    } else if (namen().length) {
      chips.push(chip("Wer bist Du?", false, () => waehleIch(), "ich"));
    }
    chips.push(chip("★ Fokus " + aktiv.filter(e => e.fokus).length, zustand.chip === "fokus", () => umschalten("chip", "fokus")));
    chips.push(chip("Frist ≤ 7 Tage " + aktiv.filter(e => e.frist && BM.tageBis(e.frist, heute()) <= 7).length,
      zustand.chip === "frist", () => umschalten("chip", "frist"), "trenn"));
    for (const w of namen().filter(n => !gleich(n, name)).slice(0, 10)) {
      const n = aktiv.filter(e => gleich(e.wer, w)).length;
      if (n) chips.push(chip("@" + w + " " + n, zustand.chip === "wer:" + w, () => umschalten("chip", "wer:" + w)));
    }
    $("chips").replaceChildren(...chips);

    const pch = [];
    for (const p of projekte()) {
      const n = aktiv.filter(e => e.projekt === p).length;
      pch.push(chip("#" + p + " " + n, zustand.projekt === p, () => umschalten("projekt", p), "pchip " + farbe(p)));
    }
    $("pchips").replaceChildren(...pch);
    $("pchips").hidden = !pch.length;

    const afw = [el("span", {class: "aufwand-titel", text: "Aufwand"})];
    for (const a of [...BM.AUFWAND, "ohne"]) {
      const n = aktiv.filter(e => (e.aufwand || "ohne") === a).length;
      afw.push(el("button", {type: "button", class: "afw" + (zustand.aufwand === a ? " an" : ""), "aria-pressed": zustand.aufwand === a ? "true" : "false",
        onclick: () => umschalten("aufwand", a)}, a === "ohne" ? "ohne Angabe" : AUFWAND_TEXT[a], el("b", {text: String(n)})));
    }
    $("aufwand").replaceChildren(...afw);

    const tabs = BM.STATUS.map(s => {
      const n = alle.filter(e => e.status === s && passtFilter(e, frageInfo(e))).length;
      return el("button", {type: "button", role: "tab", class: "tab" + (zustand.tab === s ? " an" : ""), "aria-selected": zustand.tab === s ? "true" : "false",
        onclick: () => { zustand.tab = s; render(); scrollTo(0, 0); }}, KURZ_STATUS[s], el("b", {text: String(n)}));
    });
    $("tabs").replaceChildren(...tabs);
  }

  function sortiert(liste, status) {
    const h = heute();
    if (status === "Erledigt" || status === "Verworfen") {
      const f = status === "Erledigt" ? "erledigt_am" : "verworfen_am";
      return liste.map((e, i) => [e, i]).sort((a, b) => (b[0][f] || "").localeCompare(a[0][f] || "") || a[1] - b[1]).map(x => x[0]);
    }
    if (status !== "Offen") return liste;
    const schluessel = (e) => [e.ab && e.ab > h ? 1 : 0, e.fokus ? 0 : 1, e.frist || "9999"];
    return liste.map((e, i) => [e, i, schluessel(e)]).sort((a, b) => {
      for (let k = 0; k < 3; k++) { if (a[2][k] < b[2][k]) return -1; if (a[2][k] > b[2][k]) return 1; }
      return a[1] - b[1];
    }).map(x => x[0]);
  }

  function renderSpalten() {
    const haupt = $("spalten"), teile = [...claudeBanner()];
    const name = ich();
    if (!name && namen().length) {
      teile.push(el("div", {class: "banner"}, "Wer bist Du? Dann zeigt die Maske Fragen, die an Dich gehen.",
        namen().slice(0, 8).map(n => el("button", {type: "button", text: n, onclick: () => { LS.set("ich", n); render(); }}))));
    }
    if (Q && Q.beispiel) teile.push(el("div", {class: "banner"}, "Das ist das Beispiel-Board. Änderungen bleiben nur in diesem Browser.",
      el("button", {type: "button", text: "Eigene Datei öffnen", onclick: oeffnen})));
    const spalte = (s, titel, cls) => {
      const alle = zustand.m.eintraege.filter(e => e.status === s);
      const liste = sortiert(alle.filter(e => passtFilter(e, frageInfo(e))), s);
      const grenze = s === "Erledigt" || s === "Verworfen" ? zustand.mehrErledigt : Infinity;
      const karten = liste.slice(0, grenze).map(karte);
      if (!karten.length) karten.push(el("div", {class: "leer", text: alle.length ? "Nichts passt zum Filter." : "Keine Aufgaben."}));
      const sec = el("section", {class: "spalte " + cls + (zustand.tab === s ? "" : " aus")},
        el("h2", {text: titel + " · " + liste.length}), el("div", {class: "liste"}, karten));
      if (liste.length > grenze) sec.append(el("button", {type: "button", class: "mehr", text: "Mehr zeigen (" + (liste.length - grenze) + ")",
        onclick: () => { zustand.mehrErledigt += 100; render(); }}));
      return [sec, liste.length];
    };
    teile.push(spalte("Offen", "Offen", "s-offen")[0]);
    teile.push(spalte("Wartet auf", "Wartet auf", "s-wartet")[0]);
    const rail = el("div", {class: "rail"});
    for (const [s, cls] of [["Zurückgestellt", "s-zurueck"], ["Erledigt", "s-erledigt"], ["Verworfen", "s-verworfen"]]) {
      const [sec, n] = spalte(s, s, cls);
      const offen = !!zustand.klapp[s];
      const k = el("div", {class: "klapp" + (offen ? " offen" : "")},
        el("button", {type: "button", class: "klappkopf", "aria-expanded": offen ? "true" : "false",
          onclick: () => { zustand.klapp[s] = !zustand.klapp[s]; LS.set("klapp", zustand.klapp); render(); }},
        el("span", {class: "pfeil", text: "▶"}), s + " · " + n),
        el("div", {class: "klappinhalt"}, sec));
      rail.append(k);
    }
    teile.push(rail);
    haupt.replaceChildren(...teile);
  }

  function metaTeile(e, info, imDetail) {
    const t = [], h = heute();
    if (e.projekt) t.push(el("span", {class: "proj " + farbe(e.projekt), text: "#" + e.projekt}));
    if (info) t.push(el("span", {class: "tag fragetag", text: "Frage an Dich"}));
    if (e.wer) t.push(el("span", {text: "@" + e.wer}));
    if (e.frist && !BM.ZU(e.status)) {
      const d = BM.tageBis(e.frist, h);
      t.push(el("span", {class: "frist" + (d <= 3 ? " knapp" : ""), text: "Frist " + kurz(e.frist) + (d < 0 ? " (vorbei)" : d === 0 ? " (heute)" : "")}));
    }
    if (e.ab && e.ab > h && !BM.ZU(e.status)) t.push(el("span", {text: "ab " + kurz(e.ab)}));
    if (e.alle) t.push(el("span", {class: "tag", text: "↻ " + alleText(e.alle)}));
    if (e.aufwand) t.push(el("span", {class: "tag aufw", text: AUFWAND_TEXT[e.aufwand]}));
    if (e.allein) t.push(el("span", {class: "tag allein", text: "allein"}));
    if (!imDetail && e.notiz) { const n = e.notiz.split("\n").filter(x => x.trim()).length; if (n) t.push(el("span", {class: "nzahl", title: n + " Notizzeilen", text: "💬 " + n})); }
    if (e.status === "Erledigt" && e.erledigt_am) t.push(el("span", {text: "erledigt " + kurz(e.erledigt_am)}));
    if (e.status === "Verworfen" && e.verworfen_am) t.push(el("span", {text: "verworfen " + kurz(e.verworfen_am)}));
    if (imDetail) {
      if (e.seit) t.push(el("span", {text: "seit " + kurz(e.seit)}));
      if (e.zuletzt) t.push(el("span", {text: "zuletzt " + kurz(e.zuletzt)}));
      t.push(el("span", {class: "kid", text: "^" + e.id}));
    }
    return t;
  }

  function karte(e) {
    const info = frageInfo(e), zu = BM.ZU(e.status);
    const cls = "karte" + (e.ab && e.ab > heute() && !zu ? " spaeter" : "") + (e.status === "Erledigt" ? " zu" : "") + (e.status === "Verworfen" ? " zu verworfen" : "");
    const k = el("div", {class: cls, tabindex: "0", role: "button", "data-id": e.id, "aria-label": e.text,
      onclick: () => detail(e.id), onkeydown: (ev) => { if (ev.key === "Enter" && ev.target === k) detail(e.id); }});
    const reihe = el("div", {class: "kreihe"});
    if (!zu && e.status !== "Zurückgestellt") {
      reihe.append(el("button", {type: "button", class: "stern" + (e.fokus ? " an" : ""), "aria-label": e.fokus ? "Stern entfernen" : "Stern setzen",
        title: "Fokus", text: e.fokus ? "★" : "☆", onclick: (ev) => { ev.stopPropagation(); sternUm(e.id); }}));
    }
    reihe.append(el("div", {class: "kinhalt"}, el("div", {class: "ktext", text: e.text}), el("div", {class: "meta"}, metaTeile(e, info, false))));
    if (!zu) reihe.append(el("button", {type: "button", class: "haken", "aria-label": "Erledigt", title: "Erledigt", text: "✓",
      onclick: (ev) => { ev.stopPropagation(); haken(e.id); }}));
    k.append(reihe);
    return k;
  }

  // ------------------------------------------------------------------ Aktionen
  function sternUm(id) {
    return mitEintrag(id, (e, m) => {
      if (e.fokus) { e.fokus = ""; return e; }
      if (m.eintraege.filter(x => x.fokus).length >= BM.FOKUS_MAX) { hinweis("Höchstens " + BM.FOKUS_MAX + " Sterne. Erst einen anderen entfernen."); return false; }
      e.fokus = heute();
      return e;
    });
  }
  function haken(id) {
    const vorher = zustand.m.eintraege.find(x => x.id === id);
    const alt = vorher ? {...vorher} : null;
    return mitEintrag(id, e => { e._neuAb = BM.abhaken(e, heute()); return e; }, (e) => {
      const r = alt ? {text: "Rückgängig", tun: () => mitEintrag(id, x => { Object.assign(x, alt); }, "Zurückgenommen")} : null;
      hinweis(e._neuAb ? "Erledigt. Nächstes Mal ab " + kurz(e._neuAb) + "." : "Erledigt.", r);
      ebeneWeg();
    });
  }

  // ------------------------------------------------------------------ Ebenen (Popup) und Menue
  function ebeneZeigen(panel) {
    const eb = $("ebene");
    eb.replaceChildren(panel);
    eb._art = "";
    if (eb.hidden) {
      eb.hidden = false;
      document.body.classList.add("still");
      if (!(history.state && history.state.ebene)) try { history.pushState({ebene: 1}, ""); } catch (e) { /* file:// */ }
    }
    const f = panel.querySelector("[autofocus]") || panel.querySelector(".zu-btn");
    if (f) f.focus({preventScroll: true});
  }
  function ebeneWeg() {
    const eb = $("ebene");
    if (eb.hidden) return;
    eb.hidden = true;
    eb.replaceChildren();
    document.body.classList.remove("still");
    zustand.detailId = "";
    if (eb._fertig) { const f = eb._fertig; eb._fertig = null; f(""); }
  }
  function ebeneZu() {
    if (history.state && history.state.ebene) history.back(); else ebeneWeg();
  }
  window.addEventListener("popstate", () => { ebeneWeg(); menuZu(); });
  $("ebene").addEventListener("click", (ev) => { if (ev.target === $("ebene")) ebeneZu(); });

  function panel(titel, inhalt, schmal) {
    return el("div", {class: "panel" + (schmal ? " schmal" : ""), role: "dialog", "aria-modal": "true", "aria-label": titel},
      el("div", {class: "pkopf"}, el("h3", {text: titel}), el("button", {type: "button", class: "zu-btn", "aria-label": "Schließen", text: "✕", onclick: ebeneZu})),
      inhalt);
  }
  function frage(titel, text, knoepfe) {
    return new Promise(ok => {
      const p = panel(titel, [el("p", {text}), el("div", {class: "knoepfe"}, knoepfe.map(([t, w], i) =>
        el("button", {type: "button", class: i === 0 ? "speichern" : "", text: t, onclick: () => { const eb = $("ebene"); eb._fertig = null; ebeneZu(); ok(w); }})))], true);
      ebeneZeigen(p);
      $("ebene")._fertig = ok;
    });
  }

  function menuZu() { $("menu").hidden = true; $("menuBtn").setAttribute("aria-expanded", "false"); }
  function menuAuf() {
    const m = $("menu"), punkte = [];
    const knopf = (t, f) => el("button", {type: "button", role: "menuitem", text: t, onclick: () => { menuZu(); f(); }});
    const ort = !Q ? "" : Q.art === "handle" ? "Datei: " + Q.name + " (direkt gespeichert)" : Q.art === "server" ? "Datei auf Deinem PC über das eigene Netz"
      : Q.beispiel ? "Beispiel, nur in diesem Browser" : "Kopie von " + Q.name + " in diesem Browser";
    punkte.push(el("div", {class: "mtext", text: ort}));
    if (!SERVER) {
      punkte.push(knopf("Andere Datei öffnen …", oeffnen));
      punkte.push(knopf("Neues Board anlegen …", anlegen));
    }
    punkte.push(knopf("Einrichtung: Namen, Projekte, Prompt …", () => einrichtung(false)));
    punkte.push(knopf("Wer bin ich? (" + (ich() || "nicht gewählt") + ")", waehleIch));
    punkte.push(el("hr"));
    punkte.push(knopf("Herunterladen (Sicherung)", herunterladen));
    if (Q && Q.art === "kopie" && navigator.canShare) punkte.push(knopf("Datei teilen …", teilen));
    punkte.push(knopf("Prompt für Deine KI kopieren", promptZeigen));
    if (claudeAn()) {
      punkte.push(knopf("Kurz an Claude …", () => kurzFenster("")));
      punkte.push(knopf("Claude einrichten (Prompt) …", claudePromptZeigen));
    }
    punkte.push(el("a", {href: "handy.html", target: "_blank", rel: "noopener", role: "menuitem", text: "Handy anbinden (VPN) ↗"}));
    if (!SERVER) { punkte.push(el("hr")); punkte.push(knopf("Board schließen", () => schliessen(false))); }
    m.replaceChildren(...punkte);
    m.hidden = false;
    $("menuBtn").setAttribute("aria-expanded", "true");
    const erster = m.querySelector("button");
    if (erster) erster.focus({preventScroll: true});
  }
  $("menuBtn").addEventListener("click", (ev) => { ev.stopPropagation(); $("menu").hidden ? menuAuf() : menuZu(); });
  document.addEventListener("click", (ev) => { if (!$("menu").hidden && !$("menu").contains(ev.target)) menuZu(); });

  // ------------------------------------------------------------------ Detail
  // Notiz schreiben, Senden, Verlauf (30.11.2026, wie im Original-Board): jede Karte hat ein Feld. Senden haengt
  // "Name TT.MM. HH:MM (Board, Notiz): Text" an die Notiz, die Karte bleibt offen, Rueckgaengig im Hinweis. Der Verlauf
  // zeigt die Notiz Zeile fuer Zeile (Zeilen von Menschen abgesetzt, aeltere eingeklappt). Entwuerfe und Auswahl
  // ueberleben das Neuzeichnen, wenn die KI inzwischen in die Datei schreibt.
  const entwurf = {};                    // id -> Text im Feld
  const wahlen = {};                     // id -> Auswahl der Entscheidungsliste
  const VERLAUF_SICHTBAR = 8;
  const NOTIZ_TEXT_MAX = 2000;
  const PERSON_ZEILE = /^(\S[^:]{0,40}?)\s+\d{2}\.\d{2}\.\s+\d{2}:\d{2}\s+\(Board(?:, Notiz)?\):/;
  const sendet = {};                     // id -> Notiz wird gerade geschrieben (gegen Doppelklick)
  function detailKern(e) {
    const f = frageInfo(e);
    return [e.status, e.wer, e.allein, e.ab, e.frist, e.fokus, e.text, e.beschreibung, f ? f.frage + "|" + f.liste.length + "|" + f.notizen.length : ""].join("\u0001");
  }
  function detailSig(e) { return e ? [detailKern(e), e.notiz, e.projekt, e.aufwand, e.alle, e.seit, e.zuletzt].join("\u0001") : ""; }
  function detailOffen(id) { const eb = $("ebene"); return !eb.hidden && eb._art === "detail" && zustand.detailId === id; }
  // Schreibt jemand anderes in die Karte, waehrend das Popup offen ist: Wer gerade in einem Feld tippt und nur Notiz
  // oder Meta sich geaendert haben, bekommt nur Verlauf und Meta neu (Tastatur und Cursor bleiben). Sonst ganz neu.
  function detailNachziehen() {
    const eb = $("ebene"), id = zustand.detailId;
    if (eb.hidden || eb._art !== "detail" || !id || !zustand.m) return;
    const e = zustand.m.eintraege.find(x => x.id === id);
    if (!e || detailSig(e) === eb._sig) return;
    const p = eb.querySelector(".panel"), a = document.activeElement;
    if (p && a && p.contains(a) && /^(TEXTAREA|INPUT|SELECT)$/.test(a.tagName) && eb._kern === detailKern(e)) {
      const alt = p.querySelector(".verlauf"), neu = e.notiz ? verlaufHtml(e) : null;
      if (alt && neu) { const o = alt.querySelector(".valt"); if (o && o.open && neu.querySelector(".valt")) neu.querySelector(".valt").open = true; alt.replaceWith(neu); }
      else if (!alt && neu && p.querySelector(".nbox")) p.querySelector(".nbox").before(el("div", {class: "dlabel", text: "Notiz und Verlauf"}), neu);
      const m = p.querySelector(".meta");
      if (m) m.replaceChildren(...metaTeile(e, frageInfo(e), true));
      eb._sig = detailSig(e);
      return;
    }
    detail(id);
  }
  function verlaufHtml(e) {
    const z = e.notiz.split("\n").filter(x => x.trim());
    const zeile = (t) => {
      const m = PERSON_ZEILE.exec(t);
      const art = m ? (gleich(m[1], ich()) ? " person ich" : " person") : /\bBRAUCHT\s+[^:\s]{1,40}\s*:/.test(t) ? " vfrage" : "";
      return el("div", {class: "vz" + art}, mitLinks(t));
    };
    const box = el("div", {class: "dnotiz verlauf"});
    const alt = z.length > VERLAUF_SICHTBAR + 2 ? z.length - VERLAUF_SICHTBAR : 0;
    if (alt) box.append(el("details", {class: "valt"}, el("summary", {text: "Ältere Zeilen (" + alt + ")"}), z.slice(0, alt).map(zeile)));
    box.append(...z.slice(alt).map(zeile));
    return box;
  }
  function notizFeld(e, ph) {
    const ta = el("textarea", {class: "nfeld", "data-fokus": "notiz", placeholder: ph, "aria-label": "Notiz schreiben", maxlength: String(NOTIZ_TEXT_MAX), value: entwurf[e.id] || ""});
    ta.addEventListener("input", () => { if (ta.value) entwurf[e.id] = ta.value; else delete entwurf[e.id]; });
    return ta;
  }
  function notizSenden(id, roh, fehlt, ta, danach) {
    if (sendet[id]) return;
    const text = BM.einzeilig(roh).slice(0, NOTIZ_TEXT_MAX);
    if (!text) { fehlt.textContent = "Erst ins Feld schreiben, was Du festhalten oder sagen willst."; fehlt.hidden = false; ta.focus(); return; }
    if (!ich()) { entwurf[id] = ta.value; hinweis("Erst wählen, wer Du bist. Dein Text bleibt im Feld."); waehleIch(() => detail(id)); return; }
    const zeile = ich() + " " + stempel() + " (Board, Notiz): " + text;
    const feld = ta.value;
    sendet[id] = true;
    delete entwurf[id];
    ta.value = "";
    fehlt.hidden = true;
    mitEintrag(id, x => { x.notiz = (x.notiz ? x.notiz + "\n" : "") + zeile; }, () => {
      if (danach) danach();
      if (detailOffen(id)) detail(id);
      hinweis("Notiz gespeichert.", {text: "Rückgängig", tun: () => mitEintrag(id, x => {
        const z = (x.notiz || "").split("\n"), i = z.lastIndexOf(zeile);
        if (i < 0) { hinweis("Die Zeile steht nicht mehr in der Notiz."); return false; }
        z.splice(i, 1);
        x.notiz = z.join("\n");
      }, () => {
        entwurf[id] = entwurf[id] ? feld + " " + entwurf[id] : feld;
        if (detailOffen(id)) detail(id);
        hinweis("Zurückgenommen, der Text steht wieder im Feld.");
      })});
    }).then(r => {
      delete sendet[id];
      if (r) return;
      entwurf[id] = entwurf[id] ? feld + " " + entwurf[id] : feld;
      if (detailOffen(id)) detail(id);
    });
  }
  function notizBox(e) {
    const ta = notizFeld(e, "Notiz schreiben: Stand, Info, Rückfrage oder Auftrag" + (claudeAn() ? " (Claude liest mit)" : ""));
    const fehlt = el("div", {class: "fehltext", role: "alert", hidden: true});
    const los = () => notizSenden(e.id, ta.value, fehlt, ta);
    ta.addEventListener("keydown", (ev) => { if (ev.key === "Enter" && (ev.ctrlKey || ev.metaKey)) { ev.preventDefault(); los(); } });
    return el("div", {class: "fdbox nbox"}, el("div", {class: "dlabel", text: "Notiz schreiben"}), ta,
      el("div", {class: "dhaupt"}, el("button", {type: "button", class: "senden", text: "➤ Senden", title: "Hängt Deinen Text mit Name und Uhrzeit an die Notiz (Strg+Enter)", onclick: los})), fehlt);
  }

  function detail(id) {
    const e = zustand.m && zustand.m.eintraege.find(x => x.id === id);
    if (!e) return;
    const eb = $("ebene"), altP = !eb.hidden && eb._art === "detail" && zustand.detailId === id ? eb.querySelector(".panel") : null;
    const scroll = altP ? altP.scrollTop : 0;
    const ae = altP && document.activeElement && altP.contains(document.activeElement) ? document.activeElement : null;
    const fokus = ae ? ae.getAttribute("data-fokus") : null;
    const cursor = ae && typeof ae.selectionStart === "number" ? [ae.selectionStart, ae.selectionEnd] : null;
    const altOffen = !!(altP && altP.querySelector(".valt[open]"));
    zustand.detailId = id;
    const info = frageInfo(e), zu = BM.ZU(e.status);
    const inhalt = [];
    inhalt.push(el("div", {class: "dtext", text: e.text}));
    inhalt.push(el("div", {class: "meta"}, metaTeile(e, info, true)));
    if (e.beschreibung) inhalt.push(el("div", {class: "dlabel", text: "Beschreibung"}), el("p", {class: "dbeschr"}, mitLinks(e.beschreibung)));
    if (info) inhalt.push(frageBox(e, info));
    if (e.notiz) inhalt.push(el("div", {class: "dlabel", text: "Notiz und Verlauf"}), verlaufHtml(e));
    if (!info) inhalt.push(notizBox(e));
    const haupt = el("div", {class: "dhaupt"},
      el("button", {type: "button", text: "Bearbeiten", onclick: () => formular(e)}),
      !zu && e.status !== "Zurückgestellt" ? el("button", {type: "button", text: e.fokus ? "★ Stern weg" : "☆ Stern", onclick: () => sternUm(id).then(r => r && detail(id))}) : null,
      zu ? el("button", {type: "button", class: "erl", text: "Wieder öffnen", onclick: () => mitEintrag(id, x => { x.status = "Offen"; }, "Wieder offen").then(r => r && detail(id))})
        : el("button", {type: "button", class: "erl", text: "✓ Erledigt", onclick: () => haken(id)}));
    inhalt.push(haupt);
    const klein = el("div", {class: "dklein"});
    if (!zu) {
      klein.append(el("div", {class: "mlabel", text: "Verschieben (ab wann wieder sichtbar)"}),
        el("div", {class: "mreihe"}, [["+1 Tag", "1t"], ["+1 Woche", "1w"], ["+1 Monat", "1m"]].map(([t, um]) =>
          el("button", {type: "button", text: t, onclick: () => mitEintrag(id, x => { BM.verschieben(x, um, heute()); }, (x) => { hinweis("Verschoben auf " + kurz(x.ab) + "."); if (detailOffen(id)) detail(id); })})),
          datumWahl(e)));
    }
    klein.append(el("div", {class: "mlabel", text: "KI darf ohne Rückfrage"}),
      el("div", {class: "mreihe"}, el("button", {type: "button", class: e.allein ? "an" : "", text: e.allein ? "allein: ja" : "allein: nein",
        title: "allein:ja heißt: die KI darf diese Aufgabe ohne Rückfrage erledigen",
        onclick: () => mitEintrag(id, x => { x.allein = !x.allein; }, (x) => hinweis(x.allein ? "allein: ja" : "allein: nein"))}),
        el("button", {type: "button", text: "ID kopieren", title: "Kopiert ^" + id + " für Nachrichten an die KI", onclick: async () => {
          try { await navigator.clipboard.writeText("^" + id); hinweis("^" + id + " kopiert."); } catch (err) { hinweis("Kopieren ging nicht: ^" + id); }
        }})));
    if (claudeAn()) klein.append(el("div", {class: "mlabel", text: "Claude"}),
      el("div", {class: "mreihe"}, el("button", {type: "button", text: "An Claude zu dieser Karte …", onclick: () => kurzFenster(id)})));
    klein.append(el("div", {class: "mlabel", text: "Status"}),
      el("div", {class: "mreihe"}, BM.STATUS.map(s => el("button", {type: "button", class: s === e.status ? "an" : "", text: s,
        onclick: () => s !== e.status && mitEintrag(id, x => { x.status = s; }, "Status: " + s).then(r => r && detail(id))}))));
    const weg = el("button", {type: "button", class: "weg", text: "Löschen"});
    weg.addEventListener("click", () => {
      if (!weg.classList.contains("sicher")) { weg.classList.add("sicher"); weg.textContent = "Wirklich löschen? Nochmal tippen"; return; }
      aendern(m => { const i = m.eintraege.findIndex(x => x.id === id); if (i < 0) return false; m.eintraege.splice(i, 1); return true; }, "Gelöscht").then(r => r && ebeneZu());
    });
    klein.append(el("div", {class: "mlabel", text: "Lieber „Verworfen“ als löschen: dann bleibt nachvollziehbar, was nicht gemacht wurde."}), el("div", {class: "mreihe"}, weg));
    inhalt.push(klein);
    const p = panel("", inhalt);
    p.querySelector("h3").replaceWith(el("span", {class: "pstatus", text: e.status + " · ^" + e.id}));
    ebeneZeigen(p);
    eb._art = "detail";
    eb._sig = detailSig(e);
    eb._kern = detailKern(e);
    if (altP) {
      if (altOffen && p.querySelector(".valt")) p.querySelector(".valt").open = true;
      p.scrollTop = scroll;
      const f = fokus && p.querySelector('[data-fokus="' + fokus + '"]');
      if (f) {
        f.focus({preventScroll: true});
        if (f.setSelectionRange) { const n = f.value.length; try { f.setSelectionRange(cursor ? Math.min(cursor[0], n) : n, cursor ? Math.min(cursor[1], n) : n); } catch (err) { /* date-Felder */ } }
      }
    }
  }

  // Verschieben auf ein Datum, mit Warnung, wenn die Frist davor liegt (wie im Original)
  function datumWahl(e) {
    const d = el("input", {type: "date", class: "datum", "data-fokus": "datum", "aria-label": "Verschieben auf Datum", min: heute(), value: e.ab && e.ab > heute() ? e.ab : ""});
    let stand = d.value;
    // Chromium meldet "change" schon beim Tippen jedes gueltigen Tages; deshalb erst bei Enter, OK oder Verlassen.
    const uebernehmen = () => {
      const v = d.value;
      if (v === stand) return;
      if (!/^\d{4}-\d{2}-\d{2}$/.test(v) || v <= heute()) {
        if (v) hinweis("Bitte einen Tag nach heute wählen.");
        d.value = stand;
        return;
      }
      stand = v;
      mitEintrag(e.id, x => { x.ab = v; if (x.status === "Zurückgestellt" || x.status === "Wartet auf") x.status = "Offen"; }, (x) => {
        hinweis("Verschoben auf " + kurz(x.ab) + "." + (x.frist && x.frist < x.ab ? " Achtung: Die Frist " + kurz(x.frist) + " liegt davor." : ""));
        if (detailOffen(e.id)) detail(e.id);
      });
    };
    d.addEventListener("blur", uebernehmen);
    d.addEventListener("keydown", (ev) => { if (ev.key === "Enter") { ev.preventDefault(); uebernehmen(); } });
    return el("span", {class: "datumzeile"}, el("label", {class: "datumwahl", title: "Ab welchem Tag die Karte wieder erscheint"}, "Datum …", d),
      el("button", {type: "button", text: "OK", onclick: uebernehmen}));
  }

  function antwortZiel() {
    const n = namen().filter(x => !gleich(x, ich()));
    return n.find(x => KI_NAMEN.test(x)) || n[0] || "";
  }
  function frageBox(e, info) {
    const box = el("div", {class: "fdbox"});
    box.append(el("div", {class: "dlabel", text: "Frage an Dich"}));
    if (info.frage) box.append(el("div", {class: "frage", text: info.frage}));
    if (info.empf) box.append(el("div", {class: "empf", text: "Empfehlung: " + info.empf}));
    const wahl = wahlen[e.id] = wahlen[e.id] || {};
    if (info.notizen.length) box.append(el("div", {class: "fdnotiz"}, info.notizen.map((t, i) => [i ? el("br") : null, "💬 Deine Notiz: ", ...mitLinks(t)]),
      el("span", {text: " (die Frage bleibt offen, bis Du antwortest)"})));
    if (info.liste.length) {
      const liste = el("div", {class: "entliste"});
      const ents = info.liste.map(p => {
        const d = el("div", {class: "ent"});
        const anm = el("input", {type: "text", placeholder: "Anmerkung (optional)", "aria-label": "Anmerkung zu " + p.schluessel, "data-fokus": "anm-" + p.schluessel, value: wahl["_a" + p.schluessel] || ""});
        anm.addEventListener("input", () => { wahl["_a" + p.schluessel] = anm.value; });
        const kn = el("div", {class: "entkn"});
        const werte = p.optionen.length ? p.optionen.map(o => o[0]) : ["ja", "nein"];
        const zeichne = () => {
          d.className = "ent" + (wahl[p.schluessel] ? " ok" : "") + (wahl[p.schluessel] === "nein" ? " nein" : "");
          for (const b of kn.querySelectorAll("button")) {
            const w = b.dataset.w;
            b.className = (w === wahl[p.schluessel] ? "an" : "") + (w === "nein" ? " nein" : "") + (w === p.empfWahl ? " empfk" : "");
          }
        };
        for (const w of werte) kn.append(el("button", {type: "button", "data-w": w, text: w, onclick: () => { wahl[p.schluessel] = wahl[p.schluessel] === w ? "" : w; zeichne(); }}));
        kn.append(anm);
        d.append(el("div", {class: "enttext"}, el("span", {class: "entk", text: p.schluessel}), p.text || "",
          p.empf ? el("span", {class: "entempf", text: " (Empfehlung: " + p.empf + ")"}) : null));
        for (const [b, t] of p.optionen) d.append(el("div", {class: "entopt"}, el("b", {text: b}), " " + t));
        d.append(kn);
        p._anm = anm;
        p._zeichne = zeichne;
        zeichne();
        return d;
      });
      liste.append(...ents);
      box.append(liste);
    }
    const ta = notizFeld(e, info.liste.length ? "Zusatz für alle (optional)" : "Antwort oder Ergänzung (bei Passt freiwillig, bei Senden nötig)");
    ta.setAttribute("aria-label", "Antwort");
    box.append(ta);
    const ziele = namen().filter(x => !gleich(x, ich()));
    const sel = el("select", {"aria-label": "Zurück an"}, el("option", {value: "", text: "@" + (e.wer || "niemand") + " bleibt"}),
      ziele.map(z => el("option", {value: z, text: "zurück an @" + z})));
    sel.value = "_ziel" in wahl ? wahl._ziel : antwortZiel();
    sel.addEventListener("change", () => { wahl._ziel = sel.value; });
    if (ziele.length) box.append(el("label", {text: "Danach zuständig"}), sel);
    const fehlt = el("div", {class: "fehltext", role: "alert", hidden: true});
    const kn = el("div", {class: "dhaupt"});
    const zeile = () => {
      const teile = [];
      for (const p of info.liste) {
        const w = wahl[p.schluessel], a = p._anm.value.trim();
        if (w) teile.push(p.schluessel + " " + w + (a ? " (" + a + ")" : ""));
        else if (a) teile.push(p.schluessel + " offen: " + a);
      }
      return teile;
    };
    const antworten = (text) => {
      const ziel = sel.value;
      mitEintrag(e.id, x => {
        x.notiz = (x.notiz ? x.notiz + "\n" : "") + ich() + " " + stempel() + " (Board): " + BM.einzeilig(text);
        if (ziel) { x.wer = ziel; if (KI_NAMEN.test(ziel)) x.allein = true; }
        if (x.ab && x.ab > heute()) x.ab = "";
        if (x.status === "Wartet auf" || x.status === "Zurückgestellt") x.status = "Offen";
      }, "Antwort gespeichert").then(r => { if (r) { delete entwurf[e.id]; delete wahlen[e.id]; ebeneZu(); } });
    };
    if (info.liste.length) {
      kn.append(el("button", {type: "button", text: "Rest wie empfohlen", onclick: () => {
        for (const p of info.liste) if (!wahl[p.schluessel] && p.empfWahl) { wahl[p.schluessel] = p.empfWahl; p._zeichne(); }
      }}));
      kn.append(el("button", {type: "button", class: "allesend", text: "Alle senden", onclick: () => {
        const t = zeile();
        const offen = info.liste.filter(p => !wahl[p.schluessel]).map(p => p.schluessel);
        if (!t.length && !ta.value.trim()) { fehlt.textContent = "Noch nichts gewählt."; fehlt.hidden = false; return; }
        antworten(t.join(", ") + (offen.length && !t.some(s => s.includes(" offen:")) ? (t.length ? ", " : "") + offen.join(", ") + " offen" : "") + (ta.value.trim() ? ". " + ta.value.trim() : ""));
      }}));
    } else {
      kn.append(el("button", {type: "button", class: "passt", text: "Passt", onclick: () => antworten("Passt." + (ta.value.trim() ? " " + ta.value.trim() : ""))}));
    }
    kn.append(el("button", {type: "button", class: "nurnotiz", text: "💬 Nur Notiz, Frage bleibt offen", title: "Schreibt Deinen Text als Notiz (Rückfrage, Nachbessern, Info). Deine Auswahl bleibt stehen.", onclick: () => {
      notizSenden(e.id, ta.value, fehlt, ta);
    }}));
    box.append(kn, fehlt);
    return box;
  }

  // ------------------------------------------------------------------ Formular Neu / Bearbeiten
  function datalist(id, werte) { return el("datalist", {id}, werte.map(w => el("option", {value: w}))); }
  function formular(e) {
    const neu = !e;
    const v = e ? {...e} : {...BM.leer("Offen"), wer: ich()};
    const f = {
      text: el("input", {type: "text", value: v.text, autofocus: true, "aria-label": "Titel", maxlength: "2000"}),
      beschreibung: el("textarea", {value: v.beschreibung, "aria-label": "Beschreibung"}),
      projekt: el("input", {type: "text", value: v.projekt, list: "dlProj", autocomplete: "off", "aria-label": "Projekt"}),
      wer: el("input", {type: "text", value: v.wer, list: "dlWer", autocomplete: "off", "aria-label": "Wer"}),
      status: el("select", {"aria-label": "Status"}, BM.STATUS.map(s => el("option", {value: s, text: s}))),
      aufwand: el("select", {"aria-label": "Aufwand"}, el("option", {value: "", text: "keine Angabe"}), BM.AUFWAND.map(a => el("option", {value: a, text: AUFWAND_TEXT[a]}))),
      ab: el("input", {type: "date", value: v.ab, "aria-label": "Ab"}),
      frist: el("input", {type: "date", value: v.frist, "aria-label": "Frist"}),
      alle: el("select", {"aria-label": "Wiederholen"}, el("option", {value: "", text: "nicht"}), Object.keys(ALLE_TEXT).map(a => el("option", {value: a, text: ALLE_TEXT[a]}))),
      allein: el("input", {type: "checkbox", checked: v.allein}),
      notiz: el("textarea", {value: v.notiz, class: "gross", "aria-label": "Notiz"}),
    };
    f.status.value = v.status;
    f.aufwand.value = v.aufwand;
    if (v.alle && !ALLE_TEXT[v.alle]) f.alle.append(el("option", {value: v.alle, text: alleText(v.alle)}));
    f.alle.value = v.alle;
    const fehlt = el("div", {class: "fehltext", role: "alert", hidden: true});
    const lies = () => ({
      text: BM.einzeilig(f.text.value), beschreibung: BM.mehrzeilig(f.beschreibung.value),
      projekt: f.projekt.value.trim().replace(/^#/, "").toLowerCase(), wer: BM.einzeilig(f.wer.value).replace(/^@/, ""),
      status: f.status.value, aufwand: f.aufwand.value, ab: f.ab.value, frist: f.frist.value, alle: f.alle.value,
      allein: f.allein.checked, notiz: BM.mehrzeilig(f.notiz.value),
    });
    const alt = lies();
    const speichern = () => {
      const w = lies();
      if (!w.text) { fehlt.textContent = "Bitte einen Titel eingeben."; fehlt.hidden = false; f.text.focus(); return; }
      if (w.projekt && !BM.PROJ_RE.test("#" + w.projekt)) { fehlt.textContent = "Projekt nur aus Buchstaben, Ziffern, - und _ (mit Buchstabe vorn)."; fehlt.hidden = false; return; }
      const kuerzen = (x) => {
        if (x.text.length > BM.TITEL_LANG) { x.beschreibung = x.text + (x.beschreibung ? "\n" + x.beschreibung : ""); x.text = BM.titelKurz(x.text); }
      };
      if (neu) {
        aendern(m => {
          const x = Object.assign(BM.leer(w.status), w, {seit: heute()});
          kuerzen(x);
          m.eintraege.unshift(x);
          return x;
        }, "Angelegt").then(x => { if (x) { zustand.tab = x.status; ebeneWeg(); render(); } });
      } else {
        mitEintrag(e.id, x => {
          for (const k of Object.keys(w)) if (w[k] !== alt[k]) x[k] = w[k];
          kuerzen(x);
        }, "Gespeichert").then(r => r && detail(e.id));
      }
    };
    const feld = (t, x) => [el("label", {text: t}), x];
    const inhalt = el("form", {onsubmit: (ev) => { ev.preventDefault(); speichern(); }},
      feld("Titel", f.text),
      feld("Beschreibung", f.beschreibung),
      el("div", {class: "zeile2"}, el("div", null, feld("Projekt", f.projekt)), el("div", null, feld("Wer (zuständig)", f.wer))),
      datalist("dlProj", projekte()), datalist("dlWer", namen()),
      el("div", {class: "zeile2"}, el("div", null, feld("Status", f.status)), el("div", null, feld("Aufwand", f.aufwand))),
      el("div", {class: "zeile2"}, el("div", null, feld("Ab (vorher ausgeblendet)", f.ab)), el("div", null, feld("Frist", f.frist))),
      feld("Wiederholen", f.alle),
      el("label", {class: "haekchen"}, f.allein, "Allein machbar (ohne Rückfrage)"),
      feld("Notiz", f.notiz),
      fehlt,
      el("div", {class: "knoepfe"}, el("button", {type: "submit", class: "speichern", text: neu ? "Anlegen" : "Speichern"}),
        el("button", {type: "button", text: "Abbrechen", onclick: () => neu ? ebeneZu() : detail(e.id)})));
    ebeneZeigen(panel(neu ? "Neue Aufgabe" : "Bearbeiten", inhalt));
  }

  // ------------------------------------------------------------------ Einrichtung (schreibt in den Kopf der Datei)
  function standardPrompt(namenListe) {
    const n = namenListe.filter(x => !KI_NAMEN.test(x));
    const ki = namenListe.find(x => KI_NAMEN.test(x)) || "KI";
    const wer = n[0] || "NAME";
    return [
      "Du hilfst " + (n.length ? n.join(" und ") : "mir") + " mit dieser Aufgabenliste (Board-Datei im Markdown-Format).",
      "Bearbeite nur Aufgaben mit @" + ki + ". Schreibe Deinen Stand als eingerückte Zeile unter die Aufgabe, mit Datum.",
      "Brauchst Du eine Entscheidung, schreibe eine Zeile „BRAUCHT " + wer.toUpperCase() + ": Frage. Empfehlung: Dein Tipp“ und setze @" + wer + ".",
      "Mehrere Entscheidungen: je Zeile „E1 Frage (Empfehlung)“, Auswahl als „a …; b …“.",
      "Zeilen „Name TT.MM. HH:MM (Board, Notiz): …“ unter einer Aufgabe sind Nachrichten an Dich: lesen, umsetzen oder darunter antworten.",
      "Lösche nichts. Erledigtes bekommt [x] und steht unter „## Erledigt“.",
    ].join("\n");
  }
  function einrichtung(neuesBoard, fertig) {
    const c = cfg();
    const f = {
      titel: el("input", {type: "text", value: c.titel || (neuesBoard && Q ? Q.name.replace(/\.(md|markdown|txt)$/i, "") : ""), autofocus: true, placeholder: "z. B. Familie Muster"}),
      namen: el("input", {type: "text", value: c.namen.join(", "), placeholder: "z. B. Anna, Ben, KI"}),
      ich: el("input", {type: "text", value: ich(), list: "dlIch", placeholder: "Dein Name aus der Liste"}),
      projekte: el("input", {type: "text", value: c.projekte.join(", "), placeholder: "z. B. haushalt, garten, arbeit"}),
      prompt: el("textarea", {class: "gross", value: c.prompt}),
      claude: el("input", {type: "checkbox", checked: !!c.claude}),
      inbox: el("input", {type: "text", value: c.inbox || "inbox", placeholder: "inbox"}),
    };
    const claudeFelder = el("div", {class: "claudefelder", hidden: !c.claude},
      el("label", {text: "Inbox-Ordner (neben der Board-Datei)"}), f.inbox,
      el("p", {class: "hilfe", text: "Dateien, die Claude durchsehen soll. Den Prompt für Deine Claude-Sitzung findest Du danach im Menü unter „Claude einrichten (Prompt)“."}));
    f.claude.addEventListener("change", () => { claudeFelder.hidden = !f.claude.checked; });
    const dl = el("datalist", {id: "dlIch"});
    const dlNeu = () => dl.replaceChildren(...BM.liste(f.namen.value).map(n => el("option", {value: n})));
    f.namen.addEventListener("input", dlNeu);
    dlNeu();
    const vorschlag = el("button", {type: "button", text: "Vorschlag einsetzen", onclick: () => { f.prompt.value = standardPrompt(BM.liste(f.namen.value)); }});
    const fehlt = el("div", {class: "fehltext", role: "alert", hidden: true});
    const speichern = () => {
      const projekteWerte = BM.liste(f.projekte.value).map(p => p.toLowerCase());
      const falsch = projekteWerte.find(p => !BM.PROJ_RE.test("#" + p));
      if (falsch) { fehlt.textContent = "„" + falsch + "“ geht nicht als Projekt: nur Buchstaben, Ziffern, - und _ (mit Buchstabe vorn), keine Leerzeichen."; fehlt.hidden = false; return; }
      const inboxWert = BM.einzeilig(f.inbox.value).replace(/\\/g, "/").replace(/\/+$/, "") || "inbox";
      if (f.claude.checked && (/^\/|^[a-z]:|(^|\/)\.\.(\/|$)|[*?"<>|]/i.test(inboxWert))) {
        fehlt.textContent = "Der Inbox-Ordner muss ein Ordner neben der Board-Datei sein, z. B. „inbox“ (kein ganzer Pfad, kein „..“)."; fehlt.hidden = false; return;
      }
      const neu = {titel: BM.einzeilig(f.titel.value), namen: BM.liste(f.namen.value), projekte: projekteWerte, prompt: f.prompt.value.trim(),
        claude: f.claude.checked, inbox: inboxWert};
      LS.set("ich", BM.einzeilig(f.ich.value));
      aendern(m => { m.kopf = BM.kopfSchreiben(m.kopf, neu); m.cfg = BM.kopfLesen(m.kopf); return true; }, "Einrichtung gespeichert")
        .then(r => { if (r) { ebeneWeg(); if (fertig) fertig(); } });
    };
    const feld = (t, x, hilfe) => [el("label", {text: t}), x, hilfe ? el("p", {class: "hilfe", text: hilfe}) : null];
    const inhalt = el("form", {onsubmit: (ev) => { ev.preventDefault(); speichern(); }},
      el("p", {class: "hilfe", text: "Das steht danach oben in Deiner Datei. Du kannst es dort auch von Hand ändern."}),
      feld("Name des Boards", f.titel),
      feld("Namen (mit Komma getrennt)", f.namen, "Alle, die Aufgaben bekommen. Auch Deine KI, z. B. „KI“."),
      feld("Wer bin ich auf diesem Gerät?", f.ich, "Wird nur in diesem Browser gemerkt, nicht in der Datei."), dl,
      feld("Projekte (mit Komma getrennt)", f.projekte, "Kleinbuchstaben ohne Leerzeichen. In Aufgaben als #projekt."),
      feld("Prompt für Deine KI", f.prompt, "Arbeitsanweisung für eine KI, die die Datei mitbearbeitet. Steht in der Datei unter „### Prompt“."),
      el("div", {class: "mreihe"}, vorschlag),
      el("label", {class: "haekchen"}, f.claude, "Claude-Anbindung: Kurz an Claude, Inbox, Online-Anzeige"),
      el("p", {class: "hilfe", text: "Standard aus. Läuft ohne Netz über die Datei: Deine eigene Claude-Code-Sitzung liest sie und antwortet hinein. " + GRENZE_TEXT}),
      claudeFelder,
      fehlt,
      el("div", {class: "knoepfe"}, el("button", {type: "submit", class: "speichern", text: "In die Datei schreiben"}),
        el("button", {type: "button", text: "Abbrechen", onclick: ebeneZu})));
    if (neuesBoard && !f.prompt.value) f.prompt.value = standardPrompt(c.namen);
    ebeneZeigen(panel(neuesBoard ? "Neues Board einrichten" : "Einrichtung", inhalt));
  }

  function waehleIch(danach) {
    const n = namen();
    const eingabe = el("input", {type: "text", value: ich(), list: "dlIch2", autofocus: true});
    const fertig = () => { render(); if (typeof danach === "function" && ich()) danach(); else ebeneZu(); };
    const inhalt = el("form", {onsubmit: (ev) => { ev.preventDefault(); LS.set("ich", BM.einzeilig(eingabe.value)); fertig(); }},
      el("p", {class: "hilfe", text: "Damit die Maske Fragen an Dich erkennt („BRAUCHT NAME: …“). Wird nur in diesem Browser gemerkt."}),
      n.length ? el("div", {class: "mreihe"}, n.map(x => el("button", {type: "button", text: x, onclick: () => { LS.set("ich", x); fertig(); }}))) : null,
      el("label", {text: "Oder Name eingeben"}), eingabe, datalist("dlIch2", n),
      el("div", {class: "knoepfe"}, el("button", {type: "submit", class: "speichern", text: "Übernehmen"})));
    ebeneZeigen(panel("Wer bist Du?", inhalt, true));
  }

  // ------------------------------------------------------------------ Prompt fuer die KI
  const FORMAT_HILFE = [
    "So ist die Datei aufgebaut (bitte genau so schreiben, sonst kann die Board-Maske sie nicht lesen):",
    "- Abschnitte als Überschriften: ## Offen, ## Wartet auf, ## Zurückgestellt, ## Erledigt, ## Verworfen.",
    "- Eine Aufgabe ist eine Zeile: - [ ] Titel #projekt @wer allein:ja alle:1w aufwand:u30m ab:JJJJ-MM-TT frist:JJJJ-MM-TT seit:JJJJ-MM-TT ^id",
    "  Nur Titel und ^id sind Pflicht. ^id sind 6 Zeichen 0-9a-f und bleiben immer gleich. Neue Aufgaben ohne ^id ergänzt die Maske selbst.",
    "  aufwand: u5m, u30m, u2h oder ab2h. alle: Zahl plus t, w, m oder j (wiederholen). fokus:JJJJ-MM-TT ist der Stern.",
    "- Erledigt: - [x] ... erledigt:JJJJ-MM-TT unter ## Erledigt. Verworfen: - [-] ... verworfen:JJJJ-MM-TT unter ## Verworfen.",
    "- Darunter eingerückt (zwei Leerzeichen): zuerst Zeilen „Beschreibung: …“, dann die Notiz, Zeile für Zeile.",
    "- Fragen an einen Menschen als Notizzeile: BRAUCHT NAME: Frage. Empfehlung: Tipp. Die Antwort kommt als Zeile „Name TT.MM. HH:MM (Board): …“.",
    "- Notizen aus der Maske: Zeile „Name TT.MM. HH:MM (Board, Notiz): Text“ (Info, Rückfrage oder Auftrag zu dieser Aufgabe, eine offene Frage bleibt offen). Wer zuständig ist, antwortet darunter als neue eingerückte Zeile mit Datum; nie ändern oder löschen.",
    "- Mehrere Entscheidungen darunter je Zeile: E1 Frage (Empfehlung). Mit Auswahl: E2 Thema: a Option; b Option (b).",
    "- Alles über der ersten ##-Überschrift ist der Kopf (Name, Namen:, Projekte:, ### Prompt). Nichts löschen, was Du nicht verstehst.",
    "- Mit Claude-Anbindung stehen im Kopf auch „Claude: an“, „Inbox: ordner“, „Claude online: JJJJ-MM-TT HH:MM“ und der Abschnitt „### An Claude“.",
  ].join("\n");
  function promptText() {
    const c = cfg();
    return (c.prompt ? c.prompt + "\n\n" : "") + "Die Datei heißt " + (Q ? Q.name : "board.md") + ".\n" + FORMAT_HILFE;
  }
  function promptZeigen() {
    const text = promptText();
    const pre = el("pre", {class: "prompt", text});
    const kopieren = el("button", {type: "button", class: "speichern", text: "Kopieren", onclick: async () => {
      try { await navigator.clipboard.writeText(text); hinweis("Prompt kopiert."); }
      catch (e) { const r = document.createRange(); r.selectNodeContents(pre); const s = getSelection(); s.removeAllRanges(); s.addRange(r); hinweis("Text ist markiert: jetzt Strg+C bzw. Kopieren."); }
    }});
    ebeneZeigen(panel("Prompt für Deine KI", [el("p", {class: "hilfe", text: "Gib diesen Text Deiner KI (z. B. einem Coding-Assistenten mit Zugriff auf die Datei). Der erste Teil kommt aus Deiner Einrichtung, der Rest erklärt das Format."}),
      pre, el("div", {class: "knoepfe"}, kopieren)]));
  }

  // ------------------------------------------------------------------ Claude-Anbindung (optional, Standard aus)
  // Ohne Netz: Kurznachrichten stehen in der Board-Datei unter "### An Claude". Deine eigene Claude-Code-Sitzung liest die
  // Datei regelmaessig, antwortet darunter und setzt den Herzschlag "Claude online: JJJJ-MM-TT HH:MM" im Kopf.
  const ONLINE_MIN = 5;                  // Herzschlag hoechstens so alt: online
  const INBOX_PAUSE = 60000;             // Inbox-Anstoss hoechstens einmal pro Minute
  const INBOX_MAX = 25 * 1024 * 1024;    // je Datei
  const KURZ_MAX = 2000;
  const INBOX_META = document.querySelector('meta[name="board-inbox"]');
  const INBOX_SERVER = SERVER && !!INBOX_META;
  const INBOX_DIENST = INBOX_SERVER ? (INBOX_META.getAttribute("content") || "inbox") : "";   // Ordner, in den der Dienst ablegt
  const KANN_ORDNER = typeof window.showDirectoryPicker === "function";
  const GRENZE_TEXT = "Claude antwortet nur, solange Deine Claude-Code-Sitzung mit dem Einrichtungs-Prompt läuft, mit bis zu 1 Minute Verzug.";
  let kurzFuellen = null;   // fuellt den Verlauf im offenen Kurz-Fenster nach
  function abk(t, n) { t = String(t || ""); return t.length > n ? t.slice(0, n).replace(/\s+\S*$/, "") + " …" : t; }
  function zeitJetzt() { const d = new Date(); return heute() + " " + zwei(d.getHours()) + ":" + zwei(d.getMinutes()); }
  function zeitKurz(z) { return z ? kurz(z.slice(0, 10)) + " " + z.slice(11) : ""; }
  function claudeAn() { return !!(zustand.m && cfg().claude); }
  function onlineAlter() {
    const z = cfg().online;
    if (!z) return null;
    const [d, u] = z.split(" "), [j, mo, t] = d.split("-").map(Number), [h, mi] = u.split(":").map(Number);
    return (Date.now() - new Date(j, mo - 1, t, h, mi).getTime()) / 60000;
  }
  function istOnline() { const a = onlineAlter(); return a !== null && a <= ONLINE_MIN && a > -3; }
  function ungelesen() { return claudeAn() ? cfg().kurz.filter(x => x.ungelesen) : []; }

  function renderClaude() {
    const b = $("claudeBtn");
    if (!claudeAn()) { b.hidden = true; return; }
    const on = istOnline(), neu = ungelesen().length;
    b.hidden = false;
    b.className = "cbtn" + (on ? " on" : "") + (neu ? " neu" : "");
    b.textContent = (on ? "Claude online" : "Claude offline") + (neu ? " · " + neu + " neu" : "");
    b.title = on ? "Herzschlag " + zeitKurz(cfg().online) + ". " + GRENZE_TEXT
      : (cfg().online ? "Zuletzt online " + zeitKurz(cfg().online) + ". " : "Noch nie verbunden. ") + GRENZE_TEXT;
    if (kurzFuellen && document.contains(kurzFuellen.ziel)) kurzFuellen();
  }
  setInterval(() => { if (claudeAn()) renderClaude(); }, 30000);

  function kurzSenden(text, karte) {
    text = BM.einzeilig(text);
    if (!text) return Promise.resolve(false);
    if (text.length > KURZ_MAX) { hinweis("Bitte kürzer fassen (höchstens " + KURZ_MAX + " Zeichen)."); return Promise.resolve(false); }
    const id = "k" + [...zufall(3)].map(b => b.toString(16).padStart(2, "0")).join("");
    return aendern(m => {
      m.kopf = BM.kurzNeu(m.kopf, {t: zeitJetzt(), wer: ich() || "Board", text, karte: karte || "", id});
      m.cfg = BM.kopfLesen(m.kopf);
      return true;
    }, Q && Q.art === "kopie" && !Q.beispiel ? "Gespeichert. Claude sieht es erst in der heruntergeladenen Datei." : "An Claude geschickt.");
  }
  function kurzGelesen(id) {
    return aendern(m => {
      const k = BM.kurzGelesen(m.kopf, id, zeitJetzt());
      if (!k) return false;
      m.kopf = k;
      m.cfg = BM.kopfLesen(k);
      return true;
    });
  }
  function inboxAnstossen(zusatz) {
    const seit = Date.now() - LS.get("inboxZeit", 0);
    if (!zusatz && seit < INBOX_PAUSE && seit >= 0) { hinweis("Eben erst angestoßen. Noch " + Math.ceil((INBOX_PAUSE - seit) / 1000) + " s."); return Promise.resolve(false); }
    LS.set("inboxZeit", Date.now());
    return kurzSenden("📥 Inbox durchsehen" + (zusatz ? ": " + zusatz : ""));
  }

  // Dateien in den Inbox-Ordner legen: ueber den Board-Dienst (--inbox) oder direkt in einen gewaehlten Ordner.
  async function inboxOrdner(fragen) {
    const g = await DB.get("inbox");
    let h = g && g.fuer === (Q && Q.name) ? g.handle : null;
    if (h) {
      let r = await h.queryPermission({mode: "readwrite"});
      if (r !== "granted" && fragen) r = await h.requestPermission({mode: "readwrite"});
      if (r === "granted") return h;
      if (!fragen) return null;
    }
    if (!fragen) return null;
    try { h = await window.showDirectoryPicker({id: "board-inbox", mode: "readwrite"}); }
    catch (e) { if (e.name !== "AbortError") fehler(e); return null; }
    await DB.set("inbox", {handle: h, fuer: Q && Q.name});
    return h;
  }
  function sichererName(n) {
    const s = String(n || "datei").normalize("NFC").replace(/[\\/:*?"<>|\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, "_").slice(0, 120).replace(/^[.\s]+|[.\s]+$/g, "");
    return !s ? "datei" : /^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³]|conin\$|conout\$)(\..*)?$/i.test(s) ? "datei_" + s : s;
  }
  async function freierName(dir, name) {
    const punkt = name.lastIndexOf("."), stamm = punkt > 0 ? name.slice(0, punkt) : name, end = punkt > 0 ? name.slice(punkt) : "";
    for (let i = 1; i < 1000; i++) {
      const n = i === 1 ? name : stamm + " (" + i + ")" + end;
      try { await dir.getFileHandle(n); } catch (e) { if (e.name === "NotFoundError") return n; throw e; }
    }
    throw new Error("Zu viele Dateien mit dem Namen " + name);
  }
  async function inboxAblegen(dateien) {
    dateien = [...dateien];
    if (!dateien.length) return;
    const zuGross = dateien.find(d => d.size > INBOX_MAX);
    if (zuGross) { hinweis("„" + zuGross.name + "“ ist größer als 25 MB."); return; }
    const namen = [];
    try {
      if (INBOX_SERVER) {
        for (const d of dateien) {
          const r = await fetch("inbox/" + encodeURIComponent(sichererName(d.name)), {method: "PUT", cache: "no-store", body: d,
            headers: {"Content-Type": "application/octet-stream"}});
          if (!r.ok) throw new Error("Ablegen fehlgeschlagen (" + r.status + ")");
          namen.push((await r.json()).name);
        }
      } else {
        const dir = await inboxOrdner(true);
        if (!dir) return;
        for (const d of dateien) {
          const n = await freierName(dir, sichererName(d.name));
          const w = await (await dir.getFileHandle(n, {create: true})).createWritable();
          await w.write(d);
          await w.close();
          namen.push(n);
        }
      }
    } catch (e) { fehler(e); if (!namen.length) return; }
    const liste = namen.slice(0, 5).join(", ") + (namen.length > 5 ? " und " + (namen.length - 5) + " weitere" : "");
    const ordner = INBOX_SERVER ? INBOX_DIENST : (cfg().inbox || "inbox");
    await inboxAnstossen(namen.length + (namen.length === 1 ? " Datei" : " Dateien") + " neu in „" + ordner + "“ (" + liste + ")");
  }

  function kurzFenster(karte) {
    const c = cfg(), entwurfKey = "kurzEntwurf";
    const ta = el("textarea", {value: LS.get(entwurfKey, ""), autofocus: true, maxlength: String(KURZ_MAX),
      placeholder: "Kurze Nachricht an Claude …", "aria-label": "Nachricht an Claude"});
    ta.addEventListener("input", () => LS.set(entwurfKey, ta.value));
    const karteE = karte && zustand.m.eintraege.find(x => x.id === karte);
    const senden = () => kurzSenden(ta.value, karte).then(r => { if (r) { ta.value = ""; LS.set(entwurfKey, ""); } });
    ta.addEventListener("keydown", (ev) => { if (ev.key === "Enter" && (ev.ctrlKey || ev.metaKey)) { ev.preventDefault(); senden(); } });
    const status = el("p", {class: "cstatus"});
    const liste = el("div", {class: "kurzliste"});
    const fuellen = () => {
      const k = cfg();
      const on = istOnline();
      status.replaceChildren(el("span", {class: "cpunkt" + (on ? " on" : "")}), on ? "Claude ist online (Herzschlag " + zeitKurz(k.online) + ")."
        : k.online ? "Claude ist offline, zuletzt " + zeitKurz(k.online) + "." : "Claude war noch nie verbunden. Einrichten über „Claude einrichten (Prompt)“.");
      const eintraege = k.kurz.slice().reverse().slice(0, 30);
      liste.replaceChildren(...(eintraege.length ? eintraege.map(x => {
        const ref = x.karte && zustand.m.eintraege.find(e => e.id === x.karte);
        return el("div", {class: "kurz" + (x.ungelesen ? " ungelesen" : "")},
          el("div", {class: "kmeta"}, zeitKurz(x.t) + " · " + x.wer, ref ? el("button", {type: "button", class: "klink", text: "Karte: " + abk(ref.text, 40),
            onclick: () => detail(ref.id)}) : null),
          el("div", {class: "ktxt"}, mitLinks(x.text)),
          x.antworten.map(a => el("div", {class: "antwort"}, el("div", {class: "kmeta", text: "Claude · " + zeitKurz(a.t)}), el("div", {class: "ktxt"}, mitLinks(a.text)))),
          x.antworten.length ? null : el("div", {class: "kmeta warte", text: on ? "wartet auf Claude …" : "noch keine Antwort"}),
          x.ungelesen ? el("div", {class: "mreihe"}, el("button", {type: "button", text: "Gelesen", onclick: () => kurzGelesen(x.id)})) : null);
      }) : [el("div", {class: "leer", text: "Noch keine Nachrichten."})]));
    };
    fuellen();
    kurzFuellen = fuellen;
    kurzFuellen.ziel = liste;
    const inbox = [];
    const inboxName = INBOX_SERVER ? INBOX_DIENST : (c.inbox || "inbox");
    if (INBOX_SERVER || (KANN_ORDNER && Q && Q.art === "handle")) {
      const wahl = el("input", {type: "file", multiple: true, hidden: true, onchange: () => { inboxAblegen(wahl.files); wahl.value = ""; }});
      const zone = el("div", {class: "ablage", tabindex: "0", role: "button", "aria-label": "Dateien in die Inbox legen", onclick: () => wahl.click(),
        onkeydown: (ev) => { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); wahl.click(); } }},
        el("b", {text: "Dateien hierher ziehen"}), " oder tippen zum Auswählen. Sie landen im Ordner „" + inboxName + "“" +
        (INBOX_SERVER ? " auf Deinem PC" : " (beim ersten Mal wählst Du ihn aus)") + ", danach sagt die Maske Claude Bescheid.", wahl);
      zone.addEventListener("dragover", (ev) => { ev.preventDefault(); zone.classList.add("drueber"); });
      zone.addEventListener("dragleave", () => zone.classList.remove("drueber"));
      zone.addEventListener("drop", (ev) => { ev.preventDefault(); zone.classList.remove("drueber"); inboxAblegen(ev.dataTransfer.files); });
      inbox.push(zone);
      if (INBOX_SERVER && INBOX_DIENST !== (c.inbox || "inbox")) inbox.push(el("p", {class: "hilfe", text: "Achtung: Der Dienst legt in „" + INBOX_DIENST +
        "“ ab, in der Einrichtung steht „" + (c.inbox || "inbox") + "“. Die Maske nennt Claude den Ordner bei jedem Ablegen mit."}));
    } else {
      inbox.push(el("p", {class: "hilfe", text: "Dein Browser kann keine Dateien in einen Ordner legen. Lege sie mit dem Dateimanager in den Ordner „" +
        inboxName + "“ neben der Board-Datei und tippe dann auf „Inbox durchsehen lassen“."}));
    }
    inbox.push(el("div", {class: "mreihe"}, el("button", {type: "button", text: "📥 Inbox durchsehen lassen", onclick: () => inboxAnstossen("")})));
    const inhalt = [
      el("p", {class: "hilfe grenze", text: GRENZE_TEXT}),
      status,
      karteE ? el("p", {class: "hilfe", text: "Zur Karte: " + abk(karteE.text, 80)}) : null,
      ta,
      el("div", {class: "knoepfe"}, el("button", {type: "button", class: "speichern", text: "Senden", onclick: senden}),
        el("span", {class: "hilfe", text: "Strg+Enter"})),
      el("div", {class: "dlabel", text: "Inbox"}), inbox,
      el("div", {class: "dlabel", text: "Verlauf (neueste oben)"}), liste,
    ];
    ebeneZeigen(panel(karteE ? "An Claude zu dieser Karte" : "Kurz an Claude", inhalt));
  }

  function claudePromptText() {
    const c = cfg(), name = Q ? Q.name : "board.md", inbox = c.inbox || "inbox";
    return [
      "Du bist meine Claude-Code-Sitzung für das Board „" + (c.titel || "Board") + "“. Die Board-Datei heißt " + name + " und liegt in dem Ordner, in dem Du gestartet wurdest.",
      "Starte mich so: Claude Code im Ordner der Board-Datei öffnen und eingeben: /loop 1m (dann diesen ganzen Text einfügen).",
      "",
      "Bei jedem Durchlauf:",
      "1. Lies " + name + " frisch ein. Ändere nur die Stellen, die hier beschrieben sind, und schreibe sofort zurück. Schreibe nie eine ältere Fassung zurück.",
      "2. Herzschlag: Setze im Kopf der Datei (über der ersten ##-Überschrift) die Zeile „Claude online: JJJJ-MM-TT HH:MM“ auf die aktuelle Ortszeit. Fehlt sie, füge sie direkt unter „Claude: an“ ein. Mindestens alle 3 Minuten, auch wenn sonst nichts zu tun ist.",
      "3. Kurznachrichten stehen im Kopf unter „### An Claude“, je Zeile: „- JJJJ-MM-TT HH:MM Name: Text ^kxxxxxx“, manchmal mit „karte:id“ (dann geht es um die Aufgabe mit dieser ^id).",
      "   Neu ist ein Eintrag ohne eingerückte Zeile „Claude …:“ darunter. Antworte direkt darunter, zwei Leerzeichen eingerückt: „  Claude JJJJ-MM-TT HH:MM: Deine Antwort“.",
      "   Weitere Zeilen der Antwort ebenfalls zwei Leerzeichen eingerückt. Kurz und konkret. Zeilen „gelesen …“ setzt die Maske, nicht anfassen. Einträge nie löschen.",
      "4. Beginnt eine Nachricht mit „📥 Inbox durchsehen“: Sieh den Ordner „" + inbox + "“ neben der Board-Datei durch (nennt die Nachricht einen anderen Ordner, diesen). Lege zu jeder neuen Datei eine Aufgabe an oder ergänze eine passende,",
      "   verschiebe bearbeitete Dateien nach „" + inbox + "/erledigt“ und antworte unter der Nachricht in einem Satz, was Du gemacht hast.",
      "4b. Notizen an Karten: Zeilen „Name TT.MM. HH:MM (Board, Notiz): …“ ohne spätere Zeile von Dir an derselben Aufgabe sind neu. Lies sie, setze sie um oder antworte direkt darunter (eingerückt, „Claude TT.MM. HH:MM: …“).",
      "5. Nichts, was Geld kostet, etwas veröffentlicht oder Nachrichten an andere schickt, ohne Rückfrage: dafür eine Zeile „BRAUCHT NAME: Frage. Empfehlung: …“ an der passenden Aufgabe.",
      "",
      "Grenze: Die Maske zeigt „Claude online“, solange der Herzschlag höchstens " + ONLINE_MIN + " Minuten alt ist. Antworten gibt es nur, solange diese Sitzung läuft, mit bis zu 1 Minute Verzug.",
      "",
      promptText(),
    ].join("\n");
  }
  function claudePromptZeigen() {
    const text = claudePromptText();
    const pre = el("pre", {class: "prompt", text});
    const kopieren = el("button", {type: "button", class: "speichern", text: "Kopieren", onclick: async () => {
      try { await navigator.clipboard.writeText(text); hinweis("Prompt kopiert."); }
      catch (e) { const r = document.createRange(); r.selectNodeContents(pre); const s = getSelection(); s.removeAllRanges(); s.addRange(r); hinweis("Text ist markiert: jetzt Strg+C bzw. Kopieren."); }
    }});
    ebeneZeigen(panel("Claude einrichten", [
      el("p", {class: "hilfe", text: "Für Claude Code auf Deinem Rechner, im Ordner der Board-Datei. Die Maske selbst baut keine Verbindung auf: Claude liest und schreibt nur die Datei."}),
      el("p", {class: "hilfe grenze", text: GRENZE_TEXT}),
      pre, el("div", {class: "knoepfe"}, kopieren)]));
  }

  function claudeBanner() {
    const neu = ungelesen();
    if (!neu.length) return [];
    return neu.slice(0, 3).map(x => {
      const a = x.antworten[x.antworten.length - 1];
      const ref = x.karte && zustand.m.eintraege.find(e => e.id === x.karte);
      return el("div", {class: "banner claude"},
        el("div", {class: "btext"}, el("b", {text: "Claude antwortet"}), " auf „" + abk(x.text, 60) + "“: ", mitLinks(abk(a.text.replace(/\n/g, " "), 280))),
        el("button", {type: "button", text: "Gelesen", onclick: () => kurzGelesen(x.id)}),
        el("button", {type: "button", text: "Antworten", onclick: () => kurzFenster(x.karte)}),
        ref ? el("button", {type: "button", text: "Zur Karte", onclick: () => detail(ref.id)}) : null);
    }).concat(neu.length > 3 ? [el("div", {class: "banner claude"}, (neu.length - 3) + " weitere Antworten. ",
      el("button", {type: "button", text: "Alle zeigen", onclick: () => kurzFenster("")}))] : []);
  }
  $("claudeBtn").addEventListener("click", () => kurzFenster(""));

  // ------------------------------------------------------------------ Dateien
  async function vorWechsel() {
    if (Q && Q.art === "kopie" && Q.ungesichert) {
      const w = await frage("Noch nicht gesichert", "Deine Änderungen an „" + Q.name + "“ stehen nur in diesem Browser. Erst herunterladen?",
        [["Herunterladen", "laden"], ["Ohne Sichern weiter", "weiter"], ["Abbrechen", ""]]);
      if (w === "laden") { await herunterladen(); return true; }
      return w === "weiter";
    }
    return true;
  }
  async function oeffnen() {
    if (!(await vorWechsel())) return;
    if (KANN_DATEI) {
      let h;
      try {
        [h] = await window.showOpenFilePicker({multiple: false, types: [{description: "Board (Markdown)", accept: {"text/markdown": [".md", ".markdown"], "text/plain": [".txt"]}}]});
      } catch (e) { if (e.name !== "AbortError") fehler(e); return; }
      try {
        if ((await h.requestPermission({mode: "readwrite"})) !== "granted") { hinweis("Ohne Schreibrecht kann ich nichts speichern."); return; }
        Q = {art: "handle", handle: h, name: h.name};
        zustand.recht = true;
        await DB.set("quelle", {art: "handle", handle: h, name: h.name});
        await laden();
      } catch (e) { fehler(e); }
      return;
    }
    $("dateiWahl").value = "";
    $("dateiWahl").click();
  }
  $("dateiWahl").addEventListener("change", async () => {
    const d = $("dateiWahl").files[0];
    if (!d) return;
    try {
      const text = await d.text();
      await DB.set("kopie", {name: d.name, text, ungesichert: false});
      Q = {art: "kopie", name: d.name, ungesichert: false};
      await DB.set("quelle", {art: "kopie", name: d.name});
      await laden();
      hinweis("Arbeitskopie im Browser. Mit „Herunterladen“ sicherst Du sie wieder als Datei.");
    } catch (e) { fehler(e); }
  });

  async function anlegen() {
    if (!(await vorWechsel())) return;
    const c = {titel: "", namen: [], projekte: [], prompt: ""};
    zustand.m = {kopf: [], eintraege: [], frei: {}, cfg: c};
    const f = {
      titel: el("input", {type: "text", autofocus: true, placeholder: "z. B. Familie Muster"}),
      namen: el("input", {type: "text", placeholder: "z. B. Anna, Ben, KI"}),
      projekte: el("input", {type: "text", placeholder: "z. B. haushalt, garten, arbeit"}),
    };
    const fehlt = el("div", {class: "fehltext", role: "alert", hidden: true});
    const los = async () => {
      const projekteWerte = BM.liste(f.projekte.value).map(p => p.toLowerCase());
      const falsch = projekteWerte.find(p => !BM.PROJ_RE.test("#" + p));
      if (falsch) { fehlt.textContent = "„" + falsch + "“ geht nicht als Projekt (nur Buchstaben, Ziffern, - und _)."; fehlt.hidden = false; return; }
      const namenWerte = BM.liste(f.namen.value);
      const neu = {titel: BM.einzeilig(f.titel.value) || "Board", namen: namenWerte, projekte: projekteWerte, prompt: standardPrompt(namenWerte)};
      const text = BM.neueDatei(neu);
      const dateiname = (neu.titel.toLowerCase().replace(/[^a-z0-9äöüß]+/g, "-").replace(/^-|-$/g, "") || "board") + ".md";
      if (namenWerte.length && !ich()) LS.set("ich", namenWerte[0]);
      try {
        if (typeof window.showSaveFilePicker === "function") {
          let h;
          try { h = await window.showSaveFilePicker({suggestedName: dateiname, types: [{description: "Board (Markdown)", accept: {"text/markdown": [".md"]}}]}); }
          catch (e) { if (e.name === "AbortError") return; throw e; }
          Q = {art: "handle", handle: h, name: h.name};
          zustand.recht = true;
          await quelleSchreiben(text);
          await DB.set("quelle", {art: "handle", handle: h, name: h.name});
        } else {
          Q = {art: "kopie", name: dateiname, ungesichert: true};
          await DB.set("kopie", {name: dateiname, text, ungesichert: true});
          await DB.set("quelle", {art: "kopie", name: dateiname});
        }
        ebeneWeg();
        await laden();
        hinweis(Q.art === "handle" ? "Board angelegt: " + Q.name : "Board angelegt. Mit „Herunterladen“ bekommst Du die Datei.");
      } catch (e) { fehler(e); }
    };
    const feld = (t, x, hilfe) => [el("label", {text: t}), x, hilfe ? el("p", {class: "hilfe", text: hilfe}) : null];
    ebeneZeigen(panel("Neues Board", el("form", {onsubmit: (ev) => { ev.preventDefault(); los(); }},
      feld("Name des Boards", f.titel),
      feld("Namen (mit Komma getrennt)", f.namen, "Alle, die Aufgaben bekommen, auch Deine KI. Der erste Name bist Du."),
      feld("Projekte (mit Komma getrennt)", f.projekte, "Kleinbuchstaben ohne Leerzeichen. Später jederzeit änderbar."),
      el("p", {class: "hilfe", text: KANN_DATEI ? "Danach wählst Du, wo die Datei liegen soll." : "Dein Browser speichert die Datei zuerst nur intern; mit „Herunterladen“ bekommst Du sie."}),
      fehlt,
      el("div", {class: "knoepfe"}, el("button", {type: "submit", class: "speichern", text: "Board anlegen"}), el("button", {type: "button", text: "Abbrechen", onclick: ebeneZu})))));
  }

  async function herunterladen() {
    try {
      const text = await quelleLesen();
      const url = URL.createObjectURL(new Blob([text], {type: "text/markdown;charset=utf-8"}));
      const a = el("a", {href: url, download: (Q && Q.name) || "board.md"});
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
      if (Q.art === "kopie" && !Q.beispiel) {
        const k = await DB.get("kopie");
        if (k) { k.ungesichert = false; await DB.set("kopie", k); }
        Q.ungesichert = false;
        renderSpeicher();
      }
    } catch (e) { fehler(e); }
  }
  async function teilen() {
    try {
      const text = await quelleLesen();
      const datei = new File([text], Q.name || "board.md", {type: "text/markdown"});
      if (!navigator.canShare({files: [datei]})) { hinweis("Teilen von Dateien geht in diesem Browser nicht. Bitte herunterladen."); return; }
      await navigator.share({files: [datei], title: Q.name});
      if (!Q.beispiel) { const k = await DB.get("kopie"); if (k) { k.ungesichert = false; await DB.set("kopie", k); } Q.ungesichert = false; renderSpeicher(); }
    } catch (e) { if (e.name !== "AbortError") fehler(e); }
  }
  async function schliessen(still) {
    if (!still && !(await vorWechsel())) return;
    Q = null;
    zustand.m = null;
    await DB.del("quelle");
    await DB.del("kopie");      // nichts vom Board bleibt im Browser zurueck
    await DB.del("inbox");
    $("kopf").hidden = true;
    $("spalten").hidden = true;
    $("start").hidden = false;
    document.title = "Board-Maske";
    startZeigen();
  }
  async function beispiel() {
    if (!(await vorWechsel())) return;
    await DB.set("kopie", {name: "beispiel.md", text: BEISPIEL, ungesichert: false, beispiel: true});
    await DB.set("quelle", {art: "kopie", name: "beispiel.md", beispiel: true});
    Q = {art: "kopie", name: "beispiel.md", beispiel: true};
    await laden();
  }

  $("speicherBtn").addEventListener("click", async () => {
    if (!Q) return;
    if (Q.art === "handle" && !zustand.recht) {
      if (await rechtSichern(true)) { try { await laden(); } catch (e) { fehler(e); } }
      return;
    }
    if (Q.art === "kopie" && Q.ungesichert) { herunterladen(); return; }
    const text = Q.art === "handle" ? "Jede Änderung wird sofort in „" + Q.name + "“ gespeichert. Ändert jemand anderes die Datei (z. B. Deine KI), lädt die Maske sie nach ein paar Sekunden neu."
      : Q.art === "server" ? "Die Datei liegt auf Deinem PC. Die Maske spricht nur mit dem kleinen Board-Dienst dort, über Dein eigenes Netz oder VPN."
      : Q.beispiel ? "Das Beispiel steht nur in diesem Browser. Probier ruhig alles aus."
      : "Dein Browser kann die Datei nicht direkt zurückschreiben. Die Maske arbeitet mit einer Kopie in diesem Browser. Mit „Herunterladen“ sicherst Du sie als Datei.";
    const w = await frage("Wo wird gespeichert?", text, [["Gut", ""], ["Herunterladen (Sicherung)", "laden"]]);
    if (w === "laden") herunterladen();
  });
  $("neuBtn").addEventListener("click", () => formular(null));
  $("suche").addEventListener("input", () => { zustand.suche = $("suche").value; renderLeisten(); renderSpalten(); });
  $("oeffnenBtn").addEventListener("click", oeffnen);
  $("anlegenBtn").addEventListener("click", anlegen);
  $("beispielBtn").addEventListener("click", beispiel);

  document.addEventListener("keydown", (ev) => {
    const inFeld = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement && document.activeElement.tagName);
    if (ev.key === "Escape") { if (!$("menu").hidden) menuZu(); else if (!$("ebene").hidden) ebeneZu(); else if (inFeld) document.activeElement.blur(); return; }
    if (inFeld || ev.ctrlKey || ev.metaKey || ev.altKey || !zustand.m || !$("ebene").hidden) return;
    if (ev.key === "/") { ev.preventDefault(); $("suche").focus(); }
    else if (ev.key === "n") { ev.preventDefault(); formular(null); }
  });

  // ------------------------------------------------------------------ Start
  async function startZeigen() {
    $("faehigkeit").textContent = KANN_DATEI
      ? "Dein Browser kann die Datei direkt speichern: sie bleibt, wo sie ist, und jede Änderung landet sofort darin."
      : "Dein Browser kann Dateien nicht direkt zurückschreiben (z. B. Firefox, Safari oder Chrome auf dem Handy). Die Maske arbeitet dann mit einer Kopie im Browser; mit „Herunterladen“ sicherst Du sie als Datei. Direkt speichern geht in Chrome oder Edge am PC.";
    const box = $("weiterBox");
    box.hidden = true;
    box.replaceChildren();
    const q = await DB.get("quelle");
    if (!q) return;
    if (q.art === "kopie") {
      const k = await DB.get("kopie");
      if (!k) return;
      Q = {art: "kopie", name: k.name, ungesichert: !!k.ungesichert, beispiel: !!k.beispiel};
      try { await laden(); } catch (e) { fehler(e); }
      return;
    }
    if (q.art === "handle" && q.handle) {
      const h = q.handle;
      let r = "prompt";
      try { r = await h.queryPermission({mode: "readwrite"}); } catch (e) { /* alter Browser */ }
      if (r === "granted") { Q = {art: "handle", handle: h, name: h.name}; zustand.recht = true; try { await laden(); } catch (e) { fehler(e); } return; }
      box.append(el("button", {type: "button", class: "gross", text: "Weiter mit „" + h.name + "“", onclick: async () => {
        try {
          if ((await h.requestPermission({mode: "readwrite"})) !== "granted") { hinweis("Ohne Erlaubnis kann ich die Datei nicht lesen."); return; }
          Q = {art: "handle", handle: h, name: h.name};
          zustand.recht = true;
          await laden();
        } catch (e) { fehler(e); }
      }}));
      box.hidden = false;
    }
  }

  (async () => {
    if (SERVER) {
      Q = {art: "server", name: "board.md"};
      try { await laden(); } catch (e) { fehler(e); }
      return;
    }
    if (location.hash === "#beispiel") { await beispiel(); return; }
    await startZeigen();
  })();
})();
