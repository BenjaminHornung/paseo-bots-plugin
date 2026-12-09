[CmdletBinding()]
param(
  [Parameter(Mandatory = $true)][string]$CollectionUrl,
  [Parameter(Mandatory = $true)][string]$PullRequestUrl,
  [Parameter(Mandatory = $true)][string]$CommentRefs
)

$ErrorActionPreference = 'Stop'
$collection = [uri]$CollectionUrl
if (-not $collection.IsAbsoluteUri -or $collection.Scheme -ne 'https' -or
    $collection.UserInfo -or $collection.Query -or $collection.Fragment) {
  throw 'ADO_COLLECTION_URL_INVALID'
}

$base = $collection.AbsoluteUri.TrimEnd('/')
$pattern = '^' + [regex]::Escape($base) + '/[^/?#%]+/_apis/git/repositories/(?<repo>[a-f0-9-]{36})/pullRequests/(?<pr>[0-9]+)/?$'
$prAddress = [regex]::Match($PullRequestUrl, $pattern, 'IgnoreCase')
if (-not $prAddress.Success) { throw 'ADO_PULL_REQUEST_OUTSIDE_COLLECTION' }
$prUrl = $PullRequestUrl.TrimEnd('/')
$repoUrl = $prUrl -replace '/pullRequests/[0-9]+$', ''
$references = @($CommentRefs -split ',' | ForEach-Object { $_.Trim() } | Select-Object -Unique)
if ($references | Where-Object { $_ -notmatch '^[1-9][0-9]*:[1-9][0-9]*$' }) {
  throw 'ADO_COMMENT_REFS_INVALID'
}

function Read-Ado([string]$Address) {
  Invoke-RestMethod -Uri $Address -UseDefaultCredentials -MaximumRedirection 0 -TimeoutSec 20 -Headers @{ Accept = 'application/json' }
}

$pr = Read-Ado "${prUrl}?api-version=6.0"
$threadsById = @{}
$fileLines = @{}
$iterations = $null

function Get-ReviewPosition($Thread) {
  $tracking = $Thread.pullRequestThreadContext.trackingCriteria
  if ($tracking.origFilePath -and ($tracking.origRightFileStart.line -or $tracking.origLeftFileStart.line)) {
    return [pscustomobject]@{
      path = $tracking.origFilePath
      leftStart = $tracking.origLeftFileStart
      leftEnd = $tracking.origLeftFileEnd
      rightStart = $tracking.origRightFileStart
      rightEnd = $tracking.origRightFileEnd
    }
  }
  return [pscustomobject]@{
    path = $Thread.threadContext.filePath
    leftStart = $Thread.threadContext.leftFileStart
    leftEnd = $Thread.threadContext.leftFileEnd
    rightStart = $Thread.threadContext.rightFileStart
    rightEnd = $Thread.threadContext.rightFileEnd
  }
}

function Get-CodeExcerpt([string]$Path, [string]$Commit, [int]$Line) {
  if ($Commit -notmatch '^[a-f0-9]{40}$') { return $null }
  $key = "$Commit/$Path"
  if (-not $fileLines.ContainsKey($key)) {
    $encoded = [uri]::EscapeDataString($Path)
    try {
      $item = Read-Ado "$repoUrl/items?path=$encoded&versionDescriptor.version=$Commit&versionDescriptor.versionType=commit&includeContent=true&api-version=6.0"
      $fileLines[$key] = if ($item.content -is [string] -and $item.content -notmatch [string][char]0) {
        @($item.content -split '\r?\n')
      }
    } catch { $fileLines[$key] = $null }
  }

  $lines = $fileLines[$key]
  if (-not $lines -or $Line -gt $lines.Count) { return $null }
  $from = [Math]::Max(1, $Line - 3)
  $to = [Math]::Min($lines.Count, $Line + 3)
  return @($from..$to | ForEach-Object {
    $text = $lines[$_ - 1]
    if ($text.Length -gt 300) { $text = $text.Substring(0, 300) + ' [...]' }
    [pscustomobject]@{ line = $_; text = $text }
  })
}

$comments = foreach ($reference in $references) {
  $threadId, $commentId = $reference.Split(':')
  if (-not $threadsById.ContainsKey($threadId)) {
    $threadsById[$threadId] = Read-Ado "$prUrl/threads/${threadId}?api-version=6.0"
  }
  $thread = $threadsById[$threadId]
  $comment = $thread.comments | Where-Object { $_.id -eq $commentId -and -not $_.isDeleted -and $_.commentType -eq 'text' } | Select-Object -First 1
  if ($thread.isDeleted -or -not $comment) { throw "ADO_REVIEW_COMMENT_NOT_FOUND: $reference" }

  $position = Get-ReviewPosition $thread
  $iteration = $thread.pullRequestThreadContext.iterationContext
  $anchors = @()
  if ($position.path -and ($position.leftStart.line -or $position.rightStart.line)) {
    if ($null -eq $iterations) {
      $iterations = @{}
      try {
        foreach ($item in (Read-Ado "$prUrl/iterations?api-version=6.0").value) { $iterations[[int]$item.id] = $item }
      } catch {
        # Keep the location and report the missing historical revision without using a different one.
      }
    }
    $first = [int]$iteration.firstComparingIteration
    $second = [int]$iteration.secondComparingIteration
    $leftCommit = if ($first -eq $second) { $iterations[$second].commonRefCommit.commitId } else { $iterations[$first].sourceRefCommit.commitId }
    $sides = @(
      @{ name = 'before'; commit = $leftCommit; start = $position.leftStart; end = $position.leftEnd },
      @{ name = 'after'; commit = $iterations[$second].sourceRefCommit.commitId; start = $position.rightStart; end = $position.rightEnd }
    )
    $anchors = @(foreach ($side in $sides) {
      if (-not $side.start.line) { continue }
      [pscustomobject]@{
        side = $side.name
        path = $position.path
        start = $side.start
        end = $side.end
        commit = $side.commit
        excerpt = @(Get-CodeExcerpt $position.path $side.commit $side.start.line)
      }
    })
  }

  $previous = @($thread.comments | Where-Object { $_.id -lt [int]$commentId -and -not $_.isDeleted -and $_.commentType -eq 'text' } |
    Sort-Object id | Select-Object -Last 3 | ForEach-Object {
      $body = [string]$_.content
      [pscustomobject]@{ id = $_.id; author = $_.author.displayName; text = $body.Substring(0, [Math]::Min(1500, $body.Length)) }
    })
  $text = [string]$comment.content
  [pscustomobject]@{
    threadId = $thread.id
    commentId = $comment.id
    author = $comment.author.displayName
    text = $text.Substring(0, [Math]::Min(4000, $text.Length))
    iteration = $iteration
    anchors = $anchors
    previousComments = $previous
  }
}

[pscustomobject]@{
  pullRequestId = $pr.pullRequestId
  repository = $pr.repository.name
  title = $pr.title
  sourceRef = $pr.sourceRefName
  targetRef = $pr.targetRefName
  comments = @($comments)
} | ConvertTo-Json -Depth 10
