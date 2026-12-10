'use strict';

const { test, expect, signIn, openResponses, responseRows, recordAxe, recordScreenshot, isMobileLayout } = require('../support');

async function countText(page) {
    return (await page.locator('#NumberOfRecords').innerText()).replace(/\s+/g, ' ').trim();
}

test.describe('home', () => {
    test('forms list filters @xb', async ({ page, app, credentials, fixtures, record }) => {
        await signIn(page, app, credentials.analyst);
        record('filters', await page.locator('#dropdown-1 option').allInnerTexts());
        const kitchenSink = page.locator(`#left button[data-formid="${fixtures.kitchenSinkId}"]`);
        const visibleForms = page.locator('#left button[data-formid]:visible');
        const expectedCounts = { 1: 0, 2: 1, 4: 0, 3: 1 };
        for (const option of ['1', '2', '4', '3']) {
            await page.locator('#dropdown-1').selectOption(option);
            const expectedCount = expectedCounts[option];
            await expect(visibleForms).toHaveCount(expectedCount);
            if (expectedCount) {
                await expect(kitchenSink).toBeVisible();
            } else {
                await expect(kitchenSink).toBeHidden();
            }
            record(`visibleFormCount:${option}`, await visibleForms.count());
        }
        record('legend', await page.locator('#rightlegend').innerText());
    });

    test('response list paginates @xb', async ({ page, app, credentials, fixtures, record }, testInfo) => {
        await signIn(page, app, credentials.admin);
        await openResponses(page, fixtures.surveyId);
        expect(await countText(page)).toMatch(/^1 - 20 of \d+$/);
        record('headers', await page.locator('#recordstable th').allInnerTexts());
        const firstPage = await responseRows(page);
        expect(firstPage.length).toBe(20);
        record('pager:1', await page.locator('#pager').innerText());
        await recordAxe(page, record, 'responses');
        await recordScreenshot(page, testInfo, 'responses-page-1');

        const next = page.waitForResponse(response => response.url().includes('/Home/ReadSortedResponseInfo'));
        await page.locator('#pager a[name="lnkPager"]', { hasText: '2' }).click();
        expect((await next).status()).toBe(200);
        await expect(page.locator('#hidPageNumber')).toHaveValue('2');
        expect(await countText(page)).toMatch(/^21 - \d+ of \d+$/);
        const secondPageRows = await responseRows(page);
        expect(secondPageRows.length).toBeGreaterThan(0);
        record('secondPageHasRows', secondPageRows.length > 0);
        record('pager:2', await page.locator('#pager').innerText());

        const previous = page.waitForResponse(response => response.url().includes('/Home/ReadSortedResponseInfo'));
        await page.locator('#pager a[name="lnkPager"]', { hasText: '<' }).click();
        await previous;
        await expect(page.locator('#hidPageNumber')).toHaveValue('1');
        expect(await countText(page)).toMatch(/^1 - 20 of \d+$/);
    });

    test('response list search', async ({ page, app, credentials, fixtures, record }) => {
        await signIn(page, app, credentials.admin);
        await openResponses(page, fixtures.surveyId);
        await page.locator('#btnsearch').click();
        await expect(page.locator('#searchbox')).toBeVisible();
        const columns = await page.locator('#SearchModel_SearchCol1 option').allInnerTexts();
        record('searchColumns', columns);
        const column = columns.find(text => text.trim());
        test.skip(!column, 'the synthetic survey exposes no searchable column');
        await page.locator('#SearchModel_SearchCol1').selectOption({ label: column });
        await page.locator('#SearchModel_Value1').fill('no-such-value-xyz');
        await Promise.all([
            page.waitForLoadState('domcontentloaded'),
            page.locator('#searchbox button[name="Search"]').click()
        ]);
        await page.locator('#addnew').waitFor({ timeout: 30000 });
        record('searchCount', await countText(page));
        record('searchMessage', await page.locator('#searchmsg').count());
        await Promise.all([
            page.waitForLoadState('domcontentloaded'),
            page.locator('button[name="ResetSearch"]:visible').first().click()
        ]);
        await page.locator('#addnew').waitFor({ timeout: 30000 });
        record('resetCount', await countText(page));
    });

    test('settings show and change response columns', async ({ page, app, credentials, fixtures, record, problems }, testInfo) => {
        problems.allow(/HTTP 500 \/[^/]+\/Home\/ReadSortedResponseInfo/);
        await signIn(page, app, credentials.admin);
        await openResponses(page, fixtures.kitchenSinkId);
        record('headersBefore', await page.locator('#recordstable th').allInnerTexts());
        const settings = page.waitForResponse(response => response.url().includes('/Home/GetSettings'));
        await page.locator('#btneditsettings').click();
        expect((await settings).status()).toBe(200);
        const selected = page.locator(`#SelectedColumns_${fixtures.kitchenSinkId}`);
        await selected.waitFor();
        record('available', await page.locator(`#s_${fixtures.kitchenSinkId} option`).allInnerTexts());
        record('selected', await selected.locator('option').allInnerTexts());
        record('mode', await page.locator('#FormMode option:checked').allInnerTexts());
        record('shareable', await page.locator('#IsShareable option:checked').allInnerTexts());
        await recordAxe(page, record, 'settings');
        await recordScreenshot(page, testInfo, 'settings');

        await selected.selectOption({ label: 'DateField' });
        await page.locator(`#leftbutton_${fixtures.kitchenSinkId}`).click();
        record('selectedAfterRemove', await selected.locator('option').allInnerTexts());
        const saved = page.waitForResponse(response => response.url().includes('/Home/SaveSettings'));
        await page.locator('button.savesettings').click();
        expect((await saved).status()).toBe(200);
        await page.waitForLoadState('networkidle');

        await openResponses(page, fixtures.kitchenSinkId);
        const after = await page.locator('#recordstable th').allInnerTexts();
        record('headersAfter', after);
        expect(after.join('|')).not.toContain('DateField');

        await page.locator('#btneditsettings').click();
        await selected.waitFor();
        await page.locator(`#s_${fixtures.kitchenSinkId}`).selectOption({ label: 'DateField' });
        await page.locator(`#Rightbutton_${fixtures.kitchenSinkId}`).click();
        const restored = page.waitForResponse(response => response.url().includes('/Home/SaveSettings'));
        await page.locator('button.savesettings').click();
        await restored;
        await page.waitForLoadState('networkidle');
    });

    test('settings cancel returns to responses', async ({ page, app, credentials, fixtures, record }) => {
        await signIn(page, app, credentials.admin);
        await openResponses(page, fixtures.kitchenSinkId);
        await page.locator('#btneditsettings').click();
        await page.locator('button.cancelsettings').waitFor();
        const listed = page.waitForResponse(response => response.url().includes('/Home/ReadSortedResponseInfo'));
        await page.locator('button.cancelsettings').click();
        await listed;
        await expect(page.locator('#addnew')).toBeVisible();
        record('back', true);
    });

    test('delete response asks for confirmation @xb', async ({ page, app, credentials, fixtures, record }) => {
        await signIn(page, app, credentials.admin);
        await openResponses(page, fixtures.surveyId);
        const total = text => Number((text.match(/of (\d+)$/) || [])[1]);
        const before = total(await countText(page));
        expect(before).toBeGreaterThan(0);

        await page.locator('#recordstable button[name="DeleteButton"]').last().click();
        const dialog = page.locator('.ui-dialog:has(#exitdialog)');
        await expect(dialog).toBeVisible();
        await dialog.getByRole('button', { name: 'No' }).click();
        await expect(dialog).toBeHidden();
        expect(total(await countText(page))).toBe(before);

        await page.locator('#recordstable button[name="DeleteButton"]').last().click();
        await expect(dialog).toBeVisible();
        const deleted = page.waitForResponse(response => response.url().includes('/Home/Delete'));
        const relisted = page.waitForResponse(response => response.url().includes('/Home/ReadSortedResponseInfo'));
        await dialog.getByRole('button', { name: 'Yes' }).click();
        expect((await deleted).status()).toBe(200);
        await relisted;
        const after = total(await countText(page));
        expect(after).toBe(before - 1);
        record('deletedResponseCount', before - after);
    });

    test('mobile form list opens responses @mobile', async ({ page, app, credentials, fixtures, record }, testInfo) => {
        test.skip(!isMobileLayout(testInfo), 'mobile response navigation requires a mobile project');
        await signIn(page, app, credentials.admin);
        const kitchenSink = page.locator(`button[data-formid="${fixtures.kitchenSinkId}"]`);
        await expect(kitchenSink).toBeVisible();
        await openResponses(page, fixtures.kitchenSinkId);
        const path = new URL(page.url()).pathname;
        expect(path).toMatch(/\/FormResponse$/i);
        record('url', path);
        await expect(page.locator('#addnew')).toBeVisible();
        record('addNewRecordVisible', await page.locator('#addnew').isVisible());
        await recordAxe(page, record, 'mobile-responses');
        await recordScreenshot(page, testInfo, 'mobile-responses');
    });
});
