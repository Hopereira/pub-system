# PubSystem: safe LOCAL snapshot of Git roots and worktrees, including sibling clones.
# The snapshot may contain secrets/PII. NEVER commit, upload or attach it to issues.
# This script NEVER performs reset, clean, prune, checkout, commit, push, merge or deploy.
[CmdletBinding()]
param(
    [string]$Repo = "D:\Ficando_rico\Projetos\pub-system",
    [string]$BackupRoot = (Join-Path $env:USERPROFILE "PubSystem_Snapshots"),
    [string[]]$AdditionalRepositories = @(),
    [bool]$DiscoverSiblingRepositories = $true
)
Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

function Normalize-LocalPath([string]$Path) {
    if (-not (Test-Path -LiteralPath $Path -PathType Container)) {
        throw "Missing directory: $Path"
    }
    return (Resolve-Path -LiteralPath $Path).ProviderPath.TrimEnd('\')
}
function Git-Read([string]$At, [string[]]$Arguments) {
    $output = @(& git -C $At @Arguments)
    if ($LASTEXITCODE -ne 0) {
        throw "Git read failed in $At : $($Arguments -join ' ')"
    }
    return $output
}
function Is-Within([string]$Path, [string]$Root) {
    return ($Path -ieq $Root -or $Path.StartsWith(($Root + '\'),[StringComparison]::OrdinalIgnoreCase))
}
function Verify-ExactCopy([string]$From, [string]$To) {
    # Full SHA-256 over all regular files, including untracked/ignored files and Git objects.
    # A source mutated while copying will fail verification. Junction/reparse points are
    # excluded from traversal by Robocopy /XJ and require manual inspection.
    $sourceFiles = @(Get-ChildItem -LiteralPath $From -File -Recurse -Force -ErrorAction Stop)
    $destinationFiles = @(Get-ChildItem -LiteralPath $To -File -Recurse -Force -ErrorAction Stop)
    if ($sourceFiles.Count -ne $destinationFiles.Count) {
        throw "File count mismatch: $From ($($sourceFiles.Count)) vs $To ($($destinationFiles.Count))"
    }
    foreach ($file in $sourceFiles) {
        $relative = $file.FullName.Substring($From.Length).TrimStart('\')
        $copy = Join-Path $To $relative
        if (-not (Test-Path -LiteralPath $copy -PathType Leaf)) {
            throw "Missing copied file: $relative"
        }
        $destFile = Get-Item -LiteralPath $copy -Force
        if ($file.Length -ne $destFile.Length) {
            throw "File size mismatch: $relative"
        }
        $h1 = (Get-FileHash -LiteralPath $file.FullName -Algorithm SHA256).Hash
        $h2 = (Get-FileHash -LiteralPath $copy -Algorithm SHA256).Hash
        if ($h1 -ne $h2) {
            throw "File hash mismatch: $relative"
        }
    }
    return $sourceFiles.Count
}

if (-not (Get-Command git -ErrorAction SilentlyContinue)) { throw "Git unavailable" }
if (-not (Get-Command robocopy.exe -ErrorAction SilentlyContinue)) { throw "Robocopy unavailable" }
$Repo = Normalize-LocalPath $Repo
$rootText = (Git-Read $Repo @("rev-parse","--show-toplevel") | Out-String).Trim()
$root = Normalize-LocalPath $rootText
if ($root -ine $Repo) { throw "Provide the checkout root, not a nested directory: $root" }
$BackupRoot = [IO.Path]::GetFullPath($BackupRoot).TrimEnd('\')
if (Is-Within $BackupRoot $Repo) { throw "BackupRoot cannot be inside the repository" }

# Identify separate Git roots alongside the main checkout. git worktree list alone
# does NOT discover standalone clones (e.g. pub-system-016i-baseline-main).
$roots = @([pscustomobject]@{ path=$Repo; label="primary" })
$rootSeen = [System.Collections.Generic.HashSet[string]]::new([StringComparer]::OrdinalIgnoreCase)
[void]$rootSeen.Add($Repo)
$candidates = @($AdditionalRepositories)
if ($DiscoverSiblingRepositories) {
    $parent = Split-Path -Parent $Repo
    $candidates += @(Get-ChildItem -LiteralPath $parent -Directory -Force |
        Where-Object { $_.Name -match '^pub[-_]?system' } |
        Select-Object -ExpandProperty FullName)
}
$skippedCandidates = @()
foreach ($candidate in ($candidates | Sort-Object -Unique)) {
    if (-not (Test-Path -LiteralPath $candidate -PathType Container)) {
        throw "Candidate directory not found: $candidate"
    }
    $path = Normalize-LocalPath $candidate
    if ($rootSeen.Contains($path)) { continue }
    $rawRoot = (& git -C $path rev-parse --show-toplevel 2>$null | Out-String).Trim()
    if ($LASTEXITCODE -ne 0 -or -not $rawRoot) {
        $skippedCandidates += $path
        if ($AdditionalRepositories -contains $candidate) {
            throw "Explicit additional directory is not Git: $path"
        }
        continue
    }
    $candidateRoot = Normalize-LocalPath $rawRoot
    if ($candidateRoot -ine $path) {
        $skippedCandidates += $path
        if ($AdditionalRepositories -contains $candidate) {
            throw "Explicit additional path is not a Git root: $path"
        }
        continue
    }
    [void]$rootSeen.Add($candidateRoot)
    $roots += [pscustomobject]@{
        path=$candidateRoot
        label=("independent-{0:D3}" -f $roots.Count)
    }
}

$inventory = @()
$sources = @()
$worktreeSeen = [System.Collections.Generic.HashSet[string]]::new([StringComparer]::OrdinalIgnoreCase)
$externalCount = 0
foreach ($gitRoot in $roots) {
    if (Is-Within $BackupRoot $gitRoot.path) {
        throw "BackupRoot cannot be inside a discovered Git root: $($gitRoot.path)"
    }
    $sources += [pscustomobject]@{
        from=$gitRoot.path
        to=($gitRoot.label + "-complete")
    }
    $records = Git-Read $gitRoot.path @("worktree","list","--porcelain")
    $worktrees = @($records | Where-Object { $_ -match '^worktree ' } |
        ForEach-Object { ($_ -replace '^worktree ', '').Trim() })
    if ($worktrees.Count -eq 0) { throw "No Git worktree reported for $($gitRoot.path)" }
    foreach ($item in $worktrees) {
        $p = Normalize-LocalPath $item
        if (Is-Within $BackupRoot $p) { throw "BackupRoot inside linked worktree: $p" }
        if ($worktreeSeen.Contains($p)) { continue }
        [void]$worktreeSeen.Add($p)
        $head = (Git-Read $p @("rev-parse","HEAD") | Out-String).Trim()
        $branchName = (Git-Read $p @("branch","--show-current") | Out-String).Trim()
        $status = (Git-Read $p @("status","--porcelain=v1","--untracked-files=all") | Out-String).TrimEnd()
        $inventory += [pscustomobject]@{
            path=$p; root=$gitRoot.path; branch=$branchName
            head=$head; dirty=($status.Length -gt 0); status=$status
        }
        if (-not (Is-Within $p $gitRoot.path)) {
            $externalCount++
            $sources += [pscustomobject]@{
                from=$p
                to=("external-worktree-{0:D3}" -f $externalCount)
            }
        }
    }
}

# Prevent recursive copying if the destination is under ANY source root.
foreach ($source in $sources) {
    if (Is-Within $BackupRoot $source.from) {
        throw "BackupRoot is inside copy source: $($source.from)"
    }
}

New-Item -ItemType Directory -Path $BackupRoot -Force | Out-Null
$dest = Join-Path $BackupRoot ("pubsystem-{0}-{1}" -f
    (Get-Date -Format "yyyyMMdd-HHmmss"),
    [guid]::NewGuid().ToString("N").Substring(0,8))
New-Item -ItemType Directory -Path $dest -Force | Out-Null

$copyResults = @()
foreach ($source in $sources) {
    $target = Join-Path $dest $source.to
    $log = Join-Path $dest ($source.to + "-robocopy.log")
    Write-Host "Copying $($source.from) to $target"
    & robocopy.exe $source.from $target /E /XJ /COPY:DAT /DCOPY:DAT /R:1 /W:1 /NFL /NDL /NP "/LOG:$log" | Out-Null
    $code = $LASTEXITCODE
    if ($code -ge 8) {
        throw "Robocopy failed ($code); partial snapshot at $dest. Review $log"
    }
    $verifiedCount = Verify-ExactCopy $source.from $target
    $copyResults += [pscustomobject]@{
        source=$source.from
        destination=$target
        regular_files_verified_sha256=$verifiedCount
        robocopy_exit_code=$code
    }
}

$bundles = @()
foreach ($gitRoot in $roots) {
    $bundleName = $gitRoot.label + "-refs.bundle"
    $bundlePath = Join-Path $dest $bundleName
    & git -C $gitRoot.path bundle create $bundlePath --all | Out-Null
    if ($LASTEXITCODE -ne 0) { throw "Bundle creation failed: $($gitRoot.path)" }
    & git -C $gitRoot.path bundle verify $bundlePath
    if ($LASTEXITCODE -ne 0) { throw "Bundle verification failed: $($gitRoot.path)" }
    $bundles += [pscustomobject]@{
        repo=$gitRoot.path; bundle=$bundleName
        sha256=(Get-FileHash -LiteralPath $bundlePath -Algorithm SHA256).Hash
    }
}

$manifest = [pscustomobject]@{
    timestamp=(Get-Date).ToString("o")
    confidentiality="PRIVATE. Includes potentially sensitive code, ignored files, tokens, PII and Git history. DO NOT UPLOAD."
    source_primary=$Repo
    backup_root=$dest
    roots=$roots
    worktrees=$inventory
    bundles=$bundles
    file_copy_verification=$copyResults
    skipped_candidates=$skippedCandidates
    caveat="Directory junctions and reparse links excluded by /XJ; review manually. Sibling discovery only searches pub-system* under the main repo parent. Use -AdditionalRepositories for other locations."
}
$manifest | ConvertTo-Json -Depth 12 | Set-Content -LiteralPath (Join-Path $dest "inventory.json") -Encoding UTF8
Write-Host "SNAPSHOT_CREATED: $dest"
Write-Host "FILE_HASH_VERIFY: PASS ($($copyResults.Count) copied roots/worktrees)"
Write-Host "BUNDLE_VERIFIED: PASS ($($bundles.Count) Git roots)"
Write-Host "WORKTREES_INVENTORIED: $($inventory.Count)"
Write-Host "INDEPENDENT_REPOSITORIES_SNAPSHOTTED: $($roots.Count - 1)"
Write-Host "SKIPPED_CANDIDATE_DIRECTORIES: $($skippedCandidates.Count)"
Write-Host "WARNING: This verifies regular files in the discovered scope, not every folder on your PC."
Write-Host "Do not upload the backup or raw inventory.json."
