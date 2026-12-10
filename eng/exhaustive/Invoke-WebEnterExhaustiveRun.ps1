[CmdletBinding()]
param(
    [Parameter(Mandatory)][pscustomobject]$Environment
)

# Suite script for Invoke-WebHostedWcfProbe.ps1 -SuiteScript. Seeds the exhaustive fixtures, runs the Playwright
# suite against the live /mvc and /integrated apps, then snapshots the stored responses for the differential oracle.
# Inputs from Invoke-WebEnterExhaustiveSuite.ps1 arrive as EPI_EXHAUSTIVE_* environment variables.
$ErrorActionPreference = 'Stop'
$workspace = Split-Path (Split-Path $PSScriptRoot -Parent) -Parent
$browserTests = Join-Path $workspace 'eng\browser-tests'
$results = $env:EPI_EXHAUSTIVE_RESULTS
if (-not $results) { throw 'EPI_EXHAUSTIVE_RESULTS is required.' }
New-Item -ItemType Directory -Path $results -Force | Out-Null
$target = if ($env:EPI_EXHAUSTIVE_TARGET) { $env:EPI_EXHAUSTIVE_TARGET } else { 'current' }

$fixtures = & (Join-Path $PSScriptRoot 'Seed-WebEnterExhaustiveFixtures.ps1') -Environment $Environment
Write-Output "PASS: seeded exhaustive fixtures (kitchen sink $($fixtures.KitchenSinkId), $($fixtures.BaseSurveyResponseCount) base responses)"

$fixtureFile = Join-Path $results 'fixtures.json'
[IO.File]::WriteAllText($fixtureFile, ([pscustomobject]@{
    target = $target
    baseUrl = $Environment.BaseUrl
    surveyId = $Environment.SurveyId
    responseId = $Environment.ResponseId
    reportId = $Environment.ReportId
    relatedChildId = $Environment.RelatedChildId
    kitchenSinkId = $fixtures.KitchenSinkId
    childId = $fixtures.ChildId
    grandchildId = $fixtures.GrandchildId
    closedId = $fixtures.ClosedId
    baseSurveyResponseCount = $fixtures.BaseSurveyResponseCount
    mailPickupDirectory = $Environment.MailPickupDirectory
} | ConvertTo-Json), [Text.UTF8Encoding]::new($false))

$credentials = [ordered]@{
    EPI_EX_ADMIN_USER = $Environment.UserName; EPI_EX_ADMIN_PASSWORD = $Environment.Password
    EPI_EX_ANALYST_USER = $fixtures.Users.analyst.UserName; EPI_EX_ANALYST_PASSWORD = $fixtures.Users.analyst.Password
    EPI_EX_SUPERADMIN_USER = $fixtures.Users.superadmin.UserName; EPI_EX_SUPERADMIN_PASSWORD = $fixtures.Users.superadmin.Password
    EPI_EX_FORGOT_USER = $fixtures.Users.forgot.UserName
    EPI_EX_FIXTURES = $fixtureFile
}

if ($env:EPI_EXHAUSTIVE_HOLD -eq '1') {
    # Local development only: keep the environment alive so specs can be iterated with `npx playwright test`.
    # The hold file holds synthetic credentials and lives under the git-ignored artifacts directory.
    $hold = Join-Path $results 'hold.env.json'
    [IO.File]::WriteAllText($hold, ([pscustomobject]$credentials | ConvertTo-Json), [Text.UTF8Encoding]::new($false))
    Write-Output "HOLD: environment is live at $($Environment.BaseUrl). Delete $hold to tear down."
    while (Test-Path -LiteralPath $hold) { Start-Sleep -Seconds 2 }
    return
}

$node = (Get-Command node.exe -ErrorAction Stop).Source
$cli = Join-Path $browserTests 'node_modules\@playwright\test\cli.js'
$playwrightArguments = @('test', '--config', (Join-Path $browserTests 'exhaustive\playwright.config.js'))
if ($env:EPI_EXHAUSTIVE_PLAYWRIGHT_ARGS) { $playwrightArguments += @($env:EPI_EXHAUSTIVE_PLAYWRIGHT_ARGS | ConvertFrom-Json) }
foreach ($key in $credentials.Keys) { [Environment]::SetEnvironmentVariable($key, $credentials[$key], 'Process') }
Push-Location $browserTests
try {
    try {
        $ErrorActionPreference = 'Continue'
        & $node $cli @playwrightArguments 2>&1 | ForEach-Object { Write-Output "$_" }
        $playwrightExit = $LASTEXITCODE
    }
    finally { $ErrorActionPreference = 'Stop' }
}
finally {
    Pop-Location
    foreach ($key in $credentials.Keys) { [Environment]::SetEnvironmentVariable($key, $null, 'Process') }
}

# Data oracle: the stored ResponseXML of every exhaustive-fixture record, keyed by the record's TextField/ChildText
# value so baseline and current runs can be compared without depending on generated GUIDs.
$snapshot = New-Object System.Collections.Generic.List[object]
$connection = New-Object System.Data.SqlClient.SqlConnection $Environment.AdoConnectionString
try {
    $connection.Open()
    $command = $connection.CreateCommand()
    $command.CommandText = @'
SELECT m.SurveyName, r.StatusId, r.IsDraftMode, CONVERT(nvarchar(max), r.ResponseXML),
       CASE WHEN r.RelateParentId IS NULL THEN 0 ELSE 1 END
FROM dbo.SurveyResponse r
INNER JOIN dbo.SurveyMetaData m ON m.SurveyId = r.SurveyId
WHERE m.SurveyId IN (@kitchen, @child, @grandchild)
'@
    foreach ($pair in @(@('@kitchen', $fixtures.KitchenSinkId), @('@child', $fixtures.ChildId), @('@grandchild', $fixtures.GrandchildId))) {
        [void]$command.Parameters.AddWithValue($pair[0], [guid]$pair[1])
    }
    $reader = $command.ExecuteReader()
    try {
        while ($reader.Read()) {
            $xml = New-Object System.Xml.XmlDocument
            $xml.LoadXml($reader.GetString(3))
            $values = [ordered]@{}
            foreach ($node in $xml.SelectNodes('//ResponseDetail')) {
                $values[$node.GetAttribute('QuestionName')] = $node.InnerText
            }
            $snapshot.Add([pscustomobject]@{
                form = $reader.GetString(0)
                status = $reader.GetInt32(1)
                draft = $reader.GetBoolean(2)
                hasRelateParent = [bool]$reader.GetInt32(4)
                values = $values
            })
        }
    }
    finally { $reader.Dispose() }
}
finally { $connection.Dispose() }
[IO.File]::WriteAllText((Join-Path $results 'db-snapshot.json'), (ConvertTo-Json -InputObject $snapshot.ToArray() -Depth 5),
    [Text.UTF8Encoding]::new($false))

$mail = @(Get-ChildItem -LiteralPath $Environment.MailPickupDirectory -Filter '*.eml' -ErrorAction SilentlyContinue)
Write-Output "Exhaustive suite captured $($snapshot.Count) stored responses and $($mail.Count) emails."
[IO.File]::WriteAllText((Join-Path $results 'playwright-exit-code.txt'), [string]$playwrightExit)
if ($playwrightExit -ne 0 -and $env:EPI_EXHAUSTIVE_ALLOW_FAILURES -ne '1') {
    throw "Exhaustive Playwright suite failed for $target ($playwrightExit)."
}
