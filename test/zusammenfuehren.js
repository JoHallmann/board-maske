// Tests fuer src/zusammenfuehren.js (Sync-Konflikte zusammenfuehren). Aufruf: node test/zusammenfuehren.js [Aufgaben.md]
"use strict";
const fs = require("fs");
const Z = require("../src/zusammenfuehren.js");
let ok = 0, fehl = 0;
function pruefe(name, bed, info) {
  if (bed) ok++; else { fehl++; console.log("FEHLER " + name + (info ? "\n" + info : "")); }
}

const BASIS = [
  "> Kopfzeile des Boards",
  "",
  "## Offen",
  "",
  "- [ ] Einkaufen gehen #privat @jonas ^aaa111",
  "  Beschreibung: Milch und Brot",
  "- [ ] Steuer machen #geld frist:2026-12-31 ^bbb222",
  "  Stand 20.12. 10:00: LAEUFT Belege gesammelt",
  "- [ ] Fahrrad reparieren ^ccc333",
  "",
  "## Erledigt",
  "",
  "- [x] Alte Sache ^ddd444",
  "",
  "### Board-Maske: Stand und Gesehen (nicht bearbeiten)",
  "^aaa111 2026-12-20 09:00 0123abcd Jonas",
  "Gesehen Jonas: ab 2026-12-01 00:00 blick 2026-12-20 09:00 id=1",
  "",
].join("\n");

const ersetze = (t, alt, neu) => { if (!t.includes(alt)) throw new Error("fehlt: " + alt); return t.replace(alt, neu); };
const z = (b, a, x) => Z.zusammenfuehren(b, a, x).text;

