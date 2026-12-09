'use strict';

const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const dependencies = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).dependencies;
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
    {
        source: 'Epi.Web/Scripts/jquery.validationEngine.js',
        destination: 'Epi.Web/Scripts/jquery.validationEngine-desktop-2.2.4.js',
        transform(source) {
            source = replaceExactly(source, '$(".formError").live("click", function () {', '$(document).on("click", ".formError", function () {', 1);
            source = replaceExactly(source, 'form.find("[class*=validate]").not("[type=checkbox]").not(".datepicker").live(options.validationEventTrigger, methods._onFieldEvent);', 'form.on(options.validationEventTrigger, "[class*=validate]:not([type=checkbox]):not(.datepicker)", methods._onFieldEvent);', 1);
            source = replaceExactly(source, 'form.find("[class*=validate][type=checkbox]").live("click", methods._onFieldEvent);', 'form.on("click", "[class*=validate][type=checkbox]", methods._onFieldEvent);', 1);
            source = replaceExactly(source, 'form.find("[class*=validate][class*=datepicker]").live(options.validationEventTrigger, { "delay": 300 }, methods._onFieldEvent);', 'form.on(options.validationEventTrigger, "[class*=validate][class*=datepicker]", { "delay": 300 }, methods._onFieldEvent);', 1);
            source = replaceExactly(source, 'form.live("submit", methods._onSubmitEvent);', 'form.on("submit", methods._onSubmitEvent);', 1);
            source = replaceExactly(source, 'form.find("[class*=validate]").not("[type=checkbox]").die(options.validationEventTrigger, methods._onFieldEvent);', 'form.off(options.validationEventTrigger, "[class*=validate]:not([type=checkbox]):not(.datepicker)", methods._onFieldEvent);', 1);
            source = replaceExactly(source, 'form.find("[class*=validate][type=checkbox]").die("click", methods._onFieldEvent);', 'form.off("click", "[class*=validate][type=checkbox]", methods._onFieldEvent);', 1);
            source = replaceExactly(source, 'form.die("submit", methods.onAjaxFormComplete);', 'form.off("submit", methods.onAjaxFormComplete);', 1);
            source = replaceExactly(source, '.bind(', '.on(', 5);
            source = replaceExactly(source, '.unbind(', '.off(', 4);
            source = replaceExactly(source, '.size()', '.length', 6);
            return replaceExactly(source, 'first_err.focus();', 'first_err.trigger("focus");', 2);
        }
    },
    {
        source: 'Epi.Web/Scripts/jquery.maskedinput-1.3.js',
        destination: 'Epi.Web/Scripts/jquery.maskedinput-desktop-1.3.js',
        transform(source) {
            source = replaceExactly(source, '$.browser.msie', '($.browser && $.browser.msie)', 2);
            source = replaceExactly(source, '.unbind(', '.off(', 1);
            source = replaceExactly(source, '.bind(', '.on(', 5);
            return replaceExactly(source, 'input.change();', 'input.trigger("change");', 1);
        }
    },
    {
        source: 'Epi.Web/Scripts/jquery-ui-timepicker-addon.js',
        destination: 'Epi.Web/Scripts/jquery-ui-timepicker-addon-desktop.js',
        transform(source) {
            source = replaceExactly(source, '$.isFunction(o.beforeShow)', 'typeof o.beforeShow === "function"', 1);
            source = replaceExactly(source, '$.isFunction(o.onChangeMonthYear)', 'typeof o.onChangeMonthYear === "function"', 1);
            source = replaceExactly(source, '$.isFunction(o.onClose)', 'typeof o.onClose === "function"', 1);
            source = replaceExactly(source, '.focus(function', '.on("focus", function', 1);
            source = replaceExactly(source, '.change(function', '.on("change", function', 1);
            source = replaceExactly(source, '.click(function', '.on("click", function', 4);
            source = replaceExactly(source, '.bind(', '.on(', 4);
            source = replaceExactly(source, '$.trim(tmptime)', 'String(tmptime).trim()', 1);
            return replaceExactly(source, "$( '.ui-datepicker-today', $dp).click();", "$( '.ui-datepicker-today', $dp).trigger('click');", 1);
        }
    },
    {
        source: 'Epi.Web/Scripts/jquery.idletimeout.js',
        destination: 'Epi.Web/Scripts/jquery.idletimeout-desktop.js',
        transform(source) {
            source = replaceExactly(source, '.bind(', '.on(', 2);
            return replaceExactly(source, '$.trim(response)', 'String(response).trim()', 1);
        }
    },
    {
        source: 'Epi.Web/Scripts/jquery.idletimer.js',
        destination: 'Epi.Web/Scripts/jquery.idletimer-desktop.js',
        transform(source) {
            source = replaceExactly(source, '.unbind(', '.off(', 1);
            source = replaceExactly(source, '.bind(', '.on(', 1);
            return replaceExactly(source, "$(document).on($.trim((events+' ').split(' ').join('.idleTimer ')),handleUserEvent);", "$(document).on((events+' ').split(' ').join('.idleTimer ').trim(),handleUserEvent);", 1);
        }
    }
];

function replaceExactly(source, search, replacement, expectedCount) {
    const count = source.split(search).length - 1;
    if (count !== expectedCount) {
        throw new Error(`Expected ${expectedCount} occurrence(s) of ${JSON.stringify(search)}, found ${count}.`);
    }
    return source.replaceAll(search, replacement);
}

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

for (const asset of compatibilityAssets) {
    const sourcePath = path.join(root, asset.source);
    const destinationPath = path.join(root, asset.destination);
    const source = fs.readFileSync(sourcePath, 'utf8').replace(/\r\n/g, '\n');
    const output = asset.transform(source).replace(/^[ ]+(\t+)/gm, '$1').replace(/[ \t]+$/gm, '').replace(/\n+$/, '\n');
    fs.mkdirSync(path.dirname(destinationPath), { recursive: true });
    fs.writeFileSync(destinationPath, output);
}
