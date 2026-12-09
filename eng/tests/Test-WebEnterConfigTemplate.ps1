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

$template = Join-Path $WebEnterDirectory 'Epi.Web\Web.config'
[xml]$config = Get-Content -LiteralPath $template -Raw
$defined = @($config.configuration.appSettings.add | ForEach-Object { $_.key })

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
foreach ($file in $files) {
    foreach ($line in [IO.File]::ReadAllLines($file)) {
        $trimmed = $line.TrimStart()
        if ($trimmed.StartsWith('//') -or $trimmed.StartsWith('@*') -or $trimmed.StartsWith('*')) { continue }
        foreach ($match in [regex]::Matches($line, 'AppSettings\["([^"]+)"\]')) {
            $read[$match.Groups[1].Value] = $file.Substring($WebEnterDirectory.Length + 1)
        }
    }
}

if ($read.Count -lt 40) { throw "Expected to find Web Enter appSettings reads; found only $($read.Count)." }
$missing = @($read.Keys | Where-Object { $_ -notin $defined -and $_ -notin $optional } | Sort-Object)
if ($missing.Count) {
    throw "Epi.Web\Web.config is missing appSettings read by the application: $(
        ($missing | ForEach-Object { "$_ ($($read[$_]))" }) -join ', ')"
}
Write-Output "PASS: Epi.Web\Web.config defines all $($read.Count - @($read.Keys | Where-Object { $_ -in $optional }).Count) required appSettings read by Web Enter"
