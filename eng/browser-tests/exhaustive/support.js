'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { test: base, expect } = require('@playwright/test');
const { default: AxeBuilder } = require('@axe-core/playwright');

const results = process.env.EPI_EXHAUSTIVE_RESULTS;
const fixtureFile = process.env.EPI_EX_FIXTURES;
if (!results || !fixtureFile) {
    throw new Error('Run the exhaustive suite through eng\\Invoke-WebEnterExhaustiveSuite.ps1 (EPI_EXHAUSTIVE_RESULTS and EPI_EX_FIXTURES are unset).');
}
const fixtures = JSON.parse(fs.readFileSync(fixtureFile, 'utf8'));
const credentials = {
    admin: { user: process.env.EPI_EX_ADMIN_USER, password: process.env.EPI_EX_ADMIN_PASSWORD },
    analyst: { user: process.env.EPI_EX_ANALYST_USER, password: process.env.EPI_EX_ANALYST_PASSWORD },
    superadmin: { user: process.env.EPI_EX_SUPERADMIN_USER, password: process.env.EPI_EX_SUPERADMIN_PASSWORD },
    forgot: { user: process.env.EPI_EX_FORGOT_USER }
};
const guid = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;

// Problems that predate the comparison baseline are recorded separately and do not fail the current run.
// Each entry needs the evidence that it predates the compared commits.
const knownPreexisting = [
    // Epi.DynamicForms.Core/Fields/DatePicker.cs has emitted this call since af32eae (2020); no script defines it.
    /^pageerror: ChangeDatePickerFormat is not defined$/,
    /^pageerror: Can't find variable: ChangeDatePickerFormat$/,
    // Views/Home/Index.cshtml and Views/Survey/Index.cshtml have pinged keepAliveURL 'keepalive.php' (no such
    // resource in an ASP.NET app) since before fab697e; the idle-timeout plugin fires it on a timer.
    /^HTTP 404 \/[^/]+\/(?:[^/]+\/)*keepalive\.php$/
];

function slug(text) {
    return text.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').toLowerCase();
}

// The hosted apps deliver all mail to a pickup directory (eng\Invoke-WebHostedWcfProbe.ps1, Set-SuiteMailPickup).
const exceptionMailbox = 'exception-log@example.test';
function mailFiles() {
    const directory = fixtures.mailPickupDirectory;
    if (!directory || !fs.existsSync(directory)) return [];
    return fs.readdirSync(directory).filter(name => name.endsWith('.eml')).map(name => path.join(directory, name));
}

function readMail(file) {
    const raw = fs.readFileSync(file, 'utf8');
    const [headers, ...body] = raw.split(/\r?\n\r?\n/);
    let text = body.join('\n\n');
    if (/Content-Transfer-Encoding: base64/i.test(headers)) text = Buffer.from(text.replace(/\s+/g, ''), 'base64').toString('utf8');
    if (/Content-Transfer-Encoding: quoted-printable/i.test(headers)) {
        text = text.replace(/=\r?\n/g, '').replace(/=([0-9A-F]{2})/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
    }
    const header = name => (headers.match(new RegExp(`^${name}: (.*)$`, 'mi')) || [])[1] || '';
    return { file, to: header('To'), subject: header('Subject'), text: text.replace(/\r\n/g, '\n') };
}

// Values recorded for the differential oracle must not contain per-run data. Dates within a few days of the run are
// timestamps; fixed test dates (for example 1/2/2024) are kept so date-format regressions stay visible.
function normalize(value) {
    if (typeof value === 'string') {
        return value
            .replace(guid, '<guid>')
            .replace(/localhost:\d+/g, 'localhost:<port>')
            .replace(/\b(\d{1,2})\/(\d{1,2})\/(\d{4})( \d{1,2}:\d{2}(:\d{2})?( [AP]M)?)?/g, (text, month, day, year) =>
                Math.abs(new Date(+year, month - 1, +day) - Date.now()) < 3 * 86400000 ? '<date>' : text)
            .replace(/\s+/g, ' ')
            .trim();
    }
    if (Array.isArray(value)) return value.map(normalize);
    if (value && typeof value === 'object') {
        return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, normalize(item)]));
    }
    return value;
}

