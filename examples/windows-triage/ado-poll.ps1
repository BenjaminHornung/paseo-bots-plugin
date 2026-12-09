<#
.SYNOPSIS
  Pollt Azure DevOps (On-Premises) per Windows-Auth auf neue PR-Kommentare.
  Rein lesend. Gibt genau ein JSON-Objekt aus: { source, seeded, new: [...] }
  Erstausfuehrung (kein State) fuellt nur den State und meldet nichts Neues.
#>
[CmdletBinding()]
param(
  [string]$CollectionUrl = $env:PASEO_TRIAGE_ADO_COLLECTION,
  [string]$StatePath = '',
  # Testschalter: eigene Kommentare mitzaehlen (Produktion: aus, sonst Endlosschleife).
  [switch]$IncludeOwn
)

$ErrorActionPreference = 'Stop'
$OutputEncoding = [System.Text.Encoding]::UTF8
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
if (-not $StatePath) { $StatePath = Join-Path $PSScriptRoot 'state\ado-state.json' }
$stateDir = Split-Path -Parent $StatePath
# Marker-Datei als Testschalter, damit der Schedule-Aufruf unveraendert bleiben kann.
$includeOwn = $IncludeOwn -or (Test-Path -LiteralPath (Join-Path $stateDir 'include-own.on'))

function Invoke-Ado([string]$Url) {
  Invoke-RestMethod -Uri $Url -UseDefaultCredentials -TimeoutSec 30 `
    -Headers @{ Accept = 'application/json' }
}

function Save-State($Seen) {
  New-Item -ItemType Directory -Force -Path (Split-Path -Parent $StatePath) | Out-Null
  @{ seen = @($Seen) } | ConvertTo-Json -Depth 3 |
    Set-Content -LiteralPath $StatePath -Encoding UTF8
}

try {
  if (-not $CollectionUrl -or $CollectionUrl -notmatch '^https://[^/]+(?:/[^/?#]+)+/?$') {
    throw 'Set PASEO_TRIAGE_ADO_COLLECTION to the HTTPS collection URL.'
  }
  $base = $CollectionUrl.TrimEnd('/')
  $seeded = -not (Test-Path -LiteralPath $StatePath)
  $seen = @()
  if (-not $seeded) {
    $seen = @((Get-Content -LiteralPath $StatePath -Raw | ConvertFrom-Json).seen)
  }

  $connection = Invoke-Ado "$base/_apis/connectionData?connectOptions=1&lastChangeId=-1&lastChangeId64=-1"
  $userId = $connection.AuthenticatedUser.Id
  if ([string]::IsNullOrWhiteSpace($userId)) { throw 'ADO_USER_ID_MISSING' }

  $projects = (Invoke-Ado "$base/_apis/projects?`$top=100&api-version=6.0").value
  $prsById = @{}
  foreach ($project in $projects) {
    foreach ($filter in @('reviewerId', 'creatorId')) {
      $skip = 0
      while ($true) {
        $url = "$base/$($project.id)/_apis/git/pullrequests?searchCriteria.$filter=$userId&searchCriteria.status=active&`$top=100&`$skip=$skip&api-version=6.0"
        $page = (Invoke-Ado $url).value
        foreach ($pr in $page) {
          if (-not $prsById.ContainsKey($pr.pullRequestId)) {
            $pr | Add-Member -NotePropertyName _projectId -NotePropertyValue $project.id -Force
            $pr | Add-Member -NotePropertyName _projectName -NotePropertyValue $project.name -Force
            $prsById[$pr.pullRequestId] = $pr
          }
        }
        if ($page.Count -lt 100) { break }
        $skip += $page.Count
      }
    }
  }

  $new = @()
  $seenNow = [System.Collections.Generic.HashSet[string]]::new()
  foreach ($s in $seen) { [void]$seenNow.Add([string]$s) }

  foreach ($pr in $prsById.Values) {
    $repoId = $pr.repository.id
    $threadsUrl = "$base/$($pr._projectId)/_apis/git/repositories/$repoId/pullRequests/$($pr.pullRequestId)/threads?api-version=6.0"
    $threads = (Invoke-Ado $threadsUrl).value
    foreach ($thread in $threads) {
      if ($thread.isDeleted) { continue }
      foreach ($comment in @($thread.comments)) {
        if ($comment.isDeleted) { continue }
        # Nur echte Text-Kommentare: Systemmeldungen (Branch aktualisiert, Votes, Policy) rausfiltern.
        if ($comment.commentType -and $comment.commentType -ne 'text') { continue }
        if ($comment.author.displayName -like 'Microsoft*' -or $comment.author.uniqueName -like '*TeamFoundation*') { continue }
        if (-not $includeOwn -and $comment.author.id -eq $userId) { continue }
        $key = "$($pr.pullRequestId):$($thread.id):$($comment.id)"
        [void]$seenNow.Add($key)
        if ($seeded -or $seen -contains $key) { continue }
        $content = [string]$comment.content
        if ($content.Length -gt 4000) { $content = $content.Substring(0, 4000) }
        $new += [pscustomobject]@{
          project   = $pr._projectName
          prId      = $pr.pullRequestId
          title     = $pr.title
          url       = $pr.url
          threadId  = $thread.id
          commentId = $comment.id
          commentRef = "$($thread.id):$($comment.id)"
          author    = $comment.author.displayName
          created   = $comment.publishedDate
          content   = $content
        }
      }
    }
  }

  Save-State @($seenNow)
  [pscustomobject]@{ source = 'azure-devops'; seeded = $seeded; new = $new } |
    ConvertTo-Json -Depth 6
}
catch {
  [pscustomobject]@{ source = 'azure-devops'; seeded = $false; new = @(); error = $_.Exception.Message } |
    ConvertTo-Json -Depth 6
}
