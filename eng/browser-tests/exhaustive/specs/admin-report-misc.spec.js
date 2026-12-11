'use strict';

const fs = require('node:fs');
const { test, expect, signIn, openResponses, recordAxe, recordScreenshot } = require('../support');

function mailCount(fixtures) {
    return fs.existsSync(fixtures.mailPickupDirectory) ? fs.readdirSync(fixtures.mailPickupDirectory).length : 0;
}

async function tableText(page, selector) {
    return page.locator(`${selector} tr`).evaluateAll(rows => rows.map(row =>
        [...row.querySelectorAll('th, td')].map(cell => cell.innerText.trim()).filter(Boolean).join(' | ')).filter(Boolean));
}

test.describe('administration', () => {
    test('super administrator lists and edits organizations @xb', async ({ page, app, credentials, record }, testInfo) => {
        await signIn(page, app, credentials.superadmin);
        await page.goto(app('/AdminOrganization/OrgList'), { waitUntil: 'domcontentloaded' });
        await expect(page.locator('table.sortable')).toBeVisible();
        record('orgList', await tableText(page, 'table.sortable'));
        record('actions', await page.locator('#adminpaging a, #content a.action').allInnerTexts());
        await recordAxe(page, record, 'org-list');
        const generatedOrgKeys = page.locator('table.sortable tr')
            .filter({ hasText: 'Exhaustive Created Org' })
            .locator('td')
            .nth(1);
        // Use fixed-width GUID glyphs so the screenshot mask bounds remain stable across runs.
        await generatedOrgKeys.evaluateAll(cells => cells.forEach(cell => cell.setAttribute('data-exhaustive-org-key', '')));
        await recordScreenshot(page, testInfo, 'admin-org-list', {
            mask: [generatedOrgKeys],
            maskColor: '#E0EBFC',
            style: '[data-exhaustive-org-key] { font-family: monospace !important; }'
        });

        await Promise.all([page.waitForURL(/AdminOrganization\/[^/]+\/True/i), page.locator('table.sortable a', { hasText: 'Edit' }).first().click()]);
        record('editForm', await page.locator('#content input:not([type=hidden]), #content select').evaluateAll(elements =>
            elements.map(element => `${element.id}:${element.type}:${element.type === 'checkbox' ? element.checked : element.value}`)));
        await recordAxe(page, record, 'org-info');
    });

    test('new organization requires its administrator details', async ({ page, app, credentials, record }) => {
        await signIn(page, app, credentials.superadmin);
        await page.goto(app('/AdminOrganization/-1/False'), { waitUntil: 'domcontentloaded' });
        await page.locator('#Create').click();
        await page.waitForTimeout(1000);
        record('errors', (await page.locator('.field-validation-error, .validation-summary-errors li, .formError:visible').allInnerTexts()).sort());
        expect(new URL(page.url()).pathname).toMatch(/AdminOrganization/i);
    });

    test('new organization is created and its administrator is emailed', async ({ page, app, credentials, fixtures, record }, testInfo) => {
        await signIn(page, app, credentials.superadmin);
        await page.goto(app('/AdminOrganization/-1/False'), { waitUntil: 'domcontentloaded' });
        const mailBefore = mailCount(fixtures);
        const suffix = testInfo.project.name.replace(/[^a-z0-9]/gi, '');
        const orgName = `Exhaustive Created Org ${suffix}`;
        const adminEmail = `created.admin.${suffix}@example.test`;
        await page.locator('#OrgName').fill(orgName);
        await page.locator('#persons').fill(adminEmail);
        await page.locator('#ConfirmAdminEmail').fill(adminEmail);
        await page.locator('#AdminFirstName').fill('Created');
        await page.locator('#AdminLastName').fill('Admin');
        await Promise.all([page.waitForLoadState('domcontentloaded'), page.locator('#Create').click()]);
        await page.waitForLoadState('networkidle');
        record('message', await page.locator('#success').innerText().catch(() => ''));
        record('errors', await page.locator('.field-validation-error').allInnerTexts());
        record('orgList', await tableText(page, 'table.sortable'));
        await expect(page.locator('table.sortable')).toContainText(orgName);
        await expect.poll(() => mailCount(fixtures), { timeout: 15000 }).toBeGreaterThan(mailBefore);
        record('mailSent', mailCount(fixtures) - mailBefore);
    });

    test('organization administrator lists and edits users @xb', async ({ page, app, credentials, record }, testInfo) => {
        await signIn(page, app, credentials.admin);
        await page.goto(app('/AdminUser/UserList'), { waitUntil: 'domcontentloaded' });
        await expect(page.locator('#UserList')).toBeVisible();
        await page.waitForLoadState('networkidle');
        record('orgOptions', await page.locator('#OrgList option').allInnerTexts());
        record('userList', await tableText(page, '#UserList'));
        await recordAxe(page, record, 'user-list');
        await recordScreenshot(page, testInfo, 'admin-user-list');

        await Promise.all([page.waitForURL(/AdminUser\/\d+\/True/i), page.locator('#UserList a', { hasText: 'Edit' }).first().click()]);
        record('editForm', await page.locator('#content input:not([type=hidden]), #content select').evaluateAll(elements =>
            elements.map(element => `${element.id}:${element.type}:${element.type === 'checkbox' ? element.checked : element.value}`)));
        record('roles', await page.locator('#Role option').allInnerTexts());
        await recordAxe(page, record, 'user-info');
    });

    test('organization administrator adds a user', async ({ page, app, credentials, fixtures, record }, testInfo) => {
        await signIn(page, app, credentials.admin);
        await page.goto(app('/AdminUser/UserList'), { waitUntil: 'domcontentloaded' });
        await page.waitForLoadState('networkidle');
        const orgId = await page.locator('#OrgList').inputValue();
        await page.goto(app(`/AdminUser/-1/False/${orgId}`), { waitUntil: 'domcontentloaded' });
        const mailBefore = mailCount(fixtures);
        const suffix = testInfo.project.name.replace(/[^a-z0-9]/gi, '');
        const email = `added.user.${suffix}@example.test`;
        await page.locator('#Email').fill(email);
        await page.locator('#FirstName').fill('Added');
        await page.locator('#LastName').fill('User');
        if (await page.locator('#ConfirmEmail').count()) await page.locator('#ConfirmEmail').fill(email);
        await Promise.all([page.waitForLoadState('domcontentloaded'), page.locator('#Create').click()]);
        await page.waitForLoadState('networkidle');
        record('message', await page.locator('#success').innerText().catch(() => ''));
        record('errors', await page.locator('.field-validation-error').allInnerTexts());
        await page.goto(app('/AdminUser/UserList'), { waitUntil: 'domcontentloaded' });
        await page.waitForLoadState('networkidle');
        record('userList', await tableText(page, '#UserList'));
        await expect(page.locator('#UserList')).toContainText(email);
        await expect.poll(() => mailCount(fixtures), { timeout: 15000 }).toBeGreaterThan(mailBefore);
    });

    test('analyst cannot open administration', async ({ page, app, credentials, record, problems }) => {
        problems.allow(/HTTP (302|401|403) \/[^/]+\/Admin/i);
        await signIn(page, app, credentials.analyst);
        const response = await page.goto(app('/AdminOrganization/OrgList'), { waitUntil: 'domcontentloaded' });
        record('orgList', { status: response.status(), path: new URL(page.url()).pathname, hasTable: await page.locator('table.sortable').count() });
        const users = await page.goto(app('/AdminUser/UserList'), { waitUntil: 'domcontentloaded' });
        record('userList', { status: users.status(), path: new URL(page.url()).pathname, hasEdit: await page.locator('#UserList a', { hasText: 'Edit' }).count() });
        expect([401, 403]).toContain(response.status());
        expect([401, 403]).toContain(users.status());
        await expect(page.locator('#UserList')).toHaveCount(0);
    });
});

