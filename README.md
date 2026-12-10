## Epi Info™ Cloud Data Capture
The vision of the Epi Info™ Cloud Data Capture system is to provide public health 
community a data collection tool that allows authorized public health professionals 
to collect and manage the data on the web and mobile devices on premises and in the 
field in a secure manner.

It is an enterprise grade, secure, scalable and distributed data capture and management 
solution for Internet connected computers and mobile devices. This free and open source 
solution extends Epi Info™ for a variety of public health use cases within an enterprise 
by making forms designed by epidemiologists using Epi Info™ for Windows available on web 
and mobile browsers and allowing authorized users within the organization with varied 
privileges to participate in data collection and management of data stored in a centralized 
database. With the integration of the Epi Info™ Cloud Data Analytics product, real time 
data analysis can be performed on the collected data to make prompt and informed decisions.


## Installing / Getting started
The project orginally started on Codeplex: https://ewe.codeplex.com/
It was migrated to Github on August 21, 2017. 
The repository can be cloned to your machine and opened in Visual Studio. It should be 
able to compile after restoring nuget package and .NET and ASP.NET MVC dependencies.
Restore packages explicitly before building; the obsolete checked-in NuGet executable and in-build restore targets are no longer used. [NuGet.Config](NuGet.Config) declares the public feed and places `packages.config` restores in the ignored repository `packages` directory. PackageReference uses the global NuGet cache or `NUGET_PACKAGES` when set. Classic web projects retain `packages.config` during the incremental PackageReference migration.
The Common, DynamicForms, EF and business-logic libraries and WCF host use PackageReference with [central versions](Directory.Packages.props) and lock files ([Common](Epi.Web.Common/packages.lock.json), [DynamicForms](Epi.DynamicForms.Core/packages.lock.json), [EF](Epi.Web.EF/packages.lock.json), [business logic](EIWS_BLL_Core/packages.lock.json), [WCF host](Epi.Web.WCF.PublishServer/packages.lock.json)), retaining .NET Framework 4.8 and their existing dependency versions. CI restores these graphs in locked mode; review central-version and lock-file updates together.
The [test project](Epi.Web.Test/Epi.Web.Test.csproj) also uses locked PackageReference. On .NET Framework 4.8 NuGet selects the framework-provided ValueTuple implementation rather than copying the legacy package DLL into the test output.
The Report, primary desktop, and mobile layouts use the local jQuery 3.8.0, Migrate 3.6.0, and jQuery UI 1.13.3 assets pinned in [package.json](package.json) and [package-lock.json](package-lock.json). The Report layout also uses Bootstrap 5.3.9 CSS from the same lockfile; it has no active Bootstrap JavaScript components. Published Dashboard gadget HTML still uses Bootstrap 4 grid markup, so the Report layout keeps a small compatibility style block that preserves the Bootstrap 4 gutters, column padding, `<small>`, caption, and rule styling. To regenerate the checked-in site assets and desktop compatibility copies, run `npm ci --ignore-scripts`, `npm run assets:restore`, then `npm run assets:test`. The synthetic workflow checks those assets and runs offline Edge smokes against the published Report, desktop, and mobile routes. The hosted WCF probe also runs Playwright against authenticated synthetic Home, desktop/mobile Survey, and Report pages, checking browser errors, jQuery Migrate warnings, answer save/reload, unsaved-change confirmation, email validation, and related-record navigation. The mobile layout uses native responsive controls and no longer loads jQuery Mobile. Organization administration inherits the same local jQuery UI stylesheet through the desktop layout. The unused `_LayoutPage2.cshtml`, legacy jQuery bundles, and unreferenced old jQuery assets have been removed.
Generated `bin` and `obj` files are not tracked. The MVC host restores Unity
2.1.505.0 and Unity.Mvc3 1.1, matching its earlier published DLLs, and uses the
existing checked-in plugin and parser binaries in `Epi.Web.CheckCodeEngine`.
The WCF host explicitly restores EF 6.5.2 so its published site includes the
configured SQL Server provider.
The [CI build instructions](docs/CI.md) document the verified Windows build, private .NET Framework reference assemblies, and local synthetic validation commands. DynamicForms and the web application use their check-code/Common source projects rather than configuration-specific or stale application DLLs. Compilation alone does not validate hosting or database/service connectivity.
The [synthetic web workflow](.github/workflows/synthetic-web.yml) runs on pushes, pull requests, and manual dispatch using tooling maintained in this repository and pinned Database and Survey API revisions as cross-repository inputs. It exercises the unit baseline, published Report/desktop/mobile browser smokes, and synthetic WCF/MVC wiring on a disposable Windows runner; it does not deploy or validate production hosting.
The database for the project can be found in Epi Info Web Database repository:
https://github.com/Epi-Info/Epi-Info-Database-Web

