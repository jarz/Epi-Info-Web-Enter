'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

async function main() {
    const web = process.argv[2]
        ? path.resolve(process.argv[2])
        : path.resolve(__dirname, '..', '..', 'Epi.Web');
    const layout = fs.readFileSync(path.join(web, 'Views', 'Shared', '_Layout.Mobile.cshtml'), 'utf8');
    const activeLayout = layout.replace(/@\*[\s\S]*?\*@/g, '').replace(/<!--[\s\S]*?-->/g, '');
    assert.doesNotMatch(activeLayout, /jquery-1\.6\.3\.min\.js/);
    assert.doesNotMatch(activeLayout, /jquery\.mobile\.datebox-1\.0\.1/);
    assert.doesNotMatch(activeLayout, /jquery\.mobile-(?:1\.\d|datebox)|jquery\.mobile\.(?:datebox|simpledialog)|mobileinit|jquery-1\.7\.1\.js/i);

    for (const obsolete of [
        'Scripts/jquery-1.6.4.min.js',
        'Scripts/jquery-1.7.1.js',
        'Scripts/jquery-ui-1.8.11.min.js',
        'Scripts/jquery.js',
        'Scripts/jquery.validate.js',
        'Scripts/jquery.validate.unobtrusive.min.js',
        'Content/themes/base/jquery.ui.core.css',
        'Content/css/ui-lightness/jquery-ui-1.8.16.custom.css',
        'Content/jquery.mobile-1.0b3.css',
        'Content/jquery.mobile-1.0b3.min.css',
        'Content/jquery.mobile-1.1.1.css',
        'Content/jquery.mobile-1.1.1.min.css',
        'Content/jquery.mobile.structure-1.1.1.css',
        'Content/jquery.mobile.structure-1.1.1.min.css',
        'Content/jquery.mobile.theme-1.1.1.css',
        'Content/jquery.mobile.theme-1.1.1.min.css',
        'Content/css/jquery.mobile.simpledialog.min.css',
        'Content/css/jquery.simpledialog.0.1.css',
        'Scripts/jquery.mobile-1.0b3.js',
        'Scripts/jquery.mobile-1.0b3.min.js',
        'Scripts/jquery.mobile-1.1.1.js',
        'Scripts/jquery.mobile-1.1.1.min.js',
        'Scripts/jquery.mobile.simpledialog.min.js',
        'Scripts/jquery.simpledialog.0.1.min.js'
    ]) {
        assert.equal(fs.existsSync(path.join(web, obsolete)), false, `Obsolete mobile dialog asset is still published: ${obsolete}`);
    }

    const browser = await chromium.launch({ channel: 'msedge', headless: true });
    try {
        const context = await browser.newContext({ offline: true, serviceWorkers: 'block' });
        const page = await context.newPage();
        const errors = [];
        page.on('pageerror', error => errors.push(error.message));
        page.on('console', message => {
            if (message.type() === 'error') {
                errors.push(message.text());
            }
        });

        for (const style of [
            'Content/css/mobile-native.css',
            'Content/css/jquery-ui-report/jquery-ui.min.css',
            'Content/css/MobileDialogs.css'
        ]) {
            const stylePath = path.join(web, style);
            assert.ok(fs.existsSync(stylePath), `Missing published mobile stylesheet: ${style}`);
        }
        const styles = [
            'Content/css/mobile-native.css',
            'Content/css/jquery-ui-report/jquery-ui.min.css',
            'Content/css/MobileDialogs.css'
        ].map(file => fs.readFileSync(path.join(web, file), 'utf8')).join('\n');

        const scriptTags = [...activeLayout.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)];
        const scripts = [];
        for (const [, attributes, source] of scriptTags) {
            const script = attributes.match(/src\s*=\s*"?@Url\.Content\("~\/Scripts\/([^"]+)"\)"?/i);
            if (!script) {
                if (source.trim()) {
                    scripts.push(source);
                }
                continue;
            }

            const scriptPath = path.join(web, 'Scripts', script[1]);
            assert.ok(fs.existsSync(scriptPath), `Missing published mobile script: ${script[1]}`);
            scripts.push(fs.readFileSync(scriptPath, 'utf8'));
        }

        const html = `
            <!doctype html>
            <html>
            <head><style>${styles}</style>${scripts.map(source => `<script>${source.replace(/<\/script/gi, '<\\/script')}</script>`).join('\n')}</head>
            <body class="native-mobile">
                <div id="mobilePage">
                    <div>
                        <form id="myform">
                            <input id="firstControl" type="text">
                            <input id="mobileDate" type="date" class="validate[required,custom[isoDate]] text-input" value="2024-06-07">
                            <input id="mobileTime" type="time" step="1" class="validate[required,custom[time]] text-input" value="09:12:34">
                            <button id="dialogButton" type="button">Delete</button>
                            <select id="mvcdynamicfield_Choice"><option value="one">One</option></select>
                            <input id="mvcdynamicfield_Check" type="checkbox">
                            <label id="labelmvcdynamicfield_Check" for="mvcdynamicfield_Check">Check</label>
                            <div id="mvcdynamicfield_Radio_fieldWrapper">
                                <input id="mvcdynamicfield_Radio" type="radio">
                            </div>
                            <input id="mvcdynamicfield_Text" type="text">
                            <button id="mvcdynamicfield_Relate" type="button">Relate</button>
                        </form>
                    </div>
                </div>
                <input type="hidden" id="IsMobile" value="true">
                <input type="hidden" id="DisabledFieldsList" value="">
                <div id="successContent">Success</div>
                <div id="container"><div id="footer"></div></div>
            </body>
            </html>`;
        await page.setContent(html);
        await page.waitForTimeout(100);
        assert.equal(await page.evaluate(() => jQuery.fn.jquery), '3.8.0');
        assert.equal(await page.evaluate(() => jQuery.migrateVersion), '3.6.0');
        assert.equal(await page.evaluate(() => jQuery.ui.version), '1.13.3');
        assert.equal(await page.evaluate(() => typeof jQuery.mobile), 'undefined');
        assert.equal(await page.evaluate(() => typeof jQuery.fn.validationEngine), 'function');
        assert.equal(await page.evaluate(() => typeof jQuery.fn.datebox), 'undefined');
        assert.equal(await page.evaluate(() => typeof jQuery.fn.simpledialog2), 'undefined');
        assert.equal(await page.evaluate(() => typeof MobileDialogs.show), 'function');
        assert.equal(await page.locator('#mobileDate').inputValue(), '2024-06-07');
        assert.equal(await page.locator('#mobileTime').inputValue(), '09:12:34');
        assert.doesNotMatch(await page.locator('#mobilePage').getAttribute('class') || '', /\bui-page\b/);
        assert.equal(await page.locator('#dialogButton').evaluate(element =>
            getComputedStyle(element).backgroundColor), 'rgb(47, 111, 163)');
        assert.equal(await page.locator('#successContent').isVisible(), false);

        await page.evaluate(() => {
            const types = {
                Choice: 'legalvalues',
                Check: 'checkbox',
                Radio: 'radiobutton',
                Text: 'text',
                Relate: 'relatebutton'
            };
            window.cce_Context = { resolve: name => ({ Type: types[name] }) };
            CCE_ProcessDisableCommand(Object.keys(types));
        });
        assert.deepEqual(await page.evaluate(() =>
            ['Choice', 'Check', 'Radio', 'Text', 'Relate'].map(name =>
                document.getElementById(`mvcdynamicfield_${name}`).disabled)), [true, true, true, true, true]);
        await page.evaluate(() => CCE_ProcessEnableCommand(['Choice', 'Check', 'Radio', 'Text', 'Relate']));
        assert.deepEqual(await page.evaluate(() =>
            ['Choice', 'Check', 'Radio', 'Text', 'Relate'].map(name =>
                document.getElementById(`mvcdynamicfield_${name}`).disabled)), [false, false, false, false, false]);

        await page.locator('#mobileDate').fill('2025-03-04');
        await page.locator('#mobileTime').fill('15:16:17');
        assert.equal(await page.locator('#mobileDate').inputValue(), '2025-03-04');
        assert.equal(await page.locator('#mobileTime').inputValue(), '15:16:17');
        assert.equal(await page.evaluate(() => {
            jQuery.validationEngineLanguage.newLang();
            jQuery('#myform').validationEngine();
            return jQuery('#myform').validationEngine('validate');
        }), true, 'Native ISO dates and second-precision times must pass client-side validation');
        assert.deepEqual(await page.evaluate(() => {
            const isoDate = jQuery.validationEngineLanguage.allRules.isoDate.regex;
            return [
                isoDate.test('2024-02-29'),
                isoDate.test('2023-02-29'),
                isoDate.test('2024-04-31'),
                isoDate.test('2024-04-30')
            ];
        }), [true, false, false, true], 'The ISO date rule must accept real leap days and reject impossible dates');

        await page.evaluate(() => {
            CCE_ContextOpenMobileSimpleDialogBox('Delete Record', 'Confirm delete?', 'mobilePage');
        });
        const dialog = page.getByRole('dialog', { name: 'Delete Record' });
        assert.equal(await dialog.isVisible(), true);
        assert.equal(await dialog.getByText('Confirm delete?').isVisible(), true);
        await dialog.getByRole('button', { name: 'OK' }).click();
        assert.equal(await page.getByRole('dialog').count(), 0);

        await page.evaluate(() => {
            const content = document.createElement('label');
            content.textContent = 'Email: ';
            const input = document.createElement('input');
            input.type = 'email';
            input.id = 'dialogEmail';
            content.appendChild(input);
            MobileDialogs.show({
                title: 'Saved survey',
                content,
                buttons: [
                    { label: 'Delete', onClick: () => { window.dialogAction = 'delete'; } },
                    { label: 'Cancel', autofocus: true }
                ]
            });
        });
        assert.equal(await page.getByRole('dialog').getByLabel('Email:').isVisible(), true);
        assert.equal(await page.getByRole('button', { name: 'Cancel' }).evaluate(button => button === document.activeElement), true);
        await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click();
        assert.equal(await page.evaluate(() => window.dialogAction), 'delete');
        assert.equal(await page.getByRole('dialog').count(), 0);

        await page.evaluate(() => {
            MobileDialogs.show({ title: 'Escape test', message: 'Dismiss this dialog.' });
        });
        await page.keyboard.press('Escape');
        assert.equal(await page.getByRole('dialog').count(), 0);
        assert.deepEqual(errors, [], 'Mobile browser assets must initialize and run without browser errors');
        console.log('PASS: Web Enter mobile layout initializes native date/time controls and replacement dialogs offline');
    } finally {
        await browser.close();
    }
}

main().catch(error => {
    console.error(error);
    process.exitCode = 1;
});