test.describe('reports and navigation', () => {
    test('analyst sees assigned forms @xb', async ({ page, app, credentials, fixtures, record }) => {
        await signIn(page, app, credentials.analyst);
        record('forms', await page.locator('button[data-formid]').evaluateAll(buttons =>
            buttons.map(button => button.innerText.trim()).sort()));
        await expect(page.locator(`button[data-formid="${fixtures.kitchenSinkId}"]`)).toHaveCount(1);
        await openResponses(page, fixtures.kitchenSinkId);
        record('canAdd', await page.locator('#addnew button[name="AddNewFormId"]').isVisible());
    });

    test('published report renders @xb @mobile', async ({ page, app, credentials, fixtures, record }, testInfo) => {
        await signIn(page, app, credentials.admin);
        const response = await page.goto(app(`/Report/${fixtures.reportId}`), { waitUntil: 'networkidle' });
        record('status', response.status());
        record('title', await page.title());
        record('text', (await page.locator('body').innerText()).slice(0, 2000));
        await recordAxe(page, record, 'report');
        await recordScreenshot(page, testInfo, 'report');
    });

    test('view switcher toggles the mobile layout', async ({ page, app, credentials, record, problems }) => {
        problems.allow(/HTTP 404 \/[^/]+\/ViewSwitcher\/SwitchView/);
        await signIn(page, app, credentials.admin);
        const returnUrl = new URL(app('/Home')).pathname;
        await page.goto(app(`/ViewSwitcher/SwitchView?mobile=true&returnUrl=${encodeURIComponent(returnUrl)}`), { waitUntil: 'domcontentloaded' });
        const firstStatus = await page.evaluate(() => performance.getEntriesByType('navigation')[0]?.responseStatus || 0);
        record('mobile', { status: firstStatus, path: new URL(page.url()).pathname, desktopGrid: await page.locator('#right').count(), switcher: await page.locator('a[href*="ViewSwitcher"]').allInnerTexts() });
        await page.goto(app(`/ViewSwitcher/SwitchView?mobile=false&returnUrl=${encodeURIComponent(returnUrl)}`), { waitUntil: 'domcontentloaded' });
        const secondStatus = await page.evaluate(() => performance.getEntriesByType('navigation')[0]?.responseStatus || 0);
        record('desktop', { status: secondStatus, path: new URL(page.url()).pathname, desktopGrid: await page.locator('#right').count() });
    });

    test('unknown routes and bad ids show error pages', async ({ page, app, credentials, record, problems }) => {
        problems.allow(/HTTP (404|500) /);
        problems.allow(/^console: Failed to load resource/);
        problems.allow(/^server-exception: GET \/[^/]+\/Survey\/(not-a-guid|00000000-0000-0000-0000-000000000000)\/1:/);
        await signIn(page, app, credentials.admin);
        for (const [name, relative] of [
            ['unknownController', '/NoSuchController/Index'],
            ['badResponseId', '/Survey/not-a-guid/1'],
            ['unknownResponse', '/Survey/00000000-0000-0000-0000-000000000000/1'],
            ['unknownReport', '/Report/00000000-0000-0000-0000-000000000000']
        ]) {
            const response = await page.goto(app(relative), { waitUntil: 'domcontentloaded' });
            const body = await page.locator('body').innerText().catch(() => '');
            record(name, {
                status: response.status(),
                path: new URL(page.url()).pathname,
                title: await page.title(),
                leaksStack: /\bat [A-Z][\w.]+\(|Stack Trace|System\.[A-Z]\w+Exception/.test(await page.content()),
                text: body.slice(0, 400)
            });
        }
    });
});