// 1 verschiedene Karten
{
  const a = ersetze(BASIS, "Milch und Brot", "Milch, Brot und Käse");
  const b = ersetze(BASIS, "- [ ] Fahrrad reparieren ^ccc333", "- [ ] Fahrrad reparieren lassen ^ccc333");
  const r = z(BASIS, a, b);
  pruefe("verschiedene Karten: a", r.includes("Milch, Brot und Käse"));
  pruefe("verschiedene Karten: b", r.includes("Fahrrad reparieren lassen ^ccc333"));
  pruefe("Symmetrie", r === z(BASIS, b, a), r + "\n---\n" + z(BASIS, b, a));
}
// 2 dieselbe Karte, verschiedene Felder
{
  const a = ersetze(BASIS, "- [ ] Steuer machen #geld frist:2026-12-31 ^bbb222", "- [ ] Steuer machen #geld frist:2027-01-15 ^bbb222");
  const b = ersetze(BASIS, "- [ ] Steuer machen #geld frist:2026-12-31 ^bbb222", "- [ ] Steuererklärung machen #geld frist:2026-12-31 ^bbb222");
  const r = z(BASIS, a, b);
  pruefe("Felder einzeln", r.includes("- [ ] Steuererklärung machen #geld frist:2027-01-15 ^bbb222"), r);
}
// 3 beide ersetzen die Stand-Notiz: juengere gewinnt, nur eine bleibt
{
  const a = ersetze(BASIS, "  Stand 20.12. 10:00: LAEUFT Belege gesammelt", "  Stand 21.12. 11:00: LAEUFT Formular angefangen");
  const b = ersetze(BASIS, "  Stand 20.12. 10:00: LAEUFT Belege gesammelt", "  Stand 21.12. 09:30: WARTET BIS 22.12. Beleg fehlt\n  Geprüft: nichts");
  const r = z(BASIS, a, b);
  pruefe("Stand: juengere bleibt", r.includes("Stand 21.12. 11:00") && !r.includes("Stand 21.12. 09:30") && !r.includes("Geprüft: nichts") && !r.includes("Stand 20.12."), r);
  const r2 = z(BASIS, b, a);
  pruefe("Stand: juengere bleibt auch umgekehrt", r2.includes("Stand 21.12. 11:00") && !r2.includes("Stand 21.12. 09:30"), r2);
}
// 4 erledigt auf einer Seite, Notiz auf der anderen
{
  const a = ersetze(BASIS, "- [ ] Fahrrad reparieren ^ccc333", "- [x] Fahrrad reparieren ^ccc333");
  const b = ersetze(BASIS, "- [ ] Fahrrad reparieren ^ccc333", "- [ ] Fahrrad reparieren ^ccc333\n  Jonas 21.12. 10:00 (Board, Notiz): Schlauch gekauft");
  const r = z(BASIS, a, b);
  pruefe("erledigt + Notiz", r.includes("- [x] Fahrrad reparieren ^ccc333\n  Jonas 21.12. 10:00 (Board, Notiz): Schlauch gekauft"), r);
}
// 5 Karte in anderen Abschnitt verschoben (erledigt) auf einer Seite, auf der anderen Text geaendert
{
  let a = ersetze(BASIS, "- [ ] Einkaufen gehen #privat @jonas ^aaa111\n  Beschreibung: Milch und Brot\n", "");
  a = ersetze(a, "- [x] Alte Sache ^ddd444", "- [x] Einkaufen gehen #privat @jonas ^aaa111\n  Beschreibung: Milch und Brot\n- [x] Alte Sache ^ddd444");
  const b = ersetze(BASIS, "Milch und Brot", "Milch, Brot, Eier");
  const r = z(BASIS, a, b);
  const n = (r.match(/\^aaa111/g) || []).length;
  pruefe("verschoben + geaendert: einmal (plus Fuss)", n === 2, r);
  pruefe("verschoben + geaendert: im Erledigt mit neuem Text", /## Erledigt[\s\S]*- \[x\] Einkaufen gehen #privat @jonas \^aaa111\n  Beschreibung: Milch, Brot, Eier/.test(r), r);
}
// 6 geloescht auf einer Seite, unveraendert auf der anderen; geloescht vs geaendert
{
  const a = ersetze(BASIS, "- [x] Alte Sache ^ddd444\n", "");
  const b = ersetze(BASIS, "Milch und Brot", "Milch");
  const r = z(BASIS, a, b);
  pruefe("geloescht bleibt geloescht", !r.includes("^ddd444"), r);
  const c = ersetze(BASIS, "- [ ] Fahrrad reparieren ^ccc333\n", "");
  const d = ersetze(BASIS, "- [ ] Fahrrad reparieren ^ccc333", "- [ ] Fahrrad reparieren heute ^ccc333");
  const r2 = Z.zusammenfuehren(BASIS, c, d);
  pruefe("geloescht vs geaendert: bleibt", r2.text.includes("Fahrrad reparieren heute ^ccc333") && r2.bericht.behalten.includes("ccc333"), r2.text);
}
// 7 neue Karten auf beiden Seiten an derselben Stelle
{
  const a = ersetze(BASIS, "- [ ] Fahrrad reparieren ^ccc333", "- [ ] Neu von A ^eee555\n- [ ] Fahrrad reparieren ^ccc333");
  const b = ersetze(BASIS, "- [ ] Fahrrad reparieren ^ccc333", "- [ ] Neu von B ^fff666\n  Beschreibung: x\n- [ ] Fahrrad reparieren ^ccc333");
  const r = z(BASIS, a, b);
  pruefe("neue Karten beide", r.includes("- [ ] Neu von A ^eee555\n- [ ] Neu von B ^fff666\n  Beschreibung: x\n- [ ] Fahrrad reparieren ^ccc333"), r);
}
// 8 Fusszeilen: juengster Stand je Karte, juengstes Gesehen je Person
{
  const a = ersetze(BASIS, "^aaa111 2026-12-20 09:00 0123abcd Jonas", "^aaa111 2026-12-21 10:00 1111aaaa Jonas");
  const b = ersetze(ersetze(BASIS, "^aaa111 2026-12-20 09:00 0123abcd Jonas", "^aaa111 2026-12-21 09:00 2222bbbb Laptop"),
    "blick 2026-12-20 09:00 id=1", "blick 2026-12-21 12:00 id=7");
  const r = z(BASIS, a, b);
  pruefe("Fuss Stand", r.includes("^aaa111 2026-12-21 10:00 1111aaaa Jonas") && !r.includes("2222bbbb"), r);
  pruefe("Fuss Gesehen", r.includes("blick 2026-12-21 12:00 id=7") && (r.match(/^Gesehen Jonas/gm) || []).length === 1, r);
}
// 9 CRLF und fehlender Zeilenumbruch am Ende
{
  const crlf = s => s.replace(/\n/g, "\r\n");
  const a = crlf(ersetze(BASIS, "Milch und Brot", "Milch"));
  const b = crlf(ersetze(BASIS, "^ccc333", "#rad ^ccc333"));
  const r = z(crlf(BASIS), a, b);
  pruefe("CRLF bleibt", r.includes("\r\n") && !/[^\r]\n/.test(r) && r.includes("Milch\r\n") && r.includes("#rad ^ccc333"), JSON.stringify(r.slice(0, 200)));
  const ohne = BASIS.replace(/\n$/, "");
  pruefe("ohne Endumbruch", !z(ohne, ohne, ersetze(ohne, "Milch und Brot", "Milch")).endsWith("\n"));
}
// 10 Idempotenz und Gleichheit
{
  const a = ersetze(BASIS, "Milch und Brot", "Milch");
  pruefe("a = b", z(BASIS, a, a) === a);
  pruefe("b = Basis", z(BASIS, a, BASIS) === a);
  pruefe("a = Basis", z(BASIS, BASIS, a) === a);
  const b = ersetze(BASIS, "^ccc333", "#rad ^ccc333");
  const m = z(BASIS, a, b);
  pruefe("Idempotenz", z(BASIS, m, m) === m && z(BASIS, m, b) === m && z(BASIS, a, m) === m, z(BASIS, m, b));
}
// 11 ohne Basis: nichts geht verloren
{
  const a = ersetze(ersetze(BASIS, "- [x] Alte Sache ^ddd444\n", ""), "Milch und Brot", "Milch");
  const b = ersetze(BASIS, "- [ ] Fahrrad reparieren ^ccc333", "- [ ] Neu ^ggg777\n- [ ] Fahrrad reparieren ^ccc333");
  const r = Z.zusammenfuehren(null, a, b);
  pruefe("ohne Basis: geloeschte Karte bleibt", r.text.includes("^ddd444"), r.text);
  pruefe("ohne Basis: neue Karte da", r.text.includes("^ggg777"));
  pruefe("ohne Basis: Aenderung da", r.text.includes("Beschreibung: Milch\n"), r.text);
  pruefe("ohne Basis: Bericht", r.bericht.ohneBasis === true);
}
// 12 Basiswahl aus dem Verlauf
{
  const v1 = BASIS;
  const v2 = ersetze(BASIS, "Milch und Brot", "Milch");
  const v0 = ersetze(BASIS, "- [ ] Fahrrad reparieren ^ccc333\n", "");
  const a = ersetze(v2, "^ccc333", "#rad ^ccc333");
  const b = ersetze(v2, "- [x] Alte Sache ^ddd444", "- [x] Alte Sache erledigt ^ddd444");
  pruefe("Basiswahl nimmt naechste", Z.basisWaehlen([v0, v1, v2], a, b) === v2);
  pruefe("Basiswahl ueberspringt a und b", Z.basisWaehlen([a, b], a, b) === null);
  pruefe("Basiswahl leer", Z.basisWaehlen([], a, b) === null);
}
// 13 Konfliktkopien erkennen
{
  const ja = ["Aufgaben.sync-conflict-20261221-101500-ABCDEFG.md", "Aufgaben (conflicted copy 2026-12-21 101500).md",
    "Aufgaben (Jonas's conflicted copy 2026-12-21).md", "Aufgaben (SFConflict jonas 2026-12-21-10-15-00).md", "aufgaben.sync-conflict-1.MD".replace("aufgaben", "Aufgaben")];
  const nein = ["Aufgaben.md", "Aufgaben-Archiv.md", "Aufgaben-Archiv.sync-conflict-20261221-101500-ABCDEFG.md", "Aufgabenliste.md", "Aufgaben.sync-conflict-1.txt", "Konflikte.md"];
  for (const n of ja) pruefe("Konfliktkopie: " + n, Z.istKonfliktkopie(n, "Aufgaben.md"));
  for (const n of nein) pruefe("keine Konfliktkopie: " + n, !Z.istKonfliktkopie(n, "Aufgaben.md"));
  pruefe("Archiv-Kopie zum Archiv", Z.istKonfliktkopie("Aufgaben-Archiv.sync-conflict-20261221-101500-ABCDEFG.md", "Aufgaben-Archiv.md"));
}
// 14 gleiche Zeile an derselben Stelle verschieden: beide bleiben (Vereinigung)
{
  const a = ersetze(BASIS, "  Beschreibung: Milch und Brot", "  Beschreibung: Milch");
  const b = ersetze(BASIS, "  Beschreibung: Milch und Brot", "  Beschreibung: Brot");
  const r = Z.zusammenfuehren(BASIS, a, b);
  pruefe("Widerspruch: beide Zeilen", r.text.includes("  Beschreibung: Milch\n  Beschreibung: Brot") && r.bericht.beide.includes("aaa111"), r.text);
}
// 15 doppelte ID im Text (zweite Zeile ist Freitext)
{
  const t = ersetze(BASIS, "- [ ] Fahrrad reparieren ^ccc333", "- [ ] Fahrrad reparieren ^ccc333\n- [ ] Doppelt ^ccc333");
  pruefe("doppelte ID bleibt erhalten", z(t, t, ersetze(t, "Milch und Brot", "M")).includes("- [ ] Doppelt ^ccc333"));
}

// 16 echte Board-Datei (Kopie): Zerlegen ist verlustfrei, Simulation zweier Geraete
const datei = process.argv[2];
if (datei && fs.existsSync(datei)) {
  const echt = fs.readFileSync(datei, "utf8");
  pruefe("echt: a=b=Basis", z(echt, echt, echt) === echt);
  const kartenZeilen = echt.split(/\r?\n/).map((l, i) => [l, i]).filter(([l]) => /^- \[[ xX-]\] .*\^[0-9a-z]{4,12}\s*$/.test(l));
  const nimm = k => kartenZeilen[Math.floor(kartenZeilen.length * k)][0];
  const k1 = nimm(0.1), k2 = nimm(0.5), k3 = nimm(0.9);
  const a = echt.replace(k1, k1.replace("- [ ]", "- [x]").replace(/ \^/, " geändertA ^"));
  const b = echt.replace(k2, k2.replace(/ \^/, " geändertB ^")).replace(k3 + (echt.includes("\r\n") ? "\r\n" : "\n"), "");
  const t0 = Date.now();
  const r = Z.zusammenfuehren(echt, a, b);
  const ms = Date.now() - t0;
  pruefe("echt: A drin", r.text.includes(" geändertA ^"));
  pruefe("echt: B drin", r.text.includes(" geändertB ^"));
  pruefe("echt: geloeschte weg", !r.text.split(/\r?\n/).includes(k3));
  pruefe("echt: Laenge plausibel", Math.abs(r.text.length - echt.length) < k3.length + 40, r.text.length + " vs " + echt.length);
  const erwartet = a.replace(k2, k2.replace(/ \^/, " geändertB ^")).replace(k3 + (echt.includes("\r\n") ? "\r\n" : "\n"), "");
  pruefe("echt: Ergebnis = Hand-Mischung", r.text === erwartet);
  pruefe("echt: Laufzeit unter 2 s (" + ms + " ms)", ms < 2000);
  const r2 = Z.zusammenfuehren(null, a, b);
  pruefe("echt ohne Basis: geloeschte bleibt", r2.text.split(/\r?\n/).some(l => l.includes(k3.slice(-8))));
  console.log("echte Datei: " + kartenZeilen.length + " Karten, Mischen " + ms + " ms");
}

console.log(ok + " ok, " + fehl + " Fehler");
process.exit(fehl ? 1 : 0);
