'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const root = path.resolve(__dirname, '..');
const packages = ['bootstrap', 'jquery', 'jquery-migrate', 'jquery-ui-dist'];
const assets = [
    ['bootstrap', 'dist/css/bootstrap.min.css', 'Epi.Web/Content/css/bootstrap-report-5.3.9.min.css'],
    ['bootstrap', 'LICENSE', 'Epi.Web/Content/css/bootstrap-report-LICENSE.txt'],
    ['jquery', 'dist/jquery.min.js', 'Epi.Web/Scripts/jquery-report-3.8.0.min.js'],
    ['jquery', 'LICENSE.txt', 'Epi.Web/Content/css/jquery-report-LICENSE.txt'],
    ['jquery-migrate', 'dist/jquery-migrate.min.js', 'Epi.Web/Scripts/jquery-migrate-report-3.6.0.min.js'],
    ['jquery-migrate', 'LICENSE.txt', 'Epi.Web/Content/css/jquery-migrate-report-LICENSE.txt'],
    ['jquery-ui-dist', 'jquery-ui.min.js', 'Epi.Web/Scripts/jquery-ui-report-1.13.3.min.js'],
    ['jquery-ui-dist', 'jquery-ui.min.css', 'Epi.Web/Content/css/jquery-ui-report/jquery-ui.min.css'],
    ['jquery-ui-dist', 'images/ui-icons_444444_256x240.png', 'Epi.Web/Content/css/jquery-ui-report/images/ui-icons_444444_256x240.png'],
    ['jquery-ui-dist', 'images/ui-icons_555555_256x240.png', 'Epi.Web/Content/css/jquery-ui-report/images/ui-icons_555555_256x240.png'],
    ['jquery-ui-dist', 'images/ui-icons_777620_256x240.png', 'Epi.Web/Content/css/jquery-ui-report/images/ui-icons_777620_256x240.png'],
    ['jquery-ui-dist', 'images/ui-icons_777777_256x240.png', 'Epi.Web/Content/css/jquery-ui-report/images/ui-icons_777777_256x240.png'],
    ['jquery-ui-dist', 'images/ui-icons_cc0000_256x240.png', 'Epi.Web/Content/css/jquery-ui-report/images/ui-icons_cc0000_256x240.png'],
    ['jquery-ui-dist', 'images/ui-icons_ffffff_256x240.png', 'Epi.Web/Content/css/jquery-ui-report/images/ui-icons_ffffff_256x240.png'],
    ['jquery-ui-dist', 'LICENSE.txt', 'Epi.Web/Content/css/jquery-ui-report-LICENSE.txt']
];
const compatibilityAssets = [
    'Epi.Web/Scripts/jquery.validationEngine-desktop-2.2.4.js',
    'Epi.Web/Scripts/jquery.maskedinput-desktop-1.3.js',
    'Epi.Web/Scripts/jquery-ui-timepicker-addon-desktop.js',
    'Epi.Web/Scripts/jquery.idletimeout-desktop.js',
    'Epi.Web/Scripts/jquery.idletimer-desktop.js'
];

