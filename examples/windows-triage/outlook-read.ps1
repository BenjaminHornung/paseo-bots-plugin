<#
.SYNOPSIS
  Liest neue/un gelesene Inbox-Mails aus dem laufenden Outlook per COM.
  Rein lesend (kein Markieren/Senden/Loeschen). Gibt ein JSON-Objekt aus:
  { source, seeded, new: [...] }
  Erstausfuehrung meldet ungelesene Mails der Lookback-Zeit als "new".
#>
[CmdletBinding()]
param(
  [string]$StatePath = '',
  [int]$LookbackHours = 48,
  [int]$MaxItems = 20,
  [int]$BodyChars = 4000
)

if (-not $StatePath) { $StatePath = Join-Path $PSScriptRoot 'state\mail-state.json' }
# Rauschfilter: Muster, die nie eine Voranalyse brauchen (eine Regel pro Zeile, # = Kommentar).
function Read-Patterns([string]$path) {
  if (-not (Test-Path -LiteralPath $path)) { return @() }
  return @(Get-Content -LiteralPath $path -Encoding UTF8 |
    Where-Object { $_.Trim() -and -not $_.Trim().StartsWith('#') } |
    ForEach-Object { $_.Trim().ToLowerInvariant() })
}
$ignoreSenders = Read-Patterns (Join-Path $PSScriptRoot 'ignore-senders.txt')
$ignoreSubjects = Read-Patterns (Join-Path $PSScriptRoot 'ignore-subjects.txt')
$ErrorActionPreference = 'Stop'
$OutputEncoding = [System.Text.Encoding]::UTF8
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

# Outlook-COM braucht STA. Einmalig neu starten, wenn nicht schon STA.
if ([System.Threading.Thread]::CurrentThread.GetApartmentState() -ne 'STA') {
  & powershell.exe -NoProfile -STA -File $PSCommandPath `
    -StatePath $StatePath -LookbackHours $LookbackHours -MaxItems $MaxItems -BodyChars $BodyChars
  exit $LASTEXITCODE
}

function Save-State($Seen) {
  New-Item -ItemType Directory -Force -Path (Split-Path -Parent $StatePath) | Out-Null
  @{ seen = @($Seen) } | ConvertTo-Json -Depth 3 |
    Set-Content -LiteralPath $StatePath -Encoding UTF8
}

try {
  if (-not (Get-Process -Name OUTLOOK -ErrorAction SilentlyContinue)) {
    [pscustomobject]@{ source = 'outlook'; seeded = $false; new = @(); error = 'OUTLOOK_NOT_RUNNING' } |
      ConvertTo-Json -Depth 6
    exit 0
  }

  $seeded = -not (Test-Path -LiteralPath $StatePath)
  $seenBefore = @()
  if (-not $seeded) {
    $seenBefore = @((Get-Content -LiteralPath $StatePath -Raw | ConvertFrom-Json).seen)
  }
  $seenNow = [System.Collections.Generic.HashSet[string]]::new()
  foreach ($s in $seenBefore) { [void]$seenNow.Add([string]$s) }

  $ol = New-Object -ComObject Outlook.Application
  $inbox = $ol.Session.GetDefaultFolder(6)  # olFolderInbox
  $items = $inbox.Items
  $items.Sort('[ReceivedTime]', $true)
  $cutoff = (Get-Date).AddHours(-$LookbackHours)

  $new = @()
  $scanned = 0
  foreach ($item in $items) {
    if ($scanned -ge 200) { break }
    try { $received = [datetime]$item.ReceivedTime } catch { continue }
    if ($received -lt $cutoff) { break }
    $scanned++

    $entryId = [string]$item.EntryID
    if (-not $entryId -or $seenBefore -contains $entryId) { continue }
    # Kriterium ist "neu seit dem letzten Lauf", nicht "ungelesen": auch bereits gelesene neue Mail soll auffallen.
    if ($new.Count -ge $MaxItems) { break }
    [void]$seenNow.Add($entryId)

    $body = ''
    try { $body = [string]$item.Body } catch { $body = '' }
    if ($body.Length -gt $BodyChars) { $body = $body.Substring(0, $BodyChars) }

    $sender = [string]$item.SenderEmailAddress
    if ([string]::IsNullOrWhiteSpace($sender)) { $sender = [string]$item.SenderName }

    $subject = [string]$item.Subject
    $senderLower = $sender.ToLowerInvariant()
    $subjectLower = $subject.ToLowerInvariant()
    if ($ignoreSenders | Where-Object { $senderLower.Contains($_) }) { continue }
    if ($ignoreSubjects | Where-Object { $subjectLower.Contains($_) }) { continue }
    $sha = [Security.Cryptography.SHA256]::Create()
    try {
      $digest = $sha.ComputeHash([Text.Encoding]::UTF8.GetBytes($entryId))
      $caseId = 'outlook-' + [BitConverter]::ToString($digest).Replace('-', '').ToLowerInvariant()
    } finally { $sha.Dispose() }
    $new += [pscustomobject]@{
      caseId    = $caseId
      entryId   = $entryId
      from      = $sender
      fromName  = [string]$item.SenderName
      subject   = [string]$item.Subject
      received  = $received.ToString('o')
      unread    = [bool]$item.Unread
      body      = $body
    }
  }

  Save-State @($seenNow)
  [pscustomobject]@{ source = 'outlook'; seeded = $seeded; new = $new } |
    ConvertTo-Json -Depth 6
}
catch {
  [pscustomobject]@{ source = 'outlook'; seeded = $false; new = @(); error = $_.Exception.Message } |
    ConvertTo-Json -Depth 6
}
finally {
  if ($inbox) { [void][System.Runtime.InteropServices.Marshal]::FinalReleaseComObject($inbox) }
  if ($ol) { [void][System.Runtime.InteropServices.Marshal]::FinalReleaseComObject($ol) }
}