const test = base.extend({
    appPath: ['mvc', { option: true }],
    fixtures: async ({}, use) => use(fixtures),
    credentials: async ({}, use) => use(credentials),
    app: async ({ appPath }, use) => use(relative => `${fixtures.baseUrl}/${appPath}${relative.startsWith('/') ? '' : '/'}${relative}`),

    // Every page is watched for script errors, failed requests, console errors, and jQuery Migrate warnings.
    // Tests that provoke an error on purpose call allowProblems(pattern).
    problems: [async ({ page }, use, testInfo) => {
        const found = [];
        const allowed = [];
        const serverErrors = [];
        page.on('pageerror', error => found.push(`pageerror: ${error.message}`));
        page.on('response', response => {
            const url = new URL(response.url());
            if (response.status() >= 400 && url.pathname !== '/favicon.ico') {
                const problem = `HTTP ${response.status()} ${url.pathname}`;
                found.push(problem);
                if (response.status() >= 500 && !allowed.some(pattern => pattern.test(problem))) {
                    // ASP.NET puts the exception message in <title>; keep it out of the compared recording.
                    serverErrors.push(response.text()
                        .then(body => `${response.request().method()} ${url.pathname}${url.search}: ${(body.match(/<title>([\s\S]*?)<\/title>/i) || [])[1] || body.slice(0, 300)}`)
                        .catch(error => `${url.pathname}: ${error.message}`));
                }
            }
        });
        page.on('console', message => {
            const source = message.location()?.url || '';
            // HTTP failures are already recorded with their path by the response listener above.
            if (message.type() === 'error' && /^Failed to load resource: the server responded with a status of \d{3}/.test(message.text())) return;
            if (message.type() === 'error' && !source.endsWith('/favicon.ico')) {
                found.push(`console: ${message.text()}`);
            } else if (message.type() === 'warning' && message.text().startsWith('JQMIGRATE:')) {
                found.push(`migrate: ${message.text()}`);
            }
        });
        const api = { found, allow: pattern => allowed.push(pattern) };
        const mailBefore = new Set(mailFiles());
        await use(api);
        // Server exceptions the app catches and logs (often behind a 200 or a friendly error page) arrive as mail.
        for (const mail of mailFiles().filter(file => !mailBefore.has(file)).map(readMail)
            .filter(mail => mail.to.includes(exceptionMailbox))) {
            const field = name => ((mail.text.match(new RegExp(`${name}:\\s*\\n\\s*([^\\n]*)`)) || [])[1] || '').trim();
            const problem = `server-exception: ${field('Request Method')} ${field('Request Path')}: ${field('Exception Message')}`;
            found.push(problem);
            if (!allowed.some(pattern => pattern.test(problem))) serverErrors.push(Promise.resolve(mail.text));
        }
        const details = await Promise.all(serverErrors);
        if (details.length) {
            await testInfo.attach('server-errors', { body: details.join('\n\n'), contentType: 'text/plain' });
            const directory = path.join(results, 'server-errors', testInfo.project.name);
            fs.mkdirSync(directory, { recursive: true });
            fs.writeFileSync(path.join(directory, `${slug(testInfo.titlePath.slice(1).join(' '))}.txt`), details.join('\n\n'));
        }
        const unexpected = found.filter(problem => !allowed.some(pattern => pattern.test(problem)));
        const preexisting = unexpected.filter(problem => knownPreexisting.some(pattern => pattern.test(problem)));
        record(testInfo, 'problems', normalize(unexpected.filter(problem => !knownPreexisting.some(pattern => pattern.test(problem)))));
        record(testInfo, 'knownPreexistingProblems', normalize(preexisting));
        if (process.env.EPI_EXHAUSTIVE_TARGET !== 'baseline') {
            expect(unexpected.filter(problem => !knownPreexisting.some(pattern => pattern.test(problem))),
                'unexpected browser problems').toEqual([]);
        }
    }, { auto: true }],

    // Checkpoints written per test and compared between the baseline and current runs.
    record: async ({}, use, testInfo) => use((name, value) => record(testInfo, name, normalize(value)))
});

const recordings = new Map();
function record(testInfo, name, value) {
    const key = `${testInfo.project.name}/${testInfo.titlePath.slice(1).join(' > ')}`;
    if (!recordings.has(key)) recordings.set(key, { project: testInfo.project.name, title: testInfo.titlePath.slice(1).join(' > '), checkpoints: {} });
    recordings.get(key).checkpoints[name] = value;
    const directory = path.join(results, 'recordings', testInfo.project.name);
    fs.mkdirSync(directory, { recursive: true });
    fs.writeFileSync(path.join(directory, `${slug(testInfo.titlePath.slice(1).join(' '))}.json`), JSON.stringify(recordings.get(key), null, 2));
}

async function signIn(page, app, who = credentials.admin) {
    await page.goto(app('/Login/Index'), { waitUntil: 'domcontentloaded' });
    await page.locator('#UserName').fill(who.user);
    await page.locator('#Password').fill(who.password);
    await Promise.all([
        page.waitForURL(/\/Home(?:\/|$|\?)/i, { timeout: 45000 }),
        page.locator('#loginform button[type="submit"]').click()
    ]);
}

