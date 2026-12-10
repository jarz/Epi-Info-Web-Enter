'use strict';

const { test, expect, signIn, recordAxe, recordScreenshot, isMobileLayout, mailFiles, readMail } = require('../support');

test.describe('authentication', () => {
    test('login page renders @xb @mobile', async ({ page, app, record }, testInfo) => {
        await page.goto(app('/Login/Index'), { waitUntil: 'load' });
        await expect(page.locator('#UserName')).toBeVisible();
        await expect(page.locator('#Password')).toBeVisible();
        record('title', await page.title());
        record('headings', await page.locator('h1, h2, h3').allInnerTexts());
        record('inputs', await page.locator('input').evaluateAll(inputs => inputs.map(input => `${input.name}:${input.type}`)));
        record('mobileLayout', await page.locator('[data-role="page"], .ui-page').count() > 0);
        record('expectedMobileLayout', isMobileLayout(testInfo));
        await recordAxe(page, record, 'login');
        await recordScreenshot(page, testInfo, 'login');
    });

    test('empty submit shows required messages', async ({ page, app, record }) => {
        await page.goto(app('/Login/Index'));
        await page.locator('#loginform button[type="submit"]').click();
        await expect(page.locator('.field-validation-error').first()).toBeVisible();
        record('url', new URL(page.url()).pathname);
        record('messages', await page.locator('.field-validation-error').allInnerTexts());
    });

    test('wrong password is rejected @xb', async ({ page, app, credentials, record }) => {
        await page.goto(app('/Login/Index'));
        await page.locator('#UserName').fill(credentials.admin.user);
        await page.locator('#Password').fill('Wrong-password-123!');
        await page.locator('#loginform button[type="submit"]').click();
        await page.waitForLoadState('domcontentloaded');
        expect(new URL(page.url()).pathname).toMatch(/\/Login/i);
        record('summary', await page.locator('.validation-summary-errors').allInnerTexts());
        record('fieldErrors', await page.locator('.field-validation-error').allInnerTexts());
    });

    test('unknown user is rejected', async ({ page, app, record }) => {
        await page.goto(app('/Login/Index'));
        await page.locator('#UserName').fill('nobody@example.test');
        await page.locator('#Password').fill('Wrong-password-123!');
        await page.locator('#loginform button[type="submit"]').click();
        await page.waitForLoadState('domcontentloaded');
        expect(new URL(page.url()).pathname).toMatch(/\/Login/i);
        record('summary', await page.locator('.validation-summary-errors').allInnerTexts());
    });

    test('anonymous Home request redirects to login', async ({ page, app, record }) => {
        await page.goto(app('/Home/Index'));
        expect(new URL(page.url()).pathname).toMatch(/\/Login/i);
        record('url', new URL(page.url()).pathname + new URL(page.url()).search);
    });

    for (const role of ['admin', 'analyst', 'superadmin']) {
        test(`${role} signs in and sees forms @xb @mobile`, async ({ page, app, credentials, fixtures, record }, testInfo) => {
            await signIn(page, app, credentials[role]);
            const tiles = await page.locator('button[data-formid]').evaluateAll(buttons =>
                buttons.map(button => button.value || button.innerText).sort());
            record('tiles', tiles);
            record('hasKitchenSink', await page.locator(`button[data-formid="${fixtures.kitchenSinkId}"]`).count());
            await expect(page.locator('button[data-formid]')).not.toHaveCount(0);
            await expect(page.locator(`button[data-formid="${fixtures.kitchenSinkId}"]`)).toHaveCount(1);
            if (isMobileLayout(testInfo)) {
                await expect(page.locator('body.native-mobile')).toHaveCount(1);
                const widths = await page.evaluate(() => ({
                    document: document.documentElement.scrollWidth,
                    viewport: document.documentElement.clientWidth
                }));
                record('mobileDocumentWidth', widths);
                expect(widths.document).toBeLessThanOrEqual(widths.viewport);
            }
            record('links', await page.locator('a:visible').evaluateAll(links =>
                links.map(link => `${link.innerText.trim()} -> ${new URL(link.href, location.href).pathname}`).filter(Boolean).sort()));
            if (role === 'admin') {
                await recordAxe(page, record, 'home');
                await recordScreenshot(page, testInfo, 'home');
            }
        });
    }

    test('logout ends the session @xb', async ({ page, app, credentials, record }) => {
        await signIn(page, app, credentials.admin);
        const logout = page.locator('a[href*="LogOut" i], button:has-text("Log Out"), a:has-text("Log Out"), a:has-text("Logout")').first();
        await expect(logout).toBeVisible();
        await Promise.all([page.waitForURL(/\/Login/i), logout.click()]);
        await page.goto(app('/Home/Index'));
        expect(new URL(page.url()).pathname).toMatch(/\/Login/i);
        record('afterLogout', new URL(page.url()).pathname);
    });

    test('forgot password emails a temporary password that forces a reset', async ({ page, app, credentials, fixtures, record }) => {
        test.skip(!credentials.forgot.user, 'environment predates the forgot-password fixture user');
        await page.goto(app('/Login/Index'));
        await Promise.all([page.waitForURL(/ForgotPassword/i), page.getByRole('link', { name: 'Forgot Password?' }).click()]);
        await recordScreenshot(page, test.info(), 'forgot-password');
        const before = new Set(mailFiles());
        await page.locator('#UserName').fill(credentials.forgot.user);
        await page.locator('#forgotpwd button[type="submit"]').click();
        await page.waitForLoadState('domcontentloaded');
        record('afterSubmit', { path: new URL(page.url()).pathname, text: (await page.locator('#content').innerText()).slice(0, 500) });

        await expect.poll(() => mailFiles().filter(file => !before.has(file)).length, { timeout: 15000 }).toBeGreaterThan(0);
        const mail = readMail(mailFiles().find(file => !before.has(file)));
        record('mail', { to: mail.to, subject: mail.subject });
        const temporary = (mail.text.match(/temporary password is:\s*(\S+)/i) || [])[1];
        expect(temporary, `temporary password in mail: ${mail.text.slice(0, 400)}`).toBeTruthy();

        await page.goto(app('/Login/Index'));
        await page.locator('#UserName').fill(credentials.forgot.user);
        await page.locator('#Password').fill(temporary);
        await page.locator('#loginform button[type="submit"]').click();
        // LoginController.RequirePasswordReset renders the reset view in place (the URL stays /Login/Index).
        await expect(page.locator('#ResetButton')).toBeVisible({ timeout: 45000 });
        record('forcedReset', { path: new URL(page.url()).pathname, title: await page.title() });
        await recordAxe(page, record, 'reset-password');

        await page.locator('#password').fill('Short1!');
        await page.locator('#password_confirm').fill('Short1!');
        await page.locator('#ResetButton').click();
        record('weakPasswordErrors', await page.locator('.validation-summary-errors:visible, .field-validation-error:visible').allInnerTexts());

        const replacement = `Ex!${Date.now()}Reset-Aa1`;
        await page.locator('#password').fill(replacement);
        await page.locator('#password_confirm').fill(replacement);
        await Promise.all([page.waitForURL(/\/Home/i, { timeout: 45000 }), page.locator('#ResetButton').click()]);
        record('afterReset', new URL(page.url()).pathname);
    });
});
