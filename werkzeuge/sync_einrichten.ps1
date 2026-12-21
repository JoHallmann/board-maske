<#
Board-Maske: Board-Ordner mit anderen Geräten abgleichen, ohne Server (Syncthing). Für Windows 10 und 11, ohne Adminrechte.

  Doppelklick auf sync_einrichten.cmd, oder:
  powershell -ExecutionPolicy Bypass -File sync_einrichten.ps1 [-Ordner PFAD] [-Datei BOARD.md] [-Mit GERAETE-ID] [-Verteiler] [-Wache]

  -Ordner     Board-Ordner (Standard: Board in Deinem Benutzerordner; nicht Dokumente, Downloads oder Desktop,
              die lässt Chrome nicht als ganzen Ordner zu)
  -Datei      vorhandene Board-Datei, die in den Ordner kopiert wird (nur wenn dort noch keine gleichnamige liegt)
  -Mit        Geräte-ID eines anderen Geräts, das mitmachen soll (mehrere mit Komma)
  -Verteiler  das Gerät unter -Mit läuft immer und stellt Dir die übrigen Geräte vor (z. B. ein Heimserver)
  -Wache      dieses Gerät läuft immer: mischt gleichzeitige Änderungen auch ohne offene Maske (braucht Node)

Was passiert: Syncthing wird installiert (winget, nur für Dich), startet unsichtbar und bei jeder Anmeldung,
der Ordner "board-maske" wird angelegt, am Ende steht Deine Geräte-ID. Mehrfach ausführen schadet nicht.
Lizenz MIT.
#>
param(
  [string]$Ordner = (Join-Path $HOME "Board"),
  [string]$Datei = "",
  [string[]]$Mit = @(),
  [switch]$Verteiler,
  [switch]$Wache
)
$ErrorActionPreference = "Stop"
$hier = Split-Path -Parent $MyInvocation.MyCommand.Path
function Sag($t) { Write-Host $t }
function Schritt($t) { Write-Host ""; Write-Host "== $t" -ForegroundColor Cyan }

# 1. Syncthing finden oder installieren
Schritt "Syncthing"
function Finde-Syncthing {
  $c = Get-Command syncthing -ErrorAction SilentlyContinue
  if ($c) { return $c.Source }
  $p = Get-ChildItem (Join-Path $env:LOCALAPPDATA "Microsoft\WinGet\Packages") -Filter syncthing.exe -Recurse -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($p) { return $p.FullName }
  return $null
}
$st = Finde-Syncthing
if (-not $st) {
  if (-not (Get-Command winget -ErrorAction SilentlyContinue)) {
    Sag "winget fehlt. Bitte Syncthing von https://syncthing.net/downloads/ holen (Windows, 64 bit), entpacken und dieses Skript erneut starten."
    exit 1
  }
  Sag "Installiere Syncthing (winget, nur für diesen Benutzer) ..."
  winget install --id Syncthing.Syncthing -e --scope user --accept-source-agreements --accept-package-agreements --disable-interactivity | Out-Null
  $st = Finde-Syncthing
  if (-not $st) { Sag "Installation hat nicht geklappt. Bitte https://syncthing.net/downloads/ nutzen."; exit 1 }
}
Sag "gefunden: $st"
$cfgDatei = (& $st paths | Select-String -Pattern "config\.xml" | Select-Object -First 1).ToString().Trim()
if (-not (Test-Path $cfgDatei)) { & $st generate --no-port-probing | Out-Null; Sag "Grundeinstellung angelegt." }

# 2. Starten (unsichtbar) und Autostart bei der Anmeldung
$autostart = [Environment]::GetFolderPath("Startup")
$wsh = New-Object -ComObject WScript.Shell
$lnk = $wsh.CreateShortcut((Join-Path $autostart "Syncthing (Board).lnk"))
$lnk.TargetPath = $st
$lnk.Arguments = "serve --no-browser --no-console"
$lnk.WindowStyle = 7
$lnk.Save()
function Laeuft { try { & $st cli show system 2>$null | Out-Null; return $LASTEXITCODE -eq 0 } catch { return $false } }
if (-not (Laeuft)) {
  Start-Process -FilePath $st -ArgumentList "serve", "--no-browser", "--no-console" -WindowStyle Hidden
  for ($i = 0; $i -lt 60 -and -not (Laeuft); $i++) { Start-Sleep -Milliseconds 500 }
  if (-not (Laeuft)) { Sag "Syncthing startet nicht. Bitte einmal ab- und wieder anmelden und das Skript erneut starten."; exit 1 }
}
Sag "läuft, startet künftig bei jeder Anmeldung."
$id = (& $st device-id).Trim()

