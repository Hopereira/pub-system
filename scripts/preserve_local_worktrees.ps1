# PubSystem: non-destructive preservation of Git worktrees on Windows.
# Never upload these copies: they may contain .env, secrets and customer data.
[CmdletBinding()]
param(
  [string]$Repo = "D:\Ficando_rico\Projetos\pub-system",
  [string]$BackupRoot = (Join-Path $env:USERPROFILE "PubSystem_Snapshots")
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
