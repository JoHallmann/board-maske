"use strict";
// Neuer Nutzer ohne Vorwissen: erster Start, leeres Board, erste Karte, Neuladen, Kopie-Weg, Englisch.
// Nur erfundene Daten. Jede Prüfung steht für einen Mangel, der beim Durchgehen auffiel.
//   node test/reif.js [ordner der gebauten Maske] [bildordner] [1440|390]     (ohne Breite: beide zugleich)
const {spawn} = require("child_process");
const fs = require("fs"), os = require("os"), path = require("path"), http = require("http");
const {start, warte} = require("./helfer.js");
const MASKE = path.resolve(process.argv[2] || path.join(__dirname, "..", "v2"));
const BILDER = path.resolve(process.argv[3] || path.join(os.tmpdir(), "bm_reif"));
fs.mkdirSync(BILDER, {recursive: true});
if (!process.argv[4]) {
  let rest = 2, schlecht = 0;
  for (const b of ["1440", "390"]) spawn(process.execPath, [__filename, MASKE, BILDER, b], {stdio: "inherit"}).on("exit", c => { schlecht |= c; if (!--rest) process.exit(schlecht); });
} else lauf(+process.argv[4]).catch(e => { console.error(e); process.exit(2); });

async function lauf(breite) {
  const klein = breite < 600, H = klein ? 844 : 900, basis = klein ? 8836 : 8834, erg = [];
  const pruefe = (n, ok, i) => { erg.push(!!ok); console.log((ok ? "ok    " : "FEHLT ") + breite + " " + n + (!ok && i !== undefined ? "  " + JSON.stringify(i) : "")); };
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "bm_reif_")), datei = path.join(tmp, "familie.md");
  const dienst = spawn("python", [path.join(MASKE, "board_lokal.py"), "--datei", datei, "--port", String(basis)], {stdio: "ignore"});
  const typ = {".html": "text/html; charset=utf-8", ".md": "text/markdown; charset=utf-8", ".zip": "application/zip"};
  const web = http.createServer((q, a) => { const p = path.join(MASKE, decodeURIComponent(q.url.split("?")[0]).replace(/^\/$/, "/index.html"));
    if (!p.startsWith(MASKE) || !fs.existsSync(p)) { a.writeHead(404); return a.end(); }
    a.writeHead(200, {"Content-Type": typ[path.extname(p)] || "text/plain; charset=utf-8"}); a.end(fs.readFileSync(p)); }).listen(basis + 1, "127.0.0.1");
  const D = "http://127.0.0.1:" + basis + "/", W = "http://127.0.0.1:" + (basis + 1) + "/";
  const b = await start({cdp: klein ? 9352 : 9351});
  const {ev, bis, geh, klick, tippe, ort, foto, breit} = b;
  await b.groesse(breite, H);
  const bild = (n) => foto(path.join(BILDER, breite + "_" + n + ".jpg"));
  const tag = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return new Date(d - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10); };
  const offen = () => ev("!document.getElementById('ebene').hidden");
  const zu = () => ev("(() => { const x = document.querySelector('#ebene .zu-btn'); if (x) x.click(); })()").then(() => warte(300));
  const NEU = "#neuBtn";
  try {
    // ---- kleiner Dienst, Datei gibt es noch nicht
    for (let i = 0; i < 50; i++) { await warte(100); try { if ((await fetch(D)).ok) break; } catch (e) { /* noch nicht */ } }
    await geh(D); await bis("!document.getElementById('ebene').hidden");
    pruefe("Dienst: Einrichtung öffnet beim ersten Mal kurz (höchstens 5 Felder sichtbar)", await offen() && await ev("[...document.querySelectorAll('.panel input, .panel textarea, .panel select')].filter(x => x.offsetParent && (!x.closest('details') || x.closest('details').open)).length") <= 5);
    await bild("01_einrichtung");
    await zu(); await geh(D); await warte(500);
    pruefe("Dienst: nach dem Schließen kommt die Einrichtung nicht bei jedem Laden wieder", !(await offen()));
    if (await offen()) await zu();
    await bild("02_leer");
    pruefe("Leeres Board sagt, wie es losgeht", await ev("[...document.querySelectorAll('#spalten button')].some(x => x.offsetParent && x.textContent === 'Erste Karte anlegen')"));
    pruefe("Oben steht ein sichtbarer Knopf für neue Karten", await ev("(() => { const x = document.querySelector('" + NEU + "'); return !!x && !!x.offsetParent; })()"));
    pruefe("Oben steht der Name der eigenen Datei, nicht „board“", await ev("/familie/i.test(document.getElementById('titel').textContent)"), await ev("document.getElementById('titel').textContent"));
    const k = await klick("#spalten button", "Erste Karte anlegen");
    pruefe("„Erste Karte anlegen“ öffnet das Formular", k === "ok" && await offen(), k);
    pruefe("Formular heißt „Neue Karte“", await ev("/^Neue Karte/.test((document.querySelector('.panel') || {innerText: ''}).innerText.trim())"));
    pruefe("Cursor steht im Titel", await ev("document.activeElement === document.querySelector('.panel form input, .panel form textarea')"));
    await tippe("Blumen gießen"); await bild("03_formular");
    const a = await klick(".panel button", "Anlegen"); await warte(700);
    pruefe("Erste Karte steht in der Datei", a === "ok" && fs.existsSync(datei) && /Blumen gießen/.test(fs.readFileSync(datei, "utf8")), a);
    await bild("04_erste_karte");
    // ---- Hinweis verdeckt nichts
    await klick(NEU); await tippe("Zweite Karte");
    await ev("(() => { const h = document.getElementById('hinweis'); h.textContent = 'Board angelegt. Das ist ein Hinweis mit etwas längerem Text, der stehen bleibt.'; h.hidden = false; })()"); await warte(200);
    await ev("(() => { const h = document.getElementById('hinweis'); h.hidden = false; h.classList.add('an'); })()");
    const o = await ort(".panel button", "Anlegen"); await bild("05_hinweis_formular");
    pruefe("Hinweis verdeckt „Anlegen“ nicht", o && o.frei, o);
    const lage = await ev("(() => { document.querySelector('.panel').scrollTop = 0; const h = document.getElementById('hinweis').getBoundingClientRect(), f = document.querySelector('.panel form input, .panel form textarea').getBoundingClientRect(); return [Math.round(h.bottom), Math.round(f.top)]; })()");
    pruefe("Hinweis verdeckt das Titelfeld nicht", lage[0] <= lage[1], lage);
    await klick(".panel button", "Anlegen"); await warte(600);
    await klick(".karte", "Zweite Karte"); await warte(400);
    await ev("(() => { const h = document.getElementById('hinweis'); h.textContent = 'Das ist ein Hinweis mit etwas längerem Text, der stehen bleibt.'; h.hidden = false; h.classList.add('an'); })()");
    const z = await ort("#ebene .zu-btn"); await bild("06_hinweis_karte");
    pruefe("Hinweis verdeckt das Schließen der offenen Karte nicht", z && z.frei, z);
    pruefe("Ohne Anhang-Möglichkeit kein totes „Dateien: hinzufügen“", !(await ev("[...document.querySelectorAll('.dfeld')].some(x => /Dateien/.test(x.textContent))")));
    // ---- „+“ bei Frist springt in das Datumsfeld
    await ev("[...document.querySelectorAll('.dfeld')].find(x => /Frist/.test(x.textContent)).querySelector('.dazu').click()"); await warte(500);
    pruefe("„hinzufügen“ bei Frist setzt den Cursor in das Datumsfeld", await ev("(() => { const x = document.activeElement, l = [...document.querySelectorAll('.panel label')].find(y => /^Frist/.test(y.textContent)); return x.type === 'date' && !!l && (l.contains(x) || (l.compareDocumentPosition(x) & 4) > 0); })()"), await ev("document.activeElement.outerHTML.slice(0, 120)"));
    await zu(); await zu();
    // ---- Neu nach dem Laden nur mit Neuem
    let t = fs.readFileSync(datei, "utf8"); if (!/^Namen:/m.test(t)) t = t.replace(/^(# .*\r?\n)/, "$1\nNamen: Anna, Ben\n");
    fs.writeFileSync(datei, t); await ev("localStorage.setItem('bm.ich', JSON.stringify('Anna'))");
    await geh(D); await warte(700); await geh(D); await warte(700);
    const zuAlle = async () => { await ev("(() => { const x = document.querySelector('#chips .alleknopf'); if (x && !x.classList.contains('an')) x.click(); })()"); await warte(300); };
    pruefe("Neuladen ohne Neues: „Neu“ sagt das und führt mit einem Tipp zu allen Karten", await ev("/Nichts Neues/.test(document.getElementById('spalten').innerText)") && (await klick("#spalten button", "Alle Karten zeigen")) === "ok" && (await warte(300), await ev("document.querySelectorAll('#spalten .karte').length")) >= 2, await ev("document.getElementById('spalten').innerText.slice(0, 160)"));
    const nz = "[...document.querySelectorAll('#chips .neuchip')].map(x => x.textContent).join()";
    pruefe("Erster Besuch: nichts gilt als neu, auch nicht aus derselben Minute", !/[1-9]/.test(await ev(nz)), await ev(nz));
    await bild("07_neu_geladen");
    fs.writeFileSync(datei, fs.readFileSync(datei, "utf8").replace(/^(## Offen.*\r?\n)/m, "$1- [ ] Von Ben ergänzt @Ben seit:" + tag(0) + " ^ben111\n")
      .replace(/^(Gesehen Anna: ab )\S+ \S+( blick )\S+ \S+/m, "$1" + tag(-1) + " 08:00$2" + tag(-1) + " 08:00"));      // letzter Besuch war gestern
    await geh(D); await warte(900);
    pruefe("Neuladen mit Neuem zeigt „Neu“ mit der neuen Karte", await ev("!!document.querySelector('#chips .neuchip.an') && /Von Ben ergänzt/.test(document.getElementById('spalten').innerText)"), await ev("document.getElementById('chips').innerText + ' | ' + document.getElementById('spalten').innerText.slice(0, 160)"));
    pruefe("Kein seitliches Scrollen (Dienst)", !(await breit()).some(x => /SEITE|RAGT/.test(x)), await breit());

    // ---- Getipptes und gleichzeitige Änderungen (Abnahme durch einen Neuling)
    await geh(D); await warte(600);
    const taste = (k) => ev("document.activeElement.dispatchEvent(new KeyboardEvent('keydown', {key: '" + k + "', bubbles: true, cancelable: true}))").then(() => warte(300));
    const alleGesehen = async () => {
      await ev("(() => { const x = document.querySelector('#chips .neuchip'); if (x && !x.classList.contains('an')) x.click(); })()"); await warte(300);
      await ev("(() => { const x = [...document.querySelectorAll('button')].find(x => x.textContent === 'Alle als gesehen markieren'); if (x) x.click(); })()"); await warte(700);
      await geh(D); await warte(700); await zuAlle();
    };
    const titelIst = () => ev("(document.querySelector('.panel form input') || {}).value");
    await klick(NEU); await warte(200); await taste("Escape");
    pruefe("Leeres Formular schließt mit Esc sofort", !(await offen()));
    if (await offen()) await zu();
    await klick(NEU); await tippe("Angefangener Text"); await taste("Escape");
    const nachEsc = await offen() && await titelIst();
    await ev("document.getElementById('ebene').click()"); await warte(300);
    const nachKlick = await offen() && await titelIst();
    await ev("history.back()"); await warte(400);
    const nachZurueck = await offen() && await titelIst();
    pruefe("Getipptes bleibt bei Esc, Klick daneben und Zurück stehen", [nachEsc, nachKlick, nachZurueck].every(x => x === "Angefangener Text"), [nachEsc, nachKlick, nachZurueck]);
    const vw = await ort("#hinweis button", "Verwerfen"); await bild("14_verwerfen");
    pruefe("„Verwerfen“ ist erreichbar und schließt", !!vw && vw.frei && (await klick("#hinweis button", "Verwerfen")) === "ok" && (await warte(400), !(await offen())), vw);
    if (await offen()) await zu();
    await klick(NEU); await tippe("Noch einer"); await klick(".panel button", "Abbrechen"); await warte(400);
    pruefe("„Abbrechen“ schließt ohne Nachfrage", !(await offen()));
    if (await offen()) await zu();
    await alleGesehen();
    await klick(".karte", "Zweite Karte"); await warte(400);
    await ev("[...document.querySelectorAll('.dfeld')].find(x => /Frist/.test(x.textContent)).querySelector('.dazu').click()"); await warte(400);
    await ev("(() => { const x = document.querySelector('.panel form input'); x.value = 'Meine Fassung'; x.dispatchEvent(new Event('input', {bubbles: true})); })()");
    fs.writeFileSync(datei, fs.readFileSync(datei, "utf8").replace("Zweite Karte", "Fremde Fassung")); await warte(300);
    await klick(".panel button", "Speichern"); await warte(700); await bild("15_gleichzeitig");
    let d2 = fs.readFileSync(datei, "utf8");
    pruefe("Gleichzeitig geändertes Feld wird nicht still überschrieben", /Fremde Fassung/.test(d2) && await offen() && /Fremde Fassung/.test(await ev("(document.querySelector('.fehltext') || {}).innerText || ''")), await b.text());
    await klick(".panel button", "Speichern"); await warte(700); d2 = fs.readFileSync(datei, "utf8");
    pruefe("Zweites „Speichern“ nimmt die eigene Fassung", /Meine Fassung/.test(d2) && !/Fremde Fassung/.test(d2));
    await zu();
    // ---- Angefangene Notiz in der offenen Karte: bleibt als Entwurf, egal wie die Karte zugeht
    const nf = "((document.querySelector('.nfeld') || {}).value)", kartenTitel = "Meine Fassung", wege = {Esc: () => taste("Escape"),
      "✕": () => ev("[...document.querySelectorAll('.zu-btn')].filter(x => x.offsetParent).pop().click()"),
      daneben: () => ev("document.getElementById('ebene').click()"), "Zurück": () => ev("history.back()")};
    const erg = {};
    for (const [weg, tun] of Object.entries(wege)) {
      await geh(D); await warte(600); await zuAlle(); await klick(".karte", kartenTitel); await warte(400);
      await ev("(() => { const x = document.querySelector('.nfeld'); x.focus(); x.value = 'Angefangen'; x.dispatchEvent(new Event('input', {bubbles: true})); })()");
      await tun(); await warte(500);
      const zuIst = !(await ev("!!document.querySelector('.nfeld')"));
      if (zuIst) { await klick(".karte", kartenTitel); await warte(400); }
      erg[weg] = [zuIst ? "zu" : "offen", await ev(nf)];
      await ev("(() => { const x = document.querySelector('.nfeld'); if (x) { x.value = ''; x.dispatchEvent(new Event('input', {bubbles: true})); } })()");
    }
    pruefe("Angefangene Notiz bleibt nach Esc, ✕, Klick daneben und Zurück erhalten", Object.values(erg).every(x => x[1] === "Angefangen"), erg);
    console.log("INFO " + breite + " Notizentwurf " + JSON.stringify(erg));
    await geh(D); await warte(600);
    // ---- „Neu“ in derselben Minute: alles gesehen, dann kommt etwas von außen dazu
    for (; new Date().getSeconds() > 45;) await warte(500);
    const jz = new Date(), minute = tag(0) + " " + String(jz.getHours()).padStart(2, "0") + ":" + String(jz.getMinutes()).padStart(2, "0");
    fs.writeFileSync(datei, fs.readFileSync(datei, "utf8").replace(/^(Gesehen Anna: ab )\S+ \S+( blick )\S+ \S+/m, "$1" + minute + "$2" + minute));
    await geh(D); await warte(700);
    fs.writeFileSync(datei, fs.readFileSync(datei, "utf8").replace(/^(## Offen.*\r?\n)/m, "$1- [ ] Gerade ergänzt @Ben seit:" + tag(0) + " ^ben222\n")); await warte(5500);
    pruefe("Neue Karte von außen zählt auch in der Minute des Besuchs als neu", await ev("[...document.querySelectorAll('#chips .neuchip')].some(x => /[1-9]/.test(x.textContent))"), await ev("document.getElementById('chips').innerText"));
    await alleGesehen();
    pruefe("„Alle als gesehen markieren“ gilt auch in derselben Minute", !/[1-9]/.test(await ev(nz)), await ev(nz));
    // ---- Name in anderer Schreibweise
    await ev("localStorage.setItem('bm.ich', JSON.stringify(''))"); await geh(D); await warte(500);
    await ev("document.getElementById('menuBtn').click()"); await warte(200); await klick("#menu button", "Wer bin ich"); await warte(400);
    await ev("(() => { const x = document.querySelector('.panel input'); x.value = 'ben'; x.dispatchEvent(new Event('input', {bubbles: true})); x.form ? x.form.requestSubmit() : 0; })()"); await warte(500);
    pruefe("„ben“ wird der „Ben“ aus der Liste", (await ev("localStorage.getItem('bm.ich')")) === '"Ben"', await ev("localStorage.getItem('bm.ich')"));
    if (await offen()) await zu();

    // ---- Datei-Fassung: Beispiel, Englisch, Filter
    await geh(W);
    pruefe("Startseite verspricht nicht „keine Einrichtung“", !/keine Einrichtung/.test(await b.text()));
    await klick("#beispielBtn"); await bis("document.querySelectorAll('.karte').length >= 7");
    const md = await ev("new Promise(r => { const q = indexedDB.open('board-maske'); q.onerror = () => r(''); q.onsuccess = () => { const d = q.result, n = [...d.objectStoreNames]; if (!n.length) return r(''); const g = d.transaction(n[0]).objectStore(n[0]).get('kopie'); g.onsuccess = () => r((g.result || {}).text || ''); g.onerror = () => r(''); }; })");
    const vorbei = (md.match(/^- \[ \].*frist:(\S+)/gm) || []).filter(x => x.match(/frist:(\S+)/)[1] < tag(0)).length;
    pruefe("Beispiel sieht aus wie von heute (höchstens 1 Frist vorbei)", md ? vorbei <= 1 : !/28\.11\.|30\.11\./.test(await b.text()) || tag(0) < "2026-12-01", vorbei);
    await bild("08_beispiel");
    await ev("[...document.querySelectorAll('#chips button, #mehr button, #fchips button')].filter(x => /^Filter/.test(x.textContent)).forEach(x => x.click())"); await warte(300);
    await ev("[...document.querySelectorAll('button.chip')].find(x => /^garten/i.test(x.textContent)).click()"); await warte(300);
    const vor = await ev("document.querySelectorAll('.karte').length");
    await ev("document.getElementById('menuBtn').click()"); await warte(200); await klick("#menu button", "Board schließen"); await warte(500);
    await klick("#beispielBtn"); await bis("document.querySelectorAll('.karte').length > 0"); await warte(300);
    const nach = await ev("document.querySelectorAll('.karte').length");
    pruefe("Projektfilter gilt nach „Board schließen“ nicht weiter", nach > vor, [vor, nach]);

    // Kopie-Weg: Browser ohne direkten Dateizugriff
    await b.c("Page.addScriptToEvaluateOnNewDocument", {source: "delete window.showOpenFilePicker; delete window.showSaveFilePicker; delete Window.prototype.showOpenFilePicker; delete Window.prototype.showSaveFilePicker;"});
    await ev("document.getElementById('menuBtn').click()"); await warte(200); await klick("#menu button", "Board schließen"); await warte(300);
    await geh(W); await klick("#anlegenBtn"); await warte(400);
    await ev("(() => { const x = document.querySelector('.panel form input'); x.value = 'Verein'; x.dispatchEvent(new Event('input', {bubbles: true})); })()");
    await ev("document.querySelector('.panel form').requestSubmit()"); await warte(900);
    if (await offen()) await zu();
    await ev("(() => { const x = document.querySelector('" + NEU + "'); if (x) x.click(); else document.dispatchEvent(new KeyboardEvent('keydown', {key: 'n', bubbles: true})); })()"); await warte(300);
    await tippe("Raum anfragen"); await ev("document.querySelector('.panel form') && document.querySelector('.panel form').requestSubmit()"); await warte(800);
    pruefe("Kopie: „Nicht gesichert: herunterladen“ steht sichtbar oben", await ev("(() => { const x = document.getElementById('speicherBtn'); return !!x.offsetParent && /Nicht gesichert/.test(x.textContent + x.title); })()"), await ev("document.getElementById('speicherBtn').outerHTML.slice(0, 200)"));
    pruefe("Kopie: der Knopf zum Sichern ist nicht abgeschnitten", await ev("(() => { const x = document.getElementById('speicherBtn'); return x.scrollWidth <= x.clientWidth + 1; })()"));
    await bild("09_kopie"); pruefe("Kein seitliches Scrollen (Kopie)", !(await breit()).some(x => /SEITE|RAGT/.test(x)), await breit());

    // ---- Englisch: keine deutschen Reste
    await geh(D); await ev("localStorage.setItem('bm.sprache', JSON.stringify('en'))"); await geh(D);
    const reste = () => ev(`(() => { const R = /[äöüß]|\\b(und|der|die|das|nicht|noch|Deine?|Aufgabe|Karte|Tagen|gewählt|mit|für|keine|gespeichert|allein)\\b/, r = [];
      const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      for (let n; (n = w.nextNode());) { const e = n.parentElement; if (!e || e.closest('[translate=no], script, style, textarea, .notranslate') || !e.offsetParent && !e.closest('.panel, #menu') || e.closest('[data-sprache=de]')) continue; if (R.test(n.data)) r.push(n.data.trim().slice(0, 90)); }
      for (const e of document.querySelectorAll('.panel [title], .panel [placeholder], #menu [title], header [title], .kopf [title], #chips [title]')) for (const a of ['title', 'placeholder']) { const v = e.getAttribute(a); if (v && !e.closest('[translate=no]') && R.test(v)) r.push(a + ': ' + v.slice(0, 90)); }
      return [...new Set(r)]; })()`);
    const alle = [];
    const sammle = async (wo) => { for (const x of await reste()) alle.push(wo + ": " + x); };
    await sammle("Liste");
    await ev("document.getElementById('menuBtn').click()"); await warte(200); await sammle("Menü"); await bild("10_en_menue"); await ev("document.body.click()");
    await ev("document.dispatchEvent(new KeyboardEvent('keydown', {key: 'n', bubbles: true}))"); await warte(300); await sammle("Formular"); if ((await ev("document.querySelector('.panel').getAttribute('aria-label')")) !== "New card") alle.push("Vorlesename des Formulars"); await bild("11_en_formular"); await zu();
    await klick(".karte"); await warte(400); await sammle("Karte"); await bild("12_en_karte"); await zu();
    await ev("document.getElementById('menuBtn').click()"); await warte(200); await klick("#menu button", "Setup"); await warte(400);
    await ev("(() => { const x = document.querySelector('.panel input[type=checkbox]'); if (x && !x.checked) x.click(); })()"); await warte(200); await sammle("Einrichtung"); await bild("13_en_einrichtung"); await zu();
    if (await offen()) await klick("#hinweis button", "Discard"); await warte(300);
    await ev("document.getElementById('menuBtn').click()"); await warte(200); const re = await klick("#menu button", "Recap"); await warte(400); await sammle("Bilanz"); if (re !== "ok" || !(await offen())) alle.push("Bilanz ging nicht auf"); await bild("16_en_bilanz"); await zu();
    const eigen = /Von Ben|Blumen|Zweite Karte|Namen|familie|allein:ja/;   // eigene Texte und das Feld im Dateiformat
    pruefe("Englisch: keine deutschen Reste in Liste, Menü, Formular, Karte, Einrichtung", !alle.filter(x => !eigen.test(x)).length, alle.filter(x => !eigen.test(x)));
    pruefe("Keine Fehler in der Konsole", !b.konsole.length, b.konsole.slice(0, 4));
  } finally {
    await b.ende(); dienst.kill(); web.close(); fs.rmSync(tmp, {recursive: true, force: true});
  }
  const schlecht = erg.filter(x => !x).length;
  console.log(breite + (schlecht ? ": " + schlecht + " FEHLT (" : ": ALLES OK (") + erg.length + " Prüfungen)");
  process.exit(schlecht ? 1 : 0);
}
