function Resolve-Op41LabFrontendOrigin {
  [CmdletBinding()]
  param(
    [Parameter(Mandatory=$true)][ValidateRange(1024,65535)][int]$ProxyPort,
    [AllowNull()][string]$FrontendOrigin
  )

  if ([string]::IsNullOrWhiteSpace($FrontendOrigin)) { return "https://localhost:$ProxyPort" }
  if ($FrontendOrigin -ne "https://localhost:$ProxyPort") {
    throw 'FrontendOrigin must use localhost and match ProxyPort.'
  }
  return $FrontendOrigin
}
