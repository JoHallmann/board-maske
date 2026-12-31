// Board-Maske: Oberflaeche. Braucht format.js (BM) und die Konstante BEISPIEL (vom Bauskript eingesetzt).
// Kein Netzwerk: die Seite liest und schreibt nur die Datei, die Du waehlst. Lizenz MIT.
"use strict";
(() => {
  const $ = (id) => document.getElementById(id);
  const SERVER = !!document.querySelector('meta[name="board-server"]') && location.protocol.startsWith("http");
  const KANN_DATEI = typeof window.showOpenFilePicker === "function";
  // Board-Dienst mit Einstellungsdatei (werkzeuge/board_dienst.py): Personen, KIs, Anhaenge und Archiv kommen als meta-Angaben.
  const dienstAngabe = (n) => { const m = document.querySelector('meta[name="' + n + '"]'); return m ? m.getAttribute("content") || "" : ""; };
  const DIENST_PERSONEN = dienstAngabe("board-personen").split(",").map(x => x.trim()).filter(Boolean);
  const DIENST_KI = dienstAngabe("board-ki").split(",").map(x => x.trim()).filter(Boolean);
  const DIENST_ANHAENGE = SERVER && !!dienstAngabe("board-anhaenge");
  const DIENST_BILD = SERVER && !!dienstAngabe("board-bild");         // Knopf "Bild (Nano Banana)" je Karte (board.toml [bild])
  const DIENST_WEITER = SERVER && !!dienstAngabe("board-weiter");     // Dienst reicht Kurz, Inbox und Assistent-Start weiter
  const DIENST_NUR_LESEN = dienstAngabe("board-archiv") === "lesen";
  BM.archivEinstellen(parseInt(dienstAngabe("board-archiv-erl"), 10), parseInt(dienstAngabe("board-archiv-verw"), 10));   // board.toml [archiv]
  const ARCHIV_TAGE = Math.max(1, parseInt(dienstAngabe("board-archiv-tage"), 10) || 1);                                  // wie oft geprüft wird
  const KI_ANZEIGE = dienstAngabe("board-assistent") || "Assistent";     // wie die KI in der Oberfläche heißt (board.toml [assistent] name)
  // Live-Modus: die Daten liegen in einem laufenden Board. EINE Maske fuer alle: diese Weiche darf
  // nur entscheiden, WOHER Daten kommen und WER sie pflegt, nie Aussehen oder Bedienung. test/gleich.js prueft das.
  const DIENST_QUELLE = SERVER && !!dienstAngabe("board-quelle");
  const KI_NAMEN = new RegExp("^(" + ["ki", "ai", "claude", "agent", "assistent", "assistant", "bot", "chatgpt", "gpt", "gemini", "copilot",
    ...DIENST_KI.map(x => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/ /g, "[ _]"))].join("|") + ")$", "i");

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

  // ------------------------------------------------------------------ Sprache (v2)
  // Die Quelle ist Deutsch. Fuer andere Sprachen uebersetzt eine Schicht alle Oberflaechentexte im DOM ueber ein
  // Woerterbuch (src/sprache_<code>.json, vom Bauskript als SPRACHE_WB eingesetzt): ganze Texte, Muster mit Zahlen und
  // Anfaenge zusammengesetzter Texte. Inhalte der Board-Datei (Titel, Notizen, Beschreibung, Namen, Projekte) tragen
  // translate="no" und bleiben unberuehrt. Das Dateiformat (## Offen, BRAUCHT, (Board, Notiz) ...) bleibt deutsch.
  const SPRACHEN = {de: "Deutsch", en: "English"};
  const WB = typeof SPRACHE_WB === "object" ? SPRACHE_WB : {};
  let SPRACHE = (() => {
    try { const v = JSON.parse(localStorage.getItem("bm.sprache")); if (SPRACHEN[v]) return v; } catch (e) { /* privat */ }
    // Vorgabe des Dienstes (board.toml sprache = "de") vor der Browsersprache; die eigene Wahl im Menue gewinnt.
    const vorgabe = (document.querySelector('meta[name="board-sprache"]') || {}).content;
    if (SPRACHEN[vorgabe] && (vorgabe === "de" || WB[vorgabe])) return vorgabe;
    return /^de\b/i.test(navigator.language || "de") || !WB.en ? "de" : "en";
  })();
  const uebCache = new Map();
  let uebPraefixe = null;
  function ueb(t) {
    if (SPRACHE === "de" || !t || !WB[SPRACHE]) return t;
    const w = WB[SPRACHE].texte || {};
    if (uebCache.has(t)) return uebCache.get(t);
    let r = t;
    const m = /^(\s*)([\s\S]*?)(\s*)$/.exec(t), kern = m[2];
    if (Object.prototype.hasOwnProperty.call(w, t)) r = w[t];
    else if (kern && Object.prototype.hasOwnProperty.call(w, kern)) r = m[1] + w[kern] + m[3];
    else if (kern) {
      let ok = false;
      for (const [re, en] of (WB[SPRACHE].muster || [])) {
        const rx = new RegExp("^(?:" + re + ")$", "u");
        if (rx.test(kern)) { r = m[1] + kern.replace(rx, en) + m[3]; ok = true; break; }
      }
      if (!ok) {
        // Anfang eines zusammengesetzten Textes ("Frist " + Datum): laengster passender Schluessel, der auf Leerzeichen,
        // Doppelpunkt oder Anfuehrung endet, oder dem nur Zahlen und Zeichen folgen.
        if (!uebPraefixe) uebPraefixe = Object.keys(w).filter(k => k.trim()).sort((a, b) => b.length - a.length);
        for (const k of uebPraefixe) {
          if (!kern.startsWith(k) || k.length === kern.length) continue;
          const rest = kern.slice(k.length);
          if (/[\s:„(]$/.test(k) || /^[\s\d.,:;()·/×+\-–…%€$#^|]*$/.test(rest)) { r = m[1] + w[k] + rest + m[3]; break; }
        }
      }
    }
    uebCache.set(t, r);
    return r;
  }
  const UEB_ATTR = ["title", "placeholder", "aria-label"];
  const uebOrig = new WeakMap();          // Knoten -> deutscher Text bzw. {attr: Text}, fuer den Wechsel zurueck
  function uebFrei(n) { const p = n.nodeType === 1 ? n : n.parentElement; return !p || !p.closest('[translate="no"], textarea, script, style'); }
  const uebFreiAttr = (e) => e.tagName === "TEXTAREA" ? !e.closest('[translate="no"]') : uebFrei(e);   // Platzhalter eines Eingabefelds ja, Inhalt nie
  function uebText(n) {
    const v = n.nodeValue;
    if (!/[A-Za-zÄÖÜäöüß]/.test(v)) return;
    const u = ueb(v);
    if (u !== v) { uebOrig.set(n, v); n.nodeValue = u; }
  }
  function uebAttr(e) {
    for (const a of UEB_ATTR) {
      if (a === "aria-label" && (e.hasAttribute("data-id") || e.classList.contains("feld"))) continue;   // Aufgabentext
      const v = e.getAttribute(a);
      if (!v) continue;
      const u = ueb(v);
      if (u !== v) { const o = uebOrig.get(e) || {}; o[a] = v; uebOrig.set(e, o); e.setAttribute(a, u); }
    }
  }
  function uebBaum(wurzel) {
    if (SPRACHE === "de") return;
    if (wurzel.nodeType === 1 && wurzel.tagName === "TEXTAREA") { if (uebFreiAttr(wurzel)) uebAttr(wurzel); return; }
    if (!uebFrei(wurzel)) return;
    if (wurzel.nodeType === 3) { uebText(wurzel); return; }
    if (wurzel.nodeType !== 1) return;
    uebAttr(wurzel);
    const gang = document.createTreeWalker(wurzel, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
      acceptNode: (n) => n.nodeType === 1 && (n.getAttribute("translate") === "no" || /^(TEXTAREA|SCRIPT|STYLE)$/.test(n.tagName))
        ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT});
    for (let n = gang.nextNode(); n; n = gang.nextNode()) n.nodeType === 3 ? uebText(n) : uebAttr(n);
    for (const t of wurzel.querySelectorAll("textarea")) if (uebFreiAttr(t)) uebAttr(t);
  }
  let uebLaeuft = false;
  const uebBeob = new MutationObserver((liste) => {
    if (uebLaeuft || SPRACHE === "de") return;
    uebLaeuft = true;
    try {
      for (const mu of liste) {
        if (mu.type === "childList") { for (const k of mu.addedNodes) uebBaum(k); }
        else if (mu.type === "characterData") { if (uebFrei(mu.target)) uebText(mu.target); }
        else if (mu.type === "attributes" && uebFreiAttr(mu.target)) uebAttr(mu.target);
      }
    } finally { uebBeob.takeRecords(); uebLaeuft = false; }
  });
  function spracheAnwenden() {
    document.documentElement.lang = SPRACHE;
    for (const x of document.querySelectorAll("[data-sprache]")) x.hidden = x.getAttribute("data-sprache") !== SPRACHE;
    if (SPRACHE === "de") {
      // zurueck: gemerkte deutsche Texte wieder einsetzen (was neu gezeichnet wird, kommt ohnehin deutsch)
      const gang = document.createTreeWalker(document.body, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
      for (let n = gang.currentNode; n; n = gang.nextNode()) {
        const o = uebOrig.get(n);
        if (o === undefined) continue;
        if (n.nodeType === 3) n.nodeValue = o; else for (const [a, v] of Object.entries(o)) n.setAttribute(a, v);
        uebOrig.delete(n);
      }
    } else uebBaum(document.body);
  }
  function spracheSetzen(code) {
    if (!SPRACHEN[code] || (code !== "de" && !WB[code])) return;
    SPRACHE = code;
    uebCache.clear(); uebPraefixe = null;
    try { localStorage.setItem("bm.sprache", JSON.stringify(code)); } catch (e) { /* privat */ }
    spracheAnwenden();
  }
  // Vorgabe aus der Board-Datei ("Sprache: de" im Kopf): gilt, solange auf diesem Geraet keine eigene Wahl gespeichert ist.
  function spracheAusDatei(code) {
    code = (code || "").toLowerCase();
    let eigene = null;
    try { eigene = JSON.parse(localStorage.getItem("bm.sprache")); } catch (e) { /* privat */ }
    if (SPRACHEN[eigene] || !SPRACHEN[code] || (code !== "de" && !WB[code]) || code === SPRACHE) return;
    SPRACHE = code;
    uebCache.clear(); uebPraefixe = null;
    spracheAnwenden();
  }
  function spracheWahl() {
    return el("div", {class: "sprachwahl", role: "group", "aria-label": "Sprache"}, Object.entries(SPRACHEN).filter(([c]) => c === "de" || WB[c]).map(([c, n]) =>
      el("button", {type: "button", class: c === SPRACHE ? "an" : "", "aria-pressed": c === SPRACHE ? "true" : "false", lang: c, translate: "no", text: n,
        onclick: () => { spracheSetzen(c); if (zustand.m) render(); for (const w of document.querySelectorAll(".sprachwahl")) w.replaceWith(spracheWahl()); }})));
  }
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
  // Klares Herunterladen-Zeichen (Pfeil in die Ablage) als SVG, damit es auf jedem Geraet gleich aussieht
  function dlSymbol() {
    const ns = "http://www.w3.org/2000/svg", s = document.createElementNS(ns, "svg");
    s.setAttribute("viewBox", "0 0 24 24"); s.setAttribute("aria-hidden", "true"); s.setAttribute("class", "dlsvg");
    const p = document.createElementNS(ns, "path");
    p.setAttribute("d", "M12 3v12m0 0l-5-5m5 5l5-5M5 20h14");
    s.append(p);
    return s;
  }
  function hinweis(text, aktion) {
    const h = $("hinweis");
    h.classList.toggle("mitaktion", !!aktion);
    h.replaceChildren(text);
    if (aktion) h.append(" ", el("button", {class: "mehr", type: "button", text: aktion.text, onclick: () => { h.hidden = true; aktion.tun(); }}));
    h.hidden = false;
    clearTimeout(hinweisZeit);
    hinweisZeit = setTimeout(() => { h.hidden = true; }, aktion ? (aktion.dauer || 7000) : 3500);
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
    suche: "", chip: "", projekt: "", aufwand: "", ansicht: "",
    klapp: LS.get("klapp", {}), mehrErledigt: 40, detailId: "", quest: -1, angefasst: "",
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
    let r;
    try { r = await fetch("board.md", {cache: "no-store"}); } catch (e) { e.ausfall = true; throw e; }
    if (!r.ok) { const e = new Error("Der Board-Dienst antwortet mit " + r.status); e.ausfall = r.status >= 500; throw e; }
    Q.etag = r.headers.get("ETag");
    // Live-Modus: das echte Board fuehrt, was neu ist (X-Board-Neu, leer = nichts); die Maske rechnet dort nichts selbst
    Q.neu = r.headers.has("X-Board-Neu") ? new Set((r.headers.get("X-Board-Neu") || "").split(",").filter(Boolean)) : null;
    Q.neuText = r.headers.get("X-Board-Neu");
    return await r.text();
  }
  async function quelleSchreiben(text) {
    if (Q.art === "handle") {
      if (Q.lastMod !== undefined && (await Q.handle.getFile()).lastModified !== Q.lastMod) { const e = new Error("Die Datei wurde gerade woanders geändert."); e.konflikt = true; throw e; }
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
      if (!r.ok) {
        const grund = ((await r.text().catch(() => "")) || "").trim().slice(0, 240);
        throw new Error(grund ? "Nicht gespeichert: " + grund : "Speichern fehlgeschlagen (" + r.status + ")");
      }
      Q.etag = r.headers.get("ETag");
    }
    zustand.fehler = false;
  }

  function setzeModell(m, text) {
    verlaufMerken(text);
    ableiten(m);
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
        BM.standPflegen(m, "Datei", zeitJetzt(), fremdZeit);     // was andere inzwischen geaendert haben
        const erg = fn(m);
        if (erg === false) { setzeModell(m, text); return false; }
        BM.normalisieren(m, heute(), zufall);
        BM.standPflegen(m, ich() || "Board", zeitJetzt());       // was diese Aenderung angefasst hat
        const neu = BM.schreiben(m);
        try { if (neu !== text) await quelleSchreiben(neu); }
        catch (err) { if (err.konflikt && versuch < 2) continue; throw err; }
        setzeModell(m, neu);
        if (okText && typeof okText === "function") okText(erg);
        else if (okText) {   // Text oder {text, aktion}: die Meldung bekommt dann einen Knopf
          const t = typeof okText === "string" ? okText : okText.text;
          hinweis(t, okText.aktion);
        }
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
      if (Q.art !== "server" || LS.get("einrichtungWeg", "") !== Q.name) einrichtung(true);     // nach Abbrechen nicht bei jedem Laden wieder
      if (Q.art === "server") LS.set("einrichtungWeg", Q.name);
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
  let startNeu = false;
  function zeigeBoard(m, text) {
    $("start").hidden = true;
    $("kopf").hidden = false;
    $("suchzeile").hidden = false;
    $("spalten").hidden = false;
    zustand.fehler = false;
    // "Neu" nur, wenn die Quelle weiss, was neu ist: beim ersten Besuch oder ohne Namen beginnt die Seite mit "Alle"
    if (startNeu && zustand.chip === "neu" && !(Q && Q.neu) && !(ich() && m.stand && m.stand.gesehen.get(BM.werWort(ich())))) zustand.chip = "";
    startNeu = false;
    setzeModell(m, text);
    spracheAusDatei(m.cfg && m.cfg.sprache);
    besuch();
    wecken();
    archivAuto();
  }

  // ------------------------------------------------------------------ v2: Wecken (wie im Original)
  // "WARTET BIS <Datum>" erreicht, ab: einer KI-allein-Karte erreicht oder 7 Tage still auf "Wartet auf": zurueck nach Offen.
  // Nur wer einen Namen gewaehlt hat und schreiben darf, weckt; die Notizzeile verhindert doppeltes Wecken.
  let weckLaeuft = false;
  function wecken() {
    if (DIENST_QUELLE || weckLaeuft || !ich() || !zustand.m || !Q || Q.beispiel || !zustand.recht || zustand.fehler) return;
    const still = (m, e) => { const k = m.stand && m.stand.karten.get(e.id); return k ? -BM.tageBis(k.t.slice(0, 10), heute()) : 0; };
    const jetzt = zeitJetzt();
    if (!zustand.m.eintraege.some(e => BM.weckGrund(e, jetzt, still(zustand.m, e), KI_NAMEN))) return;
    weckLaeuft = true;
    aendern(m => {
      let n = 0;
      for (const e of m.eintraege) {
        const grund = BM.weckGrund(e, zeitJetzt(), still(m, e), KI_NAMEN);
        if (!grund) continue;
        e.status = "Offen";
        e.notiz = (e.notiz ? e.notiz + "\n" : "") + ich() + " " + stempel() + " (Board): Wieder offen, " + grund + ".";
        n++;
      }
      return n || false;
    }, (n) => hinweis(n === 1 ? "Eine wartende Karte ist wieder offen." : n + " wartende Karten sind wieder offen."))
      .catch(() => {}).finally(() => { weckLaeuft = false; });
  }

  // ------------------------------------------------------------------ v2: Archiv (wie im Original)
  // Erledigt nach 14 Tagen, Verworfen nach 30 Tagen wandern nach <Name>-Archiv.md neben der Board-Datei (bzw. in den
  // verbundenen Ordner "anhaenge"). Erst ins Archiv schreiben, dann aus dem Board nehmen: so geht nichts verloren.
  async function archivDatei(fragen, anlegen) {
    const dir = await ordnerHandle(fragen);
    if (!dir) return null;
    try { return await dir.getFileHandle(BM.archivName(Q.name), {create: !!anlegen}); } catch (e) { return null; }
  }
  async function archivieren(auto) {
    if (!ordnerGeht() || !zustand.m) { if (!auto) hinweis("Archivieren geht am PC in Chrome oder Edge mit direkt geöffneter Datei."); return 0; }
    const faellig = BM.archivFaellig(zustand.m, heute());
    if (!faellig.length) { if (!auto) hinweis("Nichts zu archivieren: Erledigtes bleibt " + BM.ARCHIV_ERL + " Tage, Verworfenes " + BM.ARCHIV_VERW + " Tage sichtbar."); return 0; }
    const fh = await archivDatei(!auto, true);
    if (!fh) { if (!auto) hinweis("Ohne verbundenen Ordner kann ich kein Archiv anlegen."); return null; }
    const alt = await (await fh.getFile()).text();
    const {text} = BM.archivText(alt, faellig, Q.name);
    if (text !== alt) { const w = await fh.createWritable(); await w.write(text); await w.close(); }
    const drin = new Set(BM.lesen(text).eintraege.map(e => e.id));
    return await aendern(m => {
      const weg = new Set(BM.archivFaellig(m, heute()).map(e => e.id).filter(id => drin.has(id)));
      if (!weg.size) return false;
      m.eintraege = m.eintraege.filter(e => !weg.has(e.id));
      return weg.size;
    }, (n) => hinweis(n + (n === 1 ? " Karte" : " Karten") + " ins Archiv „" + BM.archivName(Q.name) + "“ verschoben."));
  }
  function archivNochNicht() {      // die letzte Prüfung liegt weniger als ARCHIV_TAGE Tage zurück
    const zuletzt = LS.get("archivTag:" + Q.name, "");
    return !!zuletzt && BM.ISO_RE.test(zuletzt) && -BM.tageBis(zuletzt, heute()) < ARCHIV_TAGE;
  }
  function archivAuto() {
    if (!ordnerGeht() || (Q.art === "server" && DIENST_NUR_LESEN) || !zustand.recht || archivNochNicht()) return;
    const name = Q.name;   // nur abhaken, wenn der Lauf wirklich lief (ohne verbundenen Ordner morgen bzw. beim naechsten Laden erneut)
    archivieren(true).then((n) => { if (n !== null) LS.set("archivTag:" + name, heute()); }, () => {});
  }
  // Wieder oeffnen fuer Karten, die ein Statuswechsel nicht zurueckholt: archivierte und heute abgehakte regelmaessige.
  // Das kann nur das echte Board (/api/zurueckholen). Kennt es den Weg nicht, bleiben die Knoepfe weg.
  let kannZurueck = false;
  async function zurueckPruefen() {
    if (!DIENST_QUELLE || kannZurueck) return kannZurueck;
    try {
      const r = await fetch("api/zurueckholen", {cache: "no-store"});
      kannZurueck = r.ok && (await r.json()).ok === true;
    } catch (e) { /* ohne den Weg wie bisher */ }
    return kannZurueck;
  }
  async function zurueckHolen(id, knopf) {
    knopf.disabled = true;
    try {
      await kette;
      const r = await fetch("api/zurueckholen", {method: "POST", cache: "no-store",
        headers: {"Content-Type": "application/json", "X-Board-Quelle": "board"}, body: JSON.stringify({id})});
      const a = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(a.fehler || "Antwort " + r.status);
      // Der Dienst haelt den Stand des Boards kurz fest (1,5 s): nachlesen, bis die Karte offen angekommen ist.
      for (let i = 0; i < 10; i++) {
        const text = await quelleLesen();
        setzeModell(BM.lesen(text), text);
        const e = zustand.m.eintraege.find(x => x.id === id);
        if (e && e.status === "Offen" && e.zuletzt !== heute()) break;
        await new Promise(weiter => setTimeout(weiter, 300));
      }
      hinweis("Wieder offen");
      detail(id);
    } catch (e) { hinweis("Wieder öffnen geht gerade nicht: " + (e.message || e)); knopf.disabled = false; }
  }
  async function archivSuchen(kennung) {
    kennung = typeof kennung === "string" ? kennung : "";
    const suche = kennung ? "^" + kennung : zustand.suche.trim();
    let m;
    if (DIENST_QUELLE) {      // Live-Modus: das echte Board sucht in seinem Archiv (nur lesend), der Dienst gibt es als Markdown weiter
      try {
        const r = await fetch("archiv?" + (kennung ? "id=" : "q=") + encodeURIComponent(kennung || suche), {cache: "no-store"});
        if (!r.ok) throw new Error(((await r.text().catch(() => "")) || "Antwort " + r.status).trim().slice(0, 200));
        m = BM.lesen(await r.text());
      } catch (e) { hinweis("Archivsuche geht gerade nicht: " + (e.message || e)); return; }
    } else {
      const fh = await archivDatei(true, false);
      if (!fh) { hinweis("Noch kein Archiv „" + BM.archivName(Q.name) + "“ im verbundenen Ordner."); return; }
      m = BM.lesen(await (await fh.getFile()).text());
    }
    const q = suche.toLowerCase().split(/\s+/).filter(Boolean);
    const treffer = (DIENST_QUELLE ? (kennung ? m.eintraege.filter(e => e.id === kennung) : m.eintraege) : m.eintraege.filter(e => {
      const heu = [e.text, e.beschreibung, e.notiz, "#" + e.projekt, "@" + e.wer, "^" + e.id].join(" ").toLowerCase();
      return q.every(w => heu.includes(w));
    })).slice(0, 50);
    const zurueck = treffer.length ? await zurueckPruefen() : false;
    const inhalt = treffer.length ? treffer.map(e => el("details", {class: "archivkarte", open: kennung ? true : false},
      el("summary", {}, el("span", {translate: "no", text: e.text}), " · ", e.status, (e.erledigt_am || e.verworfen_am ? " " + (e.erledigt_am || e.verworfen_am) : "") + " · ^" + e.id),
      zurueck ? el("div", {class: "dhaupt dfertig"}, el("button", {type: "button", class: "erl", text: "Wieder öffnen", onclick: (ev) => zurueckHolen(e.id, ev.currentTarget)})) : null,
      e.beschreibung ? htmlEl("div", "md", mdHtml(e.beschreibung)) : null,
      e.notiz ? htmlEl("div", "md", mdHtml(e.notiz)) : null))
      : [el("p", {text: kennung ? "Die Karte ^" + kennung + " gibt es weder im Board noch im Archiv." : "Im Archiv passt nichts zu „" + suche + "“."})];
    ebeneZeigen(panel(kennung ? "Archiv: Karte ^" + kennung : "Archiv: " + treffer.length + " Treffer", [el("p", {class: "leise", text: zurueck ? "Höchstens 50 Treffer." : "Nur lesen, höchstens 50 Treffer."}), ...inhalt]));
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
        wecken();
      } else {
        const r = await fetch("board.md", {cache: "no-store", headers: {"If-None-Match": Q.etag || ""}});
        if (r.status !== 200) return;
        await kette;
        const vorNeu = Q.neuText;
        const text = await quelleLesen();
        if (text !== zustand.text || Q.neuText !== vorNeu) setzeModell(BM.lesen(text), text);
      }
    } catch (e) { /* naechster Versuch */ } finally { pruefeLaeuft = false; }
  }, 4000);

  // ------------------------------------------------------------------ Sync ohne Server
  // Liegt die Board-Datei in einem Ordner, den ein Sync-Programm (Syncthing, Nextcloud, Dropbox ...) mit anderen Geraeten
  // abgleicht, und aendern zwei Geraete gleichzeitig, legt das Programm eine Konfliktkopie daneben. Die Maske mischt sie
  // Karte fuer Karte zurueck (src/zusammenfuehren.js) und legt sie danach in den Unterordner .board-konflikte.
  // Als Vergleich dient der letzte gemeinsame Stand: dafuer merkt sich die Maske die letzten Fassungen der Datei.
  const VERLAUF_MAX = 12;
  let verlaufLetzt = "", verlaufZeit = null;
  function verlaufMerken(text) {
    if (!Q || Q.art !== "handle" || !text || text === verlaufLetzt) return;
    verlaufLetzt = text;
    clearTimeout(verlaufZeit);
    const name = Q.name;
    verlaufZeit = setTimeout(async () => {
      const v = (await DB.get("verlauf:" + name)) || [];
      if (v[v.length - 1] === text) return;
      v.push(text);
      await DB.set("verlauf:" + name, v.slice(-VERLAUF_MAX));
    }, 1500);
  }
  async function konflikteSuchen(fragen) {
    if (!Q || Q.art !== "handle" || !KANN_ORDNER || !zustand.m) return 0;
    const dir = await ordnerHandle(!!fragen, false);
    if (!dir || ordnerNurAnh) return 0;
    const kopien = [];
    for await (const [name, h] of dir.entries()) if (h.kind === "file" && BMZ.istKonfliktkopie(name, Q.name)) kopien.push([name, h]);
    if (!kopien.length) return 0;
    let n = 0, offen = [];
    for (const [name, h] of kopien.sort()) {
      const erg = await (kette = kette.then(async () => {
        if (!(await rechtSichern(false))) return null;
        const kf = await h.getFile();
        const kopie = await kf.text();
        const datei = await quelleLesen();
        const verlauf = (await DB.get("verlauf:" + Q.name)) || [];
        // die neuere Fassung fuehrt (bei Syncthing ist das die Datei selbst)
        const [a, b] = Q.lastMod >= kf.lastModified ? [datei, kopie] : [kopie, datei];
        const r = BMZ.zusammenfuehren(BMZ.basisWaehlen(verlauf, a, b), a, b);
        if (r.text !== datei) await quelleSchreiben(r.text);
        const ablage = await dir.getDirectoryHandle(".board-konflikte", {create: true});
        const w = await (await ablage.getFileHandle(name, {create: true})).createWritable();
        await w.write(kopie);
        await w.close();
        await dir.removeEntry(name);
        if (r.text !== zustand.text) setzeModell(BM.lesen(r.text), r.text);
        return r;
      }).catch(e => { console.error(e); return null; }));
      if (erg) { n++; offen.push(...erg.bericht.beide); }
    }
    if (n) hinweis(n === 1 ? "Gleichzeitige Änderung von einem anderen Gerät übernommen." : n + " gleichzeitige Änderungen von anderen Geräten übernommen."
      + (offen.length ? " Bitte ansehen: " + [...new Set(offen)].map(i => "^" + i).join(", ") + " (beide Fassungen behalten)." : ""));
    return n;
  }
  let konfliktTakt = 0;
  setInterval(() => {
    if (!document.hidden && Q && Q.art === "handle" && konfliktTakt++ % 3 === 0) konflikteSuchen(false).catch(() => {});
  }, 4000);

  // ------------------------------------------------------------------ Ableitungen
  function cfg() { return zustand.m ? zustand.m.cfg : {titel: "", namen: [], projekte: [], prompt: ""}; }
  function ich() { return LS.get("ich", ""); }
  const wieInListe = (n, liste) => liste.find(x => gleich(x, n)) || n;      // „anna“ getippt, „Anna“ in der Liste: eine Person
  function projekte() {
    const p = [...cfg().projekte];
    for (const e of zustand.m.eintraege) if (e.projekt && !p.includes(e.projekt)) p.push(e.projekt);
    return p;
  }
  function namen() {
    const n = [...cfg().namen];
    for (const x of [...DIENST_PERSONEN, ...DIENST_KI]) if (!n.some(y => gleich(y, x))) n.push(x);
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
  // v2: eigene Farbsprache je Art. Status = farbiger Streifen und Punkt, Projekt = gefuelltes Rechteck,
  // Person = runder Kreis mit Anfangsbuchstabe, Merkmale (Aufwand, allein, unveraendert) = grau umrandet, Signale (Frage, Frist) = warm.
  const ST_KEY = {"Offen": "offen", "Wartet auf": "wartet", "Zurückgestellt": "zurueck", "Erledigt": "erl", "Verworfen": "verw"};
  function stPunkt(s) { return el("span", {class: "stdot st-" + (ST_KEY[s] || "offen"), "aria-hidden": "true"}); }
  function personFarbe(n) { let h = 0; for (const c of String(n).toLowerCase()) h = (h * 31 + c.charCodeAt(0)) >>> 0; return "pv" + (h % 8); }
  function personKreis(n) { return el("span", {class: "ava " + personFarbe(n), "aria-hidden": "true", text: (String(n).match(/[\p{L}\p{N}]/u) || ["?"])[0].toUpperCase()}); }
  // Schreibweise wie in der Einrichtung, auch wenn eine Quelle Namen klein liefert
  function nameSchoen(n) { return [...(zustand.m ? cfg().namen : []), ...DIENST_PERSONEN, ...DIENST_KI].find(x => gleich(x, n)) || n; }
  function person(n, extra) { return el("span", {class: "person" + (extra ? " " + extra : ""), translate: "no"}, personKreis(n), nameSchoen(n)); }
  const gleich = (a, b) => !!a && !!b && a.toLowerCase() === b.toLowerCase();
  const esc = (t) => String(t).replace(/[&<>"']/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"}[c]));
  function tagVor(n) { const d = new Date(); d.setDate(d.getDate() - n); return d.getFullYear() + "-" + zwei(d.getMonth() + 1) + "-" + zwei(d.getDate()); }
  function minutenSeit(z) {
    if (!z) return Infinity;
    const [d, u] = z.split(" "), [j, mo, t] = d.split("-").map(Number), [h, mi] = (u || "00:00").split(":").map(Number);
    return (Date.now() - new Date(j, mo - 1, t, h, mi).getTime()) / 60000;
  }

  // Stand und Gesehen (nicht je Geraet, sondern geraeteuebergreifend). Die Maske fuehrt am
  // Ende der Datei je Karte Zeit, Pruefsumme und Wer der letzten Aenderung, je Person den letzten Besuch und einzeln
  // geoeffnete Karten (format.js, standPflegen). Neu fuer mich: nach meinem vorigen Besuch von jemand anderem geaendert.
  const fremd = new Map();               // "id:pruefsumme" -> Zeit, zu der die Maske eine Aenderung von aussen zuerst sah
  const fremdZeit = (id, h) => fremd.get(id + ":" + h);
  function ableiten(m) {
    const st = m.stand || BM.standLeer(), jetzt = zeitJetzt();
    for (const e of m.eintraege) {
      const h = BM.pruefsumme(e), k = st.karten.get(e.id);
      e._h = h;
      if (k && k.h === h) { e._t = k.t; e._wer = k.wer; continue; }
      const zu = e.status === "Erledigt" ? e.erledigt_am : e.status === "Verworfen" ? e.verworfen_am : "";
      if (!st.da || (zu && !k)) { e._t = (zu || BM.letzterTag(e, heute())) + " 00:00"; e._wer = "Datei"; continue; }
      const key = e.id + ":" + h;
      if (!fremd.has(key)) fremd.set(key, jetzt);
      e._t = fremd.get(key);
      e._wer = "Datei";
    }
  }
  function meinGesehen() {
    const name = ich();
    return name && zustand.m && zustand.m.stand ? zustand.m.stand.gesehen.get(BM.werWort(name)) : null;
  }
  function istNeu(e) {
    if (DIENST_QUELLE && Q && Q.neu) return Q.neu.has(e.id);
    const g = meinGesehen();
    // v2 (wie im Original): jede Antwort an einer Karte setzt den Punkt, auch LAEUFT und WARTET BIS
    return !(!g || !e._t || e._t < g.ab || e._wer === BM.werWort(ich()) || g.karten.get(e.id) === e._h);
  }
  // Besuch: beim Laden, beim Zurueckkehren in den Tab und beim Arbeiten (hoechstens alle 10 Minuten ein Schreibvorgang).
  // Nach 30 Minuten Pause beginnt ein neuer Besuch: was davor geaendert war, gilt als gesehen.
  // Zeiten sind minutengenau: was in derselben Minute schon da war, einzeln als gesehen merken. Was danach kommt, ist neu.
  function ebenGesehen(m, jetzt) {
    ableiten(m);
    return new Map(m.eintraege.filter(e => e._t >= jetzt).map(e => [e.id, e._h]));
  }
  function besuchMoeglich() { return !!(ich() && zustand.m && Q && Q.art !== "kopie" && zustand.recht && !zustand.fehler); }
  function besuch() {
    if (DIENST_QUELLE || !besuchMoeglich() || document.hidden) return;
    const g = meinGesehen();
    if (g && minutenSeit(g.blick) < 10) return;
    const w = BM.werWort(ich());
    aendern(m => {
      const st = m.stand, jetzt = zeitJetzt();
      let x = st.gesehen.get(w);
      if (!x) { st.gesehen.set(w, {ab: jetzt, blick: jetzt, karten: ebenGesehen(m, jetzt)}); return true; }     // erster Besuch: nichts ist neu
      if (minutenSeit(x.blick) < 10) return false;
      if (minutenSeit(x.blick) >= 30) {
        x.ab = x.blick;
        for (const id of [...x.karten.keys()]) { const k = st.karten.get(id); if (!k || k.t < x.ab) x.karten.delete(id); }
      }
      x.blick = jetzt;
      return true;
    });
  }
  let besuchLetzt = 0;
  document.addEventListener("visibilitychange", () => { if (!document.hidden) besuch(); });
  for (const art of ["click", "keydown"]) document.addEventListener(art, () => {
    if (Date.now() - besuchLetzt < 60000) return;
    besuchLetzt = Date.now();
    besuch();
  }, true);
  // Live-Modus: Gesehenes geht an das echte Board (POST gesehen), dort steht der gemeinsame Stand
  async function gesehenMelden(obj) {
    const r = await fetch("gesehen", {method: "POST", cache: "no-store", headers: {"Content-Type": "application/json"}, body: JSON.stringify(obj)});
    if (!r.ok) throw new Error("„Gesehen“ ließ sich nicht speichern (" + r.status + ")");
    if (Q.neu) { if (obj.alle) Q.neu.clear(); else for (const i of obj.ids) Q.neu.delete(i); }
  }
  function gesehenSetzen(id) {
    if (DIENST_QUELLE) {
      if (Q && Q.neu && Q.neu.has(id)) gesehenMelden({ids: [id]}).then(() => render()).catch(() => {});
      return;
    }
    if (!besuchMoeglich()) return;
    const w = BM.werWort(ich());
    aendern(m => {
      const x = m.eintraege.find(e => e.id === id), g = m.stand.gesehen.get(w);
      if (!x || !g) return false;
      g.karten.set(id, BM.pruefsumme(x));
      return true;
    });
  }
  function alleGesehen() {
    if (DIENST_QUELLE) return gesehenMelden({alle: true}).then(() => { hinweis("Alles als gesehen markiert."); return true; }, (err) => { fehler(err); return false; });
    const w = BM.werWort(ich());
    return aendern(m => {
      const jetzt = zeitJetzt();
      m.stand.gesehen.set(w, {ab: jetzt, blick: jetzt, karten: ebenGesehen(m, jetzt)});
      return true;
    }, "Alles als gesehen markiert.");
  }

  // Fokus von selbst bei naher Frist, Liegengebliebenes, Quests
  function autoFokus(e) {
    return !e.fokus && !BM.ZU(e.status) && e.status !== "Zurückgestellt" && !(e.ab && e.ab > heute()) && !!e.frist && BM.tageBis(e.frist, heute()) <= 7;
  }
  const UNVERAENDERT_AB = 14;
  function unveraendertTage(e) {
    if ((e.status !== "Offen" && e.status !== "Wartet auf") || (e.ab && e.ab > heute())) return 0;
    const n = Math.floor(minutenSeit(e._t) / 1440);
    return n >= UNVERAENDERT_AB && n < 1e5 ? n : 0;
  }
  function quests() { return (zustand.m && zustand.m.cfg.quests) || []; }
  function questVon(e) { return e.projekt ? quests().findIndex(q => q.projekte.includes(e.projekt)) : -1; }
  function geschafftHeute(e) { const h = heute(); return (e.status === "Erledigt" && e.erledigt_am === h) || (!!e.alle && e.zuletzt === h && !BM.ZU(e.status)); }
  function werHat(e) { return e._wer && e._wer !== "Datei" && e._wer !== "Board" ? e._wer.replace(/_/g, " ") : e.wer; }
  function filterAusser(c) { return !!(zustand.suche.trim() || (zustand.chip && zustand.chip !== c) || zustand.projekt || zustand.aufwand || zustand.quest >= 0); }
  function filterAktiv() { return !!(zustand.suche.trim() || zustand.chip || zustand.projekt || zustand.aufwand || zustand.quest >= 0); }

  // Fuer Dich: Entscheiden oder selbst machen (wie im Original, fdArt)
  function fdArt(info) {
    if (/^Dein Teil/i.test(info.frage)) return "selbst";
    return info.empf || info.liste.length || /\?/.test(info.frage) ? "ent" : "selbst";
  }
  function fdReihe() {
    const r = zustand.m.eintraege.map(e => [e, frageInfo(e)]).filter(x => x[1] && x[0].status !== "Zurückgestellt");
    const rang = ([e, i]) => [fdArt(i) === "ent" ? 0 : 1, e.fokus ? 0 : 1, e.frist || "9999"];
    return r.map(x => [x, rang(x)]).sort((a, b) => {
      for (let k = 0; k < 3; k++) { if (a[1][k] < b[1][k]) return -1; if (a[1][k] > b[1][k]) return 1; }
      return (b[0][0]._t || "").localeCompare(a[0][0]._t || "");
    }).map(x => x[0][0].id);
  }
  function fdAlter(e) {
    const st = /Stand\s+(\d{1,2})\.(\d{1,2})\.(\d{4})?/i.exec([...(e.notiz || "").matchAll(/Stand\s+\d{1,2}\.\d{1,2}\.(?:\d{4})?/gi)].map(x => x[0]).pop() || "");
    let n = Math.floor(minutenSeit(e._t) / 1440);
    if (st) {
      const j = st[3] ? Number(st[3]) : new Date().getFullYear();
      const d = new Date(j, Number(st[2]) - 1, Number(st[1]));
      n = Math.floor((Date.now() - d.getTime()) / 864e5);
    }
    return n >= 1 && n < 1e5 ? "seit " + n + (n === 1 ? " Tag" : " Tagen") : "";
  }

  // KI arbeitet (frueher "Jetzt: eins nach dem anderen"): Karten, die gerade bei einer KI liegen.
  // Offen, heute dran, @wer ist eine KI, und entweder sagt die Notiz LAEUFT oder nach dem letzten Stand (bzw. ohne Stand) hat
  // jemand eine Nachricht geschrieben, auf die die KI antwortet. Nicht dazu: WARTET BIS, Frage an den Menschen ohne Nachricht, Erledigtes.
  function kiDran(e) {
    if (e.status !== "Offen" || (e.ab && e.ab > heute()) || !KI_NAMEN.test(e.wer || "")) return false;
    const ns = notizStand(e);
    if (ns && ns.art === "laeuft") return true;
    if (ns && ns.art === "warten") return false;
    return (e.notiz || "").split("\n").slice(ns ? ns.i + 1 : 0).some(z => { const m = PERSON_ZEILE.exec(z); return !!m && !KI_NAMEN.test(m[1]); });
  }

  // Markdown in Notizen, Beschreibung und Wiki-Seiten (aus dem Original, ohne Inline-Stile wegen der CSP)
  const WIKI_RE = /\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|([^\]]+))?\]\]/g;
  const wikiA = (n, a) => '<a href="#" class="wiki" data-wiki="' + esc(n.trim()) + '">' + a + "</a>";
  // Kartenkennungen als Link: ^1a2b3c immer, 6 Hex-Zeichen ohne ^ nur, wenn es die Karte im Board gibt
  const KID_RE = /(^|[^\w^])(?:\^([0-9a-f]{6})\b|([0-9a-f]{6})\b)/g;
  const kartenDa = (id) => !!(zustand.m && zustand.m.eintraege.some(x => x.id === id));
  const kidA = (id, a) => '<a href="#" class="kartenlink" data-kid="' + id + '" title="Karte ^' + id + ' öffnen">' + a + "</a>";
  function idText(text) {      // Klartext (Titel) als Bausteine: Kennungen werden Links
    const aus = []; let ab = 0, m;
    const re = new RegExp(KID_RE.source, "g");
    while ((m = re.exec(String(text)))) {
      const id = m[2] || m[3];
      if (!m[2] && !kartenDa(id)) continue;
      const von = m.index + m[1].length;
      aus.push(String(text).slice(ab, von), el("a", {href: "#", class: "kartenlink", "data-kid": id, title: "Karte ^" + id + " öffnen", text: String(text).slice(von, m.index + m[0].length)}));
      ab = m.index + m[0].length;
    }
    aus.push(String(text).slice(ab));
    return aus;
  }
  function kartenOeffnen(id) {
    if (kartenDa(id)) { detail(id); return; }
    archivSuchen(id).catch(fehler);
  }
  const mailA = (url, text) => '<a class="lnk" href="' + url + '">' + text + "</a>";   // öffnet das Mailprogramm, ohne leeren Reiter
  // Satzzeichen am Ende gehören zum Text; eine schließende Klammer bleibt nur, wenn sie in der Adresse aufgeht
  const mailText = (vor, u) => {
    let n = u.length, zu = u.split(")").length - u.split("(").length;
    for (let m; n > 7 && (m = u.slice(Math.max(7, n - 5), n).match(/(?:&#39;|&amp;|[.,:;!?\])*~_])$/)); n -= m[0].length) if (m[0] === ")" && zu-- <= 0) break;
    return /[@?]/.test(u.slice(7, n)) ? vor + mailA(u.slice(0, n), esc(ueb("✉ Mail öffnen"))) + u.slice(n) : vor + u;
  };
  function mdInline(s) {
    const ph = [], halte = (h) => "\u0000" + (ph.push(h) - 1) + "\u0000";
    let t = esc(String(s).replace(/\u0000/g, ""));
    t = t.replace(/`([^`]+)`/g, (m, c) => halte("<code>" + c + "</code>"));
    t = t.replace(/!\[\[([^\]]+)\]\]/g, (m, n) => halte('<span class="wpfad">[Bild: ' + n + "]</span>"));
    t = t.replace(WIKI_RE, (m, n, a) => halte(wikiA(n, a || n)));
    t = t.replace(/\[([^\]]+)\]\((mailto:(?:[^()\s\u0000]|\([^()\s\u0000]*\))+)\)/gi, (m, txt, url) => halte(mailA(url, txt)));
    t = t.replace(/!?\[([^\]]+)\]\(([^)\s]+)\)/g, (m, txt, url) => {
      if (/^https?:/i.test(url)) return halte('<a class="lnk" href="' + url + '" target="_blank" rel="noopener noreferrer">' + txt + "</a>");
      let ziel = url; try { ziel = decodeURIComponent(url); } catch (e) { ziel = url; }
      if (/\.md$/i.test(ziel)) return halte(wikiA(ziel.split("/").pop().replace(/\.md$/i, ""), txt));
      return txt;
    });
    // Web- und Mail-Adressen in einem Durchgang: was zuerst beginnt, gilt ganz (eine Web-Adresse im Mailtext bleibt im Mail-Link)
    t = t.replace(/\b(https?:\/\/[^\s<>"\u0000]+[^\s<>".,;:!?)\]\u0000])|(^|[\s(*~_„“]|&lt;|&quot;|&#39;)(mailto:(?:(?!&lt;|&gt;|&quot;)[^\s\u0000„“”])+)/gi, (m, web, vor, mail) => web
      ? halte('<a class="lnk" href="' + web + '" target="_blank" rel="noopener noreferrer">' + web + "</a>") : mailText(vor, mail).replace(/<a .*<\/a>/, halte));
    t = t.replace(KID_RE, (m, vor, ka, bar) => { const id = ka || bar; return !id || (!ka && !kartenDa(id)) ? m : vor + halte(kidA(id, "^" + id)); });
    t = t.replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>").replace(/__([^_]+)__/g, "<b>$1</b>").replace(/~~([^~]+)~~/g, "<s>$1</s>");
    t = t.replace(/(^|[^*\w])\*([^*\s][^*]*?)\*(?![*\w])/g, "$1<i>$2</i>").replace(/(^|[^_\w])_([^_\s][^_]*?)_(?![_\w])/g, "$1<i>$2</i>");
    for (let i = 0; i < 3 && t.includes("\u0000"); i++) t = t.replace(/\u0000(\d+)\u0000/g, (m, n) => ph[n]);
    return t;
  }
  function mdHtml(text) {
    let z = String(text).replace(/\r/g, "").split("\n");
    if (z[0] === "---") { const ende = z.indexOf("---", 1); if (ende > 0) z = z.slice(ende + 1); }
    const LI = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/, HR = /^\s*([-*_])(\s*\1){2,}\s*$/;
    const zellen = (s) => s.replace(/\\\|/g, "\u0001").replace(/\[\[[^\]]*\]\]/g, m => m.replace(/\|/g, "\u0001"))
      .trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map(c => mdInline(c.replace(/\u0001/g, "|").trim()));
    const aus = [];
    let i = 0, m;
    while (i < z.length) {
      const l = z[i];
      if (/^\s*```/.test(l)) {
        const b = []; i++;
        while (i < z.length && !/^\s*```/.test(z[i])) b.push(z[i++]);
        i++; aus.push("<pre>" + esc(b.join("\n")) + "</pre>"); continue;
      }
      if ((m = l.match(/^(#{1,6})\s+(.*)$/))) { const n = m[1].length; aus.push("<h" + n + ">" + mdInline(m[2]) + "</h" + n + ">"); i++; continue; }
      if (HR.test(l)) { aus.push("<hr>"); i++; continue; }
      if (/^\s*\|/.test(l) && i + 1 < z.length && /^\s*\|?\s*:?-{2,}/.test(z[i + 1])) {
        let h = "<table><thead><tr>" + zellen(l).map(c => "<th>" + c + "</th>").join("") + "</tr></thead><tbody>";
        i += 2;
        while (i < z.length && /^\s*\|/.test(z[i])) { h += "<tr>" + zellen(z[i]).map(c => "<td>" + c + "</td>").join("") + "</tr>"; i++; }
        aus.push(h + "</tbody></table>"); continue;
      }
      if (/^\s*>/.test(l)) {
        const b = [];
        while (i < z.length && (m = z[i].match(/^\s*>\s?(.*)$/))) { b.push(mdInline(m[1])); i++; }
        aus.push("<blockquote>" + b.join("<br>") + "</blockquote>"); continue;
      }
      if (LI.test(l)) {
        const b = [];
        while (i < z.length && (m = z[i].match(LI))) {
          const tiefe = Math.min(5, Math.floor(m[1].replace(/\t/g, "  ").length / 2));
          let inhalt = m[3]; i++;
          while (i < z.length && /^\s{2,}\S/.test(z[i]) && !LI.test(z[i])) { inhalt += " " + z[i].trim(); i++; }
          const cb = inhalt.match(/^\[( |x|X)\]\s+(.*)$/);
          const mk = cb ? (cb[1] === " " ? "☐" : "☑") : /\d/.test(m[2]) ? esc(m[2]) : "•";
          b.push('<li class="t' + tiefe + '"><span class="mk">' + mk + "</span> " + mdInline(cb ? cb[2] : inhalt) + "</li>");
        }
        aus.push("<ul>" + b.join("") + "</ul>"); continue;
      }
      if (!l.trim()) { i++; continue; }
      const b = [mdInline(l)]; i++;
      while (i < z.length && z[i].trim() && !/^(#{1,6}\s|\s*```|\s*>|\s*\|)/.test(z[i]) && !LI.test(z[i]) && !HR.test(z[i])) b.push(mdInline(z[i++]));
      aus.push("<p>" + b.join("<br>") + "</p>");
    }
    return aus.join("");
  }
  function htmlEl(tag, cls, html) { const x = el(tag, {class: cls, translate: "no"}); x.innerHTML = html; return x; }

  // Notiz-Stand als Schild (aus dem Original: ERLEDIGT, BRAUCHT NAME, LAEUFT, WARTET BIS; Geprueft/Angenommen eingeklappt)
  const NZ_STAND = /^(?:[*_]*Stand\s+\d{1,2}\.\d{1,2}\.(?:\d{4})?(?:\s*\d{1,2}:\d{1,2}x?)?\s*:?\s*)+/i;
  const NZ_ZUST = /^[*_]*(ERLEDIGT|BRAUCHT\s+[A-ZÄÖÜ][^\s:*]{0,39}|L(?:AE|Ä)UFT|WARTET BIS)(?![A-Za-zÄÖÜäöü])[*_]*:?\s*/;
  const NZ_LABEL = /(^|\s)(Gepr(?:ue|ü|u)ft|Angenommen|N(?:ä|ae)chster Schritt|Empfehlung|Gebaut|Für Dich|Dein Teil)(\s*\([^()]{0,80}\))?:\s+/g;
  function notizStand(e) {
    const z = (e.notiz || "").split("\n");
    let i = -1;
    z.forEach((s, n) => { if (NZ_ZUST.test(s.replace(NZ_STAND, ""))) i = n; });
    if (i < 0) return null;
    const zeit = (/Stand\s+(\d{1,2}\.\d{1,2}\.(?:\d{4})?(?:\s*\d{1,2}:\d{1,2}x?)?)/i.exec(z[i]) || [])[1] || "";
    let t = z[i].replace(NZ_STAND, "");
    const m = NZ_ZUST.exec(t), wort = m[1].replace("Ä", "AE");
    t = t.slice(m[0].length);
    const art = /^BRAUCHT/.test(wort) ? "braucht" : {ERLEDIGT: "erledigt", LAEUFT: "laeuft", "WARTET BIS": "warten"}[wort];
    const wem = art === "braucht" ? wort.replace(/^BRAUCHT\s+/, "") : "";
    let bis = "";
    if (art === "erledigt") t = t.replace(/^\(?\d{1,2}\.\d{1,2}\.(?:\d{4})?(?:\s*\d{1,2}:\d{1,2}x?)?\)?\s*:?\s*/, "");
    if (art === "warten") {
      const b = /^(.{1,80}?)(?::\s+|\.\s+(?=[A-ZÄÖÜ]))/.exec(t);
      if (b) { bis = b[1].trim(); t = t.slice(b[0].length); } else { bis = t.trim(); t = ""; }
    }
    if (art === "braucht") t = t.replace(/^R(?:ue|ü)ckfrage:?\s*/i, "");
    const block = [t.replace(NZ_STAND, "")], zeilen = [i];
    z.forEach((s, n) => { if (n > i && textZeile(s) && !PERSON_ZEILE.test(s) && !ENT_ZEILE.test(s)) { block.push(s); zeilen.push(n); } });
    const text = block.filter(x => x.trim()).map(x => x.trim()).join(" ");
    const teile = [], re = new RegExp(NZ_LABEL.source, "g");
    let letzt = 0, lab = "", mm;
    while ((mm = re.exec(text))) {
      teile.push({lab, t: text.slice(letzt, mm.index + mm[1].length).trim()});
      lab = mm[2].replace(/Gepr(?:ue|u)ft/, "Geprüft").replace("Naechster", "Nächster") + (mm[3] || "");
      letzt = re.lastIndex;
    }
    teile.push({lab, t: text.slice(letzt).trim()});
    const ns = {art, wem, bis, zeit, i, zeilen, kern: "", fuer: [], empf: "", next: "", seg: [], beleg: []};
    for (const x of teile) {
      const l = x.lab.replace(/\s*\(.*$/, "");
      if (!x.t) continue;
      if (!l) ns.kern += (ns.kern ? " " : "") + x.t;
      else if (l === "Nächster Schritt") ns.next += (ns.next ? " " : "") + x.t;
      else if (l === "Empfehlung") ns.empf += (ns.empf ? " " : "") + x.t;
      else if (l === "Geprüft" || l === "Angenommen") ns.beleg.push(x);
      else if (/^(Für|Dein)/.test(l)) ns.fuer.push(x.t);
      else ns.seg.push(x);
    }
    if (art === "braucht") { if (ns.kern) ns.fuer.unshift(ns.kern); ns.kern = ""; }
    return ns;
  }
  function nzSchild(e, ns, kurzForm) {
    if (ns.art === "braucht") return frageInfo(e) ? "❓ Braucht Dich" : gleich(ns.wem, ich()) ? "↩ Beantwortet" : "❓ Braucht " + ns.wem;
    if (ns.art === "warten") {
      const d = /\d{1,2}\.\d{1,2}\.(?:\d{4})?/.exec(ns.bis);
      return "⏳ Wartet bis " + (kurzForm && d ? d[0].replace(/\d{4}$/, "") : ns.bis);
    }
    return ns.art === "laeuft" ? "▶ Läuft" : "✓ Erledigt";
  }
  function nzArt(e, ns) { return ns.art === "braucht" && !frageInfo(e) && gleich(ns.wem, ich()) ? "beantwortet" : ns.art; }
  function standBox(e) {
    const ns = notizStand(e);
    if (!ns) return null;
    let h = '<div class="nkopf"><span class="nschild">' + esc(ueb(nzSchild(e, ns, false))) + "</span>" + (ns.zeit ? '<span class="nzeit">' + esc(ueb("Stand ")) + esc(ns.zeit) + "</span>" : "") + "</div>";
    if (ns.fuer.length || (ns.art === "braucht" && ns.empf)) {
      h += '<div class="nfuer"><span class="nlab">' + esc(ueb("👉 FÜR ")) + (ns.art === "braucht" && ns.wem && !gleich(ns.wem, ich()) ? esc(ns.wem) : esc(ueb("DICH"))) + "</span>" +
        ns.fuer.map(t => '<div class="nfrage">' + mdInline(t) + "</div>").join("") + (ns.empf ? '<div class="nempf"><b>' + esc(ueb("Empfehlung:")) + '</b> ' + mdInline(ns.empf) + "</div>" : "") + "</div>";
    } else if (ns.empf) ns.seg.unshift({lab: "Empfehlung", t: ns.empf});
    if (ns.kern) h += '<div class="nkern">' + mdInline(ns.kern) + "</div>";
    h += ns.seg.map(x => '<div class="nseg"><b>' + esc(x.lab) + ":</b> " + mdInline(x.t) + "</div>").join("");
    if (ns.next) h += '<div class="nnext"><span class="nlab">' + esc(ueb("➜ NÄCHSTER SCHRITT")) + "</span>" + mdInline(ns.next) + "</div>";
    if (ns.beleg.length) h += '<details class="nbeleg"><summary>' + esc(ns.beleg.map(x => x.lab.replace(/\s*\(.*$/, "")).filter((x, n, a) => a.indexOf(x) === n).join(" und ")) +
      "</summary>" + ns.beleg.map(x => "<div><b>" + esc(x.lab) + ":</b> " + mdInline(x.t) + "</div>").join("") + "</details>";
    return htmlEl("div", "nstand nz-" + nzArt(e, ns), h);
  }

  // Offene Frage an mich: letzte Zeile "BRAUCHT <ich>" in der Notiz, danach noch keine Antwortzeile von mir.
  const ENT_ZEILE = /^\s*(?:[-*]\s+)?([A-Z]{0,2}\d{1,3})[.):]?\s+(\S.*)$/;
  // Vermerk beim Wiederoeffnen (statusSetzen): danach gilt keine fruehere Frage mehr, fuer keinen Namen
  const WIEDER_RE = /\(Board\): Wieder geöffnet, die Frage von davor ist erledigt\./;
  function frageInfo(e, name = ich()) {
    if (!name || BM.ZU(e.status) || !e.notiz || (e.ab && e.ab > heute())) return null;  // noch nicht dran (ab): keine Frage, wie im echten Board
    const z = e.notiz.split("\n");
    const braucht = new RegExp("\\bbraucht\\s+" + escRe(name) + "\\b\\s*:?", "i");
    // Antwort = jede Zeile "<Name> ...:" (auch Sprachmodus u. a.), ausser reinen Notizen; so zaehlt auch das echte Board (8765)
    const antwortZeile = new RegExp("^(?:Stand\\s+[^:]*:\\s*)?" + escRe(name) + "\\b[^:]{0,40}:", "i"), nurNotiz = new RegExp("^" + escRe(name) + "\\b.{0,40}?\\(Board, Notiz\\):", "i");
    const antwort = {test: (x) => antwortZeile.test(x) && !nurNotiz.test(x)};
    let i = -1;
    for (let k = z.length - 1; k >= 0; k--) if (braucht.test(z[k])) { i = k; break; }
    if (i < 0) return null;
    for (let k = i + 1; k < z.length; k++) if (antwort.test(z[k]) || WIEDER_RE.test(z[k])) return null;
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

  const NUR_TEIL = ["neu", "fuer"];      // Ansichten, die Suche und neue Karte verlassen, damit nichts unsichtbar bleibt
  function passtFilter(e, info) {
    const q = zustand.suche.trim().toLowerCase();
    if (q) {
      const heu = [e.text, e.beschreibung, e.notiz, "#" + e.projekt, "@" + e.wer, "^" + e.id].join(" ").toLowerCase();
      if (!q.split(/\s+/).every(w => heu.includes(w))) return false;
    }
    if (zustand.projekt && e.projekt !== zustand.projekt) return false;
    if (zustand.aufwand && (e.aufwand || "ohne") !== zustand.aufwand) return false;
    const c = zustand.chip;
    if (c === "meine" && !gleich(e.wer, ich())) return false;
    if (c === "fokus" && !e.fokus && !autoFokus(e)) return false;
    if (c === "neu" && !istNeu(e)) return false;
    if (c === "fuer" && !info) return false;
    if (c === "ki" && !kiDran(e)) return false;
    if (c === "heute" && !geschafftHeute(e)) return false;
    if (zustand.quest >= 0 && questVon(e) !== zustand.quest) return false;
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
    $("neuBtn").hidden = false;
    b.hidden = !(zustand.fehler || (Q.art === "handle" && !zustand.recht) || (Q.art === "kopie" && Q.ungesichert && !Q.beispiel));    // oben nur noch, wenn etwas zu tun ist (Sicherung und Neu liegen im Menü)
    b.textContent = t;
    b.title = Q.art === "handle" ? "Gespeichert direkt in " + Q.name : t;
  }

  function chip(text, an, klick, extra) {
    return el("button", {type: "button", class: "chip" + (an ? " an" : "") + (extra ? " " + extra : ""), "aria-pressed": an ? "true" : "false", text, onclick: klick});
  }
  function umschalten(feld, wert) { zustand[feld] = zustand[feld] === wert ? "" : wert; render(); }

  function ohneFilter(c) { zustand.projekt = ""; zustand.aufwand = ""; zustand.quest = -1; zeige("", c); }
  function zuFuerDich() { ohneFilter("fuer"); }
  function zuAlle() { ohneFilter(""); }

  // Leiste links (am Handy Reiter oben): Ansichten, darunter Projekte und Filter
  function navKnopf(zeichen, label, n, an, klick, extra) {
    return el("button", {type: "button", class: "chip nav" + (an ? " an" : "") + (extra ? " " + extra : ""), "aria-pressed": an ? "true" : "false", onclick: klick},
      el("span", {class: "ni", "aria-hidden": "true", text: zeichen + " "}), el("span", {class: "nl", text: label + " "}), n === null ? null : el("b", {text: String(n)}));
  }
  function zeige(ansicht, c) {
    zustand.ansicht = ansicht; zustand.chip = c;
    $("kopf").classList.remove("auf");
    render(); scrollTo(0, 0);
  }

  function renderLeisten() {
    const alle = zustand.m.eintraege, aktiv = alle.filter(e => !BM.ZU(e.status) && e.status !== "Zurückgestellt");
    const name = ich(), fragen = aktiv.filter(e => frageInfo(e)).length;
    const a = zustand.ansicht, c = zustand.chip;
    // Leiste: Neu, Alle, Für Dich, KI arbeitet, Fokus, Filter. Am Handy passt sie ohne seitliches
    // Scrollen; alles Übrige (mir zugeteilt, Quests, Projekte, weitere Filter) steht hinter "Filter".
    // Neu bleibt immer in der Leiste, auch bei 0 und ohne Namen; ohne Namen fragt der Tipp erst "Wer bist Du?"
    const neu = alle.filter(istNeu).length;
    const nk = navKnopf("", "Neu", name ? neu : null, c === "neu", () => {
      if (!ich() && namen().length) { waehleIch(() => zeige("", "neu")); return; }
      zeige("", c === "neu" ? "" : "neu");
    }, "neuchip");
    nk.title = "Von anderen geändert seit Deinem letzten Blick";
    nk.querySelector(".ni").replaceChildren(el("span", {class: "npunkt"}), " ");
    const ak = navKnopf("≡", "Alle", aktiv.length, !a && !c, zuAlle, "alleknopf");
    ak.title = "Alle Karten ohne Filter, die Zahl zählt die offenen";
    const fd = navKnopf("❓", "Für Dich", fragen, c === "fuer", () => { if (!ich() && namen().length) waehleIch(zuFuerDich); else zuFuerDich(); }, "fuerknopf");
    fd.title = "Fragen, die auf Deine Antwort warten";
    const nav = [nk, ak, fd];
    const meine = [];
    if (name) {
      meine.push(navKnopf("☻", "Mir zugeteilt", aktiv.filter(e => gleich(e.wer, name)).length, c === "meine", () => zeige("", c === "meine" ? "" : "meine")));
    } else if (namen().length) meine.push(navKnopf("☻", "Wer bist Du?", null, false, () => waehleIch(), "ich"));
    $("ichchips").replaceChildren(...meine);
    const kk = navKnopf("⚙", "KI arbeitet", alle.filter(kiDran).length, c === "ki", () => zeige("", c === "ki" ? "" : "ki"), "kichip");
    kk.title = "Aufgaben, an denen gerade eine KI arbeitet";
    nav.push(kk);
    const fk = navKnopf("★", "Fokus", aktiv.filter(e => e.fokus || autoFokus(e)).length, c === "fokus", () => zeige("", c === "fokus" ? "" : "fokus"), "fokusknopf");
    fk.title = "Karten mit Stern und Karten mit Frist in höchstens 7 Tagen";
    nav.push(fk);
    const gefiltert = zustand.projekt || zustand.aufwand || zustand.quest >= 0 || zustand.angefasst || c === "meine" || c === "frist" || c === "heute" || c.startsWith("wer:");
    nav.push(el("button", {type: "button", class: "chip nav mehrknopf" + (gefiltert ? " an" : ""), title: "Mir zugeteilt, Projekte und weitere Filter",
      "aria-expanded": $("kopf").classList.contains("auf") ? "true" : "false",
      onclick: (ev) => { const auf = $("kopf").classList.toggle("auf"); ev.currentTarget.setAttribute("aria-expanded", auf ? "true" : "false"); }},
      el("span", {class: "nl", text: "Filter ▾"}), zustand.projekt ? el("b", {translate: "no", text: "#" + zustand.projekt}) : null));
    // Wartet und Erledigt nicht mehr als eigene Reiter: beide stehen als aufklappbare Abschnitte in der Liste
    $("chips").replaceChildren(...nav);

    const quest = quests().map((q, i) => {
      const n = aktiv.filter(e => questVon(e) === i).length;
      return chip("◆ " + q.name + " " + n, zustand.quest === i, () => { zustand.quest = zustand.quest === i ? -1 : i; render(); }, "qchip q" + i);
    });
    $("qchips").replaceChildren(...quest);
    $("qbox").hidden = !quest.length;

    const pch = projekte().map(p => {
      const n = aktiv.filter(e => e.projekt === p).length;
      return el("button", {type: "button", class: "chip pchip " + farbe(p) + (zustand.projekt === p ? " an" : ""), "aria-pressed": zustand.projekt === p ? "true" : "false",
        onclick: () => { $("kopf").classList.remove("auf"); umschalten("projekt", p); }},
        el("span", {class: "pdot", "aria-hidden": "true"}), el("span", {class: "nl", translate: "no", text: p + " "}), el("b", {text: String(n)}));
    });
    $("pchips").replaceChildren(...pch);
    $("pbox").hidden = !pch.length;

    const f = [chip("Frist ≤ 7 Tage " + aktiv.filter(e => e.frist && BM.tageBis(e.frist, heute()) <= 7).length, c === "frist", () => zeige("", c === "frist" ? "" : "frist"))];
    f.push(chip("✓ Heute " + alle.filter(geschafftHeute).length, c === "heute", () => zeige("", c === "heute" ? "" : "heute")));
    const ang = {"": "↕ Angefasst", neu: "↓ Angefasst: neu zuerst", alt: "↑ Angefasst: alt zuerst"}[zustand.angefasst];
    f.push(chip(ang, !!zustand.angefasst, () => { zustand.angefasst = {"": "neu", neu: "alt", alt: ""}[zustand.angefasst]; render(); }, "trenn"));
    for (const w of namen().filter(n => !gleich(n, name)).slice(0, 10)) {
      const n = aktiv.filter(e => gleich(e.wer, w)).length;
      if (n) { const k = chip(w + " " + n, c === "wer:" + w, () => zeige("", c === "wer:" + w ? "" : "wer:" + w), "perschip"); k.prepend(personKreis(w)); f.push(k); }
    }
    $("fchips").replaceChildren(...f);
    if (zustand.aufwand || zustand.angefasst || c === "frist" || c === "heute" || c.startsWith("wer:")) $("filterbox").open = true;

    const afw = [el("span", {class: "aufwand-titel", text: "Aufwand"})];
    for (const x of [...BM.AUFWAND, "ohne"]) {
      const n = aktiv.filter(e => (e.aufwand || "ohne") === x).length;
      afw.push(el("button", {type: "button", class: "afw" + (zustand.aufwand === x ? " an" : ""), "aria-pressed": zustand.aufwand === x ? "true" : "false",
        onclick: () => umschalten("aufwand", x)}, x === "ohne" ? "ohne Angabe" : AUFWAND_TEXT[x], el("b", {text: String(n)})));
    }
    $("aufwand").replaceChildren(...afw);
  }

  function sortiert(liste, status) {
    const h = heute();
    if (zustand.angefasst) {
      const r = zustand.angefasst === "neu" ? -1 : 1;
      return liste.map((e, i) => [e, i]).sort((a, b) => r * (a[0]._t || "").localeCompare(b[0]._t || "") || a[1] - b[1]).map(x => x[0]);
    }
    if (status === "Erledigt" || status === "Verworfen") {
      const f = status === "Erledigt" ? "erledigt_am" : "verworfen_am";
      return liste.map((e, i) => [e, i]).sort((a, b) => (b[0][f] || "").localeCompare(a[0][f] || "") || a[1] - b[1]).map(x => x[0]);
    }
    if (status !== "Offen") return liste;
    const schluessel = (e) => [e.ab && e.ab > h ? 1 : 0, e.fokus ? 0 : autoFokus(e) ? 1 : 2, e.frist || "9999"];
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
    if (zustand.chip === "heute") {
      const g = zustand.m.eintraege.filter(geschafftHeute), z = {du: 0, ki: 0, andere: 0};
      for (const e of g) { const w = werHat(e); if (gleich(w, name)) z.du++; else if (w && KI_NAMEN.test(w)) z.ki++; else z.andere++; }
      teile.push(el("div", {class: "banner gut"}, "Heute geschafft: " + g.length + " (Du " + z.du + " · KI " + z.ki + " · andere " + z.andere + ")"));
    }
    if (zustand.suche.trim() && ordnerGeht()) teile.push(el("div", {class: "banner leise-banner"}, "Ältere erledigte Karten können im Archiv liegen.",
      el("button", {type: "button", text: "Auch im Archiv suchen", onclick: () => archivSuchen()})));
    if (Q && Q.beispiel) teile.push(el("div", {class: "banner"}, "Das ist das Beispiel-Board. Änderungen bleiben nur in diesem Browser.",
      el("button", {type: "button", text: "Beispiel schließen", onclick: () => schliessen(false)})));
    if (!zustand.m.eintraege.length) {      // ganz leeres Board: sagen, wie es losgeht
      const eingerichtet = zustand.m.cfg && (zustand.m.cfg.titel || zustand.m.cfg.namen.length);
      haupt.replaceChildren(...teile, el("section", {class: "erste"}, el("h2", {text: "Dein Board ist noch leer"}),
        el("p", {text: "Leg Deine erste Karte an. Es reicht ein Titel, alles andere kannst Du später ergänzen."}),
        el("div", {class: "mreihe"}, el("button", {type: "button", class: "gross haupt", text: "Erste Karte anlegen", onclick: () => formular(null)}),
          eingerichtet ? null : el("button", {type: "button", class: "gross", text: "Board einrichten", onclick: () => einrichtung(true)}))));
      return;
    }
    // Neu wie im Original (aufgaben_server.py): eine Liste ueber alle Status, neueste Aenderung zuerst, nur die Suche gilt zusaetzlich
    if (zustand.chip === "neu" && !zustand.ansicht) {
      const q = zustand.suche.trim().toLowerCase().split(/\s+/).filter(Boolean);
      const heu = (e) => [e.text, e.beschreibung, e.notiz, "#" + e.projekt, "@" + e.wer, "^" + e.id].join(" ").toLowerCase();
      const liste = zustand.m.eintraege.filter(e => istNeu(e) && q.every(w => heu(e).includes(w))).sort((a, b) => (b._t || "").localeCompare(a._t || ""));
      teile.push(el("section", {class: "spalte s-neu"}, el("h2", {text: "Neu seit Deinem letzten Blick · " + liste.length}),
        el("div", {class: "liste"}, liste.length ? liste.map(karte) : [el("div", {class: "leer"},
          el("p", {text: q.length ? "Kein Treffer im Neuen." : "Nichts Neues, Du bist auf dem Stand."}),
          el("div", {class: "mreihe"}, el("button", {type: "button", class: "zufuerdich", text: "Zu „Für Dich“", onclick: zuFuerDich}),
            el("button", {type: "button", class: "zualle", text: "Alle Karten zeigen", onclick: zuAlle})))])));
      if (liste.length) teile.push(el("button", {type: "button", class: "gesehen", text: "Alle als gesehen markieren",
        onclick: () => alleGesehen().then(r => { if (r) { zustand.chip = ""; render(); } })}));
      haupt.replaceChildren(...teile);
      return;
    }
    // Eine Liste, gruppiert: Fuer Dich (Frage an mich geht vor), Laeuft, Offen, Wartet; darunter das Ruhende zum Aufklappen
    const gruppe = (e) => {
      if (e.status !== "Offen" && e.status !== "Wartet auf") return e.status;
      if (frageInfo(e)) return "fuer";
      if (e.status === "Wartet auf") return "Wartet auf";
      const ns = notizStand(e);
      return ns && ns.art === "laeuft" ? "laeuft" : "Offen";
    };
    const gr = new Map();
    for (const e of zustand.m.eintraege) { const g = gruppe(e); if (!gr.has(g)) gr.set(g, []); gr.get(g).push(e); }
    const spalte = (s, titel, cls, alle) => {
      let liste = alle.filter(e => passtFilter(e, frageInfo(e)));
      if (s === "fuer" && !zustand.angefasst) { const r = fdReihe(); liste.sort((a, b) => r.indexOf(a.id) - r.indexOf(b.id)); }
      else liste = sortiert(liste, s === "laeuft" || s === "fuer" ? "Offen" : s);
      const grenze = s === "Erledigt" || s === "Verworfen" ? zustand.mehrErledigt : Infinity;
      let karten;
      if (s === "Offen" && quests().length && !filterAktiv()) {
        const wichtig = (e) => questVon(e) >= 0 || e.fokus || autoFokus(e) || istNeu(e);
        const vorn = liste.filter(wichtig), rest = liste.filter(e => !wichtig(e)), auf = !!LS.get("ohneQuestAuf", false);
        karten = vorn.map(karte);
        if (rest.length) {
          karten.push(el("button", {type: "button", class: "ohneq", "aria-expanded": auf ? "true" : "false",
            onclick: () => { LS.set("ohneQuestAuf", !auf); render(); }}, (auf ? "▼ " : "▶ ") + "Ohne Quest (" + rest.length + "): erst wenn die Quests versorgt sind"));
          if (auf) karten.push(...rest.map(karte));
        }
      } else karten = liste.slice(0, grenze).map(karte);
      if (!karten.length) karten.push(el("div", {class: "leer", text: alle.length ? "Nichts passt zum Filter." : "Keine Aufgaben."}));
      const sec = el("section", {class: "spalte " + cls}, el("h2", {}, titel + " · " + liste.length), el("div", {class: "liste"}, karten));
      if (liste.length > grenze) sec.append(el("button", {type: "button", class: "mehr", text: "Mehr zeigen (" + (liste.length - grenze) + ")",
        onclick: () => { zustand.mehrErledigt += 100; render(); }}));
      return [sec, liste.length];
    };
    // Jeder Abschnitt klappt per Tipp auf die ganze Überschrift auf und zu. Für Dich, Läuft, Offen
    // und Wartet sind standardmäßig offen, das Ruhende zu; die Wahl bleibt im Browser erhalten (klapp).
    const klapp = (s, cls, titel, standardAuf, leerWeg) => {
      const [sec, n] = spalte(s, titel || s, cls, gr.get(s) || []);
      if (leerWeg && !n) return null;
      const gemerkt = zustand.klapp[s];
      const offen = (typeof gemerkt === "boolean" ? gemerkt : !!standardAuf) || ((!!zustand.suche.trim() || zustand.chip === "heute" || zustand.chip === "neu" || zustand.chip === "fuer") && n > 0);
      return el("div", {class: "klapp" + (offen ? " offen" : "")},
        el("button", {type: "button", class: "klappkopf", "aria-expanded": offen ? "true" : "false",
          onclick: () => { zustand.klapp[s] = !offen; LS.set("klapp", zustand.klapp); render(); }},
        el("span", {class: "pfeil", "aria-hidden": "true", text: "▶"}), stPunkt(s), el("span", {class: "ktitel", text: titel || s}), el("span", {class: "kanzahl", text: String(n)})),
        el("div", {class: "klappinhalt"}, sec));
    };
    if (zustand.chip === "fuer" && !zustand.ansicht) {        // nur die Fragen; ohne Frage sagt die Seite das und fuehrt weiter
      const k = klapp("fuer", "s-fuer", "Fragen an Dich", true, true);
      teile.push(k || el("section", {class: "spalte s-fuer"}, el("div", {class: "leer"},
        el("p", {text: filterAusser("fuer") ? "Keine Frage passt zum Filter." : "Keine Frage wartet auf Dich."}),
        el("div", {class: "mreihe"}, el("button", {type: "button", class: "zualle", text: "Alle Karten zeigen", onclick: zuAlle})))));
    } else if (zustand.ansicht === "wartet") {
      teile.push(spalte("Wartet auf", "Wartet", "s-wartet", zustand.m.eintraege.filter(e => e.status === "Wartet auf"))[0], klapp("Zurückgestellt", "s-zurueck"));
    } else if (zustand.ansicht === "erledigt") {
      teile.push(spalte("Erledigt", "Erledigt", "s-erledigt", gr.get("Erledigt") || [])[0], klapp("Verworfen", "s-verworfen"));
    } else {
      // Leere Gruppen weglassen; Offen bleibt immer stehen
      for (const [s, titel, cls] of [["fuer", "Fragen an Dich", "s-fuer"], ["laeuft", "Läuft", "s-laeuft"], ["Offen", "Offen", "s-offen"], ["Wartet auf", "Wartet", "s-wartet"]]) {
        const k = klapp(s, cls, titel, true, s !== "Offen");
        if (k) teile.push(k);
      }
      teile.push(klapp("Zurückgestellt", "s-zurueck"), klapp("Erledigt", "s-erledigt"), klapp("Verworfen", "s-verworfen"));
    }
    haupt.replaceChildren(...teile);
  }

  function metaTeile(e, info, imDetail) {
    const t = [], h = heute();
    if (e.projekt) t.push(el("span", {class: "proj " + farbe(e.projekt), translate: "no", text: "#" + e.projekt}));
    if (info) t.push(el("span", {class: "tag fragetag", text: "Frage an Dich"}));
    const ns = !imDetail && !info ? notizStand(e) : null;
    if (ns && !BM.ZU(e.status)) t.push(el("span", {class: "tag nz nz-" + nzArt(e, ns), text: nzSchild(e, ns, true)}));
    if (autoFokus(e)) t.push(el("span", {class: "tag autof", title: "Frist in höchstens 7 Tagen: zählt wie ein Stern", text: "★ Frist bald"}));
    const qi = questVon(e);
    if (qi >= 0 && !BM.ZU(e.status)) t.push(el("span", {class: "tag qtag q" + qi, text: "◆ " + quests()[qi].name}));
    if (e.wer) t.push(person(e.wer));
    if (e.frist && !BM.ZU(e.status)) {
      const d = BM.tageBis(e.frist, h);
      t.push(el("span", {class: "frist" + (d <= 3 ? " knapp" : ""), text: "Frist " + kurz(e.frist) + (d < 0 ? " (vorbei)" : d === 0 ? " (heute)" : "")}));
    }
    if (e.ab && e.ab > h && !BM.ZU(e.status)) t.push(el("span", {text: "ab " + kurz(e.ab)}));
    if (e.alle) t.push(el("span", {class: "tag", text: "↻ " + alleText(e.alle)}));
    if (e.aufwand) t.push(el("span", {class: "tag aufw", text: AUFWAND_TEXT[e.aufwand]}));
    if (e.allein) t.push(el("span", {class: "tag allein", text: "allein"}));
    const unv = unveraendertTage(e);
    if (unv) t.push(el("span", {class: "tag unv", title: "Seit " + unv + " Tagen nicht angefasst", text: "unverändert " + unv + " T"}));
    if (!imDetail && e.notiz) { const n = e.notiz.split("\n").filter(x => x.trim()).length; if (n) t.push(el("span", {class: "nzahl", title: n + " Notizzeilen", text: "💬 " + n})); }
    if (e.status === "Erledigt" && e.erledigt_am) t.push(el("span", {text: "erledigt " + kurz(e.erledigt_am)}));
    if (e.status === "Verworfen" && e.verworfen_am) t.push(el("span", {text: "verworfen " + kurz(e.verworfen_am)}));
    if (imDetail) {
      if (e.seit) t.push(el("span", {text: "seit " + kurz(e.seit)}));
      if (e.zuletzt) t.push(el("span", {text: "zuletzt " + kurz(e.zuletzt)}));
      t.push(idKnopf(e.id));
    }
    return t;
  }

  // Kurzes Signal in der Zeile: was wird von mir verlangt
  function signalText(info) {
    if (fdArt(info) === "selbst") return "Dein Teil";
    if (info.liste.length > 1) return info.liste.length + " Punkte";
    const o = info.liste.length ? info.liste[0].optionen : null;
    if (info.liste.length ? !(o && o.length) : /^ja\b/i.test(info.empf || "")) return "Ja oder nein";
    return "Frage an Dich";
  }
  const projektName = (p) => el("span", {class: "pname " + farbe(p), translate: "no"}, el("span", {class: "pdot", "aria-hidden": "true"}), p);

  // Zweite Zeile in der Liste: nur, was man zum Ueberfliegen braucht; der Rest steht im Seitenfeld
  function zeilenTeile(e, info, ns) {
    const t = [], h = heute(), zu = BM.ZU(e.status);
    if (e.projekt) t.push(projektName(e.projekt));
    if (info) t.push(el("span", {class: "tag fragetag", text: signalText(info)}));
    else if (ns && !(ns.art === "laeuft" && e.status === "Offen")) t.push(el("span", {class: "tag nz nz-" + nzArt(e, ns), text: nzSchild(e, ns, true)}));
    const qi = questVon(e);
    if (qi >= 0 && !zu) t.push(el("span", {class: "tag qtag q" + qi, text: "◆ " + quests()[qi].name}));
    if (e.wer) t.push(person(e.wer));
    if (e.frist && !zu) {
      const d = BM.tageBis(e.frist, h), bald = autoFokus(e);
      t.push(el("span", {class: "frist" + (d <= 3 ? " knapp" : "") + (bald ? " tag autof" : ""), title: bald ? "Frist in höchstens 7 Tagen: zählt wie ein Stern" : null,
        text: "Frist " + kurz(e.frist) + (d < 0 ? " (vorbei)" : d === 0 ? " (heute)" : "")}));
    }
    if (e.ab && e.ab > h && !zu) t.push(el("span", {text: "ab " + kurz(e.ab)}));
    const anh = anhaenge(e).length;
    if (anh) t.push(el("span", {class: "nanh", title: "Anhänge", text: "📎 " + anh}));
    const unv = unveraendertTage(e);
    if (unv) t.push(el("span", {class: "tag unv", title: "Seit " + unv + " Tagen nicht angefasst", text: "unverändert " + unv + " T"}));
    if (e.status === "Erledigt" && e.erledigt_am) t.push(el("span", {text: "erledigt " + kurz(e.erledigt_am)}));
    if (e.status === "Verworfen" && e.verworfen_am) t.push(el("span", {text: "verworfen " + kurz(e.verworfen_am)}));
    return t;
  }

  // Felder im Seitenfeld (wie To Do und Asana): Bezeichnung links, Wert rechts
  function felderTeile(e, info) {
    const zu = BM.ZU(e.status), t = [];
    const feld = (zeichen, label, ...wert) => el("div", {class: "dfeld"}, el("span", {class: "fz", "aria-hidden": "true", text: zeichen}), el("span", {class: "fl", text: label}), el("span", {class: "fw"}, ...wert));
    const dazu = (klick) => el("button", {type: "button", class: "dazu", text: "hinzufügen", onclick: klick});
    t.push(feld("◔", "Status", el("span", {class: "stpill st-" + (ST_KEY[e.status] || "offen")}, stPunkt(e.status), e.status),
      info ? el("span", {class: "tag fragetag", text: signalText(info)}) : null, idKnopf(e.id)));
    t.push(feld("☻", "Zuständig", e.wer ? person(e.wer) : dazu(() => formular(e, "wer"))));
    t.push(feld("●", "Projekt", e.projekt ? projektName(e.projekt) : dazu(() => formular(e, "projekt"))));
    t.push(feld("▦", "Frist", e.frist ? el("span", {class: "frist", text: kurz(e.frist)}) : dazu(() => formular(e, "frist"))));
    const anh = anhaenge(e).length;
    if (anh || ordnerGeht()) t.push(feld("📎", "Dateien", el("button", {type: "button", class: anh ? "dazu da" : "dazu", text: anh ? anh + (anh === 1 ? " Datei" : " Dateien") : "hinzufügen",
      onclick: (ev) => { const p = ev.target.closest(".panel"), plus = !anh && p.querySelector(".anhplus"); if (plus) plus.click(); else p.querySelector(".anhaenge").scrollIntoView({block: "nearest"}); }})));
    const mehr = [];
    const qi = questVon(e);
    if (qi >= 0 && !zu) mehr.push(el("span", {class: "tag qtag q" + qi, text: "◆ " + quests()[qi].name}));
    if (autoFokus(e)) mehr.push(el("span", {class: "tag autof", title: "Frist in höchstens 7 Tagen: zählt wie ein Stern", text: "★ Frist bald"}));
    if (e.ab && e.ab > heute() && !zu) mehr.push(el("span", {text: "ab " + kurz(e.ab)}));
    if (e.alle) mehr.push(el("span", {class: "tag", text: "↻ " + alleText(e.alle)}));
    if (e.aufwand) mehr.push(el("span", {class: "tag aufw", text: AUFWAND_TEXT[e.aufwand]}));
    if (e.allein) mehr.push(el("span", {class: "tag allein", text: "allein"}));
    const unv = unveraendertTage(e);
    if (unv) mehr.push(el("span", {class: "tag unv", title: "Seit " + unv + " Tagen nicht angefasst", text: "unverändert " + unv + " T"}));
    if (e.status === "Erledigt" && e.erledigt_am) mehr.push(el("span", {text: "erledigt " + kurz(e.erledigt_am)}));
    if (e.status === "Verworfen" && e.verworfen_am) mehr.push(el("span", {text: "verworfen " + kurz(e.verworfen_am)}));
    if (e.seit) mehr.push(el("span", {text: "seit " + kurz(e.seit)}));
    if (e.zuletzt) mehr.push(el("span", {text: "zuletzt " + kurz(e.zuletzt)}));
    if (mehr.length) t.push(el("div", {class: "meta"}, mehr));
    return t;
  }

  function karte(e) {
    const info = frageInfo(e), zu = BM.ZU(e.status);
    const qi = zu ? -1 : questVon(e);
    const ns = !info && !zu ? notizStand(e) : null;
    // v2 (wie im Original): Erledigt gruen mit Balken, Spaeteres (ab: in der Zukunft, Wartet auf,
    // Zurueckgestellt) gestrichelt mit Uhr; so sieht man sofort, was fertig ist und was nur ruht.
    const zeit = !zu && ((e.ab && e.ab > heute()) || e.status === "Wartet auf" || e.status === "Zurückgestellt");
    const cls = "karte st-" + (ST_KEY[e.status] || "offen") + (qi >= 0 ? " q q" + qi : "") + (e.ab && e.ab > heute() && !zu ? " spaeter" : "") + (e.status === "Erledigt" ? " zu erl" : "") + (e.status === "Verworfen" ? " zu verworfen" : "")
      + (zeit ? " zeit" + (e.status === "Zurückgestellt" ? " zurueck" : "") : "") + (zustand.detailId === e.id ? " gewaehlt" : "");
    const k = el("div", {class: cls, tabindex: "0", role: "button", "data-id": e.id, "aria-label": e.text,
      onclick: () => detail(e.id), onkeydown: (ev) => { if (ev.key === "Enter" && ev.target === k) detail(e.id); }});
    const reihe = el("div", {class: "kreihe"});
    // Erledigt-Knopf nur noch in der geoeffneten Karte (beim Oeffnen oft versehentlich getroffen)
    if (zu) reihe.append(el("span", {class: "haken fertig", "aria-hidden": "true", text: e.status === "Erledigt" ? "✓" : "✕"}));
    const neu = istNeu(e);
    const inhalt = el("div", {class: "kinhalt"}, el("div", {class: "ktext", translate: "no"}, neu ? el("span", {class: "npunkt", title: "Neu für Dich"}) : null, neu ? " " : null, idText(e.text)),
      el("div", {class: "meta"}, zeilenTeile(e, info, ns)));
    // Laeuft: zeigen, woran gerade gearbeitet wird und von wann der Stand ist
    if (ns && ns.art === "laeuft" && e.status === "Offen") inhalt.append(el("div", {class: "laeuftzeile"},
      ns.zeit ? el("span", {class: "lz-zeit", text: "Stand " + ns.zeit}) : null, " ", el("span", {translate: "no", text: (ns.kern || "").replace(/^\(\d{1,2}\.\d{1,2}\.[^)]*\):?\s*/, "").replace(/\*\*|`|\[\[|\]\]/g, "")})));
    reihe.append(inhalt);
    if (!zu && e.status !== "Zurückgestellt") {
      reihe.append(el("button", {type: "button", class: "stern" + (e.fokus ? " an" : ""), "aria-label": e.fokus ? "Stern entfernen" : "Stern setzen",
        title: "Fokus", text: e.fokus ? "★" : "☆", onclick: (ev) => { ev.stopPropagation(); sternUm(e.id); }}));
    }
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
  // Seitenfeld: Breite am linken Rand mit Maus oder Pfeiltasten verstellen, Doppelklick setzt zurueck; merkt sich nur dieser Browser
  const FELD_STANDARD = 440, FELD_MIN = 320;
  function feldMax() { const w = document.documentElement.clientWidth || window.innerWidth; return Math.max(FELD_MIN, w - (w >= 900 ? 256 : 0) - 280); }
  function feldBreite(px, merken) {
    const b = Math.round(Math.min(feldMax(), Math.max(FELD_MIN, Number(px) || FELD_STANDARD)));
    document.documentElement.style.setProperty("--feldbreite", b + "px");
    if (merken) LS.set("feldbreite", b);
    const g = document.querySelector(".feldgriff");
    if (g) g.setAttribute("aria-valuenow", String(b));
    return b;
  }
  feldBreite(LS.get("feldbreite", FELD_STANDARD), false);
  window.addEventListener("resize", () => feldBreite(LS.get("feldbreite", FELD_STANDARD), false));
  function feldGriff() {
    const g = el("div", {class: "feldgriff", role: "separator", tabindex: "0", "aria-orientation": "vertical", "aria-label": "Breite der Karte",
      "aria-valuemin": String(FELD_MIN), title: "Ziehen: Breite der Karte ändern, Doppelklick: Standard"});
    g.setAttribute("aria-valuenow", String(parseInt(getComputedStyle(document.documentElement).getPropertyValue("--feldbreite"), 10) || FELD_STANDARD));
    g.addEventListener("pointerdown", (ev) => {
      if (ev.button !== 0) return;
      ev.preventDefault();
      g.setPointerCapture(ev.pointerId);
      g.classList.add("zieht"); document.body.classList.add("feld-zieht");
      // relativ zum Startpunkt, sonst springt die Karte beim Anfassen (Scrollleiste, Griffbreite)
      const start = parseInt(getComputedStyle(document.documentElement).getPropertyValue("--feldbreite"), 10) || FELD_STANDARD, x0 = ev.clientX;
      const zieh = (e2) => feldBreite(start + x0 - e2.clientX, false);
      const los = (e2) => {
        g.removeEventListener("pointermove", zieh); g.removeEventListener("pointerup", los); g.removeEventListener("pointercancel", los);
        g.classList.remove("zieht"); document.body.classList.remove("feld-zieht");
        feldBreite(start + x0 - e2.clientX, true);
      };
      g.addEventListener("pointermove", zieh); g.addEventListener("pointerup", los); g.addEventListener("pointercancel", los);
    });
    g.addEventListener("dblclick", () => feldBreite(FELD_STANDARD, true));
    g.addEventListener("keydown", (ev) => {
      const jetzt = LS.get("feldbreite", FELD_STANDARD);
      if (ev.key === "ArrowLeft") { ev.preventDefault(); feldBreite(jetzt + 20, true); }
      else if (ev.key === "ArrowRight") { ev.preventDefault(); feldBreite(jetzt - 20, true); }
      else if (ev.key === "Home") { ev.preventDefault(); feldBreite(FELD_STANDARD, true); }
    });
    return g;
  }
  function ebeneZeigen(panel) {
    const eb = $("ebene");
    eb.replaceChildren(panel);
    for (const f of panel.querySelectorAll("form.wahrt")) f._anfang = formWerte(f);
    eb._art = "";
    eb.className = "overlay";
    document.body.classList.remove("mit-feld");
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
    document.body.classList.remove("still", "mit-feld");
    const offenId = zustand.detailId;
    zustand.detailId = "";
    markiere();
    // Was sich bei offener Karte geaendert hat, stand schon vor Augen (wie im Original)
    if (offenId && zustand.m) { const x = zustand.m.eintraege.find(e => e.id === offenId); if (x && istNeu(x)) gesehenSetzen(offenId); }
    blobsWeg(); anhOffen = "";
    if (eb._fertig) { const f = eb._fertig; eb._fertig = null; f(""); }
  }
  function markiere() { document.querySelectorAll(".spalten .karte[data-id]").forEach(k => k.classList.toggle("gewaehlt", k.dataset.id === zustand.detailId)); }
  let zuGewollt = false;
  function ebeneZu() {
    if (history.state && history.state.ebene) { zuGewollt = true; history.back(); } else ebeneWeg();
  }
  // Getipptes geht nicht durch Esc, ✕, einen Klick daneben oder die Zurück-Taste verloren: erst nachfragen (Abbrechen verwirft weiter sofort)
  const formWerte = (f) => JSON.stringify([...f.querySelectorAll("input, textarea, select")].map(x => x.type === "checkbox" ? x.checked : x.value));
  function getippt() { const eb = $("ebene"), f = !eb.hidden && eb.querySelector("form.wahrt"); return !!f && formWerte(f) !== f._anfang; }
  function verwerfenFragen() { hinweis("Noch nicht gespeichert.", {text: "Verwerfen", tun: ebeneZu}); }
  function ebeneVerlassen() { if (getippt()) verwerfenFragen(); else ebeneZu(); }
  window.addEventListener("popstate", () => {
    const gewollt = zuGewollt;
    zuGewollt = false;
    if (!gewollt && getippt()) { try { history.pushState({ebene: 1}, ""); } catch (e) { /* file:// */ } verwerfenFragen(); return; }
    ebeneWeg(); menuZu();
  });
  $("ebene").addEventListener("click", (ev) => { if (ev.target === $("ebene")) ebeneVerlassen(); });

  function panel(titel, inhalt, schmal) {
    return el("div", {class: "panel" + (schmal ? " schmal" : ""), role: "dialog", "aria-modal": "true", "aria-label": titel},
      el("div", {class: "pkopf"}, el("h3", {text: titel}), el("button", {type: "button", class: "zu-btn", "aria-label": "Schließen", text: "✕", onclick: ebeneVerlassen})),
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
  // Geöffnete Karte: Zuständig, Frist, Projekt, Dateien als eine Reihe kleiner Chips statt fünf Zeilen (Wahl wird gemerkt).
  function kompaktUm(an) {
    const neu = typeof an === "boolean" ? an : !document.body.classList.contains("kompaktfelder");
    document.body.classList.toggle("kompaktfelder", neu);
    LS.set("kompaktfelder", neu);
  }
  if (LS.get("kompaktfelder", true)) document.body.classList.add("kompaktfelder");
  function menuAuf() {
    const m = $("menu"), punkte = [];
    const knopf = (t, f) => el("button", {type: "button", role: "menuitem", text: t, onclick: () => { menuZu(); f(); }});
    const ort = !Q ? "" : Q.art === "handle" ? "Datei: " + Q.name + " (direkt gespeichert)" : Q.art === "server" ? "Datei auf Deinem PC über das eigene Netz"
      : Q.beispiel ? "Beispiel, nur in diesem Browser" : "Kopie von " + Q.name + " in diesem Browser";
    punkte.push(el("div", {class: "mtext", text: ort}));
    punkte.push(knopf("Neue Karte anlegen …", () => formular(null)));
    punkte.push(el("hr"));
    if (!SERVER) {
      punkte.push(knopf("Andere Datei öffnen …", oeffnen));
      punkte.push(knopf("Neues Board anlegen …", anlegen));
    }
    punkte.push(knopf("Einrichtung: Namen, Projekte, Prompt …", () => einrichtung(false)));
    punkte.push(knopf("Wer bin ich? (" + (ich() || "nicht gewählt") + ")", waehleIch));
    punkte.push(el("div", {class: "mtext msprache"}, el("span", {text: "Sprache"}), spracheWahl()));
    punkte.push(knopf(document.body.classList.contains("kompaktfelder") ? "Kartenfelder als Liste zeigen" : "Kartenfelder kompakt zeigen (Chips)", () => kompaktUm()));
    punkte.push(el("hr"));
    punkte.push(knopf("Zuletzt geöffnet …", zuletztZeigen));
    punkte.push(knopf("Bilanz (7 Tage) …", bilanzZeigen));
    if (ordnerGeht() && Q.art === "handle") punkte.push(knopf("Ordner verbinden (Anhänge, [[Wiki]]) …", () => ordnerHandle(true, true).then(h => { if (h) { hinweis("Ordner verbunden: " + h.name); if (zustand.detailId) detail(zustand.detailId); } })));
    punkte.push(el("hr"));
    if (ordnerGeht() && !(Q.art === "server" && DIENST_NUR_LESEN)) punkte.push(knopf("Archivieren (Erledigtes nach " + BM.ARCHIV_ERL + " Tagen)", () => archivieren(false)));
    punkte.push(knopf(Q && Q.art === "kopie" && Q.ungesichert ? "Sicherung aller Karten herunterladen (noch nicht gesichert)" : "Sicherung aller Karten herunterladen", herunterladen));
    if (Q && Q.art === "kopie" && navigator.canShare) punkte.push(knopf("Datei teilen …", teilen));
    punkte.push(knopf("Prompt für Deine KI kopieren", promptZeigen));
    if (claudeAn()) {
      punkte.push(knopf("Verlauf der Kurznachrichten …", () => kurzFenster("")));
      if (DIENST_WEITER) punkte.push(knopf("Assistent neustarten", assistentNeustart));
      punkte.push(knopf(KI_ANZEIGE + " einrichten (Prompt) …", claudePromptZeigen));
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
  // Notiz schreiben, Senden, Verlauf (wie im Original-Board): jede Karte hat ein Feld. Senden haengt
  // "Name TT.MM. HH:MM (Board, Notiz): Text" an die Notiz, die Karte bleibt offen, Rueckgaengig im Hinweis. Der Verlauf
  // zeigt die Notiz Zeile fuer Zeile (Zeilen von Menschen abgesetzt, aeltere eingeklappt). Entwuerfe und Auswahl
  // ueberleben das Neuzeichnen, wenn die KI inzwischen in die Datei schreibt.
  const entwurf = {};                    // id -> Text im Feld
  const wahlen = {};                     // id -> Auswahl der Entscheidungsliste
  const schritte = {};                   // id -> Nummer der Möglichkeit, die im festen Antwortfeld gerade dran ist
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
      const alt = p.querySelector(".verlauf"), neu = e.notiz && verlaufZeilen(e).length ? verlaufHtml(e) : null;
      if (alt && neu) { const o = alt.querySelector(".valt"); if (o && o.open && neu.querySelector(".valt")) neu.querySelector(".valt").open = true; alt.replaceWith(neu); }
      else if (!alt && neu && p.querySelector(".anhaenge")) p.querySelector(".anhaenge").before(el("div", {class: "dlabel", text: "Notiz und Verlauf"}), neu);
      const m = p.querySelector(".dfelder");
      if (m) m.replaceChildren(...felderTeile(e, frageInfo(e)));
      const fr = p.querySelector(".dfrueher");
      if (fr) fr.replaceWith(frueherBox(e, fr.open));
      eb._sig = detailSig(e);
      return;
    }
    detail(id);
  }
  // Anhang-Zeilen stehen unten unter Anhänge, im Text waeren sie nur doppelt.
  const textZeile = (t) => !!t.trim() && !(ordnerGeht() && ANHANG_RE.test(t));
  // Was schon im Kasten "Stand" oder in der Entscheidungsliste steht, kommt im Verlauf nicht noch einmal (wie im Original-Board).
  function verlaufZeilen(e) {
    const ns = e.notiz ? notizStand(e) : null, info = ns ? frageInfo(e) : null;
    const weg = new Set(ns ? ns.zeilen : []);
    if (ns && info && info.liste.length) e.notiz.split("\n").forEach((t, n) => { if (n > ns.i && ENT_ZEILE.test(t)) weg.add(n); });
    return e.notiz.split("\n").filter((t, n) => !weg.has(n) && textZeile(t));
  }
  function notizZeile(t) {
    const m = PERSON_ZEILE.exec(t);
    const art = m ? (gleich(m[1], ich()) ? " person ich" : " person") : /\bBRAUCHT\s+[^:\s]{1,40}\s*:/.test(t) ? " vfrage" : "";
    return htmlEl("div", "vz" + art, mdInline(t));
  }
  function verlaufHtml(e) {
    const z = verlaufZeilen(e), zeile = notizZeile;
    const box = el("div", {class: "dnotiz verlauf"});
    const alt = z.length > VERLAUF_SICHTBAR + 2 ? z.length - VERLAUF_SICHTBAR : 0;
    if (alt) box.append(el("details", {class: "valt"}, el("summary", {text: "Ältere Zeilen (" + alt + ")"}), z.slice(0, alt).map(zeile)));
    box.append(...z.slice(alt).map(zeile));
    return box;
  }
  // Fruehere Fragen und Antworten: im Live-Modus ersetzt eine neue Notiz die alte
  // samt der eigenen Frage. Das echte Board hebt die alten Staende auf und gibt sie je Karte unter api/verlauf her (die Maske
  // laeuft dort unter derselben Adresse). Geholt wird erst beim Aufklappen und neu, sobald sich die Notiz geaendert hat.
  let frueher = {id: "", notiz: "", staende: null};
  function frueherZeigen(platz, e) {
    if (frueher.id !== e.id) { platz.replaceChildren(el("p", {class: "leise", text: "Lädt …"})); return; }
    const liste = frueher.staende.filter(s => s.text.trim() !== (e.notiz || "").trim());
    platz.replaceChildren(...(liste.length ? liste.map(s => el("div", {class: "fstand"},
      el("div", {class: "fzeit", text: s.zeit ? "Stand " + s.zeit : "Ersetzt am " + s.ersetzt}),
      s.text.split("\n").filter(t => t.trim()).map(notizZeile)))
      : [el("p", {class: "leise", text: "Zu dieser Karte gibt es noch keine früheren Fragen und Antworten."})]));
  }
  async function frueherLaden(platz, e) {
    if (frueher.id === e.id && frueher.notiz === e.notiz) return;
    try {
      const r = await fetch("api/verlauf?id=" + encodeURIComponent(e.id), {cache: "no-store"});
      if (r.status === 401) { location.reload(); return; }
      if (!r.ok) throw new Error("Antwort " + r.status);
      frueher = {id: e.id, notiz: e.notiz, staende: (await r.json()).staende || []};
      frueherZeigen(platz, e);
    } catch (err) {
      if (frueher.id !== e.id) platz.replaceChildren(el("p", {class: "leise", text: "Gerade nicht erreichbar. Bitte zu- und wieder aufklappen."}));
    }
  }
  function frueherBox(e, offen) {
    const platz = el("div", {class: "fliste"});
    const box = el("details", {class: "dfrueher"}, el("summary", {class: "dlabel", text: "Frühere Fragen und Antworten"}), platz);
    frueherZeigen(platz, e);
    box.addEventListener("toggle", () => { if (box.open) frueherLaden(platz, e); });
    if (offen) box.open = true;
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
    const ta = notizFeld(e, claudeAn() ? "Notiz an " + KI_ANZEIGE + " …" : "Notiz schreiben …");
    const fehlt = el("div", {class: "fehltext", role: "alert", hidden: true});
    const los = () => notizSenden(e.id, ta.value, fehlt, ta);
    ta.addEventListener("keydown", (ev) => { if (ev.key === "Enter" && (ev.ctrlKey || ev.metaKey)) { ev.preventDefault(); los(); } });
    return el("div", {class: "fdbox nbox"}, el("div", {class: "dlabel", text: "Notiz schreiben"}), ta,
      el("div", {class: "dhaupt"}, el("button", {type: "button", class: "senden", text: "➤ Senden", title: "Hängt Deinen Text mit Name und Uhrzeit an die Notiz (Strg+Enter)", onclick: los}),
        ordnerGeht() ? el("button", {type: "button", class: "nklammer", "aria-label": "Anhang hinzufügen", title: "Anhang hinzufügen", text: "📎",
          onclick: (ev) => { const b = ev.target.closest(".panel").querySelector(".anhplus"); if (b) b.click(); }}) : null), fehlt);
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
    const beschrOffen = !!(altP && altP.querySelector(".dbeschrbox[open]"));
    const mehrOffen = !!(altP && altP.querySelector(".dmehr[open]"));
    const frueherOffen = !!(altP && altP.querySelector(".dfrueher[open]"));
    if (zustand.detailId !== id || !altP) {
      delete schritte[id];   // frisch geoeffnet startet das Antwortfeld immer bei der ersten Moeglichkeit
      zuletztMerken(id);
      if (istNeu(e)) gesehenSetzen(id);
    }
    zustand.detailId = id;
    const info = frageInfo(e), zu = BM.ZU(e.status);
    const inhalt = [];
    // Kein Haken-Knopf mehr neben dem Titel (dort sass er unter dem Finger, der die Karte oeffnete); abhaken nur ueber "✓ Erledigt" unten
    inhalt.push(el("div", {class: "dtitel"}, zu ? el("span", {class: "haken fertig", "aria-hidden": "true", text: e.status === "Erledigt" ? "✓" : "✕"}) : null,
      el("div", {class: "dtext", translate: "no"}, idText(e.text))));
    inhalt.push(el("div", {class: "dfelder"}, felderTeile(e, info)));
    if (e.beschreibung) {
      const b = el("details", {class: "dbeschrbox"}, el("summary", {class: "dlabel", text: "Beschreibung (" + e.beschreibung.split("\n").length + (e.beschreibung.includes("\n") ? " Zeilen)" : " Zeile)")}),
        htmlEl("p", "dbeschr", e.beschreibung.split("\n").map(mdInline).join("<br>")));
      if (beschrOffen) b.open = true;
      inhalt.push(b);
    }
    const sb = e.notiz ? standBox(e) : null, ns = sb ? notizStand(e) : null;
    // Steht die Frage schon im Kasten "Stand", zeigt der Antwortkasten sie nicht noch einmal.
    const doppelt = !!(info && info.frage && ns && ns.art === "braucht" && ns.fuer.some(t => t.includes(info.frage.slice(0, 40))));
    let frageLeiste = null;
    if (info) {
      const fb = frageBox(e, info, doppelt);
      frageLeiste = fb.bar;
      if (doppelt) inhalt.push(sb, fb.box); else { inhalt.push(fb.box); if (sb) inhalt.push(sb); }
    } else if (sb) inhalt.push(sb);
    if (e.notiz && verlaufZeilen(e).length) inhalt.push(el("div", {class: "dlabel", text: "Notiz und Verlauf"}), verlaufHtml(e));
    inhalt.push(anhangBox(e));
    const haupt = el("div", {class: "dhaupt"},
      !zu && e.status !== "Zurückgestellt" ? el("button", {type: "button", text: e.fokus ? "★ Stern weg" : "☆ Stern", onclick: () => sternUm(id).then(r => r && detail(id))}) : null);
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
        el("button", {type: "button", text: "ID kopieren", title: "Kopiert ^" + id + " für Nachrichten an die KI", onclick: () => idKopieren(id)})));
    if (claudeAn()) klein.append(el("div", {class: "mlabel", text: KI_ANZEIGE}),
      el("div", {class: "mreihe"}, el("button", {type: "button", text: "An " + KI_ANZEIGE + " zu dieser Karte …", onclick: () => kurzFenster(id)})));
    klein.append(el("div", {class: "mlabel", text: "Status"}),
      el("div", {class: "mreihe"}, BM.STATUS.map(s => el("button", {type: "button", class: s === e.status ? "an" : "", text: s,
        onclick: () => s !== e.status && statusWechsel(id, s)}))));
    const weg = el("button", {type: "button", class: "weg", text: "Löschen"});
    weg.addEventListener("click", () => {
      if (!weg.classList.contains("sicher")) { weg.classList.add("sicher"); weg.textContent = "Wirklich löschen? Nochmal tippen"; return; }
      aendern(m => { const i = m.eintraege.findIndex(x => x.id === id); if (i < 0) return false; m.eintraege.splice(i, 1); return true; }, "Gelöscht").then(r => r && ebeneZu());
    });
    klein.append(el("div", {class: "mlabel", text: "Lieber „Verworfen“ als löschen: dann bleibt nachvollziehbar, was nicht gemacht wurde."}), el("div", {class: "mreihe"}, weg));
    const mehr = el("details", {class: "dmehr"}, el("summary", {class: "dlabel", text: "Verschieben, Status und mehr"}), haupt, klein);
    if (mehrOffen) mehr.open = true;
    // Abhaken nur hier in der geoeffneten Karte, als eigene Zeile weit unten (nicht mehr als Kreis neben der Titelzeile)
    // Daneben "Bearbeiten", bei geschlossenen Karten allein
    // "Wieder oeffnen" steht sichtbar neben "Bearbeiten", nicht im zugeklappten Bereich (^1528b5, Jonas 31.12.2026).
    const heuteFertig = !zu && !!e.alle && e.zuletzt === heute();
    if (heuteFertig && !kannZurueck) zurueckPruefen().then(ok => { if (ok && detailOffen(id)) detail(id); });
    const wieder = zu ? el("button", {type: "button", class: "erl", text: "Wieder öffnen", onclick: () => mitEintrag(id, x => { statusSetzen(x, "Offen"); }, "Wieder offen").then(r => r && detail(id))})
      : heuteFertig && kannZurueck ? el("button", {type: "button", class: "erl", text: "Wieder öffnen", onclick: (ev) => zurueckHolen(id, ev.currentTarget)}) : null;
    inhalt.push(el("div", {class: "dhaupt dfertig"}, wieder || el("button", {type: "button", class: "erl", text: "✓ Erledigt", onclick: () => haken(id)}),
      el("button", {type: "button", class: "bearb", text: "Bearbeiten", onclick: () => formular(e)})));
    inhalt.push(mehr);
    if (DIENST_QUELLE) inhalt.push(frueherBox(e, frueherOffen));
    inhalt.push(info ? frageLeiste : notizBox(e));
    const p = panel("", inhalt);
    p.classList.add("feld");
    p.setAttribute("aria-modal", "false");
    p.setAttribute("aria-label", e.text);
    p.querySelector("h3").replaceWith(el("button", {type: "button", class: "zurueckb", text: "‹ Liste", onclick: () => { ebeneZu(); if (Q && Q.art === "server" && !Q.beispiel) { ansichtMerken(); setTimeout(() => location.reload(), 60); } }}));
    if (!zu && e.status !== "Zurückgestellt") p.querySelector(".zu-btn").before(el("button", {type: "button", class: "psym stern" + (e.fokus ? " an" : ""),
      "aria-label": e.fokus ? "Stern entfernen" : "Stern setzen", title: "Fokus", text: e.fokus ? "★" : "☆", onclick: () => sternUm(id).then(r => r && detail(id))}));
    p.querySelector(".zu-btn").before(el("button", {type: "button", class: "psym pmehr", "aria-label": "Weitere Aktionen", title: "Weitere Aktionen", text: "⋯",
      onclick: () => { mehr.open = true; mehr.scrollIntoView({block: "start"}); }}));
    if (info) {
      const reihe = fdReihe(), i = reihe.indexOf(id);
      if (i >= 0 && reihe.length > 1) p.querySelector(".zurueckb").after(el("span", {class: "fdnav"},
        el("button", {type: "button", "aria-label": "Vorige Frage", text: "‹", disabled: i === 0, onclick: () => detail(reihe[i - 1])}),
        (i + 1) + " von " + reihe.length,
        el("button", {type: "button", "aria-label": "Nächste Frage", text: "›", disabled: i === reihe.length - 1, onclick: () => detail(reihe[i + 1])})));
    }
    ebeneZeigen(p);
    eb._art = "detail";
    eb.classList.add("seite");
    eb.append(feldGriff());
    document.body.classList.add("mit-feld");
    markiere();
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

  // Status setzen. Wird eine geschlossene Karte wieder geoeffnet, gilt eine Frage von vor dem Schliessen als erledigt:
  // sonst lebt sie als "Frage an Dich" wieder auf und verdraengt das Notizfeld. Die Zeile "(Board)" zaehlt
  // auch im Original-Board als Antwort, in der Maske beendet sie die Frage fuer alle Namen.
  function statusSetzen(x, s) {
    const war = BM.ZU(x.status);
    x.status = s;
    if (war && !BM.ZU(s) && ich() && [ich()].concat(namen()).some(n => frageInfo(x, n))) x.notiz += "\n" + ich() + " " + stempel() + " (Board): Wieder geöffnet, die Frage von davor ist erledigt.";
  }

  // Statuswechsel fragt nach einer kurzen Notiz (freiwillig)
  function statusWechsel(id, s) {
    const ta = el("textarea", {autofocus: true, maxlength: String(NOTIZ_TEXT_MAX), placeholder: "Warum? (freiwillig, landet als Notiz)", "aria-label": "Notiz zum Statuswechsel"});
    const los = () => {
      const t = BM.einzeilig(ta.value).slice(0, NOTIZ_TEXT_MAX);
      if (t && !ich()) { hinweis("Erst wählen, wer Du bist. Dann nochmal."); waehleIch(() => statusWechsel(id, s)); return; }
      mitEintrag(id, x => {
        statusSetzen(x, s);
        if (t) x.notiz = (x.notiz ? x.notiz + "\n" : "") + ich() + " " + stempel() + " (Board, Notiz): Status " + s + ": " + t;
      }, "Status: " + s).then(r => r && detail(id));
    };
    ta.addEventListener("keydown", (ev) => { if (ev.key === "Enter" && (ev.ctrlKey || ev.metaKey)) { ev.preventDefault(); los(); } });
    ebeneZeigen(panel("Status: " + s, [el("p", {class: "hilfe", text: "Kurz festhalten, warum? Hilft später beim Nachvollziehen. Leer lassen geht auch."}), ta,
      el("div", {class: "knoepfe"}, el("button", {type: "button", class: "speichern", text: "Status ändern", onclick: los}),
        el("button", {type: "button", text: "Abbrechen", onclick: () => detail(id)}))], true));
  }

  // Zuletzt geoeffnet (je Geraet)
  function zuletztMerken(id) { LS.set("zuletzt", [id, ...LS.get("zuletzt", []).filter(x => x !== id)].slice(0, 8)); }
  function zuletztZeigen() {
    const liste = LS.get("zuletzt", []).map(id => zustand.m.eintraege.find(e => e.id === id)).filter(Boolean);
    ebeneZeigen(panel("Zuletzt geöffnet", liste.length ? el("div", {class: "liste"}, liste.map(karte)) : el("p", {class: "leer", text: "Noch nichts geöffnet."})));
  }

  // Bilanz: die letzten 7 Tage
  function bilanzZeigen() {
    const von = tagVor(6), alle = zustand.m.eintraege, qs = quests();
    const erl = alle.filter(e => e.status === "Erledigt" && e.erledigt_am && e.erledigt_am >= von);
    const qName = (e) => { const i = questVon(e); return i >= 0 ? "◆ " + qs[i].name : "ohne Quest"; };
    const zaehle = (liste, f) => { const z = new Map(); for (const e of liste) { const k = f(e) || "niemand"; z.set(k, (z.get(k) || 0) + 1); } return [...z].sort((a, b) => b[1] - a[1]); };
    const tabelle = (titel, paare) => [el("div", {class: "dlabel", text: titel}), paare.length
      ? el("table", {class: "bilanz"}, el("tbody", null, paare.map(([k, n]) => el("tr", null, el("td", {text: k}), el("td", {class: "zahl", text: String(n)})))))
      : el("p", {class: "leer", text: "Nichts."})];
    const offen = alle.filter(e => e.status === "Offen" || e.status === "Wartet auf");
    const liegen = offen.filter(e => unveraendertTage(e)).sort((a, b) => unveraendertTage(b) - unveraendertTage(a));
    ebeneZeigen(panel("Bilanz: " + kurz(von) + " bis heute", [
      el("p", {class: "bzahl", text: erl.length + " erledigt · " + offen.length + " offen · " + liegen.length + " liegen seit " + UNVERAENDERT_AB + "+ Tagen"}),
      qs.length ? tabelle("Erledigt je Quest", zaehle(erl, qName)) : null,
      tabelle("Erledigt je Person", zaehle(erl, werHat)),
      qs.length ? tabelle("Offen je Quest", zaehle(offen, qName)) : null,
      el("div", {class: "dlabel", text: "Liegengeblieben (länger als " + UNVERAENDERT_AB + " Tage nicht angefasst)"}),
      liegen.length ? el("div", {class: "liste"}, liegen.slice(0, 8).map(karte)) : el("p", {class: "leer", text: "Nichts liegt."}),
      liegen.length > 8 ? el("p", {class: "hilfe", text: "… und " + (liegen.length - 8) + " weitere."}) : null]));
  }

  // Anhaenge und [[Wiki]]-Links (nur am PC): ueber Zugriff auf den Ordner der Board-Datei. Anhaenge liegen in
  // anhaenge/<Ordner>/ neben der Datei und stehen als Notizzeile "Anhang: anhaenge/<Ordner>/datei (Name TT.MM. HH:MM)".
  // Ordner seit v2: JJJJMMTT_titel_id (BM.ordnerName); v1-Ordner anhaenge/<id>/ werden weiter gefunden und genutzt.
  const ANHANG_RE = /^\s*(?:[-*]\s+)?Anhang:\s+(anhaenge\/(?:\d{8}_[0-9a-z-]{0,40}_)?[0-9a-z]{4,12}\/[^\s()]+)(?:\s+\(([^()]*)\))?\s*$/;
  const BILD_RE = /\.(png|jpe?g|gif|webp|avif|bmp)$/i;
  // Anhaenge in der Karte ansehen statt nur herunterladen. Der Typ kommt aus der Endung und
  // wird fest gesetzt, so wird z. B. eine als .pdf benannte HTML-Datei nie als Seite ausgefuehrt. SVG und HTML bleiben Download.
  const ANSICHT = [
    [BILD_RE, "bild", {png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", avif: "image/avif", bmp: "image/bmp"}],
    [/\.pdf$/i, "pdf", {pdf: "application/pdf"}],
    [/\.(mp4|webm|m4v|mov)$/i, "video", {mp4: "video/mp4", webm: "video/webm", m4v: "video/mp4", mov: "video/quicktime"}],
    [/\.(mp3|m4a|wav|ogg|opus|aac)$/i, "audio", {mp3: "audio/mpeg", m4a: "audio/mp4", wav: "audio/wav", ogg: "audio/ogg", opus: "audio/ogg", aac: "audio/aac"}],
    [/\.(txt|md|csv|log|json)$/i, "text", {}],
  ];
  const TEXT_MAX = 200 * 1024;
  // Dateityp auf einen Blick: Symbol und Kuerzel nach Endung, auch bei nicht ansehbaren Dateien (HTML, ZIP ...)
  const TYP_SYMBOL = {pdf: "📕", html: "🌐", htm: "🌐", md: "📝", txt: "📝", log: "📝", json: "🧾", csv: "📊", xlsx: "📊", xls: "📊", docx: "📘", doc: "📘",
    pptx: "📙", zip: "🗜️", eml: "✉️", ics: "📅", svg: "🎨", mp4: "🎬", webm: "🎬", m4v: "🎬", mov: "🎬", mp3: "🎵", m4a: "🎵", wav: "🎵", ogg: "🎵",
    opus: "🎵", aac: "🎵", png: "🖼️", jpg: "🖼️", jpeg: "🖼️", gif: "🖼️", webp: "🖼️", avif: "🖼️", bmp: "🖼️"};
  const endungVon = (name) => ((String(name).match(/\.([^.]+)$/) || ["", ""])[1] || "").toLowerCase();
  const typSymbol = (name) => TYP_SYMBOL[endungVon(name)] || "📄";
  const typKurz = (name) => { const e = endungVon(name); return e ? (e === "htm" ? "HTML" : e === "jpeg" ? "JPG" : e.toUpperCase().slice(0, 5)) : "DATEI"; };
  function ansicht(name) {
    const end = (name.match(/\.([^.]+)$/) || ["", ""])[1].toLowerCase();
    for (const [re, art, typen] of ANSICHT) if (re.test(name)) return {art, typ: typen[end] || "text/plain"};
    return null;
  }
  let blobUrls = [], anhLauf = 0, anhOffen = "";
  // Alte blob-Adressen freigeben; die Laufnummer laesst noch laufende alte Durchlaeufe von anhangBox abbrechen.
  function blobsWeg() { anhLauf++; for (const u of blobUrls) URL.revokeObjectURL(u); blobUrls = []; }
  function ordnerGeht() { return !!Q && ((KANN_ORDNER && Q.art === "handle") || (DIENST_ANHAENGE && Q.art === "server")); }
  // Im Dienst-Modus verhaelt sich der Dienst wie der verbundene Ordner "anhaenge": gleiche Aufrufe, dahinter HTTP.
  // Die Archiv-Datei liegt aus Sicht der Maske in diesem Ordner, beim Dienst neben der Board-Datei (/archiv).
  const nichtDa = () => new DOMException("nicht gefunden", "NotFoundError");
  const dienstWeg = (teile) => teile.length === 1 && /-Archiv\.md$/.test(teile[0]) ? "archiv" : "ordner/" + teile.map(encodeURIComponent).join("/");
  function dienstDatei(teile) {
    const url = dienstWeg(teile), name = teile[teile.length - 1];
    let stand = "";
    return {
      kind: "file", name,
      async getFile() {
        const r = await fetch(url, {cache: "no-store"});
        if (r.status === 404) { if (url === "archiv") return new File([], name); throw nichtDa(); }
        if (!r.ok) throw new Error("Der Board-Dienst antwortet mit " + r.status);
        stand = r.headers.get("ETag") || "";
        return new File([await r.blob()], name);
      },
      async createWritable() {
        const stuecke = [];
        return {
          async write(d) { stuecke.push(d); },
          async close() {
            const r = await fetch(url, {method: "PUT", cache: "no-store", body: new Blob(stuecke), headers: stand ? {"If-Match": stand} : {"If-Match": "*"}});
            if (!r.ok) throw new Error("Speichern fehlgeschlagen (" + r.status + ")");
          },
        };
      },
    };
  }
  function dienstOrdner(teile) {
    return {
      kind: "directory", name: teile[teile.length - 1] || "anhaenge",
      async queryPermission() { return "granted"; },
      async getDirectoryHandle(n) { return dienstOrdner([...teile, n]); },
      async getFileHandle(n, wie) {
        const t = [...teile, n];
        if (!(wie && wie.create) && dienstWeg(t) !== "archiv" && !(await fetch(dienstWeg(t), {method: "HEAD", cache: "no-store"})).ok) throw nichtDa();
        return dienstDatei(t);
      },
      async *entries() {
        const r = await fetch(teile.length ? dienstWeg(teile) + "?liste=1" : "ordner/?liste=1", {cache: "no-store"});
        for (const x of r.ok ? await r.json() : []) yield [x.name, x.kind === "directory" ? dienstOrdner([...teile, x.name]) : dienstDatei([...teile, x.name])];
      },
    };
  }
  // Chrome sperrt Downloads, Dokumente und Desktop als ganzen Ordner. Liegt die Board-Datei dort, reicht der
  // Ordner "anhaenge" daneben: dann ist nur er verbunden (ordnerNurAnh), [[Wiki]]-Links brauchen weiter den ganzen Ordner.
  let ordnerNurAnh = false;
  const ORDNER_HILFE = "Beim ersten Mal fragt der Browser nach dem Ordner, in dem die Board-Datei liegt. Liegt sie direkt in Downloads, Dokumente oder Desktop, lässt der Browser das nicht zu: dann dort einen Ordner „anhaenge“ anlegen und diesen wählen.";
  const MARKE = ".board-maske";
  async function markeLesen(h) {
    try { return (await (await (await h.getFileHandle(MARKE)).getFile()).text()).trim(); } catch (e) { return null; }
  }
  // Gehoert der Ordner zu dieser Board-Datei? Ganzer Ordner: die Datei liegt darin. Ordner "anhaenge": seine Marke nennt sie.
  async function ordnerPasst(h, nurAnh) {
    if (nurAnh) return (await markeLesen(h)) === Q.name;
    try { return await (await h.getFileHandle(Q.name)).isSameEntry(Q.handle); } catch (e) { return false; }
  }
  async function ordnerHandle(fragen, neu) {
    if (!ordnerGeht()) return null;
    if (Q.art === "server") { ordnerNurAnh = true; return dienstOrdner([]); }
    const g = await DB.get("ordner");
    let h = !neu && g && g.fuer === Q.name ? g.handle : null;
    if (h) {
      let r = await h.queryPermission({mode: "readwrite"});
      if (r !== "granted" && fragen) r = await h.requestPermission({mode: "readwrite"});
      if (r === "granted" && await ordnerPasst(h, !!g.nurAnh)) { ordnerNurAnh = !!g.nurAnh; return h; }
      if (!fragen) return null;
    }
    if (!fragen) return null;
    try { h = await window.showDirectoryPicker({mode: "readwrite", startIn: Q.handle}); }
    catch (e) { if (e.name !== "AbortError") fehler(e); return null; }
    const passt = await ordnerPasst(h, false);
    const nurAnh = !passt && h.name.toLowerCase() === "anhaenge";
    if (!passt && !nurAnh) { hinweis("Bitte den Ordner wählen, in dem „" + Q.name + "“ liegt, oder darin den Ordner „anhaenge“."); return null; }
    if (nurAnh) {
      const marke = await markeLesen(h);
      if (marke && marke !== Q.name) { hinweis("Dieser Ordner „anhaenge“ gehört zu „" + marke + "“. Bitte den Ordner „anhaenge“ neben „" + Q.name + "“ wählen."); return null; }
      if (!marke) { const w = await (await h.getFileHandle(MARKE, {create: true})).createWritable(); await w.write(Q.name + "\n"); await w.close(); }
    }
    await DB.set("ordner", {handle: h, fuer: Q.name, nurAnh});
    ordnerNurAnh = nurAnh;
    return h;
  }
  async function dateiIm(dir, pfad) {
    const teile = pfad.split("/").filter(Boolean);
    if (teile.some(t => t === ".." || t === ".")) throw new Error("Ungültiger Pfad");
    if (ordnerNurAnh && teile[0] === "anhaenge") teile.shift();
    let d = dir;
    for (const t of teile.slice(0, -1)) d = await d.getDirectoryHandle(t);
    return (await d.getFileHandle(teile[teile.length - 1])).getFile();
  }
  // Zeit und Marke stehen in der Klammer der Anhang-Zeile: "(Name TT.MM. HH:MM)", optional am Ende "alt" (eingeklappt) oder
  // "oben" (immer offen), wie im echten Board (alt:true / alt:false). Ohne Jahr: das juengste Datum, das nicht in der Zukunft liegt.
  function anhZeit(text) {
    const m = /(\d{2})\.(\d{2})\.\s+(\d{2}):(\d{2})/.exec(text || "");
    if (!m) return 0;
    const jetzt = new Date();
    let t = new Date(jetzt.getFullYear(), +m[2] - 1, +m[1], +m[3], +m[4]);
    if (t.getTime() > jetzt.getTime() + 86400000) t = new Date(jetzt.getFullYear() - 1, +m[2] - 1, +m[1], +m[3], +m[4]);
    return t.getTime();
  }
  function anhaenge(e) {
    return (e.notiz || "").split("\n").map(z => ANHANG_RE.exec(z)).filter(Boolean).map((m, i) => {
      const marke = /\s(alt|oben)\s*$/.exec(m[2] || "");
      return {pfad: m[1], titel: m[2] || "", name: m[1].split("/").pop(), i, ms: anhZeit(m[2]), alt: marke ? marke[1] === "alt" : null};
    });
  }
  // Wie im echten Board: ein Schub = Anhaenge mit hoechstens 10 Min. Abstand. Offen bleibt der neueste Schub
  // und was "oben" ist; aeltere Schuebe und "alt" stehen darunter, je Schub eingeklappt. Alles neueste zuerst.
  const ANH_SCHUB_MS = 10 * 60 * 1000;
  function anhTeilen(liste) {
    const neuer = (x, y) => (y.ms - x.ms) || (y.i - x.i);
    const frei = liste.filter(a => a.alt !== true).sort(neuer);
    const offen = new Set(liste.filter(a => a.alt === false));
    for (let i = 0; i < frei.length; i++) {
      if (i && frei[i - 1].ms - frei[i].ms > ANH_SCHUB_MS) break;
      offen.add(frei[i]);
    }
    const aktuell = liste.filter(a => offen.has(a)).sort(neuer);
    const gruppen = [];
    liste.filter(a => !offen.has(a)).sort(neuer).forEach(a => {
      const g = gruppen[gruppen.length - 1];
      if (g && g.bis - a.ms <= ANH_SCHUB_MS) { g.liste.push(a); g.bis = a.ms; }
      else gruppen.push({liste: [a], bis: a.ms, ms: a.ms});
    });
    return {aktuell, gruppen, altZahl: liste.length - aktuell.length};
  }
  function anhGruppeText(g) {
    const d = new Date(g.ms), n = g.liste.length;
    const z = g.ms ? zwei(d.getDate()) + "." + zwei(d.getMonth() + 1) + ". " + zwei(d.getHours()) + ":" + zwei(d.getMinutes()) : "ohne Datum";
    return z + " · " + n + (n === 1 ? " Anhang" : " Anhänge");
  }
  // Klick auf die Kennung kopiert "^id" in die Zwischenablage (auf http ohne navigator.clipboard ueber ein kurz markiertes Feld).
  async function idKopieren(id) {
    const text = "^" + id;
    let ok = false;
    try { await navigator.clipboard.writeText(text); ok = true; } catch (err) { ok = false; }
    if (!ok) {
      const t = document.createElement("textarea");
      t.value = text; t.readOnly = true; t.setAttribute("aria-hidden", "true");
      t.style.cssText = "position:fixed;top:0;left:0;opacity:0;font-size:16px";
      document.body.appendChild(t);
      t.focus(); t.select(); t.setSelectionRange(0, 99999);
      try { ok = document.execCommand("copy"); } catch (err) { ok = false; }
      t.remove();
    }
    hinweis(ok ? text + " kopiert." : "Kopieren ging nicht: " + text);
  }
  function idKnopf(id) {
    return el("button", {type: "button", class: "kid", title: "Kennung kopieren", "aria-label": "Kennung ^" + id + " kopieren", text: "^" + id,
      onclick: (ev) => { ev.stopPropagation(); idKopieren(id); }});
  }
  // Ansicht im neuen Tab: nur ueber den Dienst (der liefert HTML in einer Sandbox, Bilder und PDF unveraendert)
  function ansichtUrl(a) {
    const t = a.pfad.split("/").filter(Boolean);
    if (t[0] === "anhaenge") t.shift();
    return "ansicht/" + t.map(encodeURIComponent).join("/");
  }
  // Knopf "Bild (Nano Banana)": Wunsch und auf Wunsch ein Bild dieser Karte als Vorlage. Der Dienst sagt vorher, welcher Weg
  // gilt (Schnittstelle: Sekunden, kostet etwas; Sitzung: kostenlos, Minuten). Eingaben ueberleben das Neuzeichnen der Karte.
  const bildZ = {};                      // id -> {auf, text, vorlage, format, eigen, groesse, bereit, lauf, malen, uhr, sendet}
  const BILD_FORMATE = ["1:1", "9:16", "16:9", "3:4", "4:3", "2:3", "3:2", "4:5", "5:4", "21:9"];
  const formatWert = (f) => { const t = f.split(":"); return Math.log(t[0] / t[1]); };
  const formatVon = (b, h) => BILD_FORMATE.reduce((x, y) => Math.abs(formatWert(y) - Math.log(b / h)) < Math.abs(formatWert(x) - Math.log(b / h)) ? y : x);
  async function bildStand(id, weg) {
    const z = bildZ[id];
    clearTimeout(z.uhr);
    try {
      const r = await fetch("ordner/" + id + "/.bild" + (weg ? "?weg=1" : ""), {cache: "no-store"});
      const a = await r.json();
      if (!r.ok || !a.ok) throw new Error(a.fehler || "Fehler");
      z.lauf = a.lauf;
      if (a.bereit) z.bereit = a.bereit;
    } catch (err) { if (weg) z.bereit = {weg: "", grund: err.message}; }
    if (z.lauf && z.lauf.laeuft) z.uhr = setTimeout(() => bildStand(id), 3000);
    if (z.malen) z.malen();
  }
  function bildTeil(e, liste, kn, box) {
    const id = e.id, neu = !bildZ[id];
    const z = bildZ[id] || (bildZ[id] = {auf: false, text: "", vorlage: "", format: "1:1", groesse: "1K"});
    const bilder = liste.filter(a => /\.(png|jpe?g|webp)$/i.test(a.name)).sort((x, y) => (y.ms - x.ms) || (y.i - x.i));
    const kurz = (a) => a.pfad.split("/").filter(Boolean).slice(-2).join("/");
    if (!bilder.some(a => kurz(a) === z.vorlage)) z.vorlage = "";
    const auf = el("button", {type: "button", class: "bildauf", "aria-expanded": String(z.auf), text: "🍌 Bild (Nano Banana)", onclick: () => {
      z.auf = !z.auf; auf.setAttribute("aria-expanded", String(z.auf)); form.hidden = !z.auf;
      if (z.auf) { bildStand(id, true); ta.focus({preventScroll: true}); form.scrollIntoView({block: "nearest"}); }
    }});
    const ta = el("textarea", {"data-fokus": "bild", maxlength: "1200", "aria-label": "Was soll auf dem Bild sein?", value: z.text, oninput: () => { z.text = ta.value; }});
    const wahl = (name, werte, wert, tun) => {
      const s = el("select", {"aria-label": name, onchange: () => { tun(s.value); malen(); }}, werte.map(w => el("option", {value: w[0], text: w[1]})));
      s.value = wert;
      return s;
    };
    const vorschau = el("img", {class: "bildvor", alt: "", hidden: true, onload: () => {
      if (!z.eigen && vorschau.naturalWidth) { z.format = formatVon(vorschau.naturalWidth, vorschau.naturalHeight); fo.value = z.format; }
    }});
    const vo = wahl("Vorlage", [["", "Keine, ganz neues Bild"]].concat(bilder.map(a => [kurz(a), a.name])), z.vorlage, w => { z.vorlage = w; });
    const fo = wahl("Format", BILD_FORMATE.map(f => [f, f]), z.format, w => { z.format = w; z.eigen = true; });
    const gr = wahl("Größe", ["1K", "2K", "4K"].map(g => [g, g]), z.groesse, w => { z.groesse = w; });
    const grBox = el("div", null, el("label", {text: "Größe"}), gr);
    const weg = el("p", {class: "hilfe bildweg"}), stand = el("p", {class: "hilfe bildstand", role: "status", hidden: true});
    const los = el("button", {type: "button", class: "speichern", text: "Bild erstellen", onclick: async () => {
      if (z.sendet) return;
      if (z.text.trim().length < 3) { hinweis("Erst beschreiben, was auf dem Bild sein soll."); ta.focus(); return; }
      z.sendet = true; los.blur(); ta.blur(); malen();
      try {
        const r = await fetch("ordner/" + id + "/.bild", {method: "POST", headers: {"Content-Type": "application/json"},
          body: JSON.stringify({text: z.text, vorlage: z.vorlage, format: z.format, groesse: z.bereit.weg === "api" ? z.groesse : "1K", weg: z.bereit.weg, wer: ich() || ""})});
        const a = await r.json();
        if (a.bereit) z.bereit = a.bereit;
        if (!r.ok || !a.ok) throw new Error(a.fehler || "Fehler");
        if (a.weg === "sitzung") { z.text = ""; hinweis("Auftrag ist raus. Das Bild kommt an diese Karte."); }
        z.sendet = false;
        await bildStand(id);
        if (a.weg === "sitzung" && z.ta) z.ta.value = z.text;
      } catch (err) { z.sendet = false; hinweis("Bild: " + err.message); z.malen(); }
    }});
    const form = el("div", {class: "bildform", hidden: !z.auf}, el("label", {text: "Was soll auf dem Bild sein? Mit Vorlage: Was soll sich ändern?"}), ta,
      bilder.length ? [el("label", {text: "Vorlage"}), el("div", {class: "bildvz"}, vo, vorschau)] : null,
      el("div", {class: "zeile2"}, el("div", null, el("label", {text: "Format"}), fo), grBox), weg,
      el("p", {class: "hilfe", text: "Text und Vorlage gehen an Google. Fotos von Menschen nur, wenn sie einverstanden sind."}),
      el("div", {class: "knoepfe"}, los));
    const malen = () => {
      const b = z.bereit, l = z.lauf, laeuft = !!(l && l.laeuft), geld = (n) => Number(n || 0).toFixed(2).replace(".", ",") + " $";
      const src = z.vorlage ? ansichtUrl({pfad: z.vorlage}) : "";
      if (src && vorschau.getAttribute("src") !== src) vorschau.src = src;
      vorschau.hidden = !src;
      grBox.hidden = !(b && b.weg === "api");
      weg.textContent = !b ? "Prüfe den Weg …" : b.weg === "api" ? "Kostet höchstens etwa " + geld(b.preise[z.groesse]) + ", dauert etwa eine halbe Minute. Diesen Monat bisher " + geld(b.monat) + " von " + geld(b.grenze) + "."
        : b.weg === "sitzung" ? "Kostenlos. " + KI_ANZEIGE + " startet dafür eine eigene Sitzung, das dauert einige Minuten." + (b.grund === "Monatsgrenze erreicht" ? " Die Monatsgrenze ist erreicht." : "")
        : "Gerade nicht erreichbar. Bitte zu- und wieder aufklappen.";
      los.disabled = !b || !b.weg || laeuft || !!z.sendet;
      stand.hidden = !(laeuft || (l && (l.fehler || l.weg === "sitzung")));
      stand.classList.toggle("fehltext", !!(l && !laeuft && l.fehler));
      if (l) stand.textContent = laeuft ? "Bild entsteht seit " + l.zeit + " …" : l.fehler ? "Kein Bild (" + l.zeit + "): " + l.fehler : "Bild beauftragt um " + l.zeit + ".";
    };
    z.malen = malen; z.ta = ta;
    kn.append(auf);
    box.append(stand, form);
    malen();
    if (neu) bildStand(id);
  }
  function anhangBox(e) {
    const box = el("div", {class: "anhaenge"});
    const liste = anhaenge(e);
    if (!ordnerGeht()) {
      // vorher stand hier ohne Anhaenge gar nichts, man suchte den Knopf vergeblich
      box.append(el("div", {class: "dlabel", text: "Anhänge" + (liste.length ? " (" + liste.length + ")" : "")}),
        el("p", {class: "hilfe", text: "Anhänge gehen nur am PC in Chrome oder Edge, wenn dort die Datei direkt geöffnet ist." + (Q && Q.art !== "server" && KANN_DATEI ? " Dazu im Menü ☰ „Andere Datei öffnen“ wählen." : "")}));
      return box;
    }
    blobsWeg();
    const lauf = anhLauf;
    const wahl = el("input", {type: "file", multiple: true, hidden: true, onchange: () => { anhangAblegen(e.id, wahl.files); wahl.value = ""; }});
    const kopf = el("div", {class: "dlabel", text: "Anhänge" + (liste.length ? " (" + liste.length + ")" : "")});
    const inhalt = el("div", {class: "anhliste"});
    // Ordnerwahl im Klick (der Browser zeigt sie nur direkt nach einem Klick), danach erst die Dateiwahl.
    // Vorher kam die Ordnerwahl erst nach der Dateiwahl und scheiterte still.
    const plus = async () => {
      if (!ich()) { hinweis("Erst wählen, wer Du bist."); waehleIch(() => detail(e.id)); return; }
      if (await ordnerHandle(false)) { wahl.click(); return; }
      if (await ordnerHandle(true)) { hilfe.hidden = true; hinweis("Ordner verbunden.", {text: "Datei wählen", tun: () => wahl.click()}); }
    };
    const hilfe = el("p", {class: "hilfe", hidden: true, text: ORDNER_HILFE});
    const kn = el("div", {class: "mreihe"}, el("button", {type: "button", class: "anhplus", text: "📎 Anhang hinzufügen", onclick: plus}), wahl);
    box.append(kopf, inhalt, kn, hilfe);
    if (DIENST_BILD && DIENST_ANHAENGE) bildTeil(e, liste, kn, box);
    ordnerHandle(false).then(async dir => {
      if (lauf !== anhLauf) return;
      if (!dir) {
        hilfe.hidden = false;
        if (liste.length) inhalt.append(el("button", {type: "button", class: "mehr", text: "Ordner verbinden, um " + liste.length + " Anhänge zu zeigen",
          onclick: () => ordnerHandle(true).then(h => h && detail(e.id))}));
        return;
      }
      const vorschau = el("div", {class: "anhvorschau", hidden: true});
      inhalt.after(vorschau);
      let offen = null, klick = 0;
      const zeigen = async (link, a, f, url, an) => {
        const nr = ++klick;
        for (const l of inhalt.querySelectorAll(".anh.offen")) l.classList.remove("offen");
        if (offen === link) { offen = null; anhOffen = ""; vorschau.hidden = true; vorschau.replaceChildren(); return; }
        offen = link; anhOffen = e.id + "|" + a.pfad; link.classList.add("offen");
        let teil;
        if (an.art === "bild") teil = el("img", {src: url, alt: a.name});
        else if (an.art === "pdf") teil = el("iframe", {src: url, title: a.name});
        else if (an.art === "video") teil = el("video", {src: url, controls: true, preload: "metadata"});
        else if (an.art === "audio") teil = el("audio", {src: url, controls: true, preload: "metadata"});
        else {
          let t;
          try { t = f.size > TEXT_MAX ? (await f.slice(0, TEXT_MAX).text()) + "\n…" : await f.text(); }
          catch (err) { t = "Die Datei hat sich inzwischen geändert. Bitte die Karte neu öffnen."; }
          if (nr !== klick || lauf !== anhLauf) return;  // inzwischen anderer Klick oder Karte neu gebaut
          teil = el("pre", {text: t});
        }
        vorschau.replaceChildren(teil, el("div", {class: "mreihe"},
          el("a", {class: "knopf", href: url, download: a.name, text: "⬇ Herunterladen"}),
          el("button", {type: "button", text: "Vorschau schließen", onclick: () => zeigen(link, a, f, url, an)})));
        vorschau.hidden = false;
        vorschau.scrollIntoView({block: "nearest"});
      };
      let wieder = null;
      // im Dienst-Modus laedt die Karte keine Datei mehr vorab. Vorher holte sie jeden Anhang
      // nacheinander ganz (HEAD plus GET, Videos bis 60 MB), erst dann erschien die naechste Kachel. Jetzt stehen alle Kacheln
      // sofort da, Bilder laden als Vorschau ueber ansicht/ (lazy, kurz zwischengespeichert), "fehlt" kommt aus einer Liste je Ordner.
      const dienstKachel = (a) => {
        const an = ansicht(a.name), url = ansichtUrl(a), t = a.pfad.split("/").filter(Boolean);
        if (t[0] === "anhaenge") t.shift();
        const link = el("a", {class: "anh", href: url, target: "_blank", rel: "noopener noreferrer", title: (a.titel || a.name) + " (öffnet in neuem Tab)"},
          an && an.art === "bild" ? el("img", {src: url, alt: a.name, loading: "lazy", decoding: "async"}) : el("span", {class: "anhdatei", text: typSymbol(a.name)}),
          el("span", {class: "anhtyp", text: typKurz(a.name)}),
          el("span", {class: "anhname", text: a.name}));
        const dl = el("a", {class: "anhdl", href: "ordner/" + t.map(encodeURIComponent).join("/"), download: a.name, title: "Herunterladen: " + a.name, "aria-label": "Herunterladen: " + a.name}, dlSymbol());
        const k = el("div", {class: "anhk", "data-pfad": t.join("/")}, link, dl);
        const fehlt = () => k.replaceChildren(el("div", {class: "anh fehlt", text: "fehlt: " + a.name}));
        const img = link.querySelector("img");
        if (img) img.addEventListener("error", fehlt, {once: true});
        k.fehlt = fehlt;
        return k;
      };
      // Welche Dateien gibt es? Eine Anfrage je Ordner statt einer je Anhang; geht sie schief, bleiben die Kacheln einfach stehen.
      const gepruefteOrdner = new Map();
      const fehlendeMarkieren = (kacheln) => {
        for (const k of kacheln) {
          const [ordner, name] = (k.dataset.pfad || "").split("/");
          if (!ordner || !name) continue;
          if (!gepruefteOrdner.has(ordner)) gepruefteOrdner.set(ordner, fetch("ordner/" + encodeURIComponent(ordner) + "?liste=1", {cache: "no-store"})
            .then(r => r.ok ? r.json() : null).then(l => l && new Set(l.map(x => x.name))).catch(() => null));
          gepruefteOrdner.get(ordner).then(namen => { if (namen && !namen.has(name) && lauf === anhLauf) k.fehlt(); });
        }
      };
      // Eine Kachel je Anhang (Datei lesen, Link, Download); fehlt die Datei, steht "fehlt" da
      const kachel = async (a) => {
        if (Q.art === "server") return dienstKachel(a);
        try {
          const f = await dateiIm(dir, a.pfad), an = ansicht(a.name);
          if (lauf !== anhLauf) return;
          // Nicht ansehbare Dateien (SVG, HTML, Unbekanntes) als reiner Download, auch bei Mittelklick oder neuem Tab
          const url = URL.createObjectURL(new Blob([f], {type: an ? an.typ : "application/octet-stream"}));
          blobUrls.push(url);
          const link = el("a", {class: "anh", href: url, download: a.name, title: (a.titel || a.name) + (an ? " (antippen für die Vorschau)" : "")},
            an && an.art === "bild" ? el("img", {src: url, alt: a.name, loading: "lazy"}) : el("span", {class: "anhdatei", text: typSymbol(a.name)}),
            el("span", {class: "anhtyp", text: typKurz(a.name)}),
            el("span", {class: "anhname", text: a.name}));
          const dl = el("a", {class: "anhdl", href: url, download: a.name, title: "Herunterladen: " + a.name, "aria-label": "Herunterladen: " + a.name}, dlSymbol());
          if (an) {
            link.addEventListener("click", (ev) => { ev.preventDefault(); zeigen(link, a, f, url, an); });
            if (anhOffen === e.id + "|" + a.pfad) wieder = () => zeigen(link, a, f, url, an);
          }
          return el("div", {class: "anhk"}, link, dl);
        } catch (err) { return el("div", {class: "anh fehlt", text: "fehlt: " + a.name}); }
      };
      const teil = anhTeilen(liste);
      for (const a of teil.aktuell) { const k = await kachel(a); if (lauf !== anhLauf) return; inhalt.append(k); }
      if (Q.art === "server") fehlendeMarkieren(inhalt.querySelectorAll(".anhk[data-pfad]"));
      // Aeltere Schuebe: eingeklappt, die Kacheln (und damit die Dateien) erst beim ersten Aufklappen; bleibt eine Vorschau
      // aus diesem Schub offen, steht er offen
      if (teil.gruppen.length) {
        const aelter = el("div", {class: "anhaelter"}, el("div", {class: "anhaltkopf", text: "Ältere Anhänge (" + teil.altZahl + ")"}));
        for (const g of teil.gruppen) {
          const reihe = el("div", {class: "anhliste"});
          let gebaut = false;
          const fuellen = async () => {
            if (gebaut) return;
            gebaut = true;
            for (const a of g.liste) { const k = await kachel(a); if (lauf !== anhLauf) return; reihe.append(k); }
            if (Q.art === "server") fehlendeMarkieren(reihe.querySelectorAll(".anhk[data-pfad]"));
          };
          const d = el("details", {class: "anhalt"}, el("summary", {}, el("span", {text: anhGruppeText(g)}),
            el("span", {class: "anhaltnamen", text: g.liste.map(a => a.name).join(", ")})), reihe);
          d.addEventListener("toggle", () => { if (d.open) fuellen(); });
          if (anhOffen && g.liste.some(a => anhOffen === e.id + "|" + a.pfad)) { d.open = true; await fuellen(); if (lauf !== anhLauf) return; }
          aelter.append(d);
        }
        vorschau.after(aelter);
      }
      // Karte wurde neu gebaut (z. B. neue Notiz): die offene Vorschau bleibt offen
      if (wieder) wieder(); else anhOffen = "";
    });
    return box;
  }
  // Ordnername der Karte: vorhandener Ordner mit ihrem Kuerzel (v1 "id" oder v2 "..._id"), sonst neu JJJJMMTT_titel_id
  async function kartenOrdner(wurzel, id) {
    const namen = [];
    for await (const [n, h] of wurzel.entries()) if (h.kind === "directory" && BM.ordnerFuer(n, id)) namen.push(n);
    if (namen.length) return namen.sort((a, b) => b.length - a.length)[0];
    const e = zustand.m && zustand.m.eintraege.find(x => x.id === id);
    return BM.ordnerName(e || {id, text: "", seit: ""}, heute());
  }
  async function anhangFrei(dir, name) {
    const punkt = name.lastIndexOf("."), stamm = punkt > 0 ? name.slice(0, punkt) : name, end = punkt > 0 ? name.slice(punkt) : "";
    for (let i = 1; i < 1000; i++) {
      const n = i === 1 ? name : stamm + "_" + i + end;
      try { await dir.getFileHandle(n); } catch (err) { if (err.name === "NotFoundError") return n; throw err; }
    }
    throw new Error("Zu viele Dateien mit dem Namen " + name);
  }
  async function anhangAblegen(id, dateien) {
    dateien = [...dateien];
    if (!dateien.length) return;
    const gross = dateien.find(d => d.size > INBOX_MAX);
    if (gross) { hinweis("„" + gross.name + "“ ist größer als 25 MB."); return; }
    if (!ich()) { hinweis("Erst wählen, wer Du bist."); waehleIch(() => detail(id)); return; }
    const dir = await ordnerHandle(false);
    if (!dir) { hinweis("Der Ordner ist nicht verbunden. Bitte nochmal auf „📎 Anhang hinzufügen“ tippen."); return; }
    const zeilen = [];
    try {
      const wurzel = ordnerNurAnh ? dir : await dir.getDirectoryHandle("anhaenge", {create: true});
      const ordner = await kartenOrdner(wurzel, id);
      const ziel = await wurzel.getDirectoryHandle(ordner, {create: true});
      for (const d of dateien) {
        const n = await anhangFrei(ziel, sichererName(d.name).replace(/[\s()]+/g, "_"));
        const w = await (await ziel.getFileHandle(n, {create: true})).createWritable();
        await w.write(d);
        await w.close();
        zeilen.push("Anhang: anhaenge/" + ordner + "/" + n + " (" + ich().replace(/[()]/g, "") + " " + stempel() + ")");
      }
    } catch (err) { fehler(err); if (!zeilen.length) return; }
    mitEintrag(id, x => { x.notiz = (x.notiz ? x.notiz + "\n" : "") + zeilen.join("\n"); },
      zeilen.length === 1 ? "Anhang gespeichert." : zeilen.length + " Anhänge gespeichert.").then(r => r && detailOffen(id) && detail(id));
  }
  async function wikiSuchen(dir, name) {
    const ziel = name.toLowerCase().replace(/\.md$/, "") + ".md";
    let ebene = [dir], gesehen = 0;
    for (let tiefe = 0; tiefe < 6 && ebene.length; tiefe++) {
      const weiter = [];
      for (const d of ebene) {
        for await (const [n, h] of d.entries()) {
          if (++gesehen > 5000) return null;
          if (h.kind === "file" && n.toLowerCase() === ziel) return h;
          if (h.kind === "directory" && !n.startsWith(".") && n !== "node_modules" && n !== "anhaenge") weiter.push(h);
        }
      }
      ebene = weiter;
    }
    return null;
  }
  async function wikiZeigen(name) {
    if (!ordnerGeht()) { hinweis("[[" + name + "]] öffnet die Maske nur am PC in Chrome oder Edge mit direkt geöffneter Datei."); return; }
    const dir = await ordnerHandle(true);
    if (!dir) return;
    if (ordnerNurAnh) { hinweis("Verbunden ist nur der Ordner „anhaenge“. Für [[" + name + "]] im Menü den Ordner der Board-Datei verbinden."); return; }
    try {
      const fh = await wikiSuchen(dir, name);
      if (!fh) { hinweis("„" + name + ".md“ steht nicht im Ordner " + dir.name + "."); return; }
      const text = await (await fh.getFile()).text();
      const p = panel(name, [htmlEl("div", "md", mdHtml(text.slice(0, 400000)))]);
      ebeneZeigen(p);
      $("ebene")._art = "wiki";
    } catch (err) { fehler(err); }
  }
  // Capture-Phase: der Link in einem Kartentitel soll die genannte Karte öffnen, nicht die Karte, in der er steht
  document.addEventListener("click", (ev) => {
    const k = ev.target.closest && ev.target.closest("a.kartenlink");
    if (!k) return;
    ev.preventDefault(); ev.stopPropagation();
    kartenOeffnen(k.dataset.kid);
  }, true);
  document.addEventListener("click", (ev) => {
    const a = ev.target.closest && ev.target.closest("a.wiki");
    if (!a) return;
    ev.preventDefault();
    wikiZeigen(a.dataset.wiki);
  });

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

  function frageBox(e, info, ohneText) {
    const box = el("div", {class: "fdbox"}), bar = el("div", {class: "fdbox nbox fdbar"});
    let stepZeichne = () => {};
    const alter = fdAlter(e);
    box.append(el("div", {class: "dlabel"}, fdArt(info) === "ent" ? "Entscheiden" : "Selbst machen", " · ", ohneText ? "Deine Antwort" : "Frage an Dich", alter ? " · " : null, alter || null));
    if (info.frage && !ohneText) box.append(el("div", {class: "frage", text: info.frage}));
    if (info.empf && !ohneText) box.append(el("div", {class: "empf"}, "Empfehlung: ", el("span", {translate: "no", text: info.empf})));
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
          stepZeichne();
        };
        for (const w of werte) kn.append(el("button", {type: "button", "data-w": w, text: w, onclick: () => { wahl[p.schluessel] = wahl[p.schluessel] === w ? "" : w; zeichne(); }}));
        kn.append(anm);
        d.append(el("div", {class: "enttext"}, el("span", {class: "entk", text: p.schluessel}), el("span", {translate: "no", text: p.text || ""}),
          p.empf ? el("span", {class: "entempf"}, " (Empfehlung: ", el("span", {translate: "no", text: p.empf}), ")") : null));
        for (const [b, t] of p.optionen) d.append(el("div", {class: "entopt"}, el("b", {text: b}), " " + t));
        d.append(kn);
        p._anm = anm;
        p._zeichne = zeichne;
        zeichne();
        return d;
      });
      liste.append(...ents);
      // Die Liste im Fluss entfällt (doppelt zum festen Antwortfeld); sie bleibt nur als unsichtbares Modell der Wahlen.
      liste.hidden = true;
      box.append(liste);
    }
    const ta = notizFeld(e, info.liste.length ? "Zusatz für alle (optional)" : "Antwort oder Ergänzung (bei Passt freiwillig, bei Senden nötig)");
    ta.setAttribute("aria-label", "Antwort");
    bar.append(el("div", {class: "dlabel", text: "Antwort"}));
    // Wer danach zuständig ist, weist der Assistent von selbst zu: kein Feld dafür.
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
      const ziel = "";
      mitEintrag(e.id, x => {
        x.notiz = (x.notiz ? x.notiz + "\n" : "") + ich() + " " + stempel() + " (Board): " + BM.einzeilig(text);
        if (ziel) { x.wer = ziel; if (KI_NAMEN.test(ziel)) x.allein = true; }
        if (x.ab && x.ab > heute()) x.ab = "";
        if (x.status === "Wartet auf" || x.status === "Zurückgestellt") x.status = "Offen";
      }, "Antwort gespeichert").then(r => {
        if (!r) return;
        delete entwurf[e.id];
        delete wahlen[e.id];
        delete schritte[e.id];
        ebeneZu();   // nach dem Senden keine naechste Karte von selbst oeffnen
      });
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
    kn.append(el("button", {type: "button", class: "nurnotiz", text: "💬 Nur Notiz senden", title: "Schreibt Deinen Text als Notiz (Rückfrage, Nachbessern, Info). Deine Auswahl bleibt stehen.", onclick: () => {
      notizSenden(e.id, ta.value, fehlt, ta);
    }}));
    if (info.liste.length) {
      // Festes Antwortfeld: eine Möglichkeit nach der anderen; Tipp wählt, weiter nur über die Pfeile (kein Auto-Sprung).
      const n = info.liste.length, stepper = el("div", {class: "fdstep"});
      stepZeichne = () => {
        const i = schritte[e.id] = Math.max(0, Math.min(n - 1, schritte[e.id] || 0));
        const p = info.liste[i], gewaehlt = info.liste.filter(q => wahl[q.schluessel]).length;
        const gehe = (j) => { schritte[e.id] = j; stepZeichne(); };
        const werte = p.optionen.length ? p.optionen : [["ja", ""], ["nein", ""]];
        const wahlKn = el("div", {class: "fdopts" + (p.optionen.length ? " lang" : "")}, werte.map(([w, t]) => el("button", {type: "button", "data-w": w,
          class: (w === wahl[p.schluessel] ? "an" : "") + (w === "nein" ? " nein" : "") + (w === p.empfWahl ? " empfk" : ""),
          onclick: () => { const ein = wahl[p.schluessel] !== w; wahl[p.schluessel] = ein ? w : ""; p._zeichne(); }},   // nach der Wahl NICHT zur naechsten Entscheidung springen, nur ueber die Pfeile
          el("b", {text: w}), t ? el("span", {text: " " + t}) : null)));
        stepper.replaceChildren(
          el("div", {class: "fdstepkopf"},
            el("button", {type: "button", class: "fdpfeil", "aria-label": "Vorige Möglichkeit", text: "‹", disabled: i === 0, onclick: () => gehe(i - 1)}),
            el("span", {class: "fdstepnr"}, el("b", {translate: "no", text: p.schluessel}), " · " + (i + 1) + " von " + n + " · " + gewaehlt + " gewählt"),
            el("button", {type: "button", class: "fdpfeil", "aria-label": "Nächste Möglichkeit", text: "›", disabled: i === n - 1, onclick: () => gehe(i + 1)})),
          el("div", {class: "fdsteptext", translate: "no", text: p.text || ""}),
          p.empf ? el("div", {class: "entempf"}, "Empfehlung: ", el("span", {translate: "no", text: p.empf})) : null, wahlKn, p._anm);
      };
      stepZeichne();
      bar.append(stepper);
    }
    bar.append(ta, kn, fehlt);
    return {box, bar};
  }

  // ------------------------------------------------------------------ Formular Neu / Bearbeiten
  function datalist(id, werte) { return el("datalist", {id}, werte.map(w => el("option", {value: w}))); }
  function formular(e, sprung) {      // sprung = Feld, in dem der Cursor stehen soll (aus "hinzufügen" in der Karte)
    const neu = !e;
    const v = e ? {...e} : {...BM.leer("Offen"), wer: ich()};
    const f = {
      text: el("input", {type: "text", value: v.text, "aria-label": "Titel", maxlength: "2000"}),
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
    (f[sprung] || f.text).setAttribute("autofocus", "");
    f.status.value = v.status;
    f.aufwand.value = v.aufwand;
    if (v.alle && !ALLE_TEXT[v.alle]) f.alle.append(el("option", {value: v.alle, text: alleText(v.alle)}));
    f.alle.value = v.alle;
    const fehlt = el("div", {class: "fehltext", role: "alert", hidden: true});
    const lies = () => ({
      text: BM.einzeilig(f.text.value), beschreibung: BM.mehrzeilig(f.beschreibung.value),
      projekt: f.projekt.value.trim().replace(/^#/, "").toLowerCase(), wer: wieInListe(BM.einzeilig(f.wer.value).replace(/^@/, ""), namen()),
      status: f.status.value, aufwand: f.aufwand.value, ab: f.ab.value, frist: f.frist.value, alle: f.alle.value,
      allein: f.allein.checked, notiz: BM.mehrzeilig(f.notiz.value),
    });
    const alt = lies();
    const stand = {...v};                // so stand die Karte in der Datei, als das Formular aufging
    const FELD_NAME = {text: "Titel", beschreibung: "Beschreibung", projekt: "Projekt", wer: "Wer", status: "Status", aufwand: "Aufwand", ab: "Ab",
      frist: "Frist", alle: "Wiederholen", allein: "Allein machbar", notiz: "Notiz"};
    let laeuft = false;
    const speichern = (vorgabe) => {
      if (laeuft) return;
      const w = Object.assign(lies(), vorgabe || {});
      if (!w.text) { fehlt.textContent = "Bitte einen Titel eingeben."; fehlt.hidden = false; f.text.focus(); return; }
      if (w.projekt && !BM.PROJ_RE.test("#" + w.projekt)) { fehlt.textContent = "Projekt nur aus Buchstaben, Ziffern, - und _ (mit Buchstabe vorn)."; fehlt.hidden = false; return; }
      const kuerzen = (x) => {
        if (x.text.length > BM.TITEL_LANG) { x.beschreibung = x.text + (x.beschreibung ? "\n" + x.beschreibung : ""); x.text = BM.titelKurz(x.text); }
      };
      laeuft = true;
      const fertig = () => { laeuft = false; };
      if (neu) {
        aendern(m => {
          const x = Object.assign(BM.leer(w.status), w, {seit: heute()});
          kuerzen(x);
          m.eintraege.unshift(x);
          return x;
        }, "Angelegt").then(x => { if (x) { zustand.ansicht = ""; if (NUR_TEIL.includes(zustand.chip)) zustand.chip = "";     // sonst bliebe die eigene Karte unsichtbar
          if (x.status === "Erledigt") zustand.klapp["Erledigt"] = true; ebeneWeg(); render(); } }).finally(fertig);
      } else {
        fehlt.hidden = true;
        mitEintrag(e.id, x => {
          // Dasselbe Feld wurde inzwischen auch woanders geändert: nicht still überschreiben, einmal zeigen
          const fremde = Object.keys(w).filter(k => w[k] !== alt[k] && x[k] !== stand[k] && x[k] !== w[k]);
          if (fremde.length) {
            fehlt.replaceChildren("Inzwischen wurde diese Karte auch woanders geändert:",
              ...fremde.map(k => el("div", null, el("span", {text: FELD_NAME[k] || k}), ": ", el("span", {translate: "no", text: k === "allein" ? (x[k] ? "✓" : "–") : (String(x[k]).slice(-300) || "–")}))),
              el("div", {text: "Noch einmal „Speichern“ nimmt Deine Fassung, „Abbrechen“ behält die andere."}));
            fehlt.hidden = false;
            for (const k of fremde) stand[k] = x[k];
            setTimeout(() => (fehlt.nextElementSibling || fehlt).scrollIntoView({block: "nearest"}), 0);
            return false;
          }
          for (const k of Object.keys(w)) if (w[k] !== alt[k] && k !== "status") x[k] = w[k];
          if (w.status !== alt.status) statusSetzen(x, w.status);
          kuerzen(x);
        }, "Gespeichert").then(r => r && detail(e.id)).finally(fertig);
      }
    };
    // Zustaendig per Knopf waehlen (die Vorschlagsliste zeigt bei vorbelegtem Namen nur diesen) und direkt an die KI geben
    const ki = namen().find(n => KI_NAMEN.test(n)) || (claudeAn() ? KI_ANZEIGE : "");
    const werKnoepfe = el("div", {class: "mreihe werwahl"}, namen().slice(0, 6).map(n => el("button", {type: "button", text: n, "data-wer": n,
      onclick: () => { f.wer.value = n; werMarkieren(); }})));
    const werMarkieren = () => { for (const b of werKnoepfe.children) b.classList.toggle("an", b.dataset.wer.toLowerCase() === BM.einzeilig(f.wer.value).replace(/^@/, "").toLowerCase()); };
    f.wer.addEventListener("input", werMarkieren);
    werMarkieren();
    const anKi = neu && ki ? el("button", {type: "button", class: "anki", text: "An " + ki.charAt(0).toUpperCase() + ki.slice(1),
      title: "Legt die Karte gleich für " + ki + " an, ohne Rückfrage machbar", onclick: () => speichern({wer: ki, allein: true})}) : null;
    const feld = (t, x) => [el("label", {text: t}), x];
    const inhalt = el("form", {class: "wahrt", onsubmit: (ev) => { ev.preventDefault(); speichern(); }},
      feld("Titel", f.text),
      feld("Beschreibung", f.beschreibung),
      el("div", {class: "zeile2"}, el("div", null, feld("Projekt", f.projekt)), el("div", null, feld("Wer (zuständig)", f.wer))),
      werKnoepfe,
      datalist("dlProj", projekte()), datalist("dlWer", namen()),
      el("div", {class: "zeile2"}, el("div", null, feld("Status", f.status)), el("div", null, feld("Aufwand", f.aufwand))),
      el("div", {class: "zeile2"}, el("div", null, feld("Ab (bis dahin blass)", f.ab)), el("div", null, feld("Frist", f.frist))),
      feld("Wiederholen", f.alle),
      el("label", {class: "haekchen"}, f.allein, "Allein machbar (ohne Rückfrage)"),
      feld("Notiz", f.notiz),
      fehlt,
      el("div", {class: "knoepfe"}, el("button", {type: "submit", class: "speichern", text: neu ? "Anlegen" : "Speichern"}), anKi,
        el("button", {type: "button", text: "Abbrechen", onclick: () => neu ? ebeneZu() : detail(e.id)})));
    ebeneZeigen(panel(neu ? "Neue Karte" : "Bearbeiten", inhalt));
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
    // Im Dienstbetrieb legt der Dienst die Inbox fest (board.toml, auch als ganzer Pfad). Dann nur anzeigen.
    // Ein unveraenderter Wert wird nie geprueft; die Pruefung gilt nur fuer neu Eingetipptes.
    const inboxNorm = (v) => BM.einzeilig(v).replace(/\\/g, "/").replace(/\/+$/, "") || "inbox";
    const inboxVorher = inboxNorm(f.inbox.value);
    const inboxVomDienst = !!document.querySelector('meta[name="board-server"]') && !!document.querySelector('meta[name="board-inbox"]');
    if (inboxVomDienst) { f.inbox.readOnly = true; f.inbox.setAttribute("aria-readonly", "true"); }
    const qs = c.quests || [];
    const qf = [...Array(BM.QUEST_MAX).keys()].map(i => ({
      name: el("input", {type: "text", value: qs[i] ? qs[i].name : "", placeholder: "Quest " + (i + 1) + ", z. B. Umzug", "aria-label": "Quest " + (i + 1)}),
      projekte: el("input", {type: "text", value: qs[i] ? qs[i].projekte.join(", ") : "", placeholder: "Projekte dazu, z. B. umzug, wohnung", "aria-label": "Projekte zu Quest " + (i + 1)})}));
    const claudeFelder = el("div", {class: "claudefelder", hidden: !c.claude},
      el("label", {text: inboxVomDienst ? "Inbox-Ordner" : "Inbox-Ordner (neben der Board-Datei)"}), f.inbox,
      inboxVomDienst ? el("p", {class: "hilfe", text: "Vom Board-Dienst festgelegt (board.toml), hier nicht änderbar."}) : null,
      el("p", {class: "hilfe", text: "Dateien, die " + KI_ANZEIGE + " durchsehen soll. Den Prompt für Deine Claude-Sitzung findest Du danach im Menü unter „" + KI_ANZEIGE + " einrichten (Prompt)“."}));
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
      const inboxWert = inboxVomDienst ? inboxVorher : inboxNorm(f.inbox.value);
      if (f.claude.checked && inboxWert !== inboxVorher && (/^\/|^[a-z]:|(^|\/)\.\.(\/|$)|[*?"<>|]/i.test(inboxWert))) {
        fehlt.textContent = "Der Inbox-Ordner muss ein Ordner neben der Board-Datei sein, z. B. „inbox“ (kein ganzer Pfad, kein „..“)."; fehlt.hidden = false; return;
      }
      const questWerte = qf.map(q => ({name: BM.einzeilig(q.name.value).replace(/[()]/g, ""), projekte: BM.liste(q.projekte.value).map(p => p.toLowerCase())})).filter(q => q.name);
      const qFalsch = questWerte.flatMap(q => q.projekte).find(p => !BM.PROJ_RE.test("#" + p));
      if (qFalsch) { fehlt.textContent = "„" + qFalsch + "“ geht nicht als Projekt einer Quest (nur Buchstaben, Ziffern, - und _)."; fehlt.hidden = false; return; }
      const neu = {titel: BM.einzeilig(f.titel.value), namen: BM.liste(f.namen.value), projekte: projekteWerte, prompt: f.prompt.value.trim(),
        claude: f.claude.checked, inbox: inboxWert, quests: questWerte};
      LS.set("ich", wieInListe(BM.einzeilig(f.ich.value), neu.namen));
      aendern(m => { m.kopf = BM.kopfSchreiben(m.kopf, neu); m.cfg = BM.kopfLesen(m.kopf); return true; }, "Einrichtung gespeichert")
        .then(r => { if (r) { ebeneWeg(); if (fertig) fertig(); } });
    };
    const feld = (t, x, hilfe) => [el("label", {text: t}), x, hilfe ? el("p", {class: "hilfe", text: hilfe}) : null];
    // Neues Board: nur das Nötige zeigen, der Rest steht zugeklappt darunter
    const weiteres = (...x) => neuesBoard ? el("details", {class: "weiteres"}, el("summary", {text: "Weitere Einstellungen (Ziele, KI)"}), x) : x;
    const inhalt = el("form", {class: "wahrt", onsubmit: (ev) => { ev.preventDefault(); speichern(); }},
      el("p", {class: "hilfe", text: "Das steht danach oben in Deiner Datei. Du kannst es dort auch von Hand ändern."}),
      feld("Name des Boards", f.titel),
      feld("Namen (mit Komma getrennt)", f.namen, "Alle, die Aufgaben bekommen. Auch Deine KI, z. B. „KI“."),
      feld("Wer bin ich auf diesem Gerät?", f.ich, "Wird nur in diesem Browser gemerkt, nicht in der Datei."), dl,
      feld("Projekte (mit Komma getrennt)", f.projekte, "Kleinbuchstaben ohne Leerzeichen. In Aufgaben als #projekt."),
      neuesBoard ? el("p", {class: "hilfe", text: "Das reicht für den Anfang. Alles hier findest Du später im Menü ☰ unter „Einrichtung“."}) : null,
      weiteres(
      el("label", {text: "Quests (höchstens " + BM.QUEST_MAX + " große Ziele)"}),
      qf.map(q => el("div", {class: "zeile2"}, el("div", null, q.name), el("div", null, q.projekte))),
      el("p", {class: "hilfe", text: "Eine Karte gehört über ihr Projekt zur Quest. Quest-Karten stehen vorn, der Rest klappt unter „Ohne Quest“ ein."}),
      feld("Prompt für Deine KI", f.prompt, "Arbeitsanweisung für eine KI, die die Datei mitbearbeitet. Steht in der Datei unter „### Prompt“."),
      el("div", {class: "mreihe"}, vorschlag),
      el("label", {class: "haekchen"}, f.claude, KI_ANZEIGE + "-Anbindung: Kurz an " + KI_ANZEIGE + ", Inbox, Online-Anzeige"),
      el("p", {class: "hilfe", text: "Standard aus. Läuft ohne Netz über die Datei: Deine eigene Claude-Code-Sitzung liest sie und antwortet hinein. " + GRENZE_TEXT}),
      claudeFelder),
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
    const inhalt = el("form", {onsubmit: (ev) => { ev.preventDefault(); LS.set("ich", wieInListe(BM.einzeilig(eingabe.value), n)); fertig(); }},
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
    "- Eine Frage erscheint nur mit Antwortknöpfen unter „Für Dich“, wenn die Karte nicht erledigt, verworfen oder zurückgestellt ist und ab: leer oder nicht in der Zukunft steht. Frage an einen Menschen immer ohne ab: in der Zukunft stellen (ab: vorher löschen).",
    "- Mehrere Entscheidungen darunter je Zeile: E1 Frage (Empfehlung). Mit Auswahl: E2 Thema: a Option; b Option (b).",
    "- Alles über der ersten ##-Überschrift ist der Kopf (Name, Namen:, Projekte:, ### Prompt). Nichts löschen, was Du nicht verstehst.",
    "- Mit Claude-Anbindung stehen im Kopf auch „Claude: an“, „Inbox: ordner“, „Claude online: JJJJ-MM-TT HH:MM“ und der Abschnitt „### An Claude“.",
    "- Quests im Kopf, je Zeile: Quest: Name (projekt1, projekt2). Höchstens drei.",
    "- Ganz unten pflegt die Maske den Abschnitt „### Board-Maske: Stand und Gesehen (nicht bearbeiten)“: wer wann welche Karte zuletzt geändert hat und wer was gesehen hat. Lesen ja, ändern nie.",
    "- Anhänge als Notizzeile: Anhang: anhaenge/<Ordner>/datei.ext (Name TT.MM. HH:MM). Ordner neben der Board-Datei: JJJJMMTT_titel_id (Datum aus seit:, Titel klein mit Bindestrichen, z. B. anhaenge/20261213_board-maske_a1b2c3/). Gibt es schon einen Ordner, der auf _id endet oder id heißt, diesen nehmen.",
    "- Warten mit Datum: Notizzeile „Stand TT.MM. HH:MM: WARTET BIS TT.MM. [HH:MM]: Grund“ und Karte unter ## Wartet auf. Ist das Datum erreicht, holt die Maske sie nach Offen; ohne Datum nach 7 Tagen Stille.",
    "- Erledigtes nach " + BM.ARCHIV_ERL + " Tagen und Verworfenes nach " + BM.ARCHIV_VERW + " Tagen verschiebt die Maske in die Datei <Name>-Archiv.md daneben (gleiches Format). Dort nur nachsehen, wenn nach Altem gefragt ist.",
  ].join("\n");
  function promptText() {
    const c = cfg();
    return (c.prompt ? c.prompt + "\n\n" : "") + "Die Datei heißt " + (Q ? Q.name : "board.md") + ".\n" + FORMAT_HILFE;
  }
  function promptZeigen() {
    const text = promptText();
    const pre = el("pre", {class: "prompt", translate: "no", text});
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
  const GRENZE_TEXT = "Antworten gibt es nur, solange Deine Claude-Code-Sitzung mit dem Einrichtungs-Prompt läuft, mit bis zu 1 Minute Verzug.";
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

  // Nutzung der verwendeten KIs (nur mit Dienst und [nutzung] in board.toml): ruhige Anzeige am Fuß der Leiste.
  const NUTZUNG_AN = !!dienstAngabe("board-nutzung");
  function nutzZeit(bis) {
    if (!bis) return "";
    const d = new Date(bis * 1000), jetzt = new Date(), gleich = d.toDateString() === jetzt.toDateString();
    return "bis " + (gleich ? "" : ["So", "Mo", "Di", "Mi", "Do", "Fr", "Sa"][d.getDay()] + " " + zwei(d.getDate()) + "." + zwei(d.getMonth() + 1) + ". ") + zwei(d.getHours()) + ":" + zwei(d.getMinutes());
  }
  // Uhrzeit der Messung: "Stand 08:11", an einem anderen Tag mit Datum
  function nutzStand(q, kurz) {
    const t = nutzZeit(q.gemessen).replace(/^bis /, "");
    return "Stand " + (kurz ? t.replace(/^[A-Z][a-z] /, "") : t);
  }
  function nutzBis(z, jetzt) { return z.bis && z.bis <= jetzt ? "zurückgesetzt " + nutzZeit(z.bis).replace(/^bis /, "") : nutzZeit(z.bis); }
  // Sollmarker: Wo die Nutzung jetzt stehen dürfte, wenn sie gleichmäßig genau bis zum Reset reicht (linear über das Fenster).
  function nutzFenster(z) {
    if (!z.bis) return null;
    let dauer = typeof z.dauer === "number" ? z.dauer : /^5 ?Std|^5 ?h/i.test(z.label) ? 5 * 3600 : /^Woche|^Week/i.test(z.label) ? 7 * 86400 : 0;
    if (!dauer && /^Monat|^Month/i.test(z.label)) { const e = new Date(z.bis * 1000), v = new Date(e); v.setMonth(e.getMonth() - 1); dauer = z.bis - v.getTime() / 1000; }   // Abrechnungsmonat: genau ein Kalendermonat vor dem Ende (Apify 28. bis 28.)
    return dauer > 0 ? {start: z.bis - dauer, ende: z.bis} : null;
  }
  function nutzSoll(f, jetzt) { return f ? Math.max(0, Math.min(100, Math.round(100 * (jetzt - f.start) / (f.ende - f.start)))) : null; }
  function nutzGueltig(z, jetzt, q) { return z.bis && z.bis > jetzt && (!q.alt || q.soll); }   // alter Messwert: kein Vergleich mit dem Soll von jetzt (außer die Quelle misst nur beim Benutzen: soll)
  function nutzStufe(z, soll) { return z.prozent >= 90 || z.voll ? "voll" : soll != null && z.prozent > soll + 3 ? "hoch" : ""; }
  function sollMarke(f, jetzt) {
    const m = el("b", {class: "soll", "aria-hidden": "true"});
    if (f) { m.dataset.start = f.start; m.dataset.ende = f.ende; m.style.left = nutzSoll(f, jetzt) + "%"; }
    else m.hidden = true;
    return m;
  }
  function sollText(z, soll) {
    if (soll == null) return null;
    const d = z.prozent - soll;
    return el("span", {class: "nutzsoll" + (d > 3 ? " knapp" : "")}, el("span", {class: "nutzsolln", "data-soll": "1", text: "Soll jetzt " + soll + " %"}), " · ",
      d > 3 ? d + " % über Soll" : d < -3 ? -d + " % unter Soll" : "im Soll");
  }
  let nutzDaten = null, nutzOffen = false;
  function nutzBalken(z, f, jetzt, klasse) {
    const i = el("i"); i.style.width = Math.min(100, z.prozent) + "%";
    return el("span", {class: klasse, "aria-hidden": "true"}, i, sollMarke(f, jetzt));
  }
  function nutzungZeichnen(d) {
    nutzDaten = d;
    const box = $("nutzbox"), knopf = $("nutzBtn"), jetzt = Date.now() / 1000;
    if (!d || !d.quellen || !d.quellen.length) { box.hidden = true; knopf.hidden = true; return; }
    box.replaceChildren(el("div", {class: "navtitel", text: "Nutzung"}), ...d.quellen.map(q => el("div", {class: "nutzq"},
      el("span", {class: "nutzname", translate: "no", text: q.name}),
      q.bekannt && q.gemessen ? el("div", {class: "nutzstand" + (q.alt ? " alt" : ""), text: nutzStand(q)}) : null,
      q.bekannt ? q.zeilen.map(z => { const f = nutzFenster(z), soll = nutzGueltig(z, jetzt, q) ? nutzSoll(f, jetzt) : null, st = nutzStufe(z, soll);
        return el("div", {class: "nutzz" + (st ? " " + st : "")},
          el("span", {class: "nutzl", text: z.label}), nutzBalken(z, soll == null ? null : f, jetzt, "nutzbalken"),
          el("span", {class: "nutzp", text: z.prozent + " %"}), el("span", {class: "nutzb", text: z.text ? z.text + (z.bis ? ", " + nutzZeit(z.bis) : "") : nutzBis(z, jetzt)}),
          sollText(z, soll) ? el("span", {class: "nutzb"}, sollText(z, soll)) : null,
          z.prognose ? el("span", {class: "nutzb nutzprog" + (z.voll ? " knapp" : ""), text: z.voll ? "voll ca. " + nutzZeit(z.voll).replace(/^bis /, "") : z.prognose}) : null); })
        : el("div", {class: "nutzz unbekannt"}, el("span", {class: "nutzp", text: "unbekannt"}),
            el("span", {class: "nutzb", text: q.alter_min != null ? "letzter Messwert vor " + q.alter_min + " Min" : "keine Messung"})))),
      d.sparen_moeglich ? sparBereich(d.sparmodus || {an: false}) : null);
    box.hidden = !nutzOffen;
    nutzKnopf(d, jetzt);
  }
  // Knopf oben zwischen Name und Menü: je Claude-Fenster ein Mini-Balken mit Sollmarker, bei Sparmodus ein ⚡ davor.
  // Gibt es auch Codex-Werte, stehen Claude und Codex als zwei beschriftete Spalten nebeneinander.
  function nutzKnopf(d, jetzt) {
    const k = $("nutzBtn"), sp = d.sparmodus || {an: false};
    const codex = d.quellen.find(q => q.bekannt && q.zeilen.length && q.name === "Codex");
    const claude = d.quellen.find(q => q.bekannt && q.zeilen.length && q.name === "Claude") || (codex ? undefined : d.quellen.find(q => q.bekannt && q.zeilen.length));
    let schlimm = "";
    for (const q of d.quellen.filter(q => q.bekannt)) for (const z of q.zeilen) { const st = nutzStufe(z, nutzGueltig(z, jetzt, q) ? nutzSoll(nutzFenster(z), jetzt) : null); if (st === "voll" || (st === "hoch" && !schlimm)) schlimm = st; }
    k.className = "nutzbtn" + (schlimm ? " " + schlimm : "") + (sp.an ? " spar" : "") + (codex ? " zwei" : claude && claude.alt ? " alt" : "") + (nutzOffen ? " offen" : "");
    k.setAttribute("aria-expanded", nutzOffen ? "true" : "false");
    const teile = [];
    if (sp.an) teile.push("Sparmodus ist an bis " + nutzZeit(sp.bis).replace(/^bis /, "") + ": " + sp.wege.map(w => SPAR_NAMEN[w]).join(", "));
    const zelle = (q, z, klasse) => { const f = nutzFenster(z), soll = nutzGueltig(z, jetzt, q) ? nutzSoll(f, jetzt) : null, st = nutzStufe(z, soll);
      teile.push((q.name || "") + " " + z.label + ": " + z.prozent + " %" + (soll != null ? ", Soll jetzt " + soll + " %" : ""));
      return el("span", {class: klasse + (st ? " " + st : "")}, klasse === "nm" ? el("span", {class: "nml", text: z.label}) : null,
        nutzBalken(z, soll == null ? null : f, jetzt, "nmb"), el("span", {class: "nmp", text: z.prozent + " %"})); };
    let inhalt = null;
    if (codex) {
      const spalten = [claude, codex].filter(Boolean);
      // Spaltenkopf: Name, bei altem Wert die Uhrzeit (an einem anderen Tag das Datum) der Messung
      const kopf = q => el("span", {class: "nmkopf" + (q.alt ? " alt" : ""), translate: "no", text: q.name + (q.alt ? " " + nutzStand(q, true).replace(/^Stand /, "").replace(/ \d\d:\d\d$/, "") : "")});
      inhalt = el("span", {class: "nmgrid" + (spalten.length > 1 ? "" : " eins")}, el("span", {}), spalten.map(kopf),
        [["5 Std", "5h"], ["Woche", "Wo"]].map(([label, kurz]) => [el("span", {class: "nml", text: kurz}),
          spalten.map(q => { const z = q.zeilen.find(x => x.label === label); return z ? zelle(q, z, "nm zelle") : el("span", {class: "nm zelle leer", text: "–"}); })]));
      for (const q of spalten) if (q.alt) teile.push(q.name + " " + nutzStand(q));
    } else {
      const rows = claude ? claude.zeilen.filter(z => z.prozent >= 0).map(z => zelle(claude, z, "nm")) : [];
      if (rows.length && claude.alt) { rows.push(el("span", {class: "nmstand", text: nutzStand(claude, true)})); teile.push(nutzStand(claude)); }
      if (rows.length) inhalt = el("span", {class: "nmrows"}, rows);
    }
    k.replaceChildren(...(sp.an ? [el("span", {class: "nsp", text: "⚡"})] : []), inhalt || el("span", {class: "nml", text: "Nutzung"}));
    k.title = (teile.length ? teile.join("\n") + "\n" : "") + "Antippen: Nutzung und Sparmodus";
    k.hidden = false;
  }
  function nutzSollAuffrischen() {   // das Soll wandert mit der Zeit; neu zeichnen, solange niemand im Panel gerade etwas bedient
    if (nutzDaten && !$("nutzbox").contains(document.activeElement)) nutzungZeichnen(nutzDaten);
  }
  $("nutzBtn").addEventListener("click", () => {
    nutzOffen = !nutzOffen;
    const box = $("nutzbox");
    box.hidden = !nutzOffen || !nutzDaten;
    $("nutzBtn").classList.toggle("offen", nutzOffen); $("nutzBtn").setAttribute("aria-expanded", nutzOffen ? "true" : "false");
  });
  document.addEventListener("keydown", (ev) => { if (ev.key === "Escape" && nutzOffen && !$("nutzbox").hidden && $("ebene").hidden) $("nutzBtn").click(); });
  const SPAR_NAMEN = {zurueckstellen: "Karten nach dem Reset", modell: "Günstigeres Modell", effort: "Weniger Aufwand"};
  const SPAR_TEXT = {zurueckstellen: "Nicht dringende Karten erst nach dem Reset", modell: "Günstigeres Modell (Sonnet, ohne Berater)", effort: "Weniger Aufwand (mittel statt hoch)"};
  let sparWahl = {wege: ["zurueckstellen", "modell", "effort"], bis: "5h", offen: false};
  function sparBereich(sp) {
    const kopf = el("div", {class: "navtitel sparkopf"}, "Sparmodus", sp.an ? el("span", {class: "sparan", text: "an bis " + nutzZeit(sp.bis).replace(/^bis /, "")}) : null);
    if (sp.an) return el("div", {class: "spar"}, kopf, el("div", {class: "nutzb"}, sp.wege.map(w => SPAR_NAMEN[w]).join(", ")),
      el("button", {type: "button", class: "sparknopf", text: "Sparmodus beenden", onclick: () => sparSenden({an: false})}));
    const d = el("details", {class: "spar"}, el("summary", {class: "navtitel sparkopf", text: "Sparmodus"}));
    d.open = sparWahl.offen;
    d.addEventListener("toggle", () => { sparWahl.offen = d.open; });
    d.append(...Object.keys(SPAR_TEXT).map(w => el("label", {class: "sparwahl"},
      el("input", {type: "checkbox", checked: sparWahl.wege.includes(w), onchange: (ev) => { sparWahl.wege = ev.target.checked ? [...sparWahl.wege, w] : sparWahl.wege.filter(x => x !== w); }}), " " + SPAR_TEXT[w])),
      el("label", {class: "sparwahl"}, "Bis zum Reset: ", el("select", {onchange: (ev) => { sparWahl.bis = ev.target.value; }},
        el("option", {value: "5h", text: "5-Stunden-Fenster", selected: sparWahl.bis === "5h"}), el("option", {value: "woche", text: "Woche", selected: sparWahl.bis === "woche"}))),
      el("button", {type: "button", class: "sparknopf", text: "Sparmodus einschalten", onclick: () => sparSenden({an: true, wege: sparWahl.wege, bis: sparWahl.bis})}));
    return d;
  }
  async function sparSenden(daten) {
    try {
      const r = await fetch("sparmodus", {method: "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify(daten)});
      const a = await r.json();
      if (!r.ok || !a.ok) throw new Error(a.fehler || "Fehler");
      nutzungHolen();
    } catch (err) { hinweis("Sparmodus: " + err.message); }
  }
  async function nutzungHolen() {
    if (!NUTZUNG_AN) return;
    try { const r = await fetch("nutzung", {cache: "no-store"}); nutzungZeichnen(r.ok ? await r.json() : null); } catch (err) { /* ruhig bleiben */ }
  }
  if (NUTZUNG_AN) { nutzungHolen(); setInterval(nutzungHolen, 120000); setInterval(nutzSollAuffrischen, 60000); }

  function renderClaude() {
    const b = $("claudeBtn");
    if (!claudeAn()) { b.hidden = true; chatLeiste(); return; }
    const on = istOnline(), neu = ungelesen().length;
    b.hidden = false;
    b.className = "cbtn" + (on ? " on" : "") + (neu ? " ant" : "");
    b.textContent = "Verlauf" + (neu ? " · " + neu : "");
    b.title = (on ? KI_ANZEIGE + " ist online. " : KI_ANZEIGE + " ist offline. ") + "Antippen: Verlauf der Kurznachrichten an " + KI_ANZEIGE + " zeigen. " + (on ? "Herzschlag " + zeitKurz(cfg().online) + ". " + GRENZE_TEXT
      : (cfg().online ? "Zuletzt online " + zeitKurz(cfg().online) + ". " : "Noch nie verbunden. ") + GRENZE_TEXT);
    if (kurzFuellen && document.contains(kurzFuellen.ziel)) kurzFuellen();
    chatLeiste();
  }
  setInterval(() => { if (claudeAn()) renderClaude(); }, 30000);

  // Chat unten: festes Eingabefeld statt „Kurz an …“-Knopf; Anhang legt die Datei in die Inbox,
  // der Schalter „Karte daraus machen“ setzt "🗂 Karte anlegen:" vor die Nachricht (die Karte legt weiter der Assistent an).
  const KARTE_ZEICHEN = "🗂 Karte anlegen:";
  const chat = {dateien: [], karte: false, schickt: false};
  function chatLeiste() {
    const bar = $("chatbar"), an = claudeAn() && !$("kopf").hidden;
    bar.hidden = !an;
    document.body.classList.toggle("mit-chat", an);
    // mit Claude gibt es EIN Feld unten fuer Suche und Nachricht, das eigene Suchfeld oben entfaellt
    if (!$("kopf").hidden) $("suchzeile").hidden = claudeAn();
    chatTreffer();
    if (!an) return;
    const ta = $("chatText");
    ta.placeholder = window.matchMedia("(max-width: 600px)").matches ? "Suchen, schreiben" : "Suchen oder Nachricht an " + KI_ANZEIGE + " …";
    const offen = document.activeElement === ta || !!ta.value || chat.dateien.length > 0 || chat.karte;
    $("chatextra").hidden = !offen;
    $("chatLeeren").hidden = !ta.value && !chat.dateien.length;
    $("chatKarte").setAttribute("aria-pressed", chat.karte ? "true" : "false");
    $("chatKarte").classList.toggle("an", chat.karte);
    chatMass();
    $("chatDateien").replaceChildren(...chat.dateien.map((d, i) => el("span", {class: "chatdatei"}, d.name, " ",
      el("button", {type: "button", "aria-label": "Anhang entfernen", title: "Anhang entfernen", text: "✕", onclick: () => { chat.dateien.splice(i, 1); chatLeiste(); }}))));
  }
  // Höhe der Leiste als CSS-Variable: Liste und Einblendungen halten Abstand (CSSOM, die CSP erlaubt kein style-Attribut)
  function chatMass() {
    requestAnimationFrame(() => {
      const b = $("chatbar");
      document.documentElement.style.setProperty("--chathoehe", b.hidden ? "0px" : Math.ceil(b.getBoundingClientRect().height) + "px");
    });
  }
  // Suche in der Chatzeile: beim Tippen erscheinen passende Karten zum Antippen; Enter und ➤ schicken den Text weiter an Claude.
  function chatTreffer() {
    const box = $("chatTreffer"), ta = $("chatText");
    const q = ta.value.trim().toLowerCase(), ws = q.split(/\s+/).filter(Boolean);
    if (!(claudeAn() && zustand.m && document.activeElement === ta && !chat.karte && q.length >= 2 && ws.length <= 4)) { box.hidden = true; return; }
    const heu = (e) => [e.text, e.beschreibung, e.notiz, "#" + e.projekt, "@" + e.wer, "^" + e.id].join(" ").toLowerCase();
    const alle = zustand.m.eintraege.filter(e => ws.every(w => heu(e).includes(w)));
    alle.sort((a, b) => (BM.ZU(a.status) ? 1 : 0) - (BM.ZU(b.status) ? 1 : 0) || (b._t || "").localeCompare(a._t || ""));
    const zeigen = alle.slice(0, 6), kannArchiv = ordnerGeht();
    if (!alle.length && !kannArchiv) { box.hidden = true; return; }
    const reihen = zeigen.map(e => el("button", {type: "button", class: "treffer" + (BM.ZU(e.status) ? " zu" : ""), role: "option",
      onclick: () => { ta.blur(); detail(e.id); }},
      el("span", {class: "tid", text: "^" + e.id}), el("span", {class: "ttext", translate: "no", text: e.text}), el("span", {class: "tstatus", text: e.status})));
    if (kannArchiv) reihen.push(el("button", {type: "button", class: "treffer", role: "option",
      onclick: () => { ta.blur(); const alt = zustand.suche; zustand.suche = ta.value; archivSuchen(); zustand.suche = alt; }},
      el("span", {class: "ttext", text: "🗄 Auch im Archiv suchen"})));
    box.replaceChildren(el("div", {class: "tkopf", text: (alle.length ? alle.length + (alle.length === 1 ? " passende Karte" : " passende Karten") + (alle.length > zeigen.length ? ", die neuesten " + zeigen.length : "") : "Keine Karte passt")
      + " · Enter schickt den Text an " + KI_ANZEIGE}), ...reihen);
    box.hidden = false;
  }
  $("chatTreffer").addEventListener("mousedown", (ev) => ev.preventDefault());   // Antippen darf das Feld nicht verlassen, sonst verschwindet die Liste vor dem Klick
  function chatHoehe() {
    const ta = $("chatText");
    ta.style.height = "auto";
    ta.style.height = Math.min(ta.scrollHeight, 120) + "px";
    chatMass();
  }
  async function chatSenden() {
    const ta = $("chatText");
    if (chat.schickt) return;
    const text = BM.einzeilig(ta.value);
    if (!text && !chat.dateien.length) return;
    chat.schickt = true; $("chatSend").disabled = $("chatLeeren").disabled = true;
    try {
      let namen = [];
      if (chat.dateien.length) {
        namen = await inboxSpeichern(chat.dateien);
        if (!namen.length) return;
      }
      const ordner = INBOX_SERVER ? INBOX_DIENST : (cfg().inbox || "inbox");
      const anhang = namen.length ? " [Anhang in „" + ordner + "“: " + namen.join(", ") + "]" : "";
      const rumpf = (text || "(nur Datei)") + anhang, gesamt = (chat.karte ? KARTE_ZEICHEN + " " : "") + rumpf;
      // den Schalter „Karte daraus machen“ vergisst man leicht; darum bietet die Gesendet-Meldung
      // danach „Als Karte anlegen“ an. Der Knopf schickt dieselbe Nachricht mit der Karten-Marke noch einmal (gleicher Weg wie der Schalter).
      const nachher = chat.karte ? null : {text: "🗂 Als Karte anlegen", dauer: 12000, tun: () => kurzSenden(KARTE_ZEICHEN + " " + rumpf, "")};
      if (await kurzSenden(gesamt, "", nachher)) {
        ta.value = ""; LS.set("kurzEntwurf", ""); chat.dateien = []; chat.karte = false; chatHoehe(); chatLeiste();
      }
    } finally { chat.schickt = false; $("chatSend").disabled = $("chatLeeren").disabled = false; }
  }
  // Ein Tipp leert Text, Anhaenge und Karten-Schalter (damit ist auch die Suche weg); die Leiste holt 6 s lang alles zurueck.
  // Was inzwischen neu getippt oder angehaengt wurde, bleibt dabei erhalten.
  function chatLeeren() {
    const ta = $("chatText");
    if (chat.schickt || (!ta.value && !chat.dateien.length)) return;
    const weg = {text: ta.value, von: ta.selectionStart, bis: ta.selectionEnd, dateien: chat.dateien, karte: chat.karte};
    ta.value = ""; LS.set("kurzEntwurf", ""); chat.dateien = []; chat.karte = false; chatHoehe(); chatLeiste();
    hinweis("Feld geleert.", {text: "Rückgängig", dauer: 6000, tun: () => {
      const neu = ta.value;
      ta.value = [weg.text, neu].filter(Boolean).join("\n");
      chat.dateien = weg.dateien.concat(chat.dateien); chat.karte = weg.karte || chat.karte;
      LS.set("kurzEntwurf", ta.value);
      ta.focus();
      if (neu) ta.setSelectionRange(ta.value.length, ta.value.length); else ta.setSelectionRange(weg.von, weg.bis);
      chatHoehe(); chatLeiste();
    }});
  }
  $("chatLeeren").addEventListener("mousedown", (ev) => ev.preventDefault());   // Feld und Tastatur bleiben, wie sie sind
  $("chatLeeren").addEventListener("click", chatLeeren);
  $("chatbar").addEventListener("submit", (ev) => { ev.preventDefault(); chatSenden(); });
  $("chatText").addEventListener("input", () => { LS.set("kurzEntwurf", $("chatText").value); chatHoehe(); chatLeiste(); });
  $("chatText").addEventListener("focus", chatLeiste);
  // Am Rechner (Maus) sendet Enter, Strg+Enter und Umschalt+Enter brechen um; am Handy (Touch) bricht Enter um, gesendet wird mit ➤ oder Strg+Enter.
  // So machen es auch die meisten anderen Chats.
  const chatTouch = () => !!(window.matchMedia && window.matchMedia("(pointer: coarse)").matches);
  $("chatSend").title = chatTouch() ? "Senden (Strg+Enter)" : "Senden (Enter; Strg+Enter = neue Zeile)";
  $("chatText").addEventListener("keydown", (ev) => {
    if (ev.key !== "Enter" || ev.isComposing) return;
    const mod = ev.ctrlKey || ev.metaKey;
    if (chatTouch()) { if (mod) { ev.preventDefault(); chatSenden(); } return; }
    if (mod) { // Strg+Enter: neue Zeile (das Feld macht das von selbst nicht)
      ev.preventDefault();
      const ta = ev.target;
      ta.setRangeText("\n", ta.selectionStart, ta.selectionEnd, "end");
      ta.dispatchEvent(new Event("input", {bubbles: true}));
      return;
    }
    if (ev.shiftKey) return; // Umschalt+Enter: neue Zeile
    ev.preventDefault(); chatSenden();
  });
  $("chatText").addEventListener("blur", () => setTimeout(chatLeiste, 150));
  $("chatKarte").addEventListener("click", () => { chat.karte = !chat.karte; chatLeiste(); });
  $("chatAnh").addEventListener("click", () => { if (!INBOX_SERVER && !(KANN_ORDNER && Q && Q.art === "handle")) { hinweis("Anhänge gehen nur mit dem Board-Dienst oder verbundenem Ordner."); return; } $("chatWahl").click(); });
  $("chatWahl").addEventListener("change", () => {
    const neu = [...$("chatWahl").files], gross = neu.find(d => d.size > INBOX_MAX);
    $("chatWahl").value = "";
    if (gross) { hinweis("„" + gross.name + "“ ist größer als 25 MB."); return; }
    chat.dateien.push(...neu); chatLeiste();
  });
  $("chatbar").addEventListener("paste", (ev) => {
    const f = [...(ev.clipboardData && ev.clipboardData.files || [])];
    if (f.length && (INBOX_SERVER || (KANN_ORDNER && Q && Q.art === "handle"))) { ev.preventDefault(); chat.dateien.push(...f); chatLeiste(); }
  });
  { const t = LS.get("kurzEntwurf", ""); if (t) $("chatText").value = t; }

  function kurzSenden(text, karte, aktion) {
    text = BM.einzeilig(text);
    if (!text) return Promise.resolve(false);
    if (text.length > KURZ_MAX) { hinweis("Bitte kürzer fassen (höchstens " + KURZ_MAX + " Zeichen)."); return Promise.resolve(false); }
    const id = "k" + [...zufall(3)].map(b => b.toString(16).padStart(2, "0")).join("");
    return aendern(m => {
      m.kopf = BM.kurzNeu(m.kopf, {t: zeitJetzt(), wer: ich() || "Board", text, karte: karte || "", id});
      m.cfg = BM.kopfLesen(m.kopf);
      return true;
    }, Q && Q.art === "kopie" && !Q.beispiel ? "Gespeichert. " + KI_ANZEIGE + " sieht es erst in der heruntergeladenen Datei." : {text: "An " + KI_ANZEIGE + " geschickt." + (!DIENST_WEITER && !istOnline() ? " Antwort kommt erst, wenn Deine KI-Sitzung läuft." : ""), aktion});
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
  // Mit Rueckfrage: der Dienst startet die Assistent-Sitzung neu.
  function assistentNeustart() {
    hinweis("Assistent neu starten?", {text: "Ja, neu starten", tun: async () => {
      try {
        const r = await fetch("assistent", {method: "POST", headers: {"Content-Type": "application/json"}, body: "{}"});
        const d = await r.json().catch(() => ({}));
        hinweis(r.ok ? "Assistent startet, in etwa einer Minute ist er da." : (d.fehler || "Der Assistent ließ sich nicht starten."));
      } catch (err) { hinweis("Der Assistent ließ sich nicht starten."); }
    }});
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
    const namen = await inboxSpeichern(dateien);
    if (!namen.length) return;
    const liste = namen.slice(0, 5).join(", ") + (namen.length > 5 ? " und " + (namen.length - 5) + " weitere" : "");
    const ordner = INBOX_SERVER ? INBOX_DIENST : (cfg().inbox || "inbox");
    await inboxAnstossen(namen.length + (namen.length === 1 ? " Datei" : " Dateien") + " neu in „" + ordner + "“ (" + liste + ")");
  }
  async function inboxSpeichern(dateien) {
    if (!dateien.length) return [];
    const zuGross = dateien.find(d => d.size > INBOX_MAX);
    if (zuGross) { hinweis("„" + zuGross.name + "“ ist größer als 25 MB."); return []; }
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
        if (!dir) return [];
        for (const d of dateien) {
          const n = await freierName(dir, sichererName(d.name));
          const w = await (await dir.getFileHandle(n, {create: true})).createWritable();
          await w.write(d);
          await w.close();
          namen.push(n);
        }
      }
    } catch (e) { fehler(e); }
    return namen;
  }

  function kurzFenster(karte) {
    const c = cfg(), entwurfKey = "kurzEntwurf";
    const ta = el("textarea", {value: LS.get(entwurfKey, ""), autofocus: true, maxlength: String(KURZ_MAX),
      placeholder: "Kurze Nachricht an " + KI_ANZEIGE + " …", "aria-label": "Nachricht an " + KI_ANZEIGE});
    ta.addEventListener("input", () => LS.set(entwurfKey, ta.value));
    const karteE = karte && zustand.m.eintraege.find(x => x.id === karte);
    const senden = () => kurzSenden(ta.value, karte).then(r => { if (r) { ta.value = ""; LS.set(entwurfKey, ""); } });
    ta.addEventListener("keydown", (ev) => { if (ev.key === "Enter" && (ev.ctrlKey || ev.metaKey)) { ev.preventDefault(); senden(); } });
    const status = el("p", {class: "cstatus"});
    const liste = el("div", {class: "kurzliste"});
    const fuellen = () => {
      const k = cfg();
      const on = istOnline();
      status.replaceChildren(el("span", {class: "cpunkt" + (on ? " on" : "")}), on ? KI_ANZEIGE + " ist online (Herzschlag " + zeitKurz(k.online) + ")."
        : k.online ? KI_ANZEIGE + " ist offline, zuletzt " + zeitKurz(k.online) + "." : KI_ANZEIGE + " war noch nie verbunden. Einrichten über „" + KI_ANZEIGE + " einrichten (Prompt)“.");
      const eintraege = k.kurz.slice().reverse().slice(0, 30);
      liste.replaceChildren(...(eintraege.length ? eintraege.map(x => {
        const ref = x.karte && zustand.m.eintraege.find(e => e.id === x.karte);
        return el("div", {class: "kurz" + (x.ungelesen ? " ungelesen" : "")},
          el("div", {class: "kmeta"}, zeitKurz(x.t) + " · " + x.wer, ref ? el("button", {type: "button", class: "klink", text: "Karte: " + abk(ref.text, 40),
            onclick: () => detail(ref.id)}) : null),
          el("div", {class: "ktxt"}, mitLinks(x.text)),
          x.antworten.map(a => el("div", {class: "antwort"}, el("div", {class: "kmeta", text: KI_ANZEIGE + " · " + zeitKurz(a.t)}), el("div", {class: "ktxt"}, mitLinks(a.text)))),
          x.antworten.length ? null : el("div", {class: "kmeta warte", text: on ? "wartet auf " + KI_ANZEIGE + " …" : "noch keine Antwort"}),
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
        (INBOX_SERVER ? " auf Deinem PC" : " (beim ersten Mal wählst Du ihn aus)") + ", danach sagt die Maske " + KI_ANZEIGE + " Bescheid.", wahl);
      zone.addEventListener("dragover", (ev) => { ev.preventDefault(); zone.classList.add("drueber"); });
      zone.addEventListener("dragleave", () => zone.classList.remove("drueber"));
      zone.addEventListener("drop", (ev) => { ev.preventDefault(); zone.classList.remove("drueber"); inboxAblegen(ev.dataTransfer.files); });
      inbox.push(zone);
      if (INBOX_SERVER && INBOX_DIENST !== (c.inbox || "inbox")) inbox.push(el("p", {class: "hilfe", text: "Achtung: Der Dienst legt in „" + INBOX_DIENST +
        "“ ab, in der Einrichtung steht „" + (c.inbox || "inbox") + "“. Die Maske nennt " + KI_ANZEIGE + " den Ordner bei jedem Ablegen mit."}));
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
    ebeneZeigen(panel(karteE ? "An " + KI_ANZEIGE + " zu dieser Karte" : "Kurz an " + KI_ANZEIGE, inhalt));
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
      "4c. Wecker: Ganz unten steht „### Board-Maske: Stand und Gesehen“. Jede Zeile „^id JJJJ-MM-TT HH:MM prüfsumme Wer“ sagt, wer die Karte wann zuletzt geändert hat. Merke Dir die Uhrzeit Deines letzten Durchlaufs:",
      "   Karten mit späterer Zeit und einem Wer, der nicht Du bist, hat ein Mensch angefasst (Antwort, Status, Stern, Frist). Sieh sie zuerst an und reagiere, wenn sie Dich betreffen. Den Abschnitt selbst nie ändern, die Maske pflegt ihn.",
      "5. Nichts, was Geld kostet, etwas veröffentlicht oder Nachrichten an andere schickt, ohne Rückfrage: dafür eine Zeile „BRAUCHT NAME: Frage. Empfehlung: …“ an der passenden Aufgabe.",
      "",
      "Grenze: Die Maske zeigt „Claude online“, solange der Herzschlag höchstens " + ONLINE_MIN + " Minuten alt ist. Antworten gibt es nur, solange diese Sitzung läuft, mit bis zu 1 Minute Verzug.",
      "",
      promptText(),
    ].join("\n");
  }
  function claudePromptZeigen() {
    const text = claudePromptText();
    const pre = el("pre", {class: "prompt", translate: "no", text});
    const kopieren = el("button", {type: "button", class: "speichern", text: "Kopieren", onclick: async () => {
      try { await navigator.clipboard.writeText(text); hinweis("Prompt kopiert."); }
      catch (e) { const r = document.createRange(); r.selectNodeContents(pre); const s = getSelection(); s.removeAllRanges(); s.addRange(r); hinweis("Text ist markiert: jetzt Strg+C bzw. Kopieren."); }
    }});
    ebeneZeigen(panel(KI_ANZEIGE + " einrichten", [
      el("p", {class: "hilfe", text: "Für Claude Code auf Deinem Rechner, im Ordner der Board-Datei. Die Maske selbst baut keine Verbindung auf: " + KI_ANZEIGE + " liest und schreibt nur die Datei."}),
      el("p", {class: "hilfe grenze", text: GRENZE_TEXT}),
      pre, el("div", {class: "knoepfe"}, kopieren)]));
  }

  function claudeBanner() {
    const neu = ungelesen();
    if (!neu.length) return [];
    return neu.slice(0, 3).map(x => {
      const a = x.antworten[x.antworten.length - 1];
      const ref = x.karte && zustand.m.eintraege.find(e => e.id === x.karte);
      // Die ganze Antwort zeigen (nicht abgeschnitten); lange Antworten zunächst auf 4 Zeilen, mit „mehr“ aufklappbar.
      const lang = a.text.length > 200, antwort = el("div", {class: "bantwort" + (lang ? " eingeklappt" : "")}, mitLinks(a.text.trim()));
      const mehr = lang ? el("button", {type: "button", class: "bmehr", "aria-expanded": "false", text: "mehr",
        onclick: (ev) => { const zu = antwort.classList.toggle("eingeklappt"); ev.currentTarget.textContent = zu ? "mehr" : "weniger"; ev.currentTarget.setAttribute("aria-expanded", zu ? "false" : "true"); }}) : null;
      return el("div", {class: "banner claude"},
        el("div", {class: "btext"}, el("b", {text: KI_ANZEIGE + " antwortet"}), " auf „" + abk(x.text, 60) + "“:", antwort, mehr),
        el("button", {type: "button", text: "Gelesen", onclick: () => kurzGelesen(x.id)}),
        el("button", {type: "button", text: "Antworten", onclick: () => kurzFenster(x.karte)}),
        ref ? el("button", {type: "button", text: "Zur Karte", onclick: () => detail(ref.id)}) : null);
    }).concat(neu.length > 3 ? [el("div", {class: "banner claude"}, (neu.length - 3) + " weitere Antworten. ",
      el("button", {type: "button", text: "Alle zeigen", onclick: () => kurzFenster("")}))] : []);
  }
  $("claudeBtn").addEventListener("click", () => kurzFenster(""));

  // ------------------------------------------------------------------ Dateien
  function filterLeeren() {      // eine andere Datei beginnt ohne Suche und Filter der vorigen; "Neu" gilt nur beim (Neu-)Laden
    Object.assign(zustand, {chip: "", ansicht: "", projekt: "", aufwand: "", quest: -1, angefasst: "", suche: ""});
    $("suche").value = ""; $("suchx").hidden = true;
    if (zustand.m && Q) render();
  }
  async function vorWechsel() {
    if (!(await darfWeg())) return false;
    filterLeeren();
    return true;
  }
  async function darfWeg() {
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
      hinweis("Du arbeitest mit einer Kopie im Browser. Nach einer Änderung steht oben „Nicht gesichert: herunterladen“.");
    } catch (e) { fehler(e); }
  });

  async function anlegen() {
    if (!(await vorWechsel())) return;
    const c = {titel: "", namen: [], projekte: [], quests: [], prompt: ""};
    zustand.m = {kopf: [], eintraege: [], frei: {}, cfg: c, stand: BM.standLeer()};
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
        hinweis(Q.art === "handle" ? "Board angelegt: " + Q.name : "Board angelegt. Oben mit „Nicht gesichert: herunterladen“ bekommst Du die Datei.");
      } catch (e) { fehler(e); }
    };
    const feld = (t, x, hilfe) => [el("label", {text: t}), x, hilfe ? el("p", {class: "hilfe", text: hilfe}) : null];
    ebeneZeigen(panel("Neues Board", el("form", {class: "wahrt", onsubmit: (ev) => { ev.preventDefault(); los(); }},
      feld("Name des Boards", f.titel),
      feld("Namen (mit Komma getrennt)", f.namen, "Alle, die Aufgaben bekommen, auch Deine KI. Der erste Name bist Du."),
      feld("Projekte (mit Komma getrennt)", f.projekte, "Kleinbuchstaben ohne Leerzeichen. Später jederzeit änderbar."),
      el("p", {class: "hilfe", text: KANN_DATEI ? "Danach wählst Du, wo die Datei liegen soll." : "Dein Browser merkt sich das Board zuerst nur selbst. Als Datei bekommst Du es oben mit „Nicht gesichert: herunterladen“."}),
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
    filterLeeren();
    LS.set("einrichtungWeg", "");
    Q = null;
    zustand.m = null;
    await DB.del("quelle");
    await DB.del("kopie");      // nichts vom Board bleibt im Browser zurueck
    await DB.del("inbox");
    await DB.del("ordner");
    $("kopf").hidden = true;
    chatLeiste();
    $("suchzeile").hidden = true;
    $("spalten").hidden = true;
    $("start").hidden = false;
    document.title = "Board-Maske";
    startZeigen();
  }
  // Das Beispiel ist fuer den 29.11.2026 geschrieben. Alle Tage wandern mit, damit es immer wie von heute aussieht.
  function beispielHeute() {
    const plus = -BM.tageBis("2026-11-29", heute());
    const neu = (j, m, t) => { const d = new Date(j, m - 1, t + plus); return [d.getFullYear(), zwei(d.getMonth() + 1), zwei(d.getDate())]; };
    return BEISPIEL.replace(/\b(\d{4})-(\d\d)-(\d\d)\b/g, (_, j, m, t) => neu(+j, +m, +t).join("-"))
      .replace(/\b(\d\d)\.(\d\d)\.(\d{4})?(?!\d)/g, (_, t, m, j) => { const d = neu(+(j || 2026), +m, +t); return d[2] + "." + d[1] + "." + (j ? d[0] : ""); });
  }
  async function beispiel() {
    if (!(await vorWechsel())) return;
    await DB.set("kopie", {name: "beispiel.md", text: beispielHeute(), ungesichert: false, beispiel: true});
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
  // Suche springt auf den Reiter mit Treffern und klappt eingeklappte Abschnitte auf
  // Titel antippen laedt die Datei neu (wie im Original)
  // Titel und Zurück wirken wie F5 (Seite ganz neu laden), wo Neuladen nichts verliert (Board-Dienst).
  const wieF5 = () => Q && Q.art === "server" && !Q.beispiel;
  $("titel").addEventListener("click", () => { if (wieF5()) location.reload(); else if (Q && zustand.m) neuLesen(); });
  // das X zum Leeren steht, sobald Text im Feld ist, immer da (auch ohne Fokus, auch am Handy)
  const suchXZeigen = () => { $("suchx").hidden = !$("suche").value; };
  $("suchx").addEventListener("click", () => {
    $("suche").value = ""; zustand.suche = ""; suchXZeigen(); render(); $("suche").focus();
  });
  $("suche").addEventListener("input", () => {
    zustand.suche = $("suche").value; suchXZeigen();
    if (zustand.suche.trim()) { zustand.ansicht = ""; if (NUR_TEIL.includes(zustand.chip)) zustand.chip = ""; }   // Suche geht immer ueber alle Karten
    renderLeisten(); renderSpalten();
  });
  $("oeffnenBtn").addEventListener("click", oeffnen);
  $("anlegenBtn").addEventListener("click", anlegen);
  $("beispielBtn").addEventListener("click", beispiel);
  $("neuBtn").addEventListener("click", () => formular(null));

  document.addEventListener("keydown", (ev) => {
    const inFeld = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement && document.activeElement.tagName);
    if (ev.key === "Escape") {
      if (!$("menu").hidden) menuZu();
      else if (!$("ebene").hidden) ebeneVerlassen();
      else if ($("suche").value) { $("suche").value = ""; zustand.suche = ""; suchXZeigen(); render(); }
      else if (inFeld) document.activeElement.blur();
      return;
    }
    if (inFeld || ev.ctrlKey || ev.metaKey || ev.altKey || !zustand.m || !$("ebene").hidden) return;
    if (ev.key === "/") { ev.preventDefault(); (claudeAn() ? $("chatText") : $("suche")).focus(); }
    else if (ev.key === "n") { ev.preventDefault(); formular(null); }
  });

  // ------------------------------------------------------------------ Start
  async function startZeigen() {
    for (const w of document.querySelectorAll(".sprachwahl")) w.replaceWith(spracheWahl());
    if (location.protocol === "file:") for (const x of document.querySelectorAll(".nuronline")) x.hidden = true;    // im entpackten ZIP gibt es kein ZIP
    const fd = KANN_DATEI
      ? "Dein Browser kann die Datei direkt speichern: sie bleibt, wo sie ist, und jede Änderung landet sofort darin."
      : "Dein Browser kann Dateien nicht direkt zurückschreiben (z. B. Firefox, Safari oder Chrome auf dem Handy). Die Maske arbeitet dann mit einer Kopie im Browser. Nach jeder Änderung lädst Du sie oben mit einem Knopf als Datei herunter. Direkt speichern geht in Chrome oder Edge am PC.";
    $("faehigkeit").textContent = fd;
    for (const x of document.querySelectorAll("[data-sprache=en] .faehigkeit")) x.textContent = (WB.en && WB.en.texte && WB.en.texte[fd]) || "";
    const box = $("weiterBox");
    box.hidden = true;
    box.replaceChildren();
    // Die Startseite steht im HTML auf hidden: beim Neuladen mit gemerkter Datei kommt direkt das Board,
    // die Startseite nur, wenn keine Datei mehr da ist, der Zugriff erst erlaubt werden muss oder das Laden scheitert.
    const startAn = () => { $("start").hidden = false; };
    const q = await DB.get("quelle");
    if (!q) { startAn(); return; }
    if (q.art === "kopie") {
      const k = await DB.get("kopie");
      if (!k) { startAn(); return; }
      Q = {art: "kopie", name: k.name, ungesichert: !!k.ungesichert, beispiel: !!k.beispiel};
      try { await laden(); } catch (e) { startAn(); fehler(e); }
      return;
    }
    if (q.art === "handle" && q.handle) {
      const h = q.handle;
      let r = "prompt";
      try { r = await h.queryPermission({mode: "readwrite"}); } catch (e) { /* alter Browser */ }
      if (r === "granted") { Q = {art: "handle", handle: h, name: h.name}; zustand.recht = true; try { await laden(); } catch (e) { startAn(); fehler(e); } return; }
      startAn();
      box.append(el("button", {type: "button", class: "gross", text: "Weiter mit „" + h.name + "“", onclick: async () => {
        try {
          if ((await h.requestPermission({mode: "readwrite"})) !== "granted") { hinweis("Ohne Erlaubnis kann ich die Datei nicht lesen."); return; }
          Q = {art: "handle", handle: h, name: h.name};
          zustand.recht = true;
          await laden();
        } catch (e) { fehler(e); }
      }}));
      box.hidden = false;
      return;
    }
    startAn();   // gemerkte Quelle ohne nutzbaren Griff
  }

  // Beim (Neu-)Laden steht die Leiste auf "Neu". Weiss die Quelle noch nicht, was neu ist
  // (erster Besuch, kein Name), beginnt die Seite mit "Alle" (zeigeBoard). "‹ Liste" laedt neu und merkt sich die Ansicht einmalig.
  function ansichtMerken() {
    try { sessionStorage.setItem("bm.zurueck", JSON.stringify({chip: zustand.chip, ansicht: zustand.ansicht})); } catch (e) { /* gesperrt */ }
  }
  function startAnsicht() {
    let merk = null;
    try { merk = JSON.parse(sessionStorage.getItem("bm.zurueck")); sessionStorage.removeItem("bm.zurueck"); } catch (e) { /* gesperrt */ }
    if (merk) { zustand.chip = merk.chip || ""; zustand.ansicht = merk.ansicht || ""; }
    else { zustand.chip = "neu"; startNeu = true; }
  }
  // Anker fuehren an ihr Ziel: #fuer-dich, #jetzt (im alten Board "Laeuft", hier "KI arbeitet"), #^id oder #id = diese Karte.
  // Danach faellt der Anker aus der Adresse, damit das naechste Neuladen wieder bei "Neu" steht.
  function ankerFolgen() {
    let h = location.hash.slice(1);
    try { h = decodeURIComponent(h); } catch (e) { /* kaputter Anker bleibt wie er ist */ }
    if (!h || !zustand.m) return;
    const chipZiel = h === "fuer-dich" ? "fuer" : h === "jetzt" ? "ki" : null;
    const karte = chipZiel === null ? zustand.m.eintraege.find(e => e.id === h.replace(/^\^/, "")) : null;
    if (chipZiel === null && !karte && !/^\^[0-9a-z]{4,12}$/.test(h)) return;
    try { history.replaceState(history.state, "", location.pathname + location.search); } catch (e) { /* file:// */ }
    if (karte) { detail(karte.id); return; }
    if (chipZiel === null) { hinweis("Die Aufgabe " + h + " steht nicht mehr in der Datei."); return; }
    ebeneWeg();
    $("suche").value = ""; zustand.suche = ""; suchXZeigen();
    zustand.projekt = ""; zustand.aufwand = ""; zustand.quest = -1;
    zeige("", chipZiel);
  }
  window.addEventListener("hashchange", ankerFolgen);

  spracheAnwenden();
  uebBeob.observe(document.body, {childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: UEB_ATTR});
  (async () => {
    if (!SERVER && location.hash === "#beispiel") { await beispiel(); return; }
    startAnsicht();
    if (SERVER) {
      Q = {art: "server", name: dienstAngabe("board-datei") || "board.md"};
      // Antwortet das Board beim ersten Laden nicht (Rechner ausgelastet, Dienst startet gerade), weiter versuchen
      for (let warten = null; ; ) {
        try { await laden(); if (warten) warten.remove(); break; } catch (e) {
          if (!e.ausfall || zustand.m) { if (warten) warten.remove(); $("start").hidden = false; fehler(e); return; }
          console.warn(e);
          if (!warten) $("haupt").prepend(warten = el("p", {class: "leer", id: "wartetAufBoard", role: "status", text: "Das Board antwortet gerade nicht. Ich versuche es weiter."}));
          await new Promise(ok => setTimeout(ok, 3000));
        }
      }
    } else await startZeigen();
    ankerFolgen();
  })();
})();
