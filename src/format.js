// Board-Maske: Lesen und Schreiben des Board-Formats (Markdown). Reine Funktionen ohne Browser-Zugriff,
// damit sie auch unter Node getestet werden koennen (test/rundlauf.js). Vorbild: aufgaben_server.py (lesen, schreiben,
// normalisieren, abhaken, verschieben). Lizenz MIT.
"use strict";
const BM = (() => {
  const STATUS = ["Offen", "Wartet auf", "Zurückgestellt", "Erledigt", "Verworfen"];
  const KEIN_FOKUS = new Set(["Erledigt", "Verworfen", "Zurückgestellt"]);
  const ZU = (s) => s === "Erledigt" || s === "Verworfen";
  const AUFWAND = ["u5m", "u30m", "u2h", "ab2h"];
  const FOKUS_MAX = 5;
  const TITEL_LANG = 90, TITEL_SCHNITT = 70;
  const BESCHR = "Beschreibung:";
  const ZEILE_RE = /^- \[( |x|X|-)\] (.*)$/;
  const KOPF_RE = /^## (.+?)\s*$/;
  const DATUM_RE = /^(ab|frist|seit|erledigt|verworfen|zuletzt|fokus):(\d{4}-\d{2}-\d{2})$/;
  const ISO_RE = /^\d{4}-\d{2}-\d{2}$/;
  const ALLE_RE = /^\d{1,3}[twmj]$/;
  const PROJ_RE = /^#([a-zäöüß][a-z0-9äöüß_-]*)$/i;
  const ID_RE = /^\^[0-9a-z]{4,12}$/;
  const DATUM_FELD = {erledigt: "erledigt_am", verworfen: "verworfen_am"};

  function leer(status) {
    return {id: "", text: "", projekt: "", wer: "", allein: false, ab: "", frist: "", seit: "", erledigt_am: "",
      verworfen_am: "", alle: "", aufwand: "", zuletzt: "", fokus: "", beschreibung: "", notiz: "", status: status || "Offen"};
  }

  // Zeilen wie Pythons str.splitlines(): ein abschliessender Umbruch erzeugt keine leere Zeile.
  const UMBRUCH_RE = /\r\n|[\n\r\v\f\x1c\x1d\x1e\x85\u2028\u2029]/;   // alles, was ein Editor als Zeilenende sehen kann
  function zeilen(text) {
    const z = text.split(UMBRUCH_RE);
    if (z.length && z[z.length - 1] === "") z.pop();
    return z;
  }

  function liste(v) {
    return v.split(/[,;]/).map(s => s.trim().replace(/^[#@]/, "").replace(/\.$/, "").trim()).filter(Boolean);
  }

  // Einrichtung im Kopf: "Namen: ...", "Projekte: ..." (auch als "> Projekte: ..." oder fett) und "### Prompt".
  // "Sprache: de" (Jonas 21.12.2026, ^dd770f): Sprache der Oberflaeche reist mit der Datei; die eigene Wahl im Menue gewinnt.
  const CFG_RE = /^(>\s*)?(?:[-*]\s+)?\**(Namen|Projekte|Sprache)\**\s*:\**\s*(.*)$/i;
  const PROMPT_RE = /^###\s+Prompt\b/i;
  // Claude-Anbindung (optional, Standard aus): "Claude: an", "Inbox: ordner", Herzschlag "Claude online: JJJJ-MM-TT HH:MM"
  // (schreibt die eigene Claude-Sitzung) und der Abschnitt "### An Claude" mit den Kurznachrichten.
  const CL_RE = /^(>\s*)?\**(Claude online|Claude|Inbox)\**\s*:\**\s*(.*)$/i;
  const CL_WERT_RE = /^(an|ja|on|yes|aus|nein|off|no)$/i, CL_AN_RE = /^(an|ja|on|yes)$/i;
  const KURZ_KOPF = "### An Claude";
  const KURZ_KOPF_RE = /^###\s+An Claude\s*$/i;
  const ZEIT = "\\d{4}-\\d{2}-\\d{2} \\d{2}:\\d{2}";
  const ZEIT_RE = new RegExp("^" + ZEIT + "$");
  const KURZ_RE = new RegExp("^- (" + ZEIT + ") ([^:]{1,40}): (.*?)(?: karte:\\^?([0-9a-z]{4,12}))? \\^(k[0-9a-f]{6})\\s*$");
  const ANTW_RE = new RegExp("^\\s+Claude (" + ZEIT + "):\\s?(.*)$");
  const GEL_RE = new RegExp("^\\s+gelesen (" + ZEIT + ")\\s*$");
  const KURZ_ID_RE = /^k[0-9a-f]{6}$/;
  // Quests (E2, 30.11.2026): hoechstens drei Ziele im Kopf, je eine Zeile "Quest: Name (projekt1, projekt2)".
  // Eine Karte gehoert ueber ihr Projekt zur Quest.
  const QUEST_RE = /^(>\s*)?\**Quest\**\s*:\**\s*(.*?)\s*\(([^()]*)\)\s*$/i;
  const QUEST_MAX = 3;
  function kopfLesen(kopf) {
    const k = {titel: "", namen: [], projekte: [], sprache: "", quests: [], prompt: "", claude: false, inbox: "", online: "", kurz: []};
    let imPrompt = false, imKurz = false;
    const pl = [], kl = [];
    for (const z of kopf) {
      if (/^#{1,6}\s/.test(z)) {
        imPrompt = PROMPT_RE.test(z);
        imKurz = !imPrompt && KURZ_KOPF_RE.test(z);
        if (imPrompt || imKurz) continue;
        const h1 = /^#\s+(.+)$/.exec(z);
        if (h1 && !k.titel) k.titel = h1[1].trim();
        continue;
      }
      if (imPrompt) { pl.push(z); continue; }
      if (imKurz) { kl.push(z); continue; }
      const q = QUEST_RE.exec(z);
      if (q) {
        const name = einzeilig(q[2].replace(/\*\*/g, ""));
        if (name && k.quests.length < QUEST_MAX) k.quests.push({name, projekte: liste(q[3]).map(p => p.toLowerCase())});
        continue;
      }
      const m = CFG_RE.exec(z);
      if (m) {
        const v = liste(m[3].replace(/\*\*/g, ""));
        const art = m[2].toLowerCase();
        if (art === "namen") k.namen = v;
        else if (art === "sprache") k.sprache = (v[0] || "").toLowerCase();
        else k.projekte = v.map(p => p.toLowerCase());
        continue;
      }
      const c = CL_RE.exec(z);
      if (c) {
        const art = c[2].toLowerCase(), wert = c[3].replace(/\*\*/g, "").trim();
        if (art === "claude") { if (CL_WERT_RE.test(wert)) k.claude = CL_AN_RE.test(wert); }
        else if (art === "inbox") k.inbox = wert;
        else if (ZEIT_RE.test(wert)) k.online = wert;
      }
    }
    while (pl.length && !pl[0].trim()) pl.shift();
    while (pl.length && !pl[pl.length - 1].trim()) pl.pop();
    k.prompt = pl.join("\n");
    k.kurz = kurzLesen(kl);
    return k;
  }

  // Kurznachrichten: "- JJJJ-MM-TT HH:MM Name: Text [karte:id] ^kxxxxxx", darunter eingerueckt die Antworten
  // "Claude JJJJ-MM-TT HH:MM: ..." (Folgezeilen eingerueckt) und "gelesen JJJJ-MM-TT HH:MM" (setzt die Maske).
  // Ungelesen: eine Antwort steht nach der letzten gelesen-Zeile oder ist juenger als sie.
  function kurzLesen(z) {
    const liste = [];
    let e = null, a = null;
    for (const s of z) {
      let m;
      if ((m = KURZ_RE.exec(s))) {
        e = {id: m[5], t: m[1], wer: m[2].trim(), text: m[3].trim(), karte: m[4] || "", antworten: [], gelesen: "", neu: false};
        liste.push(e); a = null; continue;
      }
      if (!s.trim()) { a = null; continue; }
      if (!e) continue;
      if (!/^\s/.test(s)) { e = null; a = null; continue; }
      if ((m = ANTW_RE.exec(s))) { a = {t: m[1], text: m[2].trim()}; e.antworten.push(a); e.neu = true; continue; }
      if ((m = GEL_RE.exec(s))) { if (m[1] > e.gelesen) e.gelesen = m[1]; e.neu = false; a = null; continue; }
      if (a) a.text += (a.text ? "\n" : "") + s.trim();
    }
    for (const x of liste) {
      const letzte = x.antworten.reduce((m, a) => a.t > m ? a.t : m, "");
      x.ungelesen = !!x.antworten.length && (x.neu || letzte > x.gelesen);
      delete x.neu;
    }
    return liste;
  }
  function kurzBereich(z) {
    const i = z.findIndex(s => KURZ_KOPF_RE.test(s));
    if (i < 0) return null;
    let ende = i + 1;
    while (ende < z.length && !/^#{1,6}\s/.test(z[ende])) ende++;
    return [i, ende];
  }
  // Neue Kurznachricht ans Ende des Abschnitts (legt ihn bei Bedarf an). Gibt den neuen Kopf zurueck.
  function kurzNeu(kopf, n) {
    const z = kopf.slice();
    const text = einzeilig(n.text).replace(/\s+\^k[0-9a-f]{6}$/, "").replace(/(^|\s)karte:(\^?[0-9a-z]{4,12})$/i, "$1karte: $2");
    const wer = einzeilig(n.wer || "").replace(/:/g, "").slice(0, 40).trim() || "Board";
    const zeile = "- " + n.t + " " + wer + ": " + (text || "(leer)") + (n.karte ? " karte:" + n.karte : "") + " ^" + n.id;
    let b = kurzBereich(z);
    if (!b) {
      while (z.length && !z[z.length - 1].trim()) z.pop();
      z.push("", KURZ_KOPF);
      b = [z.length - 1, z.length];
    }
    let pos = b[1];
    while (pos > b[0] + 1 && !z[pos - 1].trim()) pos--;
    z.splice(pos, 0, zeile);
    return z;
  }
  // Als gelesen markieren: "  gelesen ZEIT" ans Ende des Eintrags (alte gelesen-Zeilen weg). null, wenn es ihn nicht gibt.
  function kurzGelesen(kopf, id, zeit) {
    const z = kopf.slice(), b = kurzBereich(z);
    if (!b) return null;
    let i = -1;
    for (let k = b[0] + 1; k < b[1]; k++) { const m = KURZ_RE.exec(z[k]); if (m && m[5] === id) { i = k; break; } }
    if (i < 0) return null;
    let letzte = i;   // letzte eingerueckte Zeile des Eintrags; Leerzeilen beenden ihn nicht (wie in kurzLesen)
    for (let k = i + 1; k < b[1]; k++) { if (!z[k].trim()) continue; if (!/^\s/.test(z[k])) break; letzte = k; }
    for (let k = letzte; k > i; k--) if (GEL_RE.test(z[k])) { z.splice(k, 1); letzte--; }
    z.splice(letzte + 1, 0, "  gelesen " + zeit);
    return z;
  }

  // Schreibt Titel, Namen, Projekte, Claude-Schalter und Prompt in den Kopf; alles andere im Kopf bleibt unberuehrt.
  // Neue Zeilen kommen vor den ersten ###-Abschnitt (z. B. "### An Claude"), damit sie nicht in einen Abschnitt rutschen.
  function kopfSchreiben(kopf, cfg) {
    const vorher = kopfLesen(kopf);
    let z = kopf.slice();
    if (!z.some(s => s.trim())) z = [];
    const titel = (cfg.titel || "").trim() || "Board";
    const h1 = z.findIndex(s => /^#\s+/.test(s));
    if (h1 >= 0) z[h1] = "# " + titel; else z.unshift("# " + titel, "");
    // Prompt-Abschnitt herausnehmen (wird am Ende neu geschrieben)
    const pi = z.findIndex(s => PROMPT_RE.test(s));
    if (pi >= 0) {
      let ende = pi + 1;
      while (ende < z.length && !/^#{1,6}\s/.test(z[ende])) ende++;
      z.splice(pi, ende - pi);
    }
    const istCfg = (s) => CFG_RE.test(s) || CL_RE.test(s) || QUEST_RE.test(s);
    const setze = (re, wort, wert, neuNoetig, passt) => {
      const i = z.findIndex(s => { const m = re.exec(s); return m && m[2].toLowerCase() === wort.toLowerCase() && (!passt || passt(m[3].replace(/\*\*/g, "").trim())); });
      const zeile = wort + ": " + wert;
      if (i >= 0) { const m = re.exec(z[i]); z[i] = (m[1] ? "> " : "") + zeile; return; }
      if (!neuNoetig) return;
      const abschnitt = z.findIndex(s => /^###\s/.test(s));
      let pos = abschnitt >= 0 ? abschnitt : z.length;
      while (pos > 0 && !z[pos - 1].trim()) pos--;
      if (pos > 0 && !istCfg(z[pos - 1])) { z.splice(pos, 0, ""); pos++; }
      z.splice(pos, 0, zeile);
      if (pos + 1 < z.length && z[pos + 1].trim()) z.splice(pos + 1, 0, "");
    };
    setze(CFG_RE, "Namen", (cfg.namen || []).join(", "), (cfg.namen || []).length > 0);
    setze(CFG_RE, "Projekte", (cfg.projekte || []).join(", "), (cfg.projekte || []).length > 0);
    if (cfg.claude !== undefined && !!cfg.claude !== vorher.claude) setze(CL_RE, "Claude", cfg.claude ? "an" : "aus", true, w => CL_WERT_RE.test(w));
    if (cfg.claude && (einzeilig(cfg.inbox) || "inbox") !== vorher.inbox) setze(CL_RE, "Inbox", einzeilig(cfg.inbox) || "inbox", true);
    if (cfg.quests !== undefined) {           // Quests: alte Zeilen raus, neue an ihre Stelle oder hinter die Projekte-Zeile
      const qz = cfg.quests.filter(q => einzeilig(q.name)).slice(0, QUEST_MAX)
        .map(q => "Quest: " + einzeilig(q.name).replace(/[()]/g, "") + " (" + (q.projekte || []).join(", ") + ")");
      const erste = z.findIndex(s => QUEST_RE.test(s)), alt = z.filter(s => QUEST_RE.test(s));
      if (qz.join("\n") !== alt.join("\n")) {
        z = z.filter(s => !QUEST_RE.test(s));
        let pos = erste >= 0 ? Math.min(erste, z.length) : -1;
        if (pos < 0) { const pr = z.findIndex(s => { const m = CFG_RE.exec(s); return m && m[2].toLowerCase() === "projekte"; }); pos = pr >= 0 ? pr + 1 : -1; }
        if (pos < 0) {
          const abschnitt = z.findIndex(s => /^###\s/.test(s));
          pos = abschnitt >= 0 ? abschnitt : z.length;
          while (pos > 0 && !z[pos - 1].trim()) pos--;
          if (qz.length && pos > 0 && !istCfg(z[pos - 1])) { z.splice(pos, 0, ""); pos++; }
          if (qz.length && pos < z.length && z[pos].trim()) z.splice(pos, 0, "");
        }
        z.splice(pos, 0, ...qz);
      }
    }
    while (z.length && !z[z.length - 1].trim()) z.pop();
    const prompt = (cfg.prompt || "").split(UMBRUCH_RE)
      .map(s => /^#/.test(s) || ZEILE_RE.test(s) ? " " + s : s);   // darf keinen Abschnitt und keine Aufgabe erzeugen
    while (prompt.length && !prompt[prompt.length - 1].trim()) prompt.pop();
    if (prompt.some(s => s.trim())) z.push("", "### Prompt", ...prompt);
    return z;
  }

  // Projekt: das letzte #wort aus der Projektliste im Kopf (ohne Liste: das letzte #wort). Wer: das letzte @wort.
  // Alle anderen #- und @-Woerter bleiben Teil des Titels, damit beim Zurueckschreiben nichts verloren geht.
  function eintragAus(rest, status, projekte) {
    const e = leer(status), text = [], toks = rest.split(/\s+/).filter(Boolean);
    const istProj = (t) => { const m = PROJ_RE.exec(t); return !!m && (!projekte || projekte.has(m[1].toLowerCase())); };
    let pi = -1, wi = -1;
    toks.forEach((t, i) => { if (istProj(t)) pi = i; else if (t[0] === "@" && t.length > 1) wi = i; });
    for (const [i, t] of toks.entries()) {
      let m;
      if (t.toLowerCase() === "allein:ja") e.allein = true;
      else if (ID_RE.test(t)) e.id = t.slice(1);
      else if (i === pi) e.projekt = t.slice(1).toLowerCase();
      else if (i === wi) e.wer = t.slice(1).replace(/_/g, " ");
      else if (t.startsWith("alle:") && ALLE_RE.test(t.slice(5))) e.alle = t.slice(5);
      else if (t.startsWith("aufwand:") && AUFWAND.includes(t.slice(8))) e.aufwand = t.slice(8);
      else if ((m = DATUM_RE.exec(t))) e[DATUM_FELD[m[1]] || m[1]] = m[2];
      else text.push(t);
    }
    e.text = text.join(" ");
    return e;
  }

  // projekteVorgabe nur fuer Tests (Abgleich mit dem Original), sonst gilt die Liste im Kopf.
  function lesen(text, projekteVorgabe) {
    const kopf = [], eintraege = [], frei = {};
    STATUS.forEach(s => { frei[s] = []; });
    let aktuell = null, letzte = null, cfg = null, projekte = null;
    for (const z of zeilen(text)) {
      const m = KOPF_RE.exec(z);
      if (m && STATUS.includes(m[1])) {
        if (!cfg) { cfg = kopfLesen(kopf); projekte = projekteVorgabe ? new Set(projekteVorgabe) : cfg.projekte.length ? new Set(cfg.projekte) : null; }
        aktuell = m[1]; letzte = null; continue;
      }
      if (aktuell === null) { kopf.push(z); continue; }
      const mz = ZEILE_RE.exec(z);
      if (mz) {
        const e = eintragAus(mz[2], aktuell, projekte);
        if ("xX".includes(mz[1]) && aktuell !== "Erledigt") e.status = "Erledigt";
        else if (mz[1] === "-" && aktuell !== "Verworfen") e.status = "Verworfen";
        eintraege.push(e);
        letzte = e;
      } else if (letzte && (z[0] === " " || z[0] === "\t") && z.trim()) {
        let s = z.trim();
        if (s.startsWith(BESCHR)) {
          s = s.slice(BESCHR.length).trim();
          letzte.beschreibung += (letzte.beschreibung ? "\n" : "") + s;
        } else letzte.notiz += (letzte.notiz ? "\n" : "") + s;
      } else if (z.trim()) { frei[aktuell].push(z); letzte = null; }
    }
    return {kopf, eintraege, frei, cfg: cfg || kopfLesen(kopf), crlf: /\r\n/.test(text.slice(0, 4000)), stand: standLesen(frei)};
  }

  // Stand und Gesehen (E5, 30.11.2026, Jonas: "geraeteuebergreifend, nicht je Geraet"). Ein eigener Abschnitt am Ende
  // der Board-Datei, den nur die Maske pflegt; damit gilt er auf jedem Geraet und in jeder Quelle (Datei, Kopie, PC-Dienst):
  //   ### Board-Maske: Stand und Gesehen (nicht bearbeiten)
  //   ^id JJJJ-MM-TT HH:MM pruefsumme Wer          letzte Aenderung je Karte (Wer "Datei" = von aussen geaendert)
  //   Gesehen Name: ab JJJJ-MM-TT HH:MM blick JJJJ-MM-TT HH:MM id=pruefsumme ...
  // "ab" ist das Ende des vorigen Besuchs, "blick" der letzte Blick, die Paare halten einzeln geoeffnete Karten fest.
  // Fuer den Server und andere Leser sind das freie Zeilen im letzten Abschnitt; sie bleiben dort stehen.
  const STAND_KOPF = "### Board-Maske: Stand und Gesehen (nicht bearbeiten)";
  const STAND_KOPF_RE = /^###\s+Board-Maske:\s+Stand\b/i;
  const STAND_RE = new RegExp("^\\^([0-9a-z]{4,12}) (" + ZEIT + ") ([0-9a-f]{8}) (\\S{1,40})\\s*$");
  const GES_RE = new RegExp("^Gesehen ([^:]{1,40}): ab (" + ZEIT + ") blick (" + ZEIT + ")((?: [0-9a-z]{4,12}=[0-9a-f]{8})*)\\s*$");
  function standLeer() { return {da: false, karten: new Map(), gesehen: new Map()}; }
  function standLesen(frei) {
    const st = standLeer();
    for (const s of STATUS) {
      const f = frei[s] || [], i = f.findIndex(z => STAND_KOPF_RE.test(z));
      if (i < 0) continue;
      st.da = true;
      const rest = [];
      for (const z of f.slice(i + 1)) {
        let m;
        if ((m = STAND_RE.exec(z))) st.karten.set(m[1], {t: m[2], h: m[3], wer: m[4]});
        else if ((m = GES_RE.exec(z))) {
          const karten = new Map();
          for (const p of m[4].trim().split(" ").filter(Boolean)) { const [id, h] = p.split("="); karten.set(id, h); }
          st.gesehen.set(m[1].trim(), {ab: m[2], blick: m[3], karten});
        } else if (!/^Gesehen /.test(z)) rest.push(z);   // fremde Zeile im Abschnitt: bleibt erhalten, rutscht davor
      }
      frei[s] = f.slice(0, i).concat(rest);
    }
    return st;
  }
  function standZeilen(st) {
    if (!st || !st.da) return [];
    const z = [STAND_KOPF];   // ohne Leerzeile davor: so schreibt es auch das Python-Original
    for (const [id, k] of st.karten) z.push("^" + id + " " + k.t + " " + k.h + " " + k.wer);
    for (const [name, g] of st.gesehen)
      z.push("Gesehen " + name + ": ab " + g.ab + " blick " + g.blick + [...g.karten].map(([id, h]) => " " + id + "=" + h).join(""));
    return z;
  }
  const werWort = (w) => einzeilig(w).replace(/[\s:()]/g, "_").slice(0, 40) || "Datei";
  // Pruefsumme einer Karte (FNV-1a, 32 Bit): Status, Zeile, Beschreibung und Notiz
  function pruefsumme(e) {
    const s = e.status + "\n" + zeileAus(e) + "\n" + (e.beschreibung || "") + "\n" + (e.notiz || "");
    let h = 0x811c9dc5;
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
    return h.toString(16).padStart(8, "0");
  }
  // Juengster Tag, an dem eine Karte sichtbar angefasst wurde: Felder und Datumsangaben der Notiz (TT.MM. ohne Jahr
  // gilt im laufenden Jahr, liegt es in der Zukunft, im Vorjahr). Zukuenftige Termine zaehlen nicht. Grundlage fuer
  // Karten ohne Eintrag im Stand-Abschnitt.
  function letzterTag(e, heuteIso) {
    let best = "";
    const nimm = (iso) => { if (ISO_RE.test(iso) && iso <= heuteIso && iso > best) best = iso; };
    for (const k of ["seit", "zuletzt", "fokus", "erledigt_am", "verworfen_am"]) if (e[k]) nimm(e[k]);
    const j = Number(heuteIso.slice(0, 4)), p2 = (x) => String(x).padStart(2, "0");
    for (const m of (e.notiz || "").matchAll(/(?:^|[\s(])(\d{1,2})\.(\d{1,2})\.(\d{4})?(?![\d.])/g)) {
      const t = Number(m[1]), mo = Number(m[2]);
      if (t < 1 || t > 31 || mo < 1 || mo > 12) continue;
      let iso = (m[3] || j) + "-" + p2(mo) + "-" + p2(t);
      if (!m[3] && iso > heuteIso) iso = (j - 1) + "-" + p2(mo) + "-" + p2(t);
      nimm(iso);
    }
    return best || heuteIso;
  }
  // Stand nachziehen: jede Karte mit neuer Pruefsumme bekommt Zeit und Wer. Beim ersten Mal (kein Abschnitt) gilt der
  // Bestand als Grundlage (angelegt/erledigt um 00:00, Wer "Datei"). Abgeschlossene Karten aelter als 30 Tage fallen raus.
  // zeitVon(id, h) darf eine frueher bemerkte Zeit liefern. Gibt true zurueck, wenn sich etwas geaendert hat.
  function standPflegen(m, wer, zeit, zeitVon) {
    if (!m.stand) m.stand = standLeer();
    const st = m.stand, erst = !st.da, neu = new Map();
    const grenze = datumZuIso(new Date(isoZuDatum(zeit.slice(0, 10)).getTime() - 30 * 864e5));
    let anders = erst;
    for (const e of m.eintraege) {
      const zu = e.status === "Erledigt" ? e.erledigt_am : e.status === "Verworfen" ? e.verworfen_am : "";
      if (zu && zu < grenze) continue;
      const h = pruefsumme(e), alt = st.karten.get(e.id);
      if (alt && alt.h === h) { neu.set(e.id, alt); continue; }
      anders = true;
      if (erst) neu.set(e.id, {t: (zu || letzterTag(e, zeit.slice(0, 10))) + " 00:00", h, wer: "Datei"});
      else neu.set(e.id, {t: (zeitVon && zeitVon(e.id, h)) || zeit, h, wer: werWort(wer)});
    }
    if (neu.size !== st.karten.size) anders = true;
    st.karten = neu;
    st.da = true;
    for (const g of st.gesehen.values())      // Gesehen-Paare, die nicht mehr zur Karte passen, sind ueberholt
      for (const [id, h] of g.karten) { const k = neu.get(id); if (!k || k.h !== h || k.t <= g.ab) g.karten.delete(id); }
    return anders;
  }

  function zeileAus(e) {
    const t = [e.text.trim() || "(ohne Text)"];
    if (e.projekt) t.push("#" + e.projekt);
    if (e.wer) t.push("@" + e.wer.trim().replace(/ /g, "_"));
    if (e.allein) t.push("allein:ja");
    if (e.alle) t.push("alle:" + e.alle);
    if (e.aufwand) t.push("aufwand:" + e.aufwand);
    for (const k of ["ab", "frist", "seit", "zuletzt", "fokus"]) if (e[k]) t.push(k + ":" + e[k]);
    if (e.erledigt_am) t.push("erledigt:" + e.erledigt_am);
    if (e.verworfen_am) t.push("verworfen:" + e.verworfen_am);
    t.push("^" + e.id);
    const box = {"Erledigt": "x", "Verworfen": "-"}[e.status] || " ";
    return "- [" + box + "] " + t.join(" ");
  }

  function schreiben(m) {
    const z = m.kopf.slice();
    while (z.length && !z[z.length - 1].trim()) z.pop();
    for (const s of STATUS) {
      z.push("", "## " + s);
      for (const e of m.eintraege) {
        if (e.status !== s) continue;
        z.push(zeileAus(e));
        for (const b of (e.beschreibung || "").split("\n")) if (b.trim()) z.push("  " + BESCHR + " " + b);
        for (const n of (e.notiz || "").split("\n")) if (n.trim()) z.push("  " + (n.trim().startsWith(BESCHR) ? "(Notiz) " + n.trim() : n));
      }
      z.push(...(m.frei[s] || []));
    }
    z.push(...standZeilen(m.stand));
    return z.join(m.crlf ? "\r\n" : "\n") + (m.crlf ? "\r\n" : "\n");
  }

  function neueId(belegt, zufall) {
    for (;;) {
      const b = zufall(3);
      const k = Array.from(b, x => x.toString(16).padStart(2, "0")).join("");
      if (!belegt.has(k)) return k;
    }
  }

  // Wie normalisieren() im Server: fehlende oder doppelte IDs, Erledigt-/Verworfen-Datum, Stern weg bei Abgeschlossenem.
  function normalisieren(m, heute, zufall) {
    let geaendert = false;
    const alle = new Set(m.eintraege.filter(e => e.id).map(e => e.id)), gesehen = new Set();
    for (const e of m.eintraege) {
      if (!e.id || gesehen.has(e.id)) {
        e.id = neueId(new Set([...alle, ...gesehen]), zufall);
        geaendert = true;
      }
      gesehen.add(e.id);
      if (e.status === "Erledigt" && !e.erledigt_am) { e.erledigt_am = heute; geaendert = true; }
      if (e.status !== "Erledigt" && e.erledigt_am) { e.erledigt_am = ""; geaendert = true; }
      if (e.status === "Verworfen" && !e.verworfen_am) { e.verworfen_am = heute; geaendert = true; }
      if (e.status !== "Verworfen" && e.verworfen_am) { e.verworfen_am = ""; geaendert = true; }
      if (e.fokus && KEIN_FOKUS.has(e.status)) { e.fokus = ""; geaendert = true; }
    }
    return geaendert;
  }

  // Datum: JJJJ-MM-TT ohne Zeitzonen-Fallen (Rechnung in UTC)
  function isoZuDatum(s) { const [j, m, t] = s.split("-").map(Number); return new Date(Date.UTC(j, m - 1, t)); }
  function datumZuIso(d) { return d.toISOString().slice(0, 10); }
  function naechstes(von, alle) {
    const n = parseInt(alle, 10), einheit = alle.slice(-1), d = isoZuDatum(von);
    if (einheit === "t") return datumZuIso(new Date(d.getTime() + n * 864e5));
    if (einheit === "w") return datumZuIso(new Date(d.getTime() + 7 * n * 864e5));
    const mon = d.getUTCMonth() + (einheit === "m" ? n : 12 * n);
    const jahr = d.getUTCFullYear() + Math.floor(mon / 12), monat = ((mon % 12) + 12) % 12;
    const letzter = new Date(Date.UTC(jahr, monat + 1, 0)).getUTCDate();
    return datumZuIso(new Date(Date.UTC(jahr, monat, Math.min(d.getUTCDate(), letzter))));
  }
  function tageBis(iso, heute) { return Math.round((isoZuDatum(iso) - isoZuDatum(heute)) / 864e5); }

  // Erledigt-Knopf: regelmaessige Aufgabe springt weiter (ab: heute plus Rhythmus, Frist wandert mit), sonst Erledigt.
  function abhaken(e, heute) {
    if (e.alle && !ZU(e.status)) {
      const neuAb = naechstes(heute, e.alle);
      const altAb = e.ab || e.frist;
      if (e.frist && altAb) e.frist = naechstes(neuAb, Math.max(tageBis(e.frist, altAb), 0) + "t");
      e.ab = neuAb;
      e.zuletzt = heute;
      e.fokus = "";
      return neuAb;
    }
    e.status = "Erledigt";
    return "";
  }

  function verschieben(e, um, heute) {
    const basis = e.ab && e.ab > heute ? e.ab : heute;
    e.ab = naechstes(basis, um);
    e.fokus = "";
    return e.ab;
  }

  function titelKurz(t) {
    const kopf = t.length > TITEL_SCHNITT ? t.slice(0, TITEL_SCHNITT + 1).replace(/\s+\S*$/, "") : t;
    return kopf.replace(/[ ,;:(-]+$/, "") + " …";
  }

  // Zeilen normalisieren wie bereinigen() im Server: Leerraum je Zeile zusammenziehen, Leerzeilen weg.
  function mehrzeilig(s) {
    return String(s || "").replace(/\r/g, "").split("\n").map(z => z.split(/\s+/).filter(Boolean).join(" ")).filter(Boolean).join("\n");
  }
  function einzeilig(s) { return String(s || "").split(/[\s\x1c-\x1e\x85]+/).filter(Boolean).join(" "); }

  function neueDatei(cfg) {
    const kopf = kopfSchreiben([
      "# " + (cfg.titel || "Board"), "",
      "> Board-Datei für die Board-Maske. Eine Aufgabe ist eine Zeile:",
      "> `- [ ] Titel #projekt @wer allein:ja alle:1w aufwand:u30m ab:JJJJ-MM-TT frist:JJJJ-MM-TT seit:JJJJ-MM-TT ^id`",
      "> Darunter eingerückt: Zeilen `Beschreibung: ...`, danach die Notiz. Abschnitte: Offen, Wartet auf, Zurückgestellt, Erledigt, Verworfen.",
    ], cfg);
    const frei = {};
    STATUS.forEach(s => { frei[s] = []; });
    return schreiben({kopf, eintraege: [], frei, crlf: false});
  }

  // ---------------------------------------------------------------- v2 (^3a58b7, 14.12.2026)
  // Anhang-Ordner je Karte: JJJJMMTT_titel_id (Jonas 13.12.2026: "yyyyMMdd_title"). Datum = Erstellungsdatum (seit:), damit
  // der Ordner nicht bei jeder Notiz wandert; das Kartenkuerzel am Ende, damit ein spaeterer Titelwechsel nichts zerreisst.
  // Gefunden wird ein Ordner immer ueber das Kuerzel (alte Ordner anhaenge/<id>/ aus v1 gelten weiter).
  function slug(t) {
    const s = String(t || "").toLowerCase().replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss")
      .normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
    if (s.length <= 40) return s || "karte";
    const kurz = s.slice(0, 41).replace(/-[^-]*$/, "");
    return (kurz.length >= 12 ? kurz : s.slice(0, 40)).replace(/-+$/, "");
  }
  function ordnerName(e, heute) {
    const tag = ISO_RE.test(e.seit || "") ? e.seit : heute;
    return tag.replace(/-/g, "") + "_" + slug(e.text) + "_" + e.id;
  }
  // Passt ein Ordnername zur Karte? "id" (v1) oder "..._id" (v2).
  function ordnerFuer(name, id) { return name === id || name.endsWith("_" + id); }

  // Archiv (Jonas 13.12.2026: "Archiv muss dabei sein, damit der Kontext nicht explodiert"): Erledigt nach 14 Tagen und
  // Verworfen nach 30 Tagen wandern in eine eigene Datei <Name>-Archiv.md im selben Format. Sie wird nur bei Bedarf gelesen.
  // Standard 14 und 30 Tage; mit einem Dienst stellt board.toml ([archiv]) die Fristen ein (archivEinstellen).
  let archivErl = 14, archivVerw = 30;
  function archivEinstellen(erl, verw) {
    const ok = (n) => Number.isInteger(n) && n >= 1 && n <= 3650;
    if (ok(erl)) archivErl = erl;
    if (ok(verw)) archivVerw = verw;
  }
  function archivFaellig(m, heute) {
    return m.eintraege.filter(e => (e.status === "Erledigt" && e.erledigt_am && tageBis(e.erledigt_am, heute) <= -archivErl)
      || (e.status === "Verworfen" && e.verworfen_am && tageBis(e.verworfen_am, heute) <= -archivVerw));
  }
  function archivName(boardName) { return String(boardName || "Board.md").replace(/\.(md|markdown|txt)$/i, "") + "-Archiv.md"; }
  // Neuer Archivtext: alter Text plus die Karten, deren Kennung dort noch fehlt (ein abgebrochener Lauf doppelt nichts).
  function archivText(alt, karten, boardName) {
    const m = String(alt || "").trim() ? lesen(alt) : {kopf: ["# " + archivName(boardName).replace(/\.md$/, ""), "",
      "> Von der Board-Maske archivierte Karten aus „" + boardName + "“: Erledigt nach " + archivErl + " Tagen, Verworfen nach " + archivVerw + " Tagen.",
      "> Nur lesen. Die Suche der Maske findet sie hier."], eintraege: [], frei: {}, crlf: false, stand: standLeer()};
    STATUS.forEach(s => { m.frei[s] = m.frei[s] || []; });
    const da = new Set(m.eintraege.map(e => e.id));
    const neu = karten.filter(e => !da.has(e.id));
    m.eintraege.push(...neu.map(e => Object.assign({}, e)));
    return {text: schreiben(m), neu: neu.length};
  }

  // Wecken (wie aufgaben_server.py, ^93ce29 ^2995ec): Eine Karte auf "Wartet auf" geht wieder auf "Offen", wenn ihr letzter
  // Stand "WARTET BIS <Datum>" erreicht ist. Damit sie nicht bei jedem Laden erneut aufwacht, schreibt die Maske eine
  // Zeile "(Board): Wieder offen" unter diesen Stand; steht die schon da, bleibt die Karte, wie sie ist.
  const STAND_ZEILE_RE = /^Stand\s+(\d{1,2})\.(\d{1,2})\.(\d{4})?(?:\s*\d{1,2}:\d{2})?:?\s*(.*)$/;
  const WARTET_RE = /^[*_]*WARTET BIS\b:?\s*(.*)$/i;
  const BIS_DATUM_RE = /^(?:(?:Mo|Di|Mi|Do|Fr|Sa|So)\.?,?\s+)?(\d{1,2})\.(\d{1,2})\.(\d{4})?(?:,?\s*(\d{1,2}):(\d{2}))?/;
  const BIS_WORT_RE = /^(übermorgen|uebermorgen|morgen|heute)\b/i;
  const GEWECKT_RE = /\(Board\): Wieder offen\b/;
  function gueltig(j, m, t) { const d = new Date(Date.UTC(j, m - 1, t)); return d.getUTCMonth() === m - 1 && d.getUTCDate() === t ? d : null; }
  // {wartet: bool, bis: "JJJJ-MM-TT HH:MM" | "", zeile: Index der Stand-Zeile}; jetzt = "JJJJ-MM-TT HH:MM"
  function wartetBis(notiz, jetzt) {
    const z = String(notiz || "").split("\n");
    let i = -1, st = null;
    z.forEach((s, k) => { const m = STAND_ZEILE_RE.exec(s); if (m) { i = k; st = m; } });
    if (!st) return {wartet: false, bis: "", zeile: -1};
    const w = WARTET_RE.exec(st[4]);
    if (!w) return {wartet: false, bis: "", zeile: i};
    const heuteD = isoZuDatum(jetzt.slice(0, 10)), jahr = heuteD.getUTCFullYear();
    let sd = gueltig(st[3] ? +st[3] : jahr, +st[2], +st[1]);
    if (sd && !st[3] && sd - heuteD > 864e5) sd = gueltig(jahr - 1, +st[2], +st[1]);
    sd = sd || heuteD;
    const rest = w[1].trim(), ww = BIS_WORT_RE.exec(rest);
    const fmt = (d, h, mi) => datumZuIso(d) + " " + String(h).padStart(2, "0") + ":" + String(mi).padStart(2, "0");
    if (ww) {
      const plus = {heute: 0, morgen: 1}[ww[1].toLowerCase()] ?? 2;
      return {wartet: true, bis: fmt(new Date(sd.getTime() + plus * 864e5), 0, 0), zeile: i};
    }
    const dm = BIS_DATUM_RE.exec(rest);
    if (!dm) return {wartet: true, bis: "", zeile: i};
    const t = +dm[1], mo = +dm[2];
    let ziel;
    if (dm[3]) ziel = gueltig(+dm[3], mo, t);
    else {
      const kand = [-1, 0, 1].map(k => gueltig(sd.getUTCFullYear() + k, mo, t)).filter(Boolean);
      ziel = kand.sort((a, b) => Math.abs(a - sd) - Math.abs(b - sd))[0] || null;
    }
    if (!ziel) return {wartet: true, bis: "", zeile: i};
    let h = dm[4] ? +dm[4] : 0, mi = dm[5] ? +dm[5] : 0;
    if (!(h >= 0 && h < 24 && mi >= 0 && mi < 60)) { h = 0; mi = 0; }
    return {wartet: true, bis: fmt(ziel, h, mi), zeile: i};
  }
  function kiAllein(e, kiRe) { return !!e.allein && kiRe.test(e.wer || ""); }
  // Grund, warum eine wartende Karte jetzt wieder offen sein soll, oder "".
  //   tageStill: Tage seit der letzten Aenderung der Karte (Wiedervorlage nach 7 Tagen ohne Datum, ^2995ec).
  function weckGrund(e, jetzt, tageStill, kiRe) {
    if (e.status !== "Wartet auf") return "";
    const w = wartetBis(e.notiz, jetzt), heute = jetzt.slice(0, 10);
    if (w.wartet) {
      if (!w.bis || w.bis > jetzt) return "";
      const danach = String(e.notiz || "").split("\n").slice(w.zeile + 1);
      return danach.some(z => GEWECKT_RE.test(z)) ? "" : "WARTET BIS ist erreicht";
    }
    if (e.ab && e.ab > heute) return "";
    if (kiAllein(e, kiRe) && e.ab && e.ab <= heute) {
      const z = String(e.notiz || "").split("\n");
      return z.length && GEWECKT_RE.test(z[z.length - 1]) ? "" : "das Datum ab: ist erreicht";
    }
    if (kiAllein(e, kiRe)) return "";
    return tageStill >= 7 ? "wartet seit 7 Tagen ohne Datum (Wiedervorlage)" : "";
  }

  return {STATUS, KEIN_FOKUS, ZU, AUFWAND, FOKUS_MAX, TITEL_LANG, ISO_RE, ALLE_RE, PROJ_RE, leer, lesen, schreiben, zeileAus,
    normalisieren, naechstes, tageBis, abhaken, verschieben, titelKurz, mehrzeilig, einzeilig, kopfLesen, kopfSchreiben, neueDatei, liste,
    kurzLesen, kurzNeu, kurzGelesen, KURZ_ID_RE, QUEST_MAX, standLeer, standPflegen, pruefsumme, werWort, letzterTag,
    slug, ordnerName, ordnerFuer, archivFaellig, archivName, archivText, archivEinstellen, get ARCHIV_ERL() { return archivErl; }, get ARCHIV_VERW() { return archivVerw; }, wartetBis, weckGrund};
})();
if (typeof module !== "undefined") module.exports = BM;
