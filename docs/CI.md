# Web Enter CI

The [synthetic web workflow](../.github/workflows/synthetic-web.yml) runs on
pushes, pull requests, and manual dispatch. The workflow and Web Enter-specific
build, test, packaging, browser, and hosted-probe tooling live in this
repository; it does not check out or pin Epi-Info-Workspace.

The [exhaustive regression workflow](../.github/workflows/exhaustive-web.yml)
runs nightly and by manual dispatch. It executes baseline/current differential
comparisons in three shards (edge, mobile, desktop engines) using
`eng\Invoke-WebEnterExhaustiveSuite.ps1 -Target Both`. The suite is pinned to
the accepted product state at `9fc7a9d`; update that pin only when intentionally
accepting a new regression baseline. This is separate from the published-package
comparison, which remains pinned to `fab697e`. Synthetic fixture IDs that affect
visible values or ordering are fixed across the isolated baseline/current runs;
server-generated organization keys are masked in the organization-list
screenshots with a color matched to the row background. Each shard publishes
sanitized reports, recordings, screenshots, response snapshots, server-error
captures, and commit metadata. Comparisons for a test are skipped unless that
test passed in both runs; the aggregate database snapshot is skipped when
either run has failed tests because its changes cannot be attributed to a
passing test. These skips are listed in `differential-report.json`. The workflow
keeps read-only repository permissions.

## Runner requirements

The hosted job uses `windows-2022` with Visual Studio Build Tools and its web
and SQL database workloads, IIS Express, SQL Server LocalDB, Microsoft Edge,
Node.js 22.23.5, and npm 10.9.9. It checks out Web Enter plus pinned
Database-Web and Survey API revisions as schema and fixture inputs. Keep those
cross-repository revisions in sync with compatible product changes. The hosted
Report fixture requires the `SurveyReportsInfo` and `SurveyReports` tables in
the pinned database model; local validation must use the same pinned inputs.

## Validation performed

`eng\Invoke-WebEnterCiValidation.ps1` is guarded to run only in GitHub Actions
on a hosted Windows runner. It restores the private legacy framework reference
assemblies, rebuilds Survey API, Database-Web, and Web Enter in Release, runs
the 168-test Web Enter unit baseline, and checks the published package and
precompiled Razor views. It then runs offline Edge smokes against the published
Report, desktop, and mobile layouts, followed by synthetic WCF/MVC validation
using an isolated LocalDB database and temporary HTTPS certificate.
The configuration guard checks both MVC and external WCF host settings.
Hosted Playwright runs the same sign-in, forms list, desktop save/reload,
unsaved-change and email-validation dialogs, related-record navigation,
mobile survey, and Report checks in both external (`/mvc`) and integrated
(`/integrated`) service modes. A failed WCF forms lookup must return a typed
fault rather than a successful empty list.

The workflow also restores and tests the Report frontend assets. It uses
read-only repository permissions and uploads no generated configuration,
credentials, databases, hosted packages, or logs. The synthetic checks do not
validate production credentials, live identity providers, SMTP, deployment,
or production hosting.

## Local checks

From a Windows PowerShell session with Visual Studio Build Tools, LocalDB,
SqlPackage, IIS Express, Edge, and Node.js available:

```powershell
.\eng\Initialize-Build.ps1
.\eng\Invoke-Build.ps1 -Repository @('SurveyApi','Database','WebEnter') -Configuration Release -Rebuild
.\eng\Invoke-WebEnterTestBaseline.ps1
$site = .\eng\Test-WebEnterViewPackage.ps1 -IncludeWcf
.\eng\tests\Test-WebEnterConfigTemplate.ps1
Push-Location .\eng\browser-tests
npm ci --ignore-scripts
Pop-Location
node .\eng\browser-tests\web-enter-report-smoke.js $site
node .\eng\browser-tests\web-enter-desktop-smoke.js $site
node .\eng\browser-tests\web-enter-mobile-smoke.js $site
```

The full hosted validation wrapper intentionally refuses to run outside a
GitHub-hosted Windows runner. Locally, with an existing IIS Express development
certificate bound to an unused HTTPS port (44300 by default), run the same
product probe without creating or replacing machine-wide certificate bindings:

```powershell
$wcf = Join-Path (Split-Path $site -Parent) 'Epi.Web.WCF.SurveyHost'
.\eng\Invoke-WebHostedWcfProbe.ps1 -Product WebEnter -HttpsPort 44300 `
    -PublishedMvcDirectory $site -PublishedWcfDirectory $wcf
```

The Workspace build guide documents the separate validation lanes for Survey
API and Web Survey.

## Exhaustive differential suite

The exhaustive suite lives in `eng\browser-tests\exhaustive` and captures:

- per-test recordings (`recordings\**\*.json`)
- accessibility checkpoint summaries (`axe:*` checkpoints)
- full-page screenshots (`screens\**\*.png`)
- stored response XML snapshots (`db-snapshot.json`)
- server-side exception mail captures (`server-errors\**\*.txt`)

When `-Target Both` is used, `eng\Invoke-WebEnterExhaustiveSuite.ps1` runs
`compare-differential.js`, which fails on:

- recording checkpoint changes (excluding `axe:*`, `problems`, and
  `knownPreexistingProblems`)
- new/increased axe violations versus baseline
- new browser/server problems versus baseline
- screenshot pixel deltas
- database snapshot differences

The comparator tests run before the hosted suite. Screenshot metadata ties
each image to its Playwright test so failed or incomplete tests are not treated
as visual regressions. Expected problems are recorded separately from known
pre-existing problems; explicitly allowed errors do not produce server-error
captures.

Expected (intentional) differences must be listed in
`eng\browser-tests\exhaustive\expected-differences.json`.

Local run:

```powershell
Push-Location .\eng\browser-tests
npm ci --ignore-scripts
Pop-Location
.\eng\Invoke-WebEnterExhaustiveSuite.ps1 -Target Both -ResultsDirectory artifacts\tests\exhaustive\local
```

Published package baseline/current crawl:

```powershell
.\eng\Compare-WebEnterPublishedPackage.ps1 -BaselineRef fab697e -CurrentOutDirectory <out-dir>
```
