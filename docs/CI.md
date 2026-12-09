# Web Enter CI

The [synthetic web workflow](../.github/workflows/synthetic-web.yml) runs on
pushes, pull requests, and manual dispatch. The workflow and Web Enter-specific
build, test, packaging, browser, and hosted-probe tooling live in this
repository; it does not check out or pin Epi-Info-Workspace.

## Runner requirements

The hosted job uses `windows-2022` with Visual Studio Build Tools and its web
and SQL database workloads, IIS Express, SQL Server LocalDB, Microsoft Edge,
Node.js 22.23.5, and npm 10.9.9. It checks out Web Enter plus pinned
Database-Web and Survey API revisions as schema and fixture inputs. Keep those
cross-repository revisions in sync with compatible product changes.

## Validation performed

`eng\Invoke-WebEnterCiValidation.ps1` is guarded to run only in GitHub Actions
on a hosted Windows runner. It restores the private legacy framework reference
assemblies, rebuilds Survey API, Database-Web, and Web Enter in Release, runs
the 168-test Web Enter unit baseline, and checks the published package and
precompiled Razor views. It then runs offline Edge smokes against the published
Report, desktop, and mobile layouts, followed by synthetic WCF/MVC validation
using an isolated LocalDB database and temporary HTTPS certificate.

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
Push-Location .\eng\browser-tests
npm ci --ignore-scripts
Pop-Location
node .\eng\browser-tests\web-enter-report-smoke.js $site
node .\eng\browser-tests\web-enter-desktop-smoke.js $site
node .\eng\browser-tests\web-enter-mobile-smoke.js $site
```

The full hosted validation wrapper intentionally refuses to run outside a
GitHub-hosted Windows runner. The Workspace build guide documents the separate
validation lanes for Survey API and Web Survey.
