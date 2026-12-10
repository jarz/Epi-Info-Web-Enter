[CmdletBinding()]
param(
    # Current runs the suite against this checkout; Baseline against -BaselineRef; Both runs both and compares them.
    [ValidateSet('Current', 'Baseline', 'Both')]
    [string]$Target = 'Both',
    # Keep the differential baseline on the accepted product state; package comparison still uses fab697e.
    [string]$BaselineRef = '9fc7a9d',
    # Reuse an existing current build: the msbuild OutDir that contains _PublishedWebsites (for example
    # artifacts\validation\webenter-razor-<id>\out). When omitted, Test-WebEnterViewPackage.ps1 builds one.
    [string]$CurrentOutDirectory,
    [ValidateRange(1024, 65535)]
    [int]$HttpsPort = 44300,
    [string]$ResultsDirectory,
    # Extra arguments for `playwright test`, for example --project=chromium or --grep @auth.
    [string[]]$PlaywrightArguments = @(),
    # Keep one target's environment alive for interactive spec development instead of running the suite.
    [switch]$Hold
)

$ErrorActionPreference = 'Stop'
if ($PSVersionTable.PSEdition -ne 'Desktop') {
    throw 'Run this script with Windows PowerShell (powershell.exe), not PowerShell Core.'
}
if ($Hold -and $Target -eq 'Both') { throw '-Hold requires -Target Current or -Target Baseline.' }

$workspace = Split-Path $PSScriptRoot -Parent
$browserTests = Join-Path $workspace 'eng\browser-tests'
if (-not (Test-Path -LiteralPath (Join-Path $browserTests 'node_modules\@playwright\test\package.json'))) {
    throw 'Run `npm ci` in eng\browser-tests before running the exhaustive suite.'
}
if (-not $ResultsDirectory) {
    $ResultsDirectory = Join-Path $workspace ("artifacts\tests\exhaustive\" + (Get-Date -Format 'yyyyMMdd-HHmmss'))
}
New-Item -ItemType Directory -Path $ResultsDirectory -Force | Out-Null
$ResultsDirectory = (Resolve-Path -LiteralPath $ResultsDirectory).ProviderPath

function Get-TargetBuild([string]$name) {
    if ($name -eq 'Baseline') {
        $build = & (Join-Path $PSScriptRoot 'Build-WebEnterBaseline.ps1') -Ref $BaselineRef
        return [pscustomobject]@{ OutDirectory = (Split-Path (Split-Path $build.PublishedMvcDirectory -Parent) -Parent); Commit = $build.Commit }
    }
    $out = $CurrentOutDirectory
    if (-not $out) {
        $site = @(& (Join-Path $PSScriptRoot 'Test-WebEnterViewPackage.ps1') -IncludeWcf)[-1]
        $out = Split-Path (Split-Path $site -Parent) -Parent
    }
    $commit = (& git -C $workspace rev-parse HEAD).Trim()
    $dirty = [bool](& git -C $workspace status --porcelain --untracked-files=no)
    if ($dirty) { $commit += '+dirty' }
    return [pscustomobject]@{ OutDirectory = (Resolve-Path -LiteralPath $out).ProviderPath; Commit = $commit }
}

$targets = if ($Target -eq 'Both') { @('Baseline', 'Current') } else { @($Target) }
$summary = [ordered]@{}
foreach ($name in $targets) {
    $build = Get-TargetBuild $name
    $results = Join-Path $ResultsDirectory $name.ToLowerInvariant()
    New-Item -ItemType Directory -Path $results -Force | Out-Null
    $published = Join-Path $build.OutDirectory '_PublishedWebsites'
    $variables = @{
        EPI_EXHAUSTIVE_TARGET = $name.ToLowerInvariant()
        EPI_EXHAUSTIVE_RESULTS = $results
        EPI_EXHAUSTIVE_HOLD = $(if ($Hold) { '1' } else { $null })
        # Baseline assertions document the old behavior; the differential comparison decides what is a regression.
        EPI_EXHAUSTIVE_ALLOW_FAILURES = $(if ($name -eq 'Baseline') { '1' } else { $null })
        EPI_EXHAUSTIVE_PLAYWRIGHT_ARGS = $(if ($PlaywrightArguments.Count) { ConvertTo-Json -InputObject $PlaywrightArguments -Compress } else { $null })
    }
    foreach ($key in $variables.Keys) { [Environment]::SetEnvironmentVariable($key, $variables[$key], 'Process') }
    try {
        $probeArguments = @{
            Product = 'WebEnter'; HttpsPort = $HttpsPort; BinaryDirectory = $build.OutDirectory
            PublishedMvcDirectory = (Join-Path $published 'Epi.Web')
            PublishedWcfDirectory = (Join-Path $published 'Epi.Web.WCF.SurveyHost')
            SuiteScript = (Join-Path $PSScriptRoot 'exhaustive\Invoke-WebEnterExhaustiveRun.ps1')
            SkipBrowserProbe = $true
            # Both targets start from identical data: the synthetic probes (which add responses) run in the PR lane,
            # and the baseline predates fixes some of them guard.
            EnvironmentOnly = $true
        }
        & (Join-Path $PSScriptRoot 'Invoke-WebHostedWcfProbe.ps1') @probeArguments
    }
    finally {
        foreach ($key in $variables.Keys) { [Environment]::SetEnvironmentVariable($key, $null, 'Process') }
    }
    $summary[$name] = [pscustomobject]@{ Commit = $build.Commit; Results = $results }
    [IO.File]::WriteAllText((Join-Path $results 'commit.txt'), $build.Commit)
}

if ($Target -eq 'Both' -and -not $Hold) {
    $node = (Get-Command node.exe -ErrorAction Stop).Source
    try {
        $ErrorActionPreference = 'Continue'
        & $node (Join-Path $browserTests 'exhaustive\compare-differential.js') $summary.Baseline.Results $summary.Current.Results (Join-Path $ResultsDirectory 'differential-report.json') 2>&1 |
            ForEach-Object { Write-Output "$_" }
        $compareExit = $LASTEXITCODE
    }
    finally { $ErrorActionPreference = 'Stop' }
    if ($compareExit -ne 0) { throw "Differential comparison found unexpected baseline/current differences ($compareExit)." }
}
Write-Output "Exhaustive Web Enter results: $ResultsDirectory"
