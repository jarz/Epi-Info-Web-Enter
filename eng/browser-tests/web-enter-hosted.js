'use strict';

const assert = require('node:assert/strict');
const { chromium } = require('playwright');

const [baseUrl, surveyId, reportId] = process.argv.slice(2);
const username = process.env.EPI_SYNTHETIC_WEBENTER_USER;
const password = process.env.EPI_SYNTHETIC_WEBENTER_PASSWORD;

assert.ok(baseUrl && surveyId && reportId, 'Usage: node web-enter-hosted.js <base-url> <survey-id> <report-id>');
assert.ok(username && password, 'Synthetic Web Enter login credentials are required.');

async function main(appPath) {
    const appUrl = `${baseUrl}/${appPath}`;
    const browser = await chromium.launch({ channel: 'msedge', headless: true });
    const errors = [];
    const warnings = [];
    let stage = 'starting browser';

    function monitor(page, name) {
        page.on('pageerror', error => errors.push(`${name}: ${error.message}`));
        page.on('response', response => {
            if (response.status() >= 400) errors.push(`${name}: HTTP ${response.status()} ${response.url()}`);
        });
        page.on('console', message => {
            if (message.type() === 'error') {
                const source = message.location()?.url;
                // No Web Enter version has shipped a favicon; browsers request it implicitly.
                if (source && new URL(source).pathname === '/favicon.ico') return;
                errors.push(`${name}: ${message.text()}${source ? ` (${source})` : ''}`);
            } else if (message.type() === 'warning' && message.text().startsWith('JQMIGRATE:')) {
                warnings.push(`${name}: ${message.text()}`);
            }
        });
    }

    async function signIn(page, { mobile = false } = {}) {
        await page.goto(`${appUrl}/Login/Index`, { waitUntil: 'domcontentloaded' });
        await page.locator('#UserName').fill(username);
        await page.locator('#Password').fill(password);
        await page.locator('#loginform button[type="submit"]').click();
        await page.waitForURL(/\/Home(?:\/|$)/i, { timeout: 30000 });
        const formsList = page.locator('#formsList');
        if (!mobile && !(await formsList.count())) {
            const details = await page.evaluate(() => ({
                title: document.title,
                body: (document.body.innerText || '').slice(0, 1000),
                errorDetails: document.querySelector('#errorDetails')?.textContent
            }));
            const organizations = await page.request.get(`${appUrl}/SyntheticWcfProbe/Organizations`);
            throw new Error(`Signed-in Home page omitted the forms list: ${JSON.stringify({
                ...details,
                organizationProbe: await organizations.text()
            })}`);
        }
        const surveyTileCount = await page.locator(`button[data-formid="${surveyId}"]`).count();
        if (surveyTileCount !== 1) {
            const forms = await page.request.get(`${appUrl}/SyntheticWcfProbe/Forms`);
            throw new Error(`Synthetic survey tile was missing: ${JSON.stringify({
                surveyId,
                renderedTiles: await page.locator('button[data-formid]').evaluateAll(
                    buttons => buttons.map(button => ({ id: button.dataset.formid, name: button.value }))),
                formsProbe: await forms.text()
            })}`);
        }
    }

    async function openNewResponse(page) {
        const responsesRequest = page.waitForResponse(response =>
            response.url().includes('/Home/ReadSortedResponseInfo'), { timeout: 30000 });
        await page.locator(`button[data-formid="${surveyId}"]`).click();
        const responsesPage = await responsesRequest;
        const responsesHtml = await responsesPage.text();
        const formsDiagnostic = await page.request.get(`${appUrl}/SyntheticWcfProbe/Forms`);
        assert.equal(responsesPage.status(), 200,
            `Reading real responses failed: ${JSON.stringify({
                body: responsesHtml.slice(0, 3000),
                forms: await formsDiagnostic.text()
            })}`);
        assert.match(responsesHtml, /name="AddNewFormId"/,
            `The real response list omitted the Add New Record control: ${responsesHtml.slice(0, 1000)}`);
        const addNew = page.locator('#addnew button[name="AddNewFormId"]');
        await addNew.waitFor({ state: 'visible', timeout: 30000 });
        const navigation = page.waitForNavigation({ waitUntil: 'domcontentloaded', timeout: 30000 });
        await addNew.click();
        const navigationResponse = await navigation;
        const surveyPath = new URL(page.url()).pathname;
        const navigationBody = navigationResponse ? await navigationResponse.text() : '';
        assert.match(surveyPath, /\/Survey\/(?:Index|[0-9a-f-]{36})(?:\/|$)/i,
            `Starting a new response did not open the Survey page: ${JSON.stringify({
                url: page.url(),
                status: navigationResponse?.status(),
                body: navigationBody.slice(0, 6000)
            })}`);
        try {
            await page.locator('#epiform').waitFor({ state: 'visible', timeout: 30000 });
        } catch (error) {
            const details = await page.evaluate(() => {
                const form = document.querySelector('#epiform');
                const style = form ? getComputedStyle(form) : null;
                return {
                    title: document.title,
                    hasForm: !!form,
                    formHtml: form ? form.outerHTML.slice(0, 1500) : null,
                    display: style?.display,
                    visibility: style?.visibility,
                    size: form ? [form.offsetWidth, form.offsetHeight] : null,
                    errorDetails: (document.querySelector('#errorDetails')?.textContent || '').trim().slice(0, 4000),
                    body: (document.body?.innerText || '').slice(0, 1500)
                };
            });
            throw new Error(`The Survey page did not show #epiform: ${JSON.stringify({ url: page.url(), errors, ...details })}`);
        }
        assert.ok(await page.getByText('Synthetic question', { exact: true }).count(),
            'The real Survey page must render the synthetic question from the database template.');
        const surveyUrl = new URL(page.url());
        const responseId = surveyUrl.searchParams.get('responseid') ||
            surveyUrl.pathname.match(/[0-9a-f-]{36}/i)?.[0];
        assert.match(responseId || '', /^[0-9a-f-]{36}$/i, 'Starting a survey must create a response.');
        return responseId;
    }

    try {
        const desktop = await browser.newPage({ viewport: { width: 1366, height: 900 } });
        monitor(desktop, 'desktop');
        stage = 'desktop sign-in and forms list';
        await signIn(desktop);
        stage = 'opening a new desktop response';
        const responseId = await openNewResponse(desktop);

        stage = 'checking unsaved response state';
        const answer = desktop.locator('#epiform input[type="text"]:visible').first();
        await answer.waitFor({ state: 'visible' });
        await answer.fill('Hosted Playwright saved answer');
        await answer.evaluate(element => element.blur());
        assert.equal(await desktop.locator('#FormHasChanged').inputValue(), 'True',
            'Editing a real response must set the unsaved-changes flag.');

        await Promise.all([
            desktop.waitForFunction(() => document.querySelector('#successContent')?.textContent.includes('Responses for Page'), null, { timeout: 30000 }),
            desktop.locator('#Savebutton2').click()
        ]);
        assert.equal(await answer.inputValue(), 'Hosted Playwright saved answer',
            'The response answer must survive the real save-and-render cycle.');
        assert.ok(await desktop.locator('#successContent').innerText().then(text => text.includes('saved')),
            'The real page must report that the response was saved.');
        await desktop.reload({ waitUntil: 'domcontentloaded' });
        assert.equal(await answer.inputValue(), 'Hosted Playwright saved answer',
            'The saved answer must survive a fresh request, not just the save response.');

        stage = 'checking unsaved-exit confirmation';
        await answer.fill('Hosted Playwright unsaved answer');
        await answer.evaluate(element => element.blur());
        await desktop.locator('#Close').click();
        const unsavedDialog = desktop.locator('.ui-dialog:has(#exitdialog)');
        await unsavedDialog.waitFor({ state: 'visible' });
        assert.match(await unsavedDialog.innerText(), /save the record before exiting/i,
            'Exiting a changed response must prompt before discarding it.');
        await unsavedDialog.getByRole('button', { name: 'Cancel' }).click();

        stage = 'checking email validation';
        const emailDialog = desktop.locator('#dialog');
        await emailDialog.evaluate(element => jQuery(element).dialog('open'));
        const alertPromise = desktop.waitForEvent('dialog').then(async alert => {
            const message = alert.message();
            await alert.accept();
            return message;
        });
        await desktop.locator('#send').click();
        assert.match(await alertPromise, /enter a valid email address/i,
            'The real Send Email handler must validate an empty address without sending mail.');
        await emailDialog.evaluate(element => jQuery(element).dialog('close'));
        await desktop.locator('.ui-widget-overlay').waitFor({ state: 'detached', timeout: 10000 });

        stage = 'opening a related record';
        const relatedLink = desktop.locator('#epiform button[name="Relate"][onclick="NavigateToChild(2);"]').first();
        await relatedLink.waitFor({ state: 'visible', timeout: 30000 });
        const childQuestion = desktop.locator('#mvcdynamicfield_childquestion');
        try {
            await Promise.all([
                childQuestion.waitFor({ state: 'visible', timeout: 30000 }),
                relatedLink.click()
            ]);
        } catch (error) {
            const details = await desktop.evaluate(() => {
                const label = document.querySelector('#labelmvcdynamicfield_childquestion');
                const chain = [];
                for (let node = label; node && node !== document.body; node = node.parentElement) {
                    const style = getComputedStyle(node);
                    chain.push({
                        tag: node.tagName, id: node.id, cls: node.className,
                        display: style.display, visibility: style.visibility, opacity: style.opacity,
                        rect: [Math.round(node.getBoundingClientRect().left), Math.round(node.getBoundingClientRect().top),
                            node.offsetWidth, node.offsetHeight],
                        inline: node.getAttribute('style')
                    });
                }
                return {
                    url: location.href, chain,
                    title: document.title,
                    fields: [...document.querySelectorAll('#epiform [id^="mvcdynamicfield_"]')].map(element =>
                        `${element.tagName}#${element.id}:${element.offsetWidth}x${element.offsetHeight}`).slice(0, 30),
                    body: (document.body?.innerText || '').slice(0, 800),
                    errorDetails: (document.querySelector('#errorDetails')?.textContent || '').trim().slice(0, 2000),
                    spinner: document.querySelector('.ui-widget-overlay, #spinner, .spinner')?.outerHTML?.slice(0, 300)
                };
            });
            const childId = new URL(desktop.url()).pathname.match(/[0-9a-f-]{36}/i)?.[0] || '';
            const answerProbe = await desktop.request.get(
                `${appUrl}/SyntheticWcfProbe/SurveyAnswer?responseId=${encodeURIComponent(childId)}&surveyId=`);
            throw new Error(`Related child question stayed hidden: ${JSON.stringify({
                errors, ...details, answerProbe: (await answerProbe.text()).slice(0, 3000)
            })}\n${error.message}`);
        }

        const mobile = await browser.newPage({
            viewport: { width: 390, height: 844 },
            userAgent: 'Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36'
        });
        monitor(mobile, 'mobile');
        stage = 'mobile sign-in and survey';
        await signIn(mobile, { mobile: true });
        // Real mobile users pick a form (FormResponse/Index seeds the session) before starting a record.
        await Promise.all([
            mobile.waitForNavigation({ waitUntil: 'domcontentloaded', timeout: 30000 }),
            mobile.locator(`button[data-formid="${surveyId}"]`).click()
        ]);
        const mobileAddNew = mobile.locator('#addnew button[name="AddNewFormId"]');
        try {
            await mobileAddNew.waitFor({ state: 'visible', timeout: 30000 });
        } catch (error) {
            const details = await mobile.evaluate(() => ({
                title: document.title,
                addNew: document.querySelector('#addnew')?.outerHTML.slice(0, 1000) || null,
                errorDetails: (document.querySelector('#errorDetails')?.textContent || '').trim().slice(0, 4000),
                body: (document.body?.innerText || '').slice(0, 2000)
            }));
            throw new Error(`The mobile response list did not show Add New Record: ${JSON.stringify({ url: mobile.url(), errors, ...details })}\n${error.message}`);
        }
        await Promise.all([
            mobile.waitForNavigation({ waitUntil: 'domcontentloaded', timeout: 30000 }),
            mobileAddNew.click()
        ]);
        try {
            await mobile.locator('#myform').waitFor({ state: 'visible', timeout: 30000 });
        } catch (error) {
            const details = await mobile.evaluate(() => ({
                title: document.title,
                hasForm: !!document.querySelector('#myform'),
                errorDetails: (document.querySelector('#errorDetails')?.textContent || '').trim().slice(0, 4000),
                body: (document.body?.innerText || '').slice(0, 1500)
            }));
            throw new Error(`The mobile Survey page did not show #myform: ${JSON.stringify({ url: mobile.url(), errors, ...details })}\n${error.message}`);
        }
        const dateInputs = await mobile.locator('input[type="date"]').count();
        if (!dateInputs) {
            const fields = await mobile.evaluate(() => [...document.querySelectorAll('#myform [id^="mvcdynamicfield_"], #myform input, #myform label')]
                .slice(0, 40).map(element => `${element.tagName}#${element.id}.${element.className}[type=${element.type || ''}] ${(element.textContent || '').trim().slice(0, 40)}`));
            throw new Error(`Android must render the real mobile survey view with native date controls: ${JSON.stringify(fields)}`);
        }
        assert.ok(dateInputs,
            'Android must render the real mobile survey view with native date controls.');
        assert.ok(await mobile.getByText('Synthetic question', { exact: true }).count(),
            'The mobile survey must render the same database-backed question.');

        stage = 'Report page';
        // RouteConfig maps reports as Report/{reportid}; Report/Index?reportid= binds reportid to "Index".
        const reportResponse = await desktop.goto(`${appUrl}/Report/${encodeURIComponent(reportId)}`,
            { waitUntil: 'domcontentloaded' });
        try {
            await desktop.getByText('Synthetic hosted Report fixture', { exact: true }).waitFor({ state: 'visible' });
        } catch (error) {
            const details = await desktop.evaluate(() => ({
                title: document.title,
                fixture: document.querySelector('#synthetic-report-fixture')?.outerHTML || null,
                errorDetails: (document.querySelector('#errorDetails')?.textContent || '').trim().slice(0, 4000),
                body: (document.body?.innerText || '').slice(0, 2000)
            }));
            const reportProbe = await desktop.request.get(
                `${appUrl}/SyntheticWcfProbe/Report?reportId=${encodeURIComponent(reportId)}`);
            const recentExceptions = await desktop.request.get(`${appUrl}/SyntheticWcfProbe/Exceptions`);
            throw new Error(`The Report page did not show the fixture gadget: ${JSON.stringify({
                url: desktop.url(), status: reportResponse?.status(), errors, ...details,
                title: details.title.slice(0, 300),
                reportProbe: (await reportProbe.text()).slice(0, 4000),
                recentExceptions: (await recentExceptions.text()).slice(-6000)
            })}\n${error.message}`);
        }
        assert.equal(await desktop.locator('#header').evaluate(element => getComputedStyle(element).position), 'fixed',
            'The real Report layout must apply its fixed header CSS.');
        assert.equal(await desktop.locator('#footer').count(), 1, 'The real Report page must render its footer.');

        assert.deepEqual(errors, [], 'Real Web Enter pages must run without browser errors.');
        assert.deepEqual(warnings, [], 'Real Web Enter pages must not report jQuery Migrate deprecations.');
        console.log(`PASS: hosted Web Enter /${appPath} Playwright covered sign-in, forms, desktop/mobile surveys, save/reload/unsaved/email flows and Report.`);
    } catch (error) {
        console.error(`Hosted Web Enter /${appPath} Playwright failed during ${stage}.`);
        throw error;
    } finally {
        await browser.close();
    }
}

async function run() {
    for (const appPath of ['mvc', 'integrated']) await main(appPath);
}

run().catch(error => {
    console.error(error);
    process.exitCode = 1;
});
