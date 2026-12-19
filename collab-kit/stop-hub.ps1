# Stop the collaboration hub (bus/hub.json pid) and any hub.mjs / watch.mjs node processes belonging to this project folder.
$ErrorActionPreference = 'SilentlyContinue'
$root = Split-Path -Parent $PSScriptRoot
$stopped = @()
$hubJson = Join-Path $root 'bus\hub.json'
if (Test-Path -LiteralPath $hubJson) {
  try {
    $j = Get-Content -LiteralPath $hubJson -Raw -Encoding UTF8 | ConvertFrom-Json
    if ($j.pid) {
      $p = Get-Process -Id ([int]$j.pid) -ErrorAction SilentlyContinue
      if ($p) {
        Stop-Process -Id $p.Id -Force -ErrorAction SilentlyContinue
        $stopped += "hub(pid=$($p.Id))"
      }
    }
  } catch { }
}
$procs = Get-CimInstance Win32_Process -Filter "Name='node.exe'" -ErrorAction SilentlyContinue | Where-Object {
  $_.CommandLine -and ($_.CommandLine -like "*$root*") -and ($_.CommandLine -like '*hub.mjs*' -or $_.CommandLine -like '*watch.mjs*' -or $_.CommandLine -like '*lead-monitor.mjs*')
}
foreach ($p in $procs) {
  try {
    Stop-Process -Id $p.ProcessId -Force -ErrorAction Stop
    $stopped += "node(pid=$($p.ProcessId))"
  } catch { }
}
if ($stopped.Count -gt 0) {
  Write-Host "[collab] Closed: $($stopped -join ', ')"
} else {
  Write-Host '[collab] Collaboration hub is not running.'
}
exit 0