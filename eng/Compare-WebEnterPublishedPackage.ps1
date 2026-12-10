[CmdletBinding()]
param(
    [string]$BaselineRef = 'fab697e',
    [string]$CurrentOutDirectory,
    [string]$ResultsDirectory
)

$ErrorActionPreference = 'Stop'
$eng = $PSScriptRoot
$webEnter = Split-Path $eng -Parent
if (-not $ResultsDirectory) {
    $ResultsDirectory = Join-Path $webEnter ("artifacts\tests\exhaustive\package-diff-" + (Get-Date -Format 'yyyyMMdd-HHmmss'))
}
New-Item -ItemType Directory -Path $ResultsDirectory -Force | Out-Null
$ResultsDirectory = (Resolve-Path -LiteralPath $ResultsDirectory).ProviderPath

function Get-OutDirectoryFromSite([string]$sitePath) {
    return (Split-Path (Split-Path $sitePath -Parent) -Parent)
}

function Get-PublishedRoots([string]$outDirectory) {
    $published = Join-Path $outDirectory '_PublishedWebsites'
    return @(
        [pscustomobject]@{ Name = 'mvc'; Path = (Join-Path $published 'Epi.Web') },
        [pscustomobject]@{ Name = 'wcf'; Path = (Join-Path $published 'Epi.Web.WCF.SurveyHost') }
    )
}

