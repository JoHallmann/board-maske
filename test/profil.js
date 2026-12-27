/* Frisches Browserprofil für die Tests. Unter Windows prüft ein Chromium-Browser in einem ganz leeren Profil, ob das
   Windows-Konto ein leeres Passwort hat. Jede dieser Prüfungen zählt als falsche Anmeldung, nach etwa 10 davon sperrt
   Windows das Konto. Eine Vorlage der Datei „Local State“ mit dem schon geprüften Stand verhindert das.
   Ordner der Vorlage: Umgebungsvariable BOARD_PROFIL_VORLAGE oder im Klon: git config board.profilvorlage <Ordner> */
"use strict";
const fs = require("fs"), path = require("path"), {spawnSync} = require("child_process");
function vorlage(){
  if(process.env.BOARD_PROFIL_VORLAGE) return process.env.BOARD_PROFIL_VORLAGE;
  const r = spawnSync("git", ["config", "--get", "board.profilvorlage"], {cwd: __dirname, encoding: "utf8"});
  return (r.stdout || "").trim();
}
exports.profil = tmp => {
  const ziel = path.join(tmp, "profil"), ordner = vorlage();
  fs.mkdirSync(ziel, {recursive: true});
  if(ordner) fs.copyFileSync(path.join(ordner, "Local State"), path.join(ziel, "Local State"));
  else if(process.platform === "win32") console.error("Hinweis: keine Profilvorlage, jeder Start zählt als falsche Windows-Anmeldung (siehe test/profil.js)");
  return ziel;
};