async function openResponses(page, formId) {
    if (await page.locator('#right').count() === 0) {
        // The mobile layout posts the form choice and renders FormResponse/Index as a full page.
        await Promise.all([
            page.waitForNavigation({ waitUntil: 'domcontentloaded', timeout: 45000 }),
            page.locator(`button[data-formid="${formId}"]`).click()
        ]);
    } else {
        // Home loads a default form's responses on its own; wait for the grid that belongs to the clicked form.
        await page.waitForLoadState('networkidle');
        await page.locator(`button[data-formid="${formId}"]`).click();
        await expect(page.locator('#right #hidFormId')).toHaveValue(formId, { timeout: 45000 });
        await page.waitForLoadState('networkidle');
    }
    await page.locator('#addnew button[name="AddNewFormId"]').waitFor({ state: 'visible', timeout: 30000 });
}

// Rows of the response grid (desktop) as text, without the Open/Delete button column.
async function responseRows(page) {
    return page.locator('#recordstable table tbody tr').evaluateAll(rows => rows.map(row =>
        [...row.querySelectorAll('td')].slice(1).map(cell => cell.innerText.trim()).join(' | ')));
}

async function addNewResponse(page, formId, { pinViewId = true } = {}) {
    const mobile = await page.locator('#right').count() === 0;
    await openResponses(page, formId);
    await Promise.all([
        page.waitForURL(/\/Survey\//i, { timeout: 45000 }),
        page.locator('#addnew button[name="AddNewFormId"]').click()
    ]);
    await page.locator('#epiform, #myform').first().waitFor({ state: 'attached', timeout: 30000 });
    const responseId = page.url().match(/[0-9a-f-]{36}/i)?.[0];
    if (mobile && pinViewId) {
        // Pre-existing (controllers unchanged since fab697e): the mobile add-new redirect
        // (FormResponseController POST Index) omits surveyid, so Session["RequestedViewId"] stays unset and the
        // first Continue posts an empty Requested_View_Id. Reload page 1 with surveyid as the desktop redirect does;
        // survey.spec.js 'mobile add-new continue' records the unpinned behaviour.
        await page.goto(`${page.url().split('?')[0]}?surveyid=${formId}`, { waitUntil: 'domcontentloaded' });
        await page.locator('#epiform, #myform').first().waitFor({ state: 'attached', timeout: 30000 });
    }
    return responseId;
}

function field(page, name) {
    return page.locator(`#mvcdynamicfield_${name.toLowerCase()}`);
}

// Values and visibility of every dynamic field on the current page, for the differential oracle.
async function fieldState(page) {
    return page.locator('[id^="mvcdynamicfield_"], input[type="radio"][name^="mvcdynamicfield_"]').evaluateAll(elements => elements
        .filter(element => !/_(fieldWrapper|groupbox|title)$/i.test(element.id))
        .map(element => ({
            id: element.id || `${element.name}=${element.value}`,
            tag: element.tagName.toLowerCase(),
            type: element.getAttribute('type') || '',
            value: element.type === 'checkbox' || element.type === 'radio' ? String(element.checked) : (element.value ?? ''),
            disabled: !!element.disabled,
            readonly: element.hasAttribute('readonly'),
            visible: !!(element.offsetWidth || element.offsetHeight || element.getClientRects().length)
        }))
        .sort((a, b) => (a.id + a.value).localeCompare(b.id + b.value)));
}

async function saveSurvey(page) {
    const saved = page.waitForResponse(response => /\/Survey\//i.test(response.url()) && response.request().method() === 'POST', { timeout: 45000 });
    await page.locator('#Savebutton2, #SaveButton, #Savebutton').first().click();
    const response = await saved;
    return response.status();
}

// Axe results are recorded rather than asserted: compare-differential.js fails when the current run has a rule
// violation (or more nodes for a rule) than the baseline run on the same page.
async function recordAxe(page, record, name) {
    const analysis = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
    const summary = Object.fromEntries(analysis.violations.map(violation => [violation.id, violation.nodes.length]).sort());
    record(`axe:${name}`, summary);
    return summary;
}

// Screenshots go to the results tree; compare-differential.js pixel-diffs baseline against current.
async function recordScreenshot(page, testInfo, name, { mask = [], maskColor = '#FF00FF', style = '' } = {}) {
    const directory = path.join(results, 'screens', testInfo.project.name);
    fs.mkdirSync(directory, { recursive: true });
    await page.evaluate(() => document.fonts && document.fonts.ready);
    const screenshotPath = path.join(directory, `${slug(name)}.png`);
    await page.screenshot({
        path: screenshotPath, fullPage: true, animations: 'disabled', caret: 'hide', mask, maskColor,
        ...(style ? { style } : {})
    });
    fs.writeFileSync(`${screenshotPath}.json`, JSON.stringify({
        recording: `${testInfo.project.name}/${slug(testInfo.titlePath.slice(1).join(' '))}.json`
    }, null, 2));
}

function isMobileLayout(testInfo) {
    return /android|ipad|iphone/.test(testInfo.project.name);
}

module.exports = {
    test, expect, fixtures, credentials, normalize, signIn, openResponses, responseRows, addNewResponse, field, fieldState,
    saveSurvey, recordAxe, recordScreenshot, isMobileLayout, mailFiles, readMail
};