function Get-FileManifest([object[]]$roots) {
    $manifest = @()
    foreach ($root in $roots) {
        if (-not (Test-Path -LiteralPath $root.Path -PathType Container)) { continue }
        Get-ChildItem -LiteralPath $root.Path -Recurse -File | Where-Object { $_.Extension -ne '.pdb' } | ForEach-Object {
            $relative = ($_.FullName.Substring($root.Path.Length + 1)).Replace('\', '/')
            $manifest += [pscustomobject]@{
                area = $root.Name
                path = $relative
                size = $_.Length
                sha256 = (Get-FileHash -LiteralPath $_.FullName -Algorithm SHA256).Hash
            }
        }
    }
    return @($manifest) | Sort-Object area, path
}

function Get-AssetReferences([string]$mvcRoot) {
    $refRegex = [regex]'~\/([A-Za-z0-9._\-\/]+\.(?:js|css|png|gif|jpg|jpeg|svg|ico|woff2?|ttf|eot))'
    $refs = @{}
    foreach ($view in Get-ChildItem -LiteralPath (Join-Path $mvcRoot 'Views') -Recurse -File -Include *.cshtml) {
        $text = [IO.File]::ReadAllText($view.FullName)
        foreach ($match in $refRegex.Matches($text)) {
            $refs[$match.Groups[1].Value.Replace('\', '/').ToLowerInvariant()] = $match.Groups[1].Value.Replace('\', '/')
        }
    }
    $list = @($refs.Values) | Sort-Object
    $missing = @()
    foreach ($asset in $list) {
        $full = Join-Path $mvcRoot $asset.Replace('/', '\')
        if (-not (Test-Path -LiteralPath $full -PathType Leaf)) { $missing += $asset }
    }
    return [pscustomobject]@{
        references = $list
        missing = ($missing | Sort-Object -Unique)
    }
}

$baselineBuild = & (Join-Path $eng 'Build-WebEnterBaseline.ps1') -Ref $BaselineRef
$baselineOut = Get-OutDirectoryFromSite $baselineBuild.PublishedMvcDirectory

if (-not $CurrentOutDirectory) {
    $site = & (Join-Path $eng 'Test-WebEnterViewPackage.ps1') -IncludeWcf
    $CurrentOutDirectory = Get-OutDirectoryFromSite $site
}
$CurrentOutDirectory = (Resolve-Path -LiteralPath $CurrentOutDirectory).ProviderPath

$baselineRoots = Get-PublishedRoots $baselineOut
$currentRoots = Get-PublishedRoots $CurrentOutDirectory
$baselineManifest = Get-FileManifest $baselineRoots
$currentManifest = Get-FileManifest $currentRoots

$baselineMap = @{}
$currentMap = @{}
foreach ($row in $baselineManifest) { $baselineMap["$($row.area)|$($row.path)"] = $row }
foreach ($row in $currentManifest) { $currentMap["$($row.area)|$($row.path)"] = $row }

$added = @()
$removed = @()
$changed = @()
$same = 0

$keys = @{}
foreach ($key in $baselineMap.Keys) { $keys[$key.ToLowerInvariant()] = $key }
foreach ($key in $currentMap.Keys) { $keys[$key.ToLowerInvariant()] = $key }

foreach ($key in @($keys.Values) | Sort-Object) {
    $b = $baselineMap[$key]
    $c = $currentMap[$key]
    if (-not $b) { $added += $c; continue }
    if (-not $c) { $removed += $b; continue }
    if ($b.sha256 -ne $c.sha256) {
        $changed += [pscustomobject]@{
            area = $b.area
            path = $b.path
            baselineSha256 = $b.sha256
            currentSha256 = $c.sha256
            baselineSize = $b.size
            currentSize = $c.size
        }
    } else {
        $same++
    }
}

$baselineAssets = Get-AssetReferences ($baselineRoots | Where-Object Name -eq 'mvc' | Select-Object -First 1).Path
$currentAssets = Get-AssetReferences ($currentRoots | Where-Object Name -eq 'mvc' | Select-Object -First 1).Path
$baselineAssetSet = @{}
$currentAssetSet = @{}
foreach ($item in $baselineAssets.references) { $baselineAssetSet[$item.ToLowerInvariant()] = $true }
foreach ($item in $currentAssets.references) { $currentAssetSet[$item.ToLowerInvariant()] = $true }

$assetAdded = @()
foreach ($item in $currentAssets.references) {
    if (-not $baselineAssetSet.ContainsKey($item.ToLowerInvariant())) { $assetAdded += $item }
}
$assetRemoved = @()
foreach ($item in $baselineAssets.references) {
    if (-not $currentAssetSet.ContainsKey($item.ToLowerInvariant())) { $assetRemoved += $item }
}

[IO.File]::WriteAllText((Join-Path $ResultsDirectory 'baseline-manifest.json'), (ConvertTo-Json $baselineManifest -Depth 4), [Text.UTF8Encoding]::new($false))
[IO.File]::WriteAllText((Join-Path $ResultsDirectory 'current-manifest.json'), (ConvertTo-Json $currentManifest -Depth 4), [Text.UTF8Encoding]::new($false))

$report = [pscustomobject]@{
    baselineRef = $BaselineRef
    baselineCommit = $baselineBuild.Commit
    baselineOut = $baselineOut
    currentOut = $CurrentOutDirectory
    files = [pscustomobject]@{
        baseline = $baselineManifest.Count
        current = $currentManifest.Count
        same = $same
        added = $added.Count
        removed = $removed.Count
        changed = $changed.Count
    }
    changes = [pscustomobject]@{
        added = $added
        removed = $removed
        changed = $changed
    }
    assets = [pscustomobject]@{
        baselineReferences = $baselineAssets.references.Count
        currentReferences = $currentAssets.references.Count
        addedReferences = $assetAdded
        removedReferences = $assetRemoved
        baselineMissing = $baselineAssets.missing
        currentMissing = $currentAssets.missing
    }
}
[IO.File]::WriteAllText((Join-Path $ResultsDirectory 'package-diff-report.json'), (ConvertTo-Json $report -Depth 8), [Text.UTF8Encoding]::new($false))

if ($currentAssets.missing.Count -gt 0) {
    throw "Current package references missing assets: $($currentAssets.missing -join ', ')"
}

Write-Output ("Package diff complete: baseline={0} current={1} added={2} removed={3} changed={4}; results={5}" -f
    $baselineManifest.Count, $currentManifest.Count, $added.Count, $removed.Count, $changed.Count, $ResultsDirectory)