test('Desktop layout uses locked local jQuery assets and compatibility copies', () => {
    const project = fs.readFileSync(path.join(root, 'Epi.Web/Epi.Web.csproj'), 'utf8');
    const layout = fs.readFileSync(path.join(root, 'Epi.Web/Views/Shared/_Layout.cshtml'), 'utf8')
        .replace(/@\*[\s\S]*?\*@/g, '')
        .replace(/<!--[\s\S]*?-->/g, '');
    const scriptPaths = [
        'Scripts/jquery-report-3.8.0.min.js',
        'Scripts/jquery-migrate-report-3.6.0.min.js',
        'Scripts/jquery-ui-report-1.13.3.min.js',
        'Scripts/jquery.validationEngine-desktop-2.2.4.js',
        'Scripts/jquery.maskedinput-desktop-1.3.js',
        'Scripts/jquery-ui-timepicker-addon-desktop.js',
        'Scripts/jquery.idletimer-desktop.js',
        'Scripts/jquery.idletimeout-desktop.js'
    ];
    const scriptPositions = scriptPaths.map(asset => layout.indexOf(`~/${asset}`));

    assert.ok(scriptPositions.every(position => position >= 0), 'Desktop layout must reference all local jQuery assets');
    assert.deepEqual(scriptPositions, [...scriptPositions].sort((a, b) => a - b), 'Desktop assets must load after their dependencies');
    assert.match(layout, /~\/Content\/css\/jquery-ui-report\/jquery-ui\.min\.css/);
    assert.doesNotMatch(layout, /jquery\.form\.js|jquery-1\.7\.1\.js|jquery-ui-1\.8\.16/);

    for (const asset of compatibilityAssets) {
        const destinationPath = path.join(root, asset);
        const projectPath = asset.replace(/^Epi\.Web\//, '').replaceAll('/', '\\');
        assert.ok(fs.existsSync(destinationPath), `${asset} must be generated`);
        assert.ok(project.includes(`Content Include="${projectPath}"`), `${projectPath} must be included in the web project`);
    }

    const validationEngine = fs.readFileSync(path.join(root, compatibilityAssets[0]), 'utf8');
    assert.doesNotMatch(validationEngine, /\.live\(|\.die\(|\.size\(|\.bind\(|\.unbind\(/);
    assert.doesNotMatch(validationEngine, /[ \t]+$/m);

    const maskedInput = fs.readFileSync(path.join(root, compatibilityAssets[1]), 'utf8');
    assert.equal((maskedInput.match(/\(\$\.browser && \$\.browser\.msie\)/g) || []).length, 2);
    assert.doesNotMatch(maskedInput.replaceAll('($.browser && $.browser.msie)', ''), /\$\.browser\.msie|\.bind\(|\.unbind\(/);
    assert.doesNotMatch(maskedInput, /[ \t]+$/m);

    const timepicker = fs.readFileSync(path.join(root, compatibilityAssets[2]), 'utf8');
    assert.doesNotMatch(timepicker, /\$\.isFunction|\$\.trim|\.bind\(|\.focus\(function|\.change\(function|\.click\(function/);
    assert.doesNotMatch(timepicker, /[ \t]+$/m);
    assert.doesNotMatch(timepicker, /^[ ]+\t/m);

    for (const asset of compatibilityAssets.slice(3)) {
        const source = fs.readFileSync(path.join(root, asset), 'utf8');
        assert.doesNotMatch(source, /\$\.trim|\.bind\(|\.unbind\(/);
        assert.doesNotMatch(source, /[ \t]+$/m);
    }
});

test('Report layout uses locked local assets copied from npm packages', () => {
    const manifest = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
    const lock = JSON.parse(fs.readFileSync(path.join(root, 'package-lock.json'), 'utf8'));
    const project = fs.readFileSync(path.join(root, 'Epi.Web/Epi.Web.csproj'), 'utf8');
    const layout = fs.readFileSync(path.join(root, 'Epi.Web/Views/Shared/_LayoutPage3.cshtml'), 'utf8')
        .replace(/@\*[\s\S]*?\*@/g, '')
        .replace(/<!--[\s\S]*?-->/g, '');

    assert.deepEqual(
        Object.fromEntries(packages.map(packageName => [packageName, manifest.dependencies[packageName]])),
        { bootstrap: '5.3.9', jquery: '3.8.0', 'jquery-migrate': '3.6.0', 'jquery-ui-dist': '1.13.3' }
    );

    for (const packageName of packages) {
        assert.equal(lock.packages[`node_modules/${packageName}`].version, manifest.dependencies[packageName]);
        assert.equal(JSON.parse(fs.readFileSync(path.join(root, 'node_modules', packageName, 'package.json'), 'utf8')).version, manifest.dependencies[packageName]);
    }

    for (const [packageName, source, destination] of assets) {
        const sourcePath = path.join(root, 'node_modules', packageName, source);
        const destinationPath = path.join(root, destination);
        const projectPath = destination.replace(/^Epi\.Web\//, '').replaceAll('/', '\\');
        assert.deepEqual(fs.readFileSync(destinationPath), fs.readFileSync(sourcePath), destination);
        assert.ok(project.includes(`Content Include="${projectPath}"`), `${projectPath} must be included in the web project`);
    }

    const scriptPaths = [
        'Scripts/jquery-report-3.8.0.min.js',
        'Scripts/jquery-migrate-report-3.6.0.min.js',
        'Scripts/jquery-ui-report-1.13.3.min.js'
    ];
    const scriptPositions = scriptPaths.map(asset => layout.indexOf(`~/${asset}`));
    assert.ok(scriptPositions.every(position => position >= 0), 'Report layout must reference all local jQuery assets');
    assert.deepEqual(scriptPositions, [...scriptPositions].sort((a, b) => a - b), 'jQuery, Migrate, and jQuery UI must load in dependency order');
    assert.match(layout, /~\/Content\/css\/jquery-ui-report\/jquery-ui\.min\.css/);
    assert.match(layout, /~\/Content\/css\/bootstrap-report-5\.3\.9\.min\.css/);
    assert.doesNotMatch(layout, /bootstrapV4\.min\.js/);
    assert.equal(fs.existsSync(path.join(root, 'Epi.Web/Scripts/bootstrapV4.min.js')), false);
    assert.equal(fs.existsSync(path.join(root, 'Epi.Web/Content/css/bootstrap.min.css')), false);
    assert.ok(!project.includes('Content Include="Content\\css\\bootstrap.min.css"'));
    assert.doesNotMatch(layout, /https:\/\/code\.jquery\.com/, 'Report layout must not depend on the jQuery CDN');
});

test('Mobile layout uses the locked local stack without jQuery Mobile', () => {
    const project = fs.readFileSync(path.join(root, 'Epi.Web/Epi.Web.csproj'), 'utf8');
    const layout = fs.readFileSync(path.join(root, 'Epi.Web/Views/Shared/_Layout.Mobile.cshtml'), 'utf8')
        .replace(/@\*[\s\S]*?\*@/g, '')
        .replace(/<!--[\s\S]*?-->/g, '');
    const scriptPaths = [
        'Scripts/jquery-report-3.8.0.min.js',
        'Scripts/jquery-migrate-report-3.6.0.min.js',
        'Scripts/jquery-ui-report-1.13.3.min.js',
        'Scripts/jquery.validationEngine-desktop-2.2.4.js',
        'Scripts/jquery.maskedinput-desktop-1.3.js'
    ];
    const scriptPositions = scriptPaths.map(asset => layout.indexOf(`~/${asset}`));

    assert.ok(scriptPositions.every(position => position >= 0), 'Mobile layout must reference its local jQuery assets');
    assert.deepEqual(scriptPositions, [...scriptPositions].sort((a, b) => a - b), 'Mobile assets must load after their dependencies');
    assert.match(layout, /~\/Content\/css\/mobile-native\.css/);
    assert.match(layout, /~\/Content\/css\/jquery-ui-report\/jquery-ui\.min\.css/);
    assert.doesNotMatch(layout, /jquery\.mobile-(?:1\.|datebox)|jquery\.mobile\.(?:datebox|simpledialog|structure|theme)|mobileinit|jquery-1\.7\.1\.js/i);

    const nativeCss = 'Content\\css\\mobile-native.css';
    assert.ok(project.includes(`Content Include="${nativeCss}"`), 'Native mobile styles must ship with the web project');
    for (const asset of [
        'Content/jquery.mobile-1.1.1.css',
        'Content/jquery.mobile.structure-1.1.1.css',
        'Content/jquery.mobile.theme-1.1.1.css',
        'Scripts/jquery.mobile-1.1.1.js',
        'Scripts/jquery.mobile-1.1.1.min.js'
    ]) {
        assert.equal(fs.existsSync(path.join(root, 'Epi.Web', asset)), false, `${asset} must be removed`);
        assert.doesNotMatch(project, new RegExp(asset.replaceAll('.', '\\.').replaceAll('/', '\\\\')));
    }
});

test('Organization admin view uses the local jQuery UI stylesheet from its layout', () => {
    const layout = fs.readFileSync(path.join(root, 'Epi.Web/Views/Shared/_Layout.cshtml'), 'utf8');
    const orgInfo = fs.readFileSync(path.join(root, 'Epi.Web/Views/AdminOrganization/OrgInfo.cshtml'), 'utf8')
        .replace(/@\*[\s\S]*?\*@/g, '')
        .replace(/<!--[\s\S]*?-->/g, '');

    assert.match(layout, /~\/Content\/css\/jquery-ui-report\/jquery-ui\.min\.css/);
    assert.doesNotMatch(orgInfo, /code\.jquery\.com/i);
});

test('Shipped views and scripts avoid jQuery APIs that Migrate 3 does not restore', () => {
    const project = fs.readFileSync(path.join(root, 'Epi.Web/Epi.Web.csproj'), 'utf8');
    const shipped = [...project.matchAll(/<Content Include="([^"]+\.(?:cshtml|js))"/g)]
        .map(match => match[1].replaceAll('\\', '/'))
        .filter(file => !file.endsWith('.min.js'));
    const removedApis = /\.(?:live|die)\(|\$\.browser\.|jQuery\.browser\.|\$\.(?:sub|curCSS|clean)\(|\$\.(?:boxModel|attrFn)\b/;
    const offenders = [];

    assert.ok(shipped.some(file => file === 'Views/Survey/Index.cshtml'), 'Scan must include shipped survey views');
    for (const file of shipped) {
        const keepLines = comment => comment.replace(/[^\n]/g, '');
        const source = fs.readFileSync(path.join(root, 'Epi.Web', file), 'utf8')
            .replace(/@\*[\s\S]*?\*@/g, keepLines)
            .replace(/<!--[\s\S]*?-->/g, keepLines)
            .replace(/\/\*[\s\S]*?\*\//g, keepLines)
            .replaceAll('$.browser && $.browser.msie', 'false');
        source.split(/\r?\n/).forEach((line, index) => {
            if (removedApis.test(line.replace(/(^|[^:])\/\/.*$/, '$1'))) {
                offenders.push(`${file}:${index + 1}: ${line.trim()}`);
            }
        });
    }

    assert.deepEqual(offenders, [], 'jQuery 3.8 with Migrate 3.6 throws for these removed APIs');
});

test('Unreferenced legacy jQuery layout, bundles, and assets are removed', () => {
    const project = fs.readFileSync(path.join(root, 'Epi.Web/Epi.Web.csproj'), 'utf8');
    const bundles = fs.readFileSync(path.join(root, 'Epi.Web/App_Start/BundleConfig.cs'), 'utf8');
    const retiredProjectAssets = [
        'Scripts/jquery-1.6.4.min.js',
        'Scripts/jquery-1.7.1.js',
        'Scripts/jquery-ui-1.8.11.min.js',
        'Scripts/jquery.js',
        'Scripts/jquery.form.js',
        'Scripts/jquery.ui.dialog.js',
        'Scripts/jquery.validate.js',
        'Scripts/jquery.validate.unobtrusive.min.js',
        'Content/themes/base/jquery.ui.core.css',
        'Content/css/ui-lightness/jquery-ui-1.8.16.custom.css'
    ];

    assert.equal(fs.existsSync(path.join(root, 'Epi.Web/Views/Shared/_LayoutPage2.cshtml')), false);
    assert.doesNotMatch(bundles, /~\/bundles\/jquery(?:ui|val)?"|Content\/themes\/base/);

    for (const compatibilitySource of [
        'Scripts/jquery.validationEngine.js',
        'Scripts/jquery.maskedinput-1.3.js',
        'Scripts/jquery-ui-timepicker-addon.js',
        'Scripts/jquery.idletimeout.js',
        'Scripts/jquery.idletimer.js'
    ]) {
        const projectPath = compatibilitySource.replaceAll('/', '\\');
        assert.equal(fs.existsSync(path.join(root, 'Epi.Web', compatibilitySource)), true);
        assert.ok(!project.includes(`Content Include="${projectPath}"`), `${projectPath} is a build-only source and must not ship`);
    }

    for (const asset of retiredProjectAssets) {
        const projectPath = asset.replaceAll('/', '\\');
        assert.ok(!project.includes(`Content Include="${projectPath}"`), `${projectPath} must not ship`);
        assert.equal(fs.existsSync(path.join(root, 'Epi.Web', asset)), false, `${asset} must be removed`);
    }
});
