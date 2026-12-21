// Reine v2-Funktionen der Board-Maske (^3a58b7): Ordnername, Archiv, Wecken. Aufruf: node test/v2.js
const BM = require("../src/format.js");
let fehler = 0;
const pruefe = (name, ok, info) => { console.log((ok ? "ok    " : "FEHLT ") + name + (ok || info === undefined ? "" : "  " + JSON.stringify(info))); if (!ok) fehler++; };
const KI = /^(ki|claude)$/i;

pruefe("Ordner: Beispiel aus der Karte", BM.ordnerName({id: "3a58b7", text: "Board-Maske", seit: "2026-12-13"}, "2026-12-14") === "20261213_board-maske_3a58b7");
pruefe("Ordner: Umlaute und Sonderzeichen", BM.ordnerName({id: "abc123", text: "Größe für Übergabe: Straße & Co.", seit: ""}, "2026-12-14") === "20261214_groesse-fuer-uebergabe-strasse-co_abc123", BM.ordnerName({id: "abc123", text: "Größe für Übergabe: Straße & Co.", seit: ""}, "2026-12-14"));
const lang = BM.slug("Board-Maske (Open-Source-Board) auf den Stand unseres Boards bringen und vieles mehr");
pruefe("Ordner: langer Titel endet an Wortgrenze, höchstens 40", lang.length <= 40 && !lang.endsWith("-") && "board-maske-open-source-board-auf-den-stand-unseres".startsWith(lang), lang);
pruefe("Ordner: leerer Titel", BM.slug("!!!") === "karte");
pruefe("Ordner: v1 und v2 werden über die Kennung gefunden", BM.ordnerFuer("3a58b7", "3a58b7") && BM.ordnerFuer("20261213_board-maske_3a58b7", "3a58b7") && !BM.ordnerFuer("20261213_x_13a58b7", "3a58b7"));