## Developing
The open source repository is developed and maintained by by CDC's Epi Info team. 
You can contact the Epi Info core team at epiinfo@cdc.gov to become part of the 
team contributing to the project. The project can be forked.

### Deploying / Publishing
The project can be published directly to a web server or Azure website using 
Visual Studio's standard publishing process.
The compiled package for configuring on a VM or Azure website is available to 
download from following page: 
https://www.cdc.gov/epiinfo/support/downloads.html


## Features
The Epi Info™ Cloud Data Capture system enables the following functionalities on the web:
-	Web enablement: Epi Info™ Cloud Data Capture enables forms designed in Epi Info™ 7 on 
	the web and mobile devices for data collection by an organization.
-	Quick response time: A form designed by an Epidemiologist can be immediately made 
	accessible to everyone involved in data collection during a public health event 
	immediately via web or mobile for faster data collection
-	Broader reach: The data can be collected by data collector in the field using mobile 
	devices or on premise using web browser.
-	Multi user data collection: Data can be collected by multiple users at the same time 
	using the system for a single public health event or multiple public health events.
-	Centralized data management: The Epi Info™ Cloud Data Capture system collects and manages 
	data in a single database for all the Epi Info™ forms enabled on the web if configured to 
	do so. It can also be independently deployed for one event with centralized data management 
	capability for single event.
-	Enterprise database integration: The Epi Info™ Cloud Data Capture system can be configured 
	to write the data in real time to Epi Info SQL Server database on the network that represents 
	a database for a specific public health event from the centralized database.
-	Distributed analysis: The data on the network database can be accessed using Epi Info™ 7 or 
	Epi Info™ Web Analytics and Visualization product for real time analytics.
-	Role based access: The Epi Info™ Cloud Data Capture system enables role based access to the 
	system where authorized users of the system can enable Epi Info™ 7 forms on the web, collect 
	data and perform administrative functions.

## Configuration
The configuration details for configuring the Epi Info™ Cloud Data Capture system on server are 
provided in deployment document 'EpiInfoCloudDataCaptureDeployment.pdf' included in the install 
package. The document provides detailed instructions on configuring the system on web server and
the supporting database on SQL Server. The document is available for download at:
ftp://ftp.cdc.gov/pub/software/epi_info/EICDC/EpiInfoCloudDataCaptureDeployment.pdf

The root [`Epi.Web\Web.config`](Epi.Web/Web.config) is a secret-free template used by website packaging. It defaults to integrated data-service mode and Forms authentication, with demo mode, Windows authentication, and SAMS disabled. Before starting a deployment, configure its connection-encryption keys and encrypted connection strings; use deployment-specific values and protect them as secrets. The [`Epi.Web.KeyRotation` guide](Epi.Web.KeyRotation/README.md) documents key generation, connection-string encryption, and the HTTPS/shared-key requirements for external WCF mode. Password sign-in also requires a deployment-specific `KeyForUserPasswordSalt`. The template's password-policy settings are starting defaults and should be checked against the deploying organization's policy.

For external WCF mode, configure the shared business settings in [`Epi.Web.WCF.PublishServer\Web.config`](Epi.Web.WCF.PublishServer/Web.config) too: response page sizes, password generation, email, and feature flags are read in the service process, not inherited from MVC. The CI configuration guard checks both templates, and the hosted Playwright gate exercises the authenticated form and Report flows in both external and integrated service modes.

Keep SAMS disabled until the deployment has verified its client credentials, HTTPS authorization and token endpoints, exact issuer (`SAMS_ISSUER`), trusted signing-key URL (`SAMS_JWKS_URL`), and registered HTTPS `SAMS_CALLBACK_URL`. The callback supports RS256 ID tokens issued only to the configured client, with a matching nonce and a verified `email` matching an existing Web Enter username. Verify that contract with the provider before enabling SAMS. The browser must retain its Web Enter session across the authorization redirect; a sign-in attempt expires after ten minutes and can be used once.

Forms and Windows sign-in use classic `System.Web`, and SAMS uses the custom MVC callback and the IdentityModel JWT validator. The website uses ASP.NET MVC 5.3.0 with Razor and WebPages 3.3.0; Web API/CORS remains at 5.2.9. Publish to a **clean** destination rather than overlaying files: do not leave the MVC 4 display-mode shim, old view assemblies or ASP.NET Core RC1 authentication binaries in `bin`. Apply deployment-specific settings to the matching root and Views configuration templates; do not copy old assembly redirects over them.

The [CI build guide](docs/CI.md) documents the Release website build, synthetic sign-in tests, and hosted WCF/MVC probes. The hosted probe renders the real login Razor view and checks Forms sign-in against an isolated synthetic database. The tests do not validate production credentials, live Active Directory or SAMS, SMTP, or a deployment.

## Contributing
If you'd like to contribute, please fork the repository and use a feature
branch. Pull requests are warmly welcome.

## Licensing
The code in this project is licensed under Apache Apache License Version 2.0
