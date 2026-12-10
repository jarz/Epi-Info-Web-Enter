[CmdletBinding()]
param(
    [string]$WebEnterDirectory
)

$ErrorActionPreference = 'Stop'
if (-not $WebEnterDirectory) { $WebEnterDirectory = Split-Path (Split-Path $PSScriptRoot -Parent) -Parent }
$WebEnterDirectory = (Resolve-Path -LiteralPath $WebEnterDirectory).ProviderPath.TrimEnd('\')
# Keys that application code reads as optional strings (concatenated or behind a disabled feature flag).
$optional = @(
    'EPI_INFO_DOWNLOAD_URL', 'ReportURL',
    'OMNITURE_CHANNEL_NAME', 'OMNITURE_LEVEL_1', 'OMNITURE_LEVEL_2', 'OMNITURE_LEVEL_3',
    'OMNITURE_METRIC_URL', 'OMNITURE_S_CODE_JS', 'OMNITURE_TOPIC_LEVEL_JS'
)

$skip = '^(?i)(bin|obj|node_modules|packages|artifacts|eng|\.git|\.vs|Service References|.*test.*)$'
$files = New-Object System.Collections.Generic.List[string]
$pending = New-Object System.Collections.Generic.Stack[string]
$pending.Push($WebEnterDirectory)
while ($pending.Count) {
    $directory = $pending.Pop()
    foreach ($child in [IO.Directory]::EnumerateDirectories($directory)) {
        if ([IO.Path]::GetFileName($child) -notmatch $skip) { $pending.Push($child) }
    }
    foreach ($file in [IO.Directory]::EnumerateFiles($directory)) {
        if ($file -match '\.(cs|cshtml)$') { $files.Add($file) }
    }
}
$read = @{}
$serviceRead = @{}
# The external host and its shared business/data dependencies do not use MVC-only settings.
$serviceSources = @('Epi.Web.WCF.PublishServer', 'SurveyManagerInterface', 'EIWS_BLL_Core',
    'Epi.Web.Common', 'Epi.Web.EF', 'Epi.Web.Interfaces')
foreach ($file in $files) {
    $relative = $file.Substring($WebEnterDirectory.Length + 1)
    $isServiceSource = $relative.Split('\')[0] -in $serviceSources
    foreach ($line in [IO.File]::ReadAllLines($file)) {
        $trimmed = $line.TrimStart()
        if ($trimmed.StartsWith('//') -or $trimmed.StartsWith('@*') -or $trimmed.StartsWith('*')) { continue }
        foreach ($match in [regex]::Matches($line, 'AppSettings\["([^"]+)"\]')) {
            $key = $match.Groups[1].Value
            $read[$key] = $relative
            if ($isServiceSource) { $serviceRead[$key] = $relative }
        }
    }
}

if ($read.Count -lt 40) { throw "Expected to find Web Enter appSettings reads; found only $($read.Count)." }
foreach ($hostConfig in @(
    @{ Template = 'Epi.Web\Web.config'; Reads = $read },
    @{ Template = 'Epi.Web.WCF.PublishServer\Web.config'; Reads = $serviceRead }
)) {
    [xml]$config = Get-Content -LiteralPath (Join-Path $WebEnterDirectory $hostConfig.Template) -Raw
    $defined = @($config.configuration.appSettings.add | ForEach-Object { $_.key })
    $required = @($hostConfig.Reads.Keys | Where-Object { $_ -notin $optional })
    $missing = @($required | Where-Object { $_ -notin $defined } | Sort-Object)
    if ($missing.Count) {
        throw "$($hostConfig.Template) is missing appSettings read by the application: $(
            ($missing | ForEach-Object { "$_ ($($hostConfig.Reads[$_]))" }) -join ', ')"
    }
    Write-Output "PASS: $($hostConfig.Template) defines all $($required.Count) required appSettings read by Web Enter"
}