const m = BM.lesen("# T\n\n## Offen\n- [ ] A ^aaaaa1\n\n## Wartet auf\n\n## Zurückgestellt\n\n## Erledigt\n- [x] Alt erledigt:2026-11-29 ^aaaaa2\n- [x] Frisch erledigt:2026-12-01 ^aaaaa3\n\n## Verworfen\n- [-] Alt verworfen:2026-11-14 ^aaaaa4\n- [-] Frisch verworfen:2026-11-15 ^aaaaa5\n");
const f = BM.archivFaellig(m, "2026-12-14").map(e => e.id).sort().join(",");
pruefe("Archiv: Erledigt ab 14 Tagen, Verworfen ab 30 Tagen", f === "aaaaa2,aaaaa4", f);
const a1 = BM.archivText("", BM.archivFaellig(m, "2026-12-14"), "Aufgaben.md");
pruefe("Archiv: neue Datei mit Kopf und Abschnitten", a1.neu === 2 && a1.text.startsWith("# Aufgaben-Archiv\n") && /## Erledigt\n- \[x\] Alt erledigt:2026-11-29 \^aaaaa2/.test(a1.text) && /## Verworfen\n- \[-\] Alt verworfen:2026-11-14 \^aaaaa4/.test(a1.text), a1.text);
const a2 = BM.archivText(a1.text, BM.archivFaellig(m, "2026-12-14"), "Aufgaben.md");
pruefe("Archiv: zweiter Lauf doppelt nichts", a2.neu === 0 && a2.text === a1.text);
pruefe("Archiv: Name", BM.archivName("Aufgaben.md") === "Aufgaben-Archiv.md" && BM.archivName("board") === "board-Archiv.md");

const w = (notiz, jetzt) => BM.wartetBis(notiz, jetzt);
pruefe("WARTET BIS: Datum mit Uhrzeit", w("Stand 13.12. 22:51: WARTET BIS 14.12. 08:00: Start", "2026-12-14 07:00").bis === "2026-12-14 08:00");
pruefe("WARTET BIS: Wochentag und Jahr", w("Stand 13.12.2026 22:51: WARTET BIS Mo., 04.01.2027: Frist", "2026-12-14 07:00").bis === "2027-01-04 00:00");
pruefe("WARTET BIS: Jahreswechsel ohne Jahr", w("Stand 28.12. 10:00: WARTET BIS 03.01.: Antwort", "2026-12-30 07:00").bis === "2027-01-03 00:00", w("Stand 28.12. 10:00: WARTET BIS 03.01.: Antwort", "2026-12-30 07:00"));
pruefe("WARTET BIS: morgen", w("Stand 13.12. 22:51: WARTET BIS morgen: x", "2026-12-14 07:00").bis === "2026-12-14 00:00");
pruefe("WARTET BIS: nur die letzte Stand-Zeile zählt", !w("Stand 01.12. 10:00: WARTET BIS 02.12.: x\nStand 03.12. 10:00: LAEUFT: weiter", "2026-12-14 07:00").wartet);
const karte = (notiz, extra) => Object.assign(BM.leer("Wartet auf"), {id: "bbbbb1", text: "K", wer: "Ben", notiz}, extra || {});
pruefe("Wecken: erreicht", BM.weckGrund(karte("Stand 13.12. 22:51: WARTET BIS 14.12. 08:00: x"), "2026-12-14 08:00", 0, KI) !== "");
pruefe("Wecken: noch nicht erreicht", BM.weckGrund(karte("Stand 13.12. 22:51: WARTET BIS 14.12. 08:00: x"), "2026-12-14 07:59", 0, KI) === "");
pruefe("Wecken: nach eigener Zeile nicht doppelt", BM.weckGrund(karte("Stand 13.12. 22:51: WARTET BIS 14.12.: x\nAnna 14.12. 08:01 (Board): Wieder offen, WARTET BIS ist erreicht."), "2026-12-15 08:00", 0, KI) === "");
pruefe("Wecken: Wiedervorlage nach 7 Tagen ohne Datum", BM.weckGrund(karte("Ben 01.12. 10:00 (Board): Frage raus"), "2026-12-14 08:00", 7, KI) !== "" && BM.weckGrund(karte(""), "2026-12-14 08:00", 6, KI) === "");
pruefe("Wecken: KI allein mit ab: erreicht, ohne ab keine Wiedervorlage", BM.weckGrund(karte("", {wer: "Claude", allein: true, ab: "2026-12-14"}), "2026-12-14 08:00", 0, KI) !== "" && BM.weckGrund(karte("", {wer: "Claude", allein: true}), "2026-12-14 08:00", 30, KI) === "");
pruefe("Wecken: ab: in der Zukunft wartet weiter", BM.weckGrund(karte("", {ab: "2026-12-20"}), "2026-12-14 08:00", 30, KI) === "");
pruefe("Wecken: nur Wartet auf", BM.weckGrund(Object.assign(karte("Stand 13.12. 22:51: WARTET BIS 14.12.: x"), {status: "Offen"}), "2026-12-15 08:00", 30, KI) === "");

pruefe("Archiv: Standard 14 und 30 Tage", BM.ARCHIV_ERL === 14 && BM.ARCHIV_VERW === 30);
BM.archivEinstellen(0, "x");
pruefe("Archiv: Unsinn (0, Text) ändert nichts", BM.ARCHIV_ERL === 14 && BM.ARCHIV_VERW === 30);
BM.archivEinstellen(3, 60);
pruefe("Archiv: eingestellte Fristen gelten für Fälligkeit und Kopfzeile", BM.ARCHIV_ERL === 3 && BM.ARCHIV_VERW === 60
  && BM.archivFaellig(m, "2026-12-14").length >= f.split(",").filter(Boolean).length
  && /Erledigt nach 3 Tagen, Verworfen nach 60 Tagen/.test(BM.archivText("", [], "Aufgaben.md").text));
BM.archivEinstellen(14, 30);

// Sprache im Kopf (^dd770f, 21.12.2026): reist mit der Datei, Einrichtung laesst die Zeile stehen
{
  const k = BM.kopfLesen(["# T", "", "> Namen: Jonas, Claude", "> Sprache: EN", "> Projekte: a, b"]);
  pruefe("Kopf: Sprache gelesen, Namen und Projekte bleiben", k.sprache === "en" && k.namen.join() === "Jonas,Claude" && k.projekte.join() === "a,b", k);
  const z = BM.kopfSchreiben(["# T", "> Sprache: de", "> Projekte: a"], {titel: "X", namen: ["Jonas"], projekte: ["a"]});
  pruefe("Kopf: Einrichtung behaelt Sprache-Zeile", z.includes("> Sprache: de") && z.includes("> Projekte: a"), z);
}

console.log(fehler ? fehler + " FEHLER" : "ALLES OK");
process.exit(fehler ? 1 : 0);
