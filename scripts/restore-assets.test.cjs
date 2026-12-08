'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const root = path.resolve(__dirname, '..');
const packages = ['jquery', 'jquery-migrate', 'jquery-ui-dist'];
const assets = [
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

test('Report layout uses locked local assets copied from npm packages', () => {
    const manifest = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
    const lock = JSON.parse(fs.readFileSync(path.join(root, 'package-lock.json'), 'utf8'));
    const project = fs.readFileSync(path.join(root, 'Epi.Web/Epi.Web.csproj'), 'utf8');
    const layout = fs.readFileSync(path.join(root, 'Epi.Web/Views/Shared/_LayoutPage3.cshtml'), 'utf8')
        .replace(/@\*[\s\S]*?\*@/g, '')
        .replace(/<!--[\s\S]*?-->/g, '');

    assert.deepEqual(
        Object.fromEntries(packages.map(packageName => [packageName, manifest.dependencies[packageName]])),
        { jquery: '3.8.0', 'jquery-migrate': '3.6.0', 'jquery-ui-dist': '1.13.3' }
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
    assert.doesNotMatch(layout, /https:\/\/code\.jquery\.com/, 'Report layout must not depend on the jQuery CDN');
});