# 3. Board-Ordner
Schritt "Board-Ordner"
New-Item -ItemType Directory -Force -Path $Ordner | Out-Null
$Ordner = (Resolve-Path $Ordner).Path
$ign = Join-Path $Ordner ".stignore"
$muster = @("// Board-Maske: bleibt auf jedem Gerät für sich", ".board-verlauf", ".board-konflikte", "*.board-tmp", "*.crswap")
$alt = if (Test-Path $ign) { Get-Content $ign -Encoding UTF8 } else { @() }
$fehlt = $muster | Where-Object { $alt -notcontains $_ }
if ($fehlt) { [IO.File]::WriteAllLines($ign, [string[]](@($alt) + @($fehlt)), (New-Object Text.UTF8Encoding $false)) }
if ($Datei) {
  $ziel = Join-Path $Ordner (Split-Path $Datei -Leaf)
  if (Test-Path $ziel) { Sag "$ziel gibt es schon, nicht überschrieben." } else { Copy-Item $Datei $ziel; Sag "Board-Datei kopiert: $ziel" }
}
$ordnerDa = (& $st cli config folders list) -contains "board-maske"
if (-not $ordnerDa) {
  & $st cli config folders add --id board-maske --label Board --path $Ordner --fswatcher-delays 2 --rescan-intervals 600 | Out-Null
  & $st cli config folders board-maske versioning type set simple | Out-Null
  Sag "Ordner angelegt: $Ordner (von anderen Geräten ersetzte Dateien: die letzten 5 Fassungen bleiben in .stversions)"
} else {
  $pfad = (& $st cli config folders board-maske path get).Trim()
  Sag "Ordner gibt es schon: $pfad"
  $Ordner = $pfad
}

# 4. Andere Geräte
foreach ($m in ($Mit -join ",").Split(",") | ForEach-Object { $_.Trim().ToUpper() } | Where-Object { $_ }) {
  Schritt "Gerät $m"
  if ((& $st cli config devices list) -notcontains $m) {
    $extra = @("--auto-accept-folders")
    if ($Verteiler) { $extra += "--introducer" }
    & $st cli config devices add --device-id $m --name ("Board-" + $m.Substring(0, 7)) @extra | Out-Null
  }
  if ((& $st cli config folders board-maske devices list) -notcontains $m) {
    & $st cli config folders board-maske devices add --device-id $m | Out-Null
  }
  Sag "verbunden und Board-Ordner geteilt."
}

# 5. Wache (nur für Geräte, die immer laufen)
if ($Wache) {
  Schritt "Wache"
  $node = Get-Command node -ErrorAction SilentlyContinue
  if (-not $node) { Sag "Node fehlt (https://nodejs.org). Ohne Wache mischt die Maske, sobald sie offen ist." }
  else {
    $js = Join-Path $hier "board_sync.js"
    $lnk2 = $wsh.CreateShortcut((Join-Path $autostart "Board-Sync Wache.lnk"))
    $wArgs = "`"$js`" `"$Ordner`" --wache --log `"" + (Join-Path $Ordner ".board-konflikte\wache.log") + "`""
    $lnk2.TargetPath = Join-Path $env:WINDIR "System32\conhost.exe"   # --headless: ohne Fenster
    $lnk2.Arguments = "--headless `"" + $node.Source + "`" " + $wArgs
    $lnk2.WindowStyle = 7
    $lnk2.Save()
    $alt = Get-CimInstance Win32_Process -Filter "Name = 'node.exe'" | Where-Object { $_.CommandLine -like "*board_sync.js*--wache*" -and $_.CommandLine -like "*$Ordner*" }
    if (-not $alt) { Start-Process -FilePath $node.Source -ArgumentList $wArgs -WindowStyle Hidden }
    Sag "läuft und startet bei jeder Anmeldung."
  }
}

Schritt "Fertig"
Sag "Deine Geräte-ID:"
Write-Host "  $id" -ForegroundColor Yellow
Sag ""
Sag "Board-Ordner: $Ordner"
Sag "Auf dem anderen Gerät dasselbe Skript mit dieser ID starten (sync_einrichten -Mit $id),"
Sag "dann hier noch einmal mit dessen ID. Am Handy: Syncthing-Fork, dort die ID eintragen oder"
Sag "den QR-Code scannen (http://127.0.0.1:8384, Aktionen, ID anzeigen)."
Sag "In der Maske: Board-Datei aus diesem Ordner öffnen, im Menü 'Ordner verbinden' und den Ordner wählen."
