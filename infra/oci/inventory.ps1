<# 
.SYNOPSIS
  Read-only OCI inventory for Pub System.

.DESCRIPTION
  Discovers tenancy compartments, compute, network, block volumes,
  Object Storage buckets, quotas, limits, availability and shapes.
  The script only runs OCI read operations (list/get), writes JSON
  evidence and generates a Markdown report.
#>

[CmdletBinding()]
param(
  [string]$Profile = "DEFAULT",
  [string]$ConfigFile,
  [string]$Region,
  [string]$TenancyId,
  [string]$CurrentInstanceId,
  [string]$ReportFromInventoryJson,
  [string]$OutputDir = (Join-Path $PSScriptRoot ("out\inventory-" + (Get-Date -Format "yyyyMMdd-HHmmss"))),
  [int]$MaxResourceAvailabilityChecks = 20,
  [int]$OciCommandTimeoutSeconds = 45,
  [bool]$ContinueOnError = $true
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

function New-Directory {
  param([Parameter(Mandatory)][string]$Path)
  if (-not (Test-Path -LiteralPath $Path)) {
    New-Item -ItemType Directory -Path $Path | Out-Null
  }
}

function Write-JsonFile {
  param(
    [Parameter(Mandatory)][string]$Path,
    [Parameter(Mandatory)]$Value
  )

  $parent = Split-Path -Parent $Path
  if ($parent) {
    New-Directory -Path $parent
  }
  $Value | ConvertTo-Json -Depth 100 | Set-Content -LiteralPath $Path -Encoding UTF8
}

function Get-Prop {
  param(
    [Parameter(Mandatory)]$Object,
    [Parameter(Mandatory)][string[]]$Names
  )

  foreach ($name in $Names) {
    if ($Object -is [System.Collections.IDictionary] -and $Object.Contains($name)) {
      return $Object[$name]
    }
    if ($null -ne $Object -and $Object.PSObject.Properties.Name -contains $name) {
      return $Object.PSObject.Properties[$name].Value
    }
  }
  return $null
}

function Get-DataArray {
  param($Response)

  if ($null -eq $Response) {
    return @()
  }
  if ($Response.PSObject.Properties.Name -contains "data") {
    $data = $Response.data
    if ($null -eq $data) {
      return @()
    }
    if ($data -is [array]) {
      return @($data)
    }
    return @($data)
  }
  if ($Response -is [array]) {
    return @($Response)
  }
  return @($Response)
}

function Get-DataValue {
  param($Response)

  if ($null -eq $Response) {
    return $null
  }
  if ($Response.PSObject.Properties.Name -contains "data") {
    return $Response.data
  }
  return $Response
}

function ConvertTo-SafeFileName {
  param([Parameter(Mandatory)][string]$Value)
  return ($Value -replace "[^A-Za-z0-9_.-]", "_")
}

function Read-OciConfigProfile {
  param(
    [Parameter(Mandatory)][string]$Path,
    [Parameter(Mandatory)][string]$ProfileName
  )

  if (-not (Test-Path -LiteralPath $Path)) {
    return @{}
  }

  $section = $null
  $values = @{}
  foreach ($line in Get-Content -LiteralPath $Path) {
    $trimmed = $line.Trim()
    if ($trimmed -eq "" -or $trimmed.StartsWith("#") -or $trimmed.StartsWith(";")) {
      continue
    }
    if ($trimmed -match "^\[(.+)\]$") {
      $section = $Matches[1]
      continue
    }
    if ($section -eq $ProfileName -and $trimmed -match "^([^=]+)=(.*)$") {
      $values[$Matches[1].Trim()] = $Matches[2].Trim()
    }
  }
  return $values
}

function New-OciArgs {
  param([Parameter(Mandatory)][string[]]$Args)

  $result = @($Args)
  if ($ConfigFile) {
    $result += @("--config-file", $ConfigFile)
  }
  if ($Profile) {
    $result += @("--profile", $Profile)
  }
  if ($Region) {
    $result += @("--region", $Region)
  }
  $result += @("--connection-timeout", "10", "--read-timeout", "30")
  $result += @("--output", "json")
  return $result
}

function Invoke-OciJson {
  param(
    [Parameter(Mandatory)][string]$Name,
    [Parameter(Mandatory)][string[]]$Args,
    [switch]$AllowFailure
  )

  $safeName = ConvertTo-SafeFileName -Value $Name
  $path = Join-Path $RawDir ($safeName + ".json")
  $stderrPath = Join-Path $RawDir ($safeName + ".stderr.txt")
  $stdoutPath = Join-Path $RawDir ($safeName + ".stdout.tmp")
  $ociArgs = New-OciArgs -Args $Args

  Write-Host ("OCI {0}" -f ($Args -join " "))
  Remove-Item -LiteralPath $stdoutPath, $stderrPath -Force -ErrorAction SilentlyContinue
  $text = ""
  $stderrText = ""
  $exitCode = -1
  $process = $null
  try {
    $processInfo = [System.Diagnostics.ProcessStartInfo]::new()
    $processInfo.FileName = "oci"
    foreach ($arg in $ociArgs) {
      [void]$processInfo.ArgumentList.Add($arg)
    }
    $processInfo.RedirectStandardOutput = $true
    $processInfo.RedirectStandardError = $true
    $processInfo.UseShellExecute = $false
    $processInfo.CreateNoWindow = $true

    $process = [System.Diagnostics.Process]::new()
    $process.StartInfo = $processInfo
    [void]$process.Start()
    $stdoutTask = $process.StandardOutput.ReadToEndAsync()
    $stderrTask = $process.StandardError.ReadToEndAsync()
  } catch {
    $stderrText = $_.Exception.Message
  }

  if ($null -eq $process) {
    $text = if (Test-Path -LiteralPath $stdoutPath) { (Get-Content -Raw -LiteralPath $stdoutPath).Trim() } else { "" }
    $stderrText = (($stderrText, "Start-Process returned no process object") | Where-Object { $_ } | Out-String).Trim()
    $exitCode = -1
  } else {
    $completed = $process.WaitForExit($OciCommandTimeoutSeconds * 1000)
    if (-not $completed) {
      try {
        $process.Kill($true)
      } catch {
        $process.Kill()
      }
      $process.WaitForExit()
      $text = $stdoutTask.GetAwaiter().GetResult().Trim()
      $stderrText = $stderrTask.GetAwaiter().GetResult().Trim()
      $exitCode = -1
      $stderrText = (($stderrText, ("Timeout after {0}s" -f $OciCommandTimeoutSeconds)) | Where-Object { $_ } | Out-String).Trim()
    } else {
      $text = $stdoutTask.GetAwaiter().GetResult().Trim()
      $stderrText = $stderrTask.GetAwaiter().GetResult().Trim()
      $exitCode = $process.ExitCode
    }
    $process.Dispose()
  }
  Remove-Item -LiteralPath $stdoutPath -Force -ErrorAction SilentlyContinue

  if (-not [string]::IsNullOrWhiteSpace($stderrText)) {
    Set-Content -LiteralPath $stderrPath -Value $stderrText -Encoding UTF8
  } elseif (Test-Path -LiteralPath $stderrPath) {
    Remove-Item -LiteralPath $stderrPath -Force
  }

  if ($exitCode -ne 0) {
    $failure = [ordered]@{
      ok = $false
      name = $Name
      command = "oci " + ($ociArgs -join " ")
      exitCode = $exitCode
      error = (($text, $stderrText) | Where-Object { $_ } | Out-String).Trim()
    }
    Write-JsonFile -Path $path -Value $failure
    $script:Failures += @($failure)
    if ($AllowFailure -or $ContinueOnError) {
      Write-Warning ("Falhou: {0}" -f $Name)
      return [pscustomobject]$failure
    }
    throw ("OCI command failed: {0}`n{1}" -f $Name, $text)
  }

  if ([string]::IsNullOrWhiteSpace($text)) {
    $parsed = [pscustomobject]@{ data = $null }
  } else {
    try {
      $parsed = $text | ConvertFrom-Json -Depth 100
    } catch {
      $failure = [ordered]@{
        ok = $false
        name = $Name
        command = "oci " + ($ociArgs -join " ")
        exitCode = $exitCode
        error = "OCI returned non-JSON stdout: " + $text
        stderr = $stderrText
      }
      Write-JsonFile -Path $path -Value $failure
      $script:Failures += @($failure)
      if ($AllowFailure -or $ContinueOnError) {
        Write-Warning ("Falhou parse JSON: {0}" -f $Name)
        return [pscustomobject]$failure
      }
      throw ("OCI command returned non-JSON output: {0}`n{1}" -f $Name, $text)
    }
  }

  Write-JsonFile -Path $path -Value $parsed
  return $parsed
}

function Add-CompartmentResource {
  param(
    [Parameter(Mandatory)][string]$Key,
    [Parameter(Mandatory)]$Compartment,
    [Parameter(Mandatory)][string[]]$Args
  )

  $compartmentId = Get-Prop -Object $Compartment -Names @("id")
  $compartmentName = Get-Prop -Object $Compartment -Names @("name", "display-name")
  $response = Invoke-OciJson -Name ("resources\{0}\{1}" -f $Key, $compartmentId) -Args $Args -AllowFailure
  $items = Get-DataArray -Response $response

  foreach ($item in $items) {
    $script:Inventory.resources[$Key] += @([ordered]@{
      compartmentId = $compartmentId
      compartmentName = $compartmentName
      item = $item
    })
  }
}

function Add-AdResource {
  param(
    [Parameter(Mandatory)][string]$Key,
    [Parameter(Mandatory)]$Compartment,
    [Parameter(Mandatory)]$AvailabilityDomain,
    [Parameter(Mandatory)][string[]]$Args
  )

  $compartmentId = Get-Prop -Object $Compartment -Names @("id")
  $compartmentName = Get-Prop -Object $Compartment -Names @("name", "display-name")
  $adName = Get-Prop -Object $AvailabilityDomain -Names @("name")
  $response = Invoke-OciJson -Name ("resources\{0}\{1}\{2}" -f $Key, $compartmentId, $adName) -Args $Args -AllowFailure
  $items = Get-DataArray -Response $response

  foreach ($item in $items) {
    $script:Inventory.resources[$Key] += @([ordered]@{
      compartmentId = $compartmentId
      compartmentName = $compartmentName
      availabilityDomain = $adName
      item = $item
    })
  }
}

function Get-ShapeArchitecture {
  param([string]$Shape, [string]$ProcessorDescription)

  $value = (($Shape + " " + $ProcessorDescription).Trim()).ToLowerInvariant()
  if ($value -match "a1|ampere|arm") {
    return "ARM64"
  }
  if ($value -match "amd|e2|e3|e4|e5|standard[.][b-e]") {
    return "AMD64"
  }
  if ($value -match "intel|x9") {
    return "x86_64"
  }
  return "unknown"
}

function Get-Count {
  param($Items)
  if ($null -eq $Items) {
    return 0
  }
  return @($Items).Count
}

function Add-MarkdownTable {
  param(
    [System.Collections.Generic.List[string]]$Lines,
    [string[]]$Headers,
    [object[]]$Rows
  )

  $Lines.Add("| " + ($Headers -join " | ") + " |")
  $Lines.Add("| " + (($Headers | ForEach-Object { "---" }) -join " | ") + " |")

  $pendingCells = @()
  function Add-TableRow {
    param([object[]]$Cells)
    $renderedCells = foreach ($cell in $Cells) {
      $text = if ($null -eq $cell -or $cell -eq "") { "-" } else { [string]$cell }
      $text.Replace("|", "\|").Replace("`r", " ").Replace("`n", " ")
    }
    $Lines.Add("| " + ($renderedCells -join " | ") + " |")
  }

  foreach ($row in $Rows) {
    $cells = if ($row -is [System.Collections.IEnumerable] -and $row -isnot [string]) {
      @($row)
    } else {
      @($row)
    }

    if (@($cells).Count -eq $Headers.Count) {
      Add-TableRow -Cells $cells
      continue
    }

    $pendingCells += $cells
    while (@($pendingCells).Count -ge $Headers.Count) {
      Add-TableRow -Cells @($pendingCells[0..($Headers.Count - 1)])
      if (@($pendingCells).Count -eq $Headers.Count) {
        $pendingCells = @()
      } else {
        $pendingCells = @($pendingCells[$Headers.Count..(@($pendingCells).Count - 1)])
      }
    }
  }

  if (@($pendingCells).Count -gt 0) {
    Add-TableRow -Cells $pendingCells
  }
  $Lines.Add("")
}

function Write-Report {
  $reportPath = Join-Path $OutputDir "INVENTORY.md"
  $lines = [System.Collections.Generic.List[string]]::new()
  $lines.Add("# Inventario OCI")
  $lines.Add("")
  $lines.Add(("Gerado em: {0}" -f (Get-Date -Format "yyyy-MM-dd HH:mm:ss zzz")))
  $lines.Add("")
  $lines.Add("## Escopo")
  $lines.Add("")
  $lines.Add("- Operacao somente leitura: comandos OCI `list` e `get`.")
  $lines.Add("- Nenhuma VM, volume, rede, bucket, quota ou policy e criada, alterada ou removida.")
  $lines.Add(("- Saida JSON consolidada: {0}" -f (Split-Path -Leaf $InventoryPath)))
  $lines.Add(("- Evidencias brutas: {0}" -f (Split-Path -Leaf $RawDir)))
  $lines.Add("")

  $identity = $script:Inventory.identity
  $lines.Add("## Identidade")
  $lines.Add("")
  Add-MarkdownTable -Lines $lines -Headers @("Campo", "Valor") -Rows @(
    @("Tenancy OCID", $identity.tenancyId),
    @("Tenancy name", $identity.tenancyName),
    @("Home region key", $identity.homeRegionKey),
    @("Regiao CLI", $identity.region),
    @("Profile", $identity.profile)
  )

  $lines.Add("## Compartments")
  $lines.Add("")
  $compartmentRows = foreach ($compartment in $script:Inventory.compartments) {
    ,@(
      (Get-Prop -Object $compartment -Names @("name", "display-name")),
      (Get-Prop -Object $compartment -Names @("lifecycle-state")),
      (Get-Prop -Object $compartment -Names @("id"))
    )
  }
  Add-MarkdownTable -Lines $lines -Headers @("Nome", "Estado", "OCID") -Rows $compartmentRows

  $lines.Add("## Recursos Encontrados")
  $lines.Add("")
  $resourceRows = foreach ($key in $script:Inventory.resources.Keys) {
    ,@($key, (Get-Count $script:Inventory.resources[$key]))
  }
  Add-MarkdownTable -Lines $lines -Headers @("Tipo", "Quantidade") -Rows $resourceRows

  $lines.Add("## VMs")
  $lines.Add("")
  $instanceRows = foreach ($entry in $script:Inventory.currentVm.candidates) {
    $instance = $entry.instance
    $shapeConfig = Get-Prop -Object $instance -Names @("shape-config")
    $ocpus = Get-Prop -Object $shapeConfig -Names @("ocpus")
    $memory = Get-Prop -Object $shapeConfig -Names @("memory-in-gbs")
    ,@(
      (Get-Prop -Object $instance -Names @("display-name")),
      (Get-Prop -Object $instance -Names @("lifecycle-state")),
      (Get-Prop -Object $instance -Names @("shape")),
      $entry.architecture,
      $ocpus,
      $memory,
      (Get-Prop -Object $instance -Names @("availability-domain")),
      (Get-Prop -Object $instance -Names @("fault-domain")),
      ($entry.vnics | ForEach-Object { Get-Prop -Object $_ -Names @("public-ip") } | Where-Object { $_ } | Select-Object -First 1),
      ($entry.vnics | ForEach-Object { Get-Prop -Object $_ -Names @("private-ip") } | Where-Object { $_ } | Select-Object -First 1),
      (Get-Prop -Object $instance -Names @("id"))
    )
  }
  if ((Get-Count $instanceRows) -eq 0) {
    $lines.Add("Nenhuma VM em estado RUNNING foi encontrada ou a consulta Compute falhou.")
    $lines.Add("")
  } else {
    Add-MarkdownTable -Lines $lines -Headers @("Nome", "Estado", "Shape", "Arquitetura", "OCPU", "RAM GB", "AD", "Fault Domain", "IP Publico", "IP Privado", "OCID") -Rows $instanceRows
  }

  $lines.Add("## Rede da VM Atual")
  $lines.Add("")
  $networkRows = foreach ($entry in $script:Inventory.currentVm.candidates) {
    foreach ($vnic in $entry.vnics) {
      $subnetId = Get-Prop -Object $vnic -Names @("subnet-id")
      $subnet = $script:Inventory.currentVm.subnetsById[$subnetId]
      $vcn = $null
      if ($subnet) {
        $vcnId = Get-Prop -Object $subnet -Names @("vcn-id")
        $vcn = $script:Inventory.currentVm.vcnsById[$vcnId]
      }
      ,@(
        (Get-Prop -Object $entry.instance -Names @("display-name")),
        (Get-Prop -Object $vnic -Names @("display-name")),
        (Get-Prop -Object $vnic -Names @("public-ip")),
        (Get-Prop -Object $vnic -Names @("private-ip")),
        (Get-Prop -Object $subnet -Names @("display-name")),
        $subnetId,
        (Get-Prop -Object $vcn -Names @("display-name")),
        (Get-Prop -Object $subnet -Names @("vcn-id"))
      )
    }
  }
  if ((Get-Count $networkRows) -eq 0) {
    $lines.Add("Nenhuma VNIC encontrada para as VMs candidatas.")
    $lines.Add("")
  } else {
    Add-MarkdownTable -Lines $lines -Headers @("VM", "VNIC", "IP Publico", "IP Privado", "Subnet", "Subnet OCID", "VCN", "VCN OCID") -Rows $networkRows
  }

  $lines.Add("## Shapes e Capacidade")
  $lines.Add("")
  $shapeRows = foreach ($shape in $script:Inventory.capacity.relevantShapes) {
    ,@(
      (Get-Prop -Object $shape -Names @("shape")),
      (Get-ShapeArchitecture -Shape (Get-Prop -Object $shape -Names @("shape")) -ProcessorDescription (Get-Prop -Object $shape -Names @("processor-description"))),
      (Get-Prop -Object $shape -Names @("ocpus")),
      (Get-Prop -Object $shape -Names @("memory-in-gbs")),
      (Get-Prop -Object $shape -Names @("processor-description")),
      $shape.availabilityDomain
    )
  }
  if ((Get-Count $shapeRows) -eq 0) {
    $lines.Add("Nenhuma shape ARM/AMD/A1 Flex relevante foi retornada pela consulta.")
    $lines.Add("")
  } else {
    Add-MarkdownTable -Lines $lines -Headers @("Shape", "Arquitetura", "OCPU max/default", "RAM GB max/default", "Processador", "AD") -Rows $shapeRows
  }

  $lines.Add("## Limits, Quotas e Disponibilidade")
  $lines.Add("")
  $limitRows = foreach ($item in $script:Inventory.capacity.computeLimits) {
    ,@(
      (Get-Prop -Object $item -Names @("name")),
      (Get-Prop -Object $item -Names @("scope-type")),
      (Get-Prop -Object $item -Names @("availability-domain")),
      (Get-Prop -Object $item -Names @("value"))
    )
  }
  if ((Get-Count $limitRows) -eq 0) {
    $lines.Add("Nenhum limit de Compute foi coletado.")
    $lines.Add("")
  } else {
    Add-MarkdownTable -Lines $lines -Headers @("Limit", "Escopo", "AD", "Valor") -Rows $limitRows
  }

  $availabilityRows = foreach ($availability in $script:Inventory.capacity.resourceAvailability) {
    $data = $availability.data
    ,@(
      $availability.limitName,
      $availability.availabilityDomain,
      (Get-Prop -Object $data -Names @("available")),
      (Get-Prop -Object $data -Names @("used")),
      (Get-Prop -Object $data -Names @("fractional-availability"))
    )
  }
  if ((Get-Count $availabilityRows) -gt 0) {
    $lines.Add("### Resource availability")
    $lines.Add("")
    Add-MarkdownTable -Lines $lines -Headers @("Limit", "AD", "Disponivel", "Usado", "Disponibilidade fracionaria") -Rows $availabilityRows
  }

  $quotaRows = foreach ($quota in $script:Inventory.capacity.quotas) {
    ,@(
      (Get-Prop -Object $quota -Names @("name")),
      (Get-Prop -Object $quota -Names @("description")),
      ((Get-Prop -Object $quota -Names @("statements")) -join "<br>")
    )
  }
  if ((Get-Count $quotaRows) -gt 0) {
    $lines.Add("### Quotas")
    $lines.Add("")
    Add-MarkdownTable -Lines $lines -Headers @("Nome", "Descricao", "Statements") -Rows $quotaRows
  }

  $lines.Add("## Segunda VM")
  $lines.Add("")
  $lines.Add($script:Inventory.capacity.secondVmAssessment.summary)
  $lines.Add("")
  foreach ($reason in $script:Inventory.capacity.secondVmAssessment.reasons) {
    $lines.Add(("- {0}" -f $reason))
  }
  $lines.Add("")

  if ((Get-Count $script:Failures) -gt 0) {
    $lines.Add("## Falhas de Coleta")
    $lines.Add("")
    $failureRows = foreach ($failure in $script:Failures) {
      ,@($failure.name, $failure.exitCode, (($failure.error -split "`n")[0]))
    }
    Add-MarkdownTable -Lines $lines -Headers @("Consulta", "Exit code", "Erro") -Rows $failureRows
  }

  $lines | Set-Content -LiteralPath $reportPath -Encoding UTF8
  return $reportPath
}

$ociCommand = Get-Command oci -ErrorAction SilentlyContinue
if ($ReportFromInventoryJson) {
  $InventoryPath = (Resolve-Path -LiteralPath $ReportFromInventoryJson).Path
  $OutputDir = Split-Path -Parent $InventoryPath
  $RawDir = Join-Path $OutputDir "raw"
  $script:Failures = @()
  $script:Inventory = Get-Content -Raw -LiteralPath $InventoryPath | ConvertFrom-Json -AsHashtable -Depth 100
  $reportPath = Write-Report
  Write-Host ("Relatorio regenerado: {0}" -f $reportPath)
  exit 0
}

if (-not $ociCommand) {
  throw "OCI CLI nao encontrada no PATH."
}

if (-not $ConfigFile) {
  $ConfigFile = Join-Path $HOME ".oci\config"
}

$profileValues = Read-OciConfigProfile -Path $ConfigFile -ProfileName $Profile
if (-not $TenancyId) {
  $TenancyId = $profileValues["tenancy"]
}
if (-not $Region) {
  $Region = $profileValues["region"]
}
if (-not $TenancyId) {
  throw "Tenancy OCID nao informado e nao encontrado no profile '$Profile' em $ConfigFile."
}

New-Directory -Path $OutputDir
$RawDir = Join-Path $OutputDir "raw"
New-Directory -Path $RawDir
$InventoryPath = Join-Path $OutputDir "inventory.json"
$script:Failures = @()

$script:Inventory = [ordered]@{
  metadata = [ordered]@{
    generatedAt = (Get-Date).ToString("o")
    script = $PSCommandPath
    ociCli = (& oci --version 2>$null)
    outputDir = (Resolve-Path -LiteralPath $OutputDir).Path
  }
  identity = [ordered]@{
    tenancyId = $TenancyId
    tenancyName = $null
    homeRegionKey = $null
    region = $Region
    profile = $Profile
    configFile = $ConfigFile
  }
  compartments = @()
  availabilityDomains = @()
  resources = [ordered]@{
    computeInstances = @()
    vcns = @()
    subnets = @()
    networkSecurityGroups = @()
    routeTables = @()
    securityLists = @()
    internetGateways = @()
    natGateways = @()
    serviceGateways = @()
    volumes = @()
    bootVolumes = @()
    objectStorageBuckets = @()
  }
  currentVm = [ordered]@{
    requestedInstanceId = $CurrentInstanceId
    candidates = @()
    subnetsById = @{}
    vcnsById = @{}
  }
  capacity = [ordered]@{
    services = @()
    quotas = @()
    computeLimits = @()
    resourceAvailability = @()
    shapes = @()
    relevantShapes = @()
    secondVmAssessment = [ordered]@{
      status = "unknown"
      summary = "Capacidade para segunda VM nao determinada."
      reasons = @()
    }
  }
}

$tenancy = Invoke-OciJson -Name "identity\tenancy" -Args @("iam", "tenancy", "get", "--tenancy-id", $TenancyId) -AllowFailure
$tenancyData = Get-DataValue -Response $tenancy
$script:Inventory.identity.tenancyName = Get-Prop -Object $tenancyData -Names @("name")
$script:Inventory.identity.homeRegionKey = Get-Prop -Object $tenancyData -Names @("home-region-key")

$adsResponse = Invoke-OciJson -Name "identity\availability-domains" -Args @("iam", "availability-domain", "list", "--compartment-id", $TenancyId, "--all") -AllowFailure
$script:Inventory.availabilityDomains = Get-DataArray -Response $adsResponse

$rootCompartment = [pscustomobject]@{
  id = $TenancyId
  name = "tenancy-root"
  "display-name" = "tenancy-root"
  "lifecycle-state" = "ACTIVE"
}
$compartmentsResponse = Invoke-OciJson -Name "identity\compartments" -Args @(
  "iam", "compartment", "list",
  "--compartment-id", $TenancyId,
  "--compartment-id-in-subtree", "true",
  "--access-level", "ACCESSIBLE",
  "--all"
) -AllowFailure
$listedCompartments = Get-DataArray -Response $compartmentsResponse | Where-Object {
  (Get-Prop -Object $_ -Names @("lifecycle-state")) -ne "DELETED"
}
$script:Inventory.compartments = @($rootCompartment) + @($listedCompartments)

$namespaceResponse = Invoke-OciJson -Name "object-storage\namespace" -Args @("os", "ns", "get") -AllowFailure
$namespace = Get-DataValue -Response $namespaceResponse

foreach ($compartment in $script:Inventory.compartments) {
  $compartmentId = Get-Prop -Object $compartment -Names @("id")

  Add-CompartmentResource -Key "computeInstances" -Compartment $compartment -Args @("compute", "instance", "list", "--compartment-id", $compartmentId, "--all")
  Add-CompartmentResource -Key "vcns" -Compartment $compartment -Args @("network", "vcn", "list", "--compartment-id", $compartmentId, "--all")
  Add-CompartmentResource -Key "subnets" -Compartment $compartment -Args @("network", "subnet", "list", "--compartment-id", $compartmentId, "--all")
  Add-CompartmentResource -Key "networkSecurityGroups" -Compartment $compartment -Args @("network", "nsg", "list", "--compartment-id", $compartmentId, "--all")
  Add-CompartmentResource -Key "routeTables" -Compartment $compartment -Args @("network", "route-table", "list", "--compartment-id", $compartmentId, "--all")
  Add-CompartmentResource -Key "securityLists" -Compartment $compartment -Args @("network", "security-list", "list", "--compartment-id", $compartmentId, "--all")
  Add-CompartmentResource -Key "internetGateways" -Compartment $compartment -Args @("network", "internet-gateway", "list", "--compartment-id", $compartmentId, "--all")
  Add-CompartmentResource -Key "natGateways" -Compartment $compartment -Args @("network", "nat-gateway", "list", "--compartment-id", $compartmentId, "--all")
  Add-CompartmentResource -Key "serviceGateways" -Compartment $compartment -Args @("network", "service-gateway", "list", "--compartment-id", $compartmentId, "--all")
  Add-CompartmentResource -Key "objectStorageBuckets" -Compartment $compartment -Args @("os", "bucket", "list", "--compartment-id", $compartmentId, "--all")

  foreach ($ad in $script:Inventory.availabilityDomains) {
    $adName = Get-Prop -Object $ad -Names @("name")
    Add-AdResource -Key "volumes" -Compartment $compartment -AvailabilityDomain $ad -Args @("bv", "volume", "list", "--compartment-id", $compartmentId, "--availability-domain", $adName, "--all")
    Add-AdResource -Key "bootVolumes" -Compartment $compartment -AvailabilityDomain $ad -Args @("bv", "boot-volume", "list", "--compartment-id", $compartmentId, "--availability-domain", $adName, "--all")
  }
}

foreach ($entry in $script:Inventory.resources.subnets) {
  $item = $entry.item
  $id = Get-Prop -Object $item -Names @("id")
  if ($id) {
    $script:Inventory.currentVm.subnetsById[$id] = $item
  }
}
foreach ($entry in $script:Inventory.resources.vcns) {
  $item = $entry.item
  $id = Get-Prop -Object $item -Names @("id")
  if ($id) {
    $script:Inventory.currentVm.vcnsById[$id] = $item
  }
}

$allInstances = foreach ($entry in $script:Inventory.resources.computeInstances) {
  [pscustomobject]@{
    compartmentId = $entry.compartmentId
    compartmentName = $entry.compartmentName
    instance = $entry.item
  }
}

if ($CurrentInstanceId) {
  $currentInstances = @($allInstances | Where-Object {
    (Get-Prop -Object $_.instance -Names @("id")) -eq $CurrentInstanceId
  })
} else {
  $currentInstances = @($allInstances | Where-Object {
    (Get-Prop -Object $_.instance -Names @("lifecycle-state")) -eq "RUNNING"
  })
}

foreach ($entry in $currentInstances) {
  $instance = $entry.instance
  $instanceId = Get-Prop -Object $instance -Names @("id")
  $shape = Get-Prop -Object $instance -Names @("shape")
  $ad = Get-Prop -Object $instance -Names @("availability-domain")
  $shapeInfo = $null
  $processor = $null
  $vnics = @()

  if ($instanceId) {
    $vnicResponse = Invoke-OciJson -Name ("current-vm\vnics\{0}" -f $instanceId) -Args @(
      "compute", "instance", "list-vnics",
      "--instance-id", $instanceId,
      "--compartment-id", $entry.compartmentId,
      "--all"
    ) -AllowFailure
    $vnics = Get-DataArray -Response $vnicResponse
  }

  if ($shape) {
    $shapeArgs = @("compute", "shape", "list", "--compartment-id", $entry.compartmentId, "--shape", $shape, "--all")
    if ($ad) {
      $shapeArgs += @("--availability-domain", $ad)
    }
    $shapeResponse = Invoke-OciJson -Name ("current-vm\shape\{0}" -f $instanceId) -Args $shapeArgs -AllowFailure
    $shapeInfo = Get-DataArray -Response $shapeResponse | Select-Object -First 1
    $processor = Get-Prop -Object $shapeInfo -Names @("processor-description")
  }

  $script:Inventory.currentVm.candidates += @([ordered]@{
    compartmentId = $entry.compartmentId
    compartmentName = $entry.compartmentName
    instance = $instance
    vnics = $vnics
    shape = $shapeInfo
    architecture = Get-ShapeArchitecture -Shape $shape -ProcessorDescription $processor
  })
}

$servicesResponse = Invoke-OciJson -Name "capacity\services" -Args @("limits", "service", "list", "--compartment-id", $TenancyId, "--all") -AllowFailure
$script:Inventory.capacity.services = Get-DataArray -Response $servicesResponse

$quotaResponse = Invoke-OciJson -Name "capacity\quotas" -Args @("limits", "quota", "list", "--compartment-id", $TenancyId, "--all") -AllowFailure
$script:Inventory.capacity.quotas = Get-DataArray -Response $quotaResponse

$computeLimitsResponse = Invoke-OciJson -Name "capacity\limits-compute" -Args @("limits", "value", "list", "--compartment-id", $TenancyId, "--service-name", "compute", "--all") -AllowFailure
$script:Inventory.capacity.computeLimits = Get-DataArray -Response $computeLimitsResponse

$limitCandidates = @($script:Inventory.capacity.computeLimits | Where-Object {
  $name = (Get-Prop -Object $_ -Names @("name"))
  if (-not $name) {
    return $false
  }
  $value = Get-Prop -Object $_ -Names @("value")
  if ($null -eq $value -or ([decimal]$value) -le 0) {
    return $false
  }
  return $name -in @(
    "standard-a1-core-count",
    "standard-a1-memory-count",
    "standard-e2-micro-core-count",
    "standard-e2-core-count"
  )
} | Select-Object -First $MaxResourceAvailabilityChecks)
foreach ($limit in $limitCandidates) {
  $limitName = Get-Prop -Object $limit -Names @("name")
  $scopeType = Get-Prop -Object $limit -Names @("scope-type")
  if ($scopeType -eq "AD") {
    foreach ($ad in $script:Inventory.availabilityDomains) {
      $adName = Get-Prop -Object $ad -Names @("name")
      $availabilityResponse = Invoke-OciJson -Name ("capacity\availability\{0}\{1}" -f $limitName, $adName) -Args @(
        "limits", "resource-availability", "get",
        "--compartment-id", $TenancyId,
        "--service-name", "compute",
        "--limit-name", $limitName,
        "--availability-domain", $adName
      ) -AllowFailure
      $availabilityData = Get-DataValue -Response $availabilityResponse
      if ($availabilityData -and -not (Get-Prop -Object $availabilityData -Names @("ok"))) {
        $script:Inventory.capacity.resourceAvailability += @([ordered]@{
          serviceName = "compute"
          limitName = $limitName
          availabilityDomain = $adName
          data = $availabilityData
        })
      }
    }
  } else {
    $availabilityResponse = Invoke-OciJson -Name ("capacity\availability\{0}" -f $limitName) -Args @(
      "limits", "resource-availability", "get",
      "--compartment-id", $TenancyId,
      "--service-name", "compute",
      "--limit-name", $limitName
    ) -AllowFailure
    $availabilityData = Get-DataValue -Response $availabilityResponse
    if ($availabilityData -and -not (Get-Prop -Object $availabilityData -Names @("ok"))) {
      $script:Inventory.capacity.resourceAvailability += @([ordered]@{
        serviceName = "compute"
        limitName = $limitName
        availabilityDomain = $null
        data = $availabilityData
      })
    }
  }
}

$candidateShapes = @(
  "VM.Standard.A1.Flex",
  "VM.Standard.E2.1.Micro",
  "VM.Standard.E3.Flex",
  "VM.Standard.E4.Flex",
  "VM.Standard.E5.Flex",
  "VM.Standard.E6.Flex"
)
foreach ($ad in $script:Inventory.availabilityDomains) {
  $adName = Get-Prop -Object $ad -Names @("name")
  foreach ($candidateShape in $candidateShapes) {
    $shapeResponse = Invoke-OciJson -Name ("capacity\shapes\{0}\{1}" -f $adName, $candidateShape) -Args @(
      "compute", "shape", "list",
      "--compartment-id", $TenancyId,
      "--availability-domain", $adName,
      "--shape", $candidateShape,
      "--all"
    ) -AllowFailure
    foreach ($shape in (Get-DataArray -Response $shapeResponse)) {
      $shape | Add-Member -NotePropertyName "availabilityDomain" -NotePropertyValue $adName -Force
      $script:Inventory.capacity.shapes += @($shape)
    }
  }
}

$script:Inventory.capacity.relevantShapes = @($script:Inventory.capacity.shapes | Where-Object {
  $shapeName = Get-Prop -Object $_ -Names @("shape")
  $processor = Get-Prop -Object $_ -Names @("processor-description")
  $architecture = Get-ShapeArchitecture -Shape $shapeName -ProcessorDescription $processor
  $shapeName -match "A1|E[2345]|Standard|Flex" -or $architecture -in @("ARM64", "AMD64", "x86_64")
})

$availableCapacity = @($script:Inventory.capacity.resourceAvailability | Where-Object {
  $available = Get-Prop -Object $_.data -Names @("available")
  $available -ne $null -and ([decimal]$available) -gt 0
})
$hasRelevantShape = (Get-Count $script:Inventory.capacity.relevantShapes) -gt 0

if ($hasRelevantShape -and (Get-Count $availableCapacity) -gt 0) {
  $script:Inventory.capacity.secondVmAssessment.status = "possible-but-not-guaranteed"
  $script:Inventory.capacity.secondVmAssessment.summary = "Ha sinais de shapes relevantes e disponibilidade positiva em pelo menos um limit, mas a decisao final ainda depende de escolher shape/AD/subnet e validar quotas especificas."
  $script:Inventory.capacity.secondVmAssessment.reasons = @(
    "Shapes ARM/AMD/Flex foram retornadas pela tenancy.",
    "Pelo menos uma consulta de resource availability retornou capacidade disponivel maior que zero.",
    "Nenhuma VM foi criada; esta e apenas uma conclusao de inventario."
  )
} elseif ($hasRelevantShape) {
  $script:Inventory.capacity.secondVmAssessment.status = "inconclusive"
  $script:Inventory.capacity.secondVmAssessment.summary = "Shapes relevantes existem na resposta da OCI, mas nao houve disponibilidade positiva comprovada via Limits resource-availability."
  $script:Inventory.capacity.secondVmAssessment.reasons = @(
    "Shape list retornou candidatos ARM/AMD/Flex.",
    "Limits/resource availability nao confirmou capacidade livre para uma segunda VM.",
    "Pode haver falta de permissao, limits nao suportados pela API, ou indisponibilidade real."
  )
} else {
  $script:Inventory.capacity.secondVmAssessment.status = "not-proven"
  $script:Inventory.capacity.secondVmAssessment.summary = "Nao foi comprovada capacidade para uma segunda VM."
  $script:Inventory.capacity.secondVmAssessment.reasons = @(
    "Nenhuma shape relevante foi coletada ou a consulta falhou.",
    "Nao ha evidencia suficiente de quota/capacidade livre.",
    "Nao provisionar sem nova evidencia de shape, AD, subnet e availability."
  )
}

Write-JsonFile -Path $InventoryPath -Value $script:Inventory
$reportPath = Write-Report

Write-Host ""
Write-Host "Inventario OCI concluido."
Write-Host ("JSON: {0}" -f $InventoryPath)
Write-Host ("Relatorio: {0}" -f $reportPath)
Write-Host ("Evidencias: {0}" -f $RawDir)

if ((Get-Count $script:Failures) -gt 0) {
  Write-Warning ("Coleta concluida com {0} falha(s). Veja INVENTORY.md e raw/*.json." -f (Get-Count $script:Failures))
}
