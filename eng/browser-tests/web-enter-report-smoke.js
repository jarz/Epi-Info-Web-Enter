'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

async function main() {
    const web = process.argv[2]
        ? path.resolve(process.argv[2])
        : path.resolve(__dirname, '..', '..', '..', 'Epi-Info-Web-Enter', 'Epi.Web');
    const layout = fs.readFileSync(path.join(web, 'Views', 'Shared', '_LayoutPage3.cshtml'), 'utf8');
    const activeLayout = layout.replace(/@\*[\s\S]*?\*@/g, '').replace(/<!--[\s\S]*?-->/g, '');
    assert.doesNotMatch(activeLayout, /https:\/\/code\.jquery\.com/);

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

        await page.setContent(`
            <form id="myform">
                <input id="firstControl" type="text">
                <div id="successContent">Success</div>
                <div id="pages"><a href="#report">Report</a></div>
            </form>
            <nav id="report-navbar" class="navbar navbar-expand-md fixed-top">Report</nav>
            <div id="report-footer" class="navbar fixed-bottom">Footer</div>
            <div id="gadget-col" class="col-sm-1"><h3>Sex = Female</h3></div>
            <div class="row col-md-9 offset-md-2"><table id="gadget-row-child"><tr><th>Chi-square</th></tr></table></div>
            <table><tr><th><small id="gadget-small">Row %</small></th></tr></table>
            <div id="dialog">Report dialog</div>
            <div id="chart"></div>
        `);
        await page.addStyleTag({ path: path.join(web, 'Content', 'css', 'bootstrap-report-5.3.9.min.css') });
        await page.addStyleTag({ path: path.join(web, 'Content', 'css', 'jquery-ui-report', 'jquery-ui.min.css') });
        await page.addStyleTag({ path: path.join(web, 'Content', 'css', 'c3.min.css') });
        for (const [, css] of activeLayout.matchAll(/<style>([\s\S]*?)<\/style>/gi)) {
            await page.addStyleTag({ content: css });
        }

        for (const script of [
            'jquery-report-3.8.0.min.js',
            'jquery-migrate-report-3.6.0.min.js',
            'jquery-ui-report-1.13.3.min.js',
            'jquery.tools.min.js',
            'c3.min.js',
            'd3-5.8.2.min.js',
            'wordcloud2.js'
        ]) {
            const scriptPath = path.join(web, 'Scripts', script);
            assert.ok(fs.existsSync(scriptPath), `Missing published Report script: ${script}`);
            await page.addScriptTag({ path: scriptPath });
        }

        const initScript = [...layout.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)]
            .map(match => match[1])
            .find(source => source.includes('$(document).ready'));
        assert.ok(initScript, 'Report layout initialization script must be present');
        await page.addScriptTag({ content: initScript });

        assert.equal(await page.evaluate(() => jQuery.fn.jquery), '3.8.0');
        assert.equal(await page.evaluate(() => jQuery.migrateVersion), '3.6.0');
        assert.equal(await page.evaluate(() => jQuery.ui.version), '1.13.3');
        assert.equal(await page.evaluate(() => typeof jQuery.fn.tooltip), 'function');
        assert.equal(await page.evaluate(() => typeof WordCloud), 'function');
        assert.deepEqual(
            await page.locator('#report-navbar').evaluate(element => ({
                display: getComputedStyle(element).display,
                position: getComputedStyle(element).position
            })),
            { display: 'flex', position: 'fixed' },
            'Bootstrap 5 navbar utilities must apply offline'
        );
        assert.equal(await page.locator('#report-footer').evaluate(element => getComputedStyle(element).position), 'fixed');
        assert.deepEqual(
            await page.evaluate(() => {
                const style = selector => getComputedStyle(document.querySelector(selector));
                return {
                    footerPadding: style('#report-footer').paddingLeft,
                    columnPadding: style('#gadget-col').paddingLeft,
                    rowChildPadding: style('#gadget-row-child').paddingLeft,
                    smallWeight: style('#gadget-small').fontWeight,
                    smallSize: style('#gadget-small').fontSize
                };
            }),
            { footerPadding: '16px', columnPadding: '15px', rowChildPadding: '0px', smallWeight: '400', smallSize: '8px' },
            'Report layout must keep the Bootstrap 4 metrics Dashboard gadget HTML relies on'
        );
        assert.equal(await page.locator('#successContent').isVisible(), false);
        assert.equal(await page.locator('#firstControl').evaluate(element => document.activeElement === element), true);

        await page.evaluate(() => {
            jQuery('#dialog').dialog({ autoOpen: true });
            window.c3.generate({
                bindto: '#chart',
                data: { columns: [['synthetic', 1, 2]] },
                transition: { duration: 0 }
            });
        });
        assert.equal(await page.locator('.ui-dialog').count(), 1);
        assert.equal(await page.locator('#chart svg .c3-circle').count(), 2);
        assert.deepEqual(errors, [], 'Report browser assets must initialize without browser errors');
        console.log('PASS: Web Enter Report assets initialize Bootstrap 5, jQuery UI, C3 and WordCloud offline');
    } finally {
        await browser.close();
    }
}

main().catch(error => {
    console.error(error);
    process.exitCode = 1;
});
