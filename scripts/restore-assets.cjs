'use strict';

const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const dependencies = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).dependencies;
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

for (const packageName of new Set(assets.map(([name]) => name))) {
    const installed = JSON.parse(fs.readFileSync(path.join(root, 'node_modules', packageName, 'package.json'), 'utf8'));
    if (installed.version !== dependencies[packageName]) {
        throw new Error(`Incorrect ${packageName} version: expected ${dependencies[packageName]}, found ${installed.version}. Run npm ci --ignore-scripts.`);
    }
}

for (const [packageName, source, destination] of assets) {
    const sourcePath = path.join(root, 'node_modules', packageName, source);
    const destinationPath = path.join(root, destination);
    fs.mkdirSync(path.dirname(destinationPath), { recursive: true });
    fs.copyFileSync(sourcePath, destinationPath);
}
