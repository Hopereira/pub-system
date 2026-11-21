# PubSystem: non-destructive preservation of Git worktrees on Windows.
# Never upload these copies: they may contain .env, secrets and customer data.
[CmdletBinding()]
param(
  [string]$Repo = "D:\Ficando_rico\Projetos\pub-system",
  [string]$BackupRoot = (Join-Path $env:USERPROFILE "PubSystem_Snapshots"),
  [string[]]$AdditionalRepositories = @(),
  [bool]$DiscoverSiblingRepositories = $true
)
Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"
if (-not (Get-Command git -ErrorAction SilentlyContinue)) { throw "Git unavailable" }
if (-not (Get-Command robocopy.exe -ErrorAction SilentlyContinue)) { throw "Robocopy unavailable" }
if (-not (Test-Path -LiteralPath $Repo -PathType Container)) { throw "Repo missing: $Repo" }
$Repo = (Resolve-Path -LiteralPath $Repo).ProviderPath.TrimEnd('\')
$rootText = (& git -C $Repo rev-parse --show-toplevel | Out-String).Trim()
if ($LASTEXITCODE -ne 0) { throw "git rev-parse failed" }
$root = (Resolve-Path -LiteralPath $rootText).ProviderPath.TrimEnd('\')
if ($LASTEXITCODE -ne 0 -or $root -ine $Repo) { throw "Run from the main repository checkout, not a linked worktree: $root" }
$BackupRoot = [IO.Path]::GetFullPath($BackupRoot).TrimEnd('\')
$prefix = $Repo + '\'
if ($BackupRoot -ieq $Repo -or $BackupRoot.StartsWith($prefix, [StringComparison]::OrdinalIgnoreCase)) {
  throw "BackupRoot must not be inside the repository"
}
New-Item -ItemType Directory -Path $BackupRoot -Force | Out-Null
$dest = Join-Path $BackupRoot ("pubsystem-{0}-{1}" -f (Get-Date -Format "yyyyMMdd-HHmmss"), [guid]::NewGuid().ToString("N").Substring(0,8))
New-Item -ItemType Directory -Path $dest -Force | Out-Null
$porcelain = @(& git -C $Repo worktree list --porcelain)
if ($LASTEXITCODE -ne 0) { throw "git worktree list failed" }
$paths = @($porcelain | Where-Object { $_ -match '^worktree (.+)$' } | ForEach-Object { ($_ -replace '^worktree ', '').Trim() })
if ($paths.Count -eq 0) { throw "No worktrees found" }
# Detect standalone Git clones alongside the primary repository, not just linked worktrees.
# Explicit -AdditionalRepositories can include other independent PubSystem clones.
$knownWorktrees = [System.Collections.Generic.HashSet[string]]::new([StringComparer]::OrdinalIgnoreCase)
foreach ($w in $paths) {
  [void]$knownWorktrees.Add([IO.Path]::GetFullPath($w).TrimEnd('\'))
}
$independent = @()
$candidates = @($AdditionalRepositories)
if ($DiscoverSiblingRepositories) {
  $parent = Split-Path -Parent $Repo
  $candidates += @(Get-ChildItem -LiteralPath $parent -Directory -Force -ErrorAction Stop |
    Where-Object { $_.Name -match '^pub[-_]?system' } | Select-Object -ExpandProperty FullName)
}
foreach ($candidate in ($candidates | Sort-Object -Unique)) {
  if (-not (Test-Path -LiteralPath $candidate -PathType Container)) {
    throw "Candidate independent repository does not exist: $candidate"
  }
  $candidateFull = (Resolve-Path -LiteralPath $candidate).ProviderPath.TrimEnd('\')
  if ($knownWorktrees.Contains($candidateFull)) { continue }
  if ($candidateFull -ieq $Repo -or $candidateFull.StartsWith($prefix, [StringComparison]::OrdinalIgnoreCase)) {
    continue
  }
  $top = (& git -C $candidateFull rev-parse --show-toplevel 2>$null | Out-String).Trim()
  if ($LASTEXITCODE -ne 0 -or -not $top) {
    if ($AdditionalRepositories -contains $candidate) { throw "Explicit candidate is not a Git repository: $candidate" }
    continue
  }
  $topFull = (Resolve-Path -LiteralPath $top).ProviderPath.TrimEnd('\')
  if ($topFull -ine $candidateFull) {
    if ($AdditionalRepositories -contains $candidate) { throw "Explicit candidate is not a Git root: $candidate" }
    continue
  }
  [void]$knownWorktrees.Add($candidateFull)
  $independent += $candidateFull
}
$inventory = @()
$sources = @([pscustomobject]@{ from=$Repo; to="repo-complete" })
$external = 0
foreach ($path in $paths) {
  $full = [IO.Path]::GetFullPath($path).TrimEnd('\')
  if ($BackupRoot -ieq $full -or $BackupRoot.StartsWith(($full + '\'),[StringComparison]::OrdinalIgnoreCase)) {
    throw "BackupRoot cannot be inside a linked worktree: $full"
  }
  if (-not (Test-Path -LiteralPath $full -PathType Container)) { throw "Missing worktree: $full" }
  $head = (& git -C $full rev-parse HEAD | Out-String).Trim()
  if ($LASTEXITCODE -ne 0) { throw "Cannot inspect HEAD: $full" }
  $branchName = (& git -C $full branch --show-current | Out-String).Trim()
  if ($LASTEXITCODE -ne 0) { throw "Cannot inspect branch: $full" }
  $status = (& git -C $full status --porcelain=v1 --untracked-files=all | Out-String).TrimEnd()
  if ($LASTEXITCODE -ne 0) { throw "Cannot inspect status: $full" }
  $inventory += [pscustomobject]@{ path=$full; head=$head; branch=$branchName; dirty=($status.Length -gt 0); status=$status }
  if ($full -ine $Repo -and -not $full.StartsWith($prefix,[StringComparison]::OrdinalIgnoreCase)) {
    $external++
    $sources += [pscustomobject]@{ from=$full; to=("external-worktree-{0:D3}" -f $external) }
  }
}
# All independent clones are copied in full, including their own .git and ignored files.
# Their linked worktrees are captured too, including any external to the clone.
$clones = @()
foreach ($standalone in $independent) {
  if ($BackupRoot -ieq $standalone -or $BackupRoot.StartsWith(($standalone + '\'), [StringComparison]::OrdinalIgnoreCase)) {
    throw "BackupRoot cannot be inside an independent repository: $standalone"
  }
  $n = $clones.Count + 1
  $label = "independent-repo-{0:D3}" -f $n
  $sources += [pscustomobject]@{ from=$standalone; to=$label }
  $heads = @(& git -C $standalone worktree list --porcelain)
  if ($LASTEXITCODE -ne 0) { throw "Cannot list worktrees for independent repository: $standalone" }
  $clonePaths = @($heads | Where-Object { $_ -match '^worktree (.+)
  $target = Join-Path $dest $src.to
  $log = Join-Path $dest ($src.to + "-robocopy.log")
  Write-Host "Snapshot: $($src.from) -> $target"
  & robocopy.exe $src.from $target /E /XJ /COPY:DAT /DCOPY:DAT /R:1 /W:1 /NFL /NDL /NP "/LOG:$log" | Out-Null
  if ($LASTEXITCODE -ge 8) {
    throw "Robocopy exit $LASTEXITCODE; partial backup retained: $dest (see $log)"
  }
}
$bundle = Join-Path $dest "committed-refs.bundle"
& git -C $Repo bundle create $bundle --all | Out-Null
if ($LASTEXITCODE -ne 0) { throw "git bundle creation failed; directory snapshot retained: $dest" }
& git -C $Repo bundle verify $bundle
if ($LASTEXITCODE -ne 0) { throw "git bundle verification failed; directory snapshot retained: $dest" }
# Independent clones require independent bundles; the main repo bundle is not enough.
$cloneBundles = @()
foreach ($clone in $clones) {
  $cloneBundle = Join-Path $dest ($clone.label + "-committed-refs.bundle")
  & git -C $clone.from bundle create $cloneBundle --all | Out-Null
  if ($LASTEXITCODE -ne 0) { throw "Cannot create bundle for independent clone: $($clone.from)" }
  & git -C $clone.from bundle verify $cloneBundle
  if ($LASTEXITCODE -ne 0) { throw "Cannot verify bundle for independent clone: $($clone.from)" }
  $cloneBundles += [pscustomobject]@{
    repository=$clone.from; bundle=($clone.label + "-committed-refs.bundle")
    sha256=(Get-FileHash -LiteralPath $cloneBundle -Algorithm SHA256).Hash
  }
}
$hash = (Get-FileHash -LiteralPath $bundle -Algorithm SHA256).Hash
$manifest = [pscustomobject]@{
  timestamp=(Get-Date).ToString("o")
  source_repo=$Repo
  snapshot=$dest
  confidentiality="Do not upload: snapshot may include passwords, tokens, PII, .env and ignored data."
  bundle_sha256=$hash
  bundle_name="committed-refs.bundle"
  independent_clone_bundles=$cloneBundles
  standalone_repositories=$independent
  worktrees=$inventory
  copy_sources=$sources
  caveat="Junctions were intentionally not followed (/XJ); review separately if needed."
}
$manifest | ConvertTo-Json -Depth 8 | Set-Content -LiteralPath (Join-Path $dest "inventory.json") -Encoding UTF8
Write-Host "SNAPSHOT_CREATED: $dest"
Write-Host "BUNDLE_VERIFIED: PASS"
Write-Host "BUNDLE_SHA256: $hash"
Write-Host "WORKTREES_INVENTORIED: $($inventory.Count)"
Write-Host "INDEPENDENT_REPOSITORIES_SNAPSHOTTED: $($clones.Count)"
Write-Host "NEXT: review inventory.json; never upload raw backups or secrets."
 } | ForEach-Object { ($_ -replace '^worktree ', '').Trim() })
  foreach ($clonePath in $clonePaths) {
    $wp = [IO.Path]::GetFullPath($clonePath).TrimEnd('\')
    if (-not (Test-Path -LiteralPath $wp -PathType Container)) { throw "Missing linked worktree: $wp" }
    $head = (& git -C $wp rev-parse HEAD | Out-String).Trim()
    if ($LASTEXITCODE -ne 0) { throw "Cannot inspect HEAD: $wp" }
    $branchName = (& git -C $wp branch --show-current | Out-String).Trim()
    if ($LASTEXITCODE -ne 0) { throw "Cannot inspect branch: $wp" }
    $status = (& git -C $wp status --porcelain=v1 --untracked-files=all | Out-String).TrimEnd()
    if ($LASTEXITCODE -ne 0) { throw "Cannot inspect status: $wp" }
    $inventory += [pscustomobject]@{ path=$wp; head=$head; branch=$branchName; dirty=($status.Length -gt 0); status=$status; clone=$label }
    $nested = $wp.StartsWith(($standalone + '\'), [StringComparison]::OrdinalIgnoreCase)
    if ($wp -ine $standalone -and -not $nested -and -not $knownWorktrees.Contains($wp)) {
      [void]$knownWorktrees.Add($wp)
      $sources += [pscustomobject]@{ from=$wp; to=("$label-external-worktree-" + $wp.GetHashCode().ToString("x8")) }
    }
  }
  $clones += [pscustomobject]@{ from=$standalone; label=$label }
}
foreach ($src in $sources) {
  $target = Join-Path $dest $src.to
  $log = Join-Path $dest ($src.to + "-robocopy.log")
  Write-Host "Snapshot: $($src.from) -> $target"
  & robocopy.exe $src.from $target /E /XJ /COPY:DAT /DCOPY:DAT /R:1 /W:1 /NFL /NDL /NP "/LOG:$log" | Out-Null
  if ($LASTEXITCODE -ge 8) {
    throw "Robocopy exit $LASTEXITCODE; partial backup retained: $dest (see $log)"
  }
}
$bundle = Join-Path $dest "committed-refs.bundle"
& git -C $Repo bundle create $bundle --all | Out-Null
if ($LASTEXITCODE -ne 0) { throw "git bundle creation failed; directory snapshot retained: $dest" }
& git -C $Repo bundle verify $bundle
if ($LASTEXITCODE -ne 0) { throw "git bundle verification failed; directory snapshot retained: $dest" }
$hash = (Get-FileHash -LiteralPath $bundle -Algorithm SHA256).Hash
$manifest = [pscustomobject]@{
  timestamp=(Get-Date).ToString("o")
  source_repo=$Repo
  snapshot=$dest
  confidentiality="Do not upload: snapshot may include passwords, tokens, PII, .env and ignored data."
  bundle_sha256=$hash
  bundle_name="committed-refs.bundle"
  worktrees=$inventory
  copy_sources=$sources
  caveat="Junctions were intentionally not followed (/XJ); review separately if needed."
}
$manifest | ConvertTo-Json -Depth 8 | Set-Content -LiteralPath (Join-Path $dest "inventory.json") -Encoding UTF8
Write-Host "SNAPSHOT_CREATED: $dest"
Write-Host "BUNDLE_VERIFIED: PASS"
Write-Host "BUNDLE_SHA256: $hash"
Write-Host "WORKTREES_INVENTORIED: $($inventory.Count)"
Write-Host "NEXT: review inventory.json; never upload raw backups or secrets."
