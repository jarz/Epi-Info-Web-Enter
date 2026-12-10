'use strict';

const { test, expect, signIn, openResponses, responseRows, addNewResponse, field, fieldState, recordAxe, recordScreenshot,
    isMobileLayout } = require('../support');

const values = {
    textfield: 'Exhaustive text',
    requiredtext: 'Required answer',
    multifield: 'Line one\nLine two',
    numberfield: '42',
    datefield: '1/2/2024',
    timefield: '10:30 AM',
    notes: 'Final page note'
};

async function fillText(page, name, value) {
    const input = field(page, name);
    await input.fill(value);
    await input.press('Tab');
}

async function closePickers(page) {
    await page.keyboard.press('Escape');
    await page.locator('#ui-datepicker-div').evaluate(element => { element.style.display = 'none'; }).catch(() => {});
}

// ewe.css scales real checkboxes to 0 and draws the box with label:before, so users (and tests) click the label.
async function checkBox(page, name) {
    const input = field(page, name);
    const id = await input.getAttribute('id');
    await page.locator(`label[for="${id}"]`).click();
    await expect(input).toBeChecked();
}

async function gotoPage(page, app, responseId, number) {
    await page.goto(app(`/Survey/${responseId}/${number}`), { waitUntil: 'domcontentloaded' });
    await page.locator('#epiform, #myform').first().waitFor({ state: 'attached' });
}

async function continueTo(page, mobile) {
    const next = mobile ? page.locator('a.next, #anchorNext').first() : page.locator('#ContinueButton');
    await Promise.all([page.waitForNavigation({ waitUntil: 'domcontentloaded', timeout: 45000 }), next.click()]);
    await page.locator('#epiform, #myform').first().waitFor({ state: 'attached' });
}

async function fillKitchenSink(page, testInfo) {
    const mobile = isMobileLayout(testInfo);
    await fillText(page, 'TextField', values.textfield);
    await fillText(page, 'RequiredText', values.requiredtext);
    await fillText(page, 'MultiField', values.multifield);
    await fillText(page, 'NumberField', values.numberfield);
    await fillText(page, 'DateField', mobile ? '2024-01-02' : values.datefield);
    await closePickers(page);
    await fillText(page, 'TimeField', mobile ? '10:30' : values.timefield);
    await closePickers(page);
    await field(page, 'YesNoField').selectOption({ index: 1 });
    await checkBox(page, 'CheckField');
    const first = await fieldState(page);
    await continueTo(page, mobile);

    await page.locator('input[type="radio"][name="mvcdynamicfield_radiofield"][value="1"]').check();
    // Known pre-existing defect: SourceTablesRequest.SurveyId has no [DataMember], so in WCF mode (/mvc) the service
    // receives an empty form id and every legal/codes/comment list renders empty. Integrated mode (the default) works.
    const sourceLists = await page.locator('#epiform select, #epiform datalist').evaluateAll(elements =>
        Object.fromEntries(elements.map(element => [element.id, element.options.length])));
    if (sourceLists.mvcdynamicfield_legalfield > 1) {
        await field(page, 'LegalField').selectOption({ label: 'Legal two' });
        await field(page, 'CodesField').selectOption({ label: 'Code B' });
        await field(page, 'CommentField').selectOption({ index: 2 });
    }
    // Code lists above the dropdown threshold render as an awesomplete text box backed by a datalist.
    if (sourceLists.mvcdynamicfield_codesbigfield_DataList > 0) {
        await field(page, 'CodesBigField').pressSequentially('Code 123');
        await page.locator('#mvcdynamicfield_codesbigfield_fieldWrapper li', { hasText: 'Code 123' }).first().click();
        await expect(field(page, 'CodesBigField')).toHaveValue('Code 123');
        // The linked-field lookup (Survey/GetCodesValue) runs when the codes box loses focus.
        await field(page, 'CodesBigField').press('Tab');
        await expect(field(page, 'CodesBigLabel')).toHaveValue('Label 123');
    }
    const second = await fieldState(page);
    second.push({ id: 'sourceListOptionCounts', tag: 'meta', type: 'meta', value: JSON.stringify(sourceLists) });
    await continueTo(page, mobile);

    await fillText(page, 'Notes', values.notes);
    const third = await fieldState(page);
    return [first, second, third];
}

async function save(page, testInfo) {
    if (isMobileLayout(testInfo)) {
        await Promise.all([
            page.waitForNavigation({ waitUntil: 'domcontentloaded', timeout: 45000 }),
            page.locator('button[name="Submitbutton1"]').first().click()
        ]);
        return;
    }
    await Promise.all([
        page.waitForFunction(() => document.querySelector('#successContent')?.textContent.includes('saved'), null, { timeout: 45000 }),
        page.locator('#Savebutton2').click()
    ]);
}

// Reload may zero-pad dates (1/2/2024 -> 01/02/2024); the exact rendering is still captured by the recordings.
function values_(state) {
    const unpad = value => String(value).replace(/\b(\d{1,2})\/(\d{1,2})\/(\d{4})\b/g, (_, m, d, y) => `${Number(m)}/${Number(d)}/${y}`);
    const normalizeTime = (id, value) => (id === 'mvcdynamicfield_timefield' ? String(value).replace(/^(\d{1,2}:\d{2}):00$/, '$1') : value);
    return state.filter(item => item.type !== 'hidden' && item.tag !== 'button' && item.type !== 'meta')
        .map(item => `${item.id}=${unpad(normalizeTime(item.id, item.value))}`);
}

test.describe('survey', () => {
    test('kitchen sink entry survives save and reload @xb @mobile', async ({ page, app, credentials, fixtures, record }, testInfo) => {
        await signIn(page, app, credentials.admin);
        const responseId = await addNewResponse(page, fixtures.kitchenSinkId);
        await recordAxe(page, record, 'survey-page-1');
        await recordScreenshot(page, testInfo, 'survey-page-1-empty');
        record('emptyPage1', await fieldState(page));
        record('pageLinks', await page.locator('#pages').innerText().catch(() => ''));

        const entered = await fillKitchenSink(page, testInfo);
        entered.forEach((state, index) => record(`entered:${index + 1}`, state));
        await recordScreenshot(page, testInfo, 'survey-page-3-filled');
        await save(page, testInfo);
        if (!isMobileLayout(testInfo)) record('saveMessage', await page.locator('#successContent').innerText());

        for (const number of [1, 2, 3]) {
            await gotoPage(page, app, responseId, number);
            const reloaded = await fieldState(page);
            record(`reloaded:${number}`, reloaded);
            expect(values_(reloaded), `page ${number} values after reload`).toEqual(values_(entered[number - 1]));
            if (number === 2) {
                await recordAxe(page, record, 'survey-page-2');
                await recordScreenshot(page, testInfo, 'survey-page-2-saved');
            }
        }
    });

    // Pre-existing in fab697e (see addNewResponse): records what a fresh mobile session gets from its first Continue.
    test('mobile add-new continue without surveyid @mobile', async ({ page, app, credentials, fixtures, record, problems }) => {
        problems.allow(/^HTTP 500 \/\w+\/Survey\/[0-9a-f-]{36}\/2$/i);
        problems.allow(/^server-exception: POST \/\w+\/Survey\/[0-9a-f-]{36}\/2: Input string was not in a correct format\.$/);
        await signIn(page, app, credentials.admin);
        await addNewResponse(page, fixtures.kitchenSinkId, { pinViewId: false });
        record('requestedViewId', await page.locator('input[name="Requested_View_Id"]').inputValue());
        await fillText(page, 'RequiredText', values.requiredtext);
        const [response] = await Promise.all([
            page.waitForResponse(candidate => candidate.request().method() === 'POST' && /\/Survey\/[0-9a-f-]{36}\/2$/i.test(candidate.url())),
            page.locator('a.next, #anchorNext').first().click()
        ]);
        record('continueStatus', response.status());
        await page.waitForLoadState('domcontentloaded');
        record('landedOnPage2', await page.locator('#myform').count() > 0 && /\/2$/.test(page.url()));
    });

    test('previous button and page links navigate', async ({ page, app, credentials, fixtures, record }) => {
        await signIn(page, app, credentials.admin);
        await addNewResponse(page, fixtures.kitchenSinkId);
        await fillText(page, 'RequiredText', values.requiredtext);
        await continueTo(page, false);
        record('afterContinue', new URL(page.url()).pathname.replace(/[0-9a-f-]{36}/i, '<id>'));
        await Promise.all([page.waitForNavigation({ waitUntil: 'domcontentloaded' }), page.locator('#PreviousButton').click()]);
        await page.locator('#epiform').waitFor();
        record('afterPrevious', new URL(page.url()).pathname.replace(/[0-9a-f-]{36}/i, '<id>'));
        await expect(field(page, 'RequiredText')).toHaveValue(values.requiredtext);
        record('pages', await page.locator('#pages a, #pages span').allInnerTexts());
    });

    test('required field blocks continue @xb', async ({ page, app, credentials, fixtures, record }) => {
        await signIn(page, app, credentials.admin);
        await addNewResponse(page, fixtures.kitchenSinkId);
        const before = page.url();
        await page.locator('#ContinueButton').click();
        await page.waitForTimeout(1500);
        expect(page.url()).toBe(before);
        record('prompts', await page.locator('.formError:visible .formErrorContent').allInnerTexts());
        await recordScreenshot(page, test.info(), 'survey-required');
    });

    test('number range and date format are validated', async ({ page, app, credentials, fixtures, record }) => {
        await signIn(page, app, credentials.admin);
        await addNewResponse(page, fixtures.kitchenSinkId);
        await fillText(page, 'NumberField', '500');
        await fillText(page, 'DateField', '13/45/2024');
        await closePickers(page);
        await fillText(page, 'TimeField', '99');
        await closePickers(page);
        await fillText(page, 'RequiredText', values.requiredtext);
        const before = page.url();
        await page.locator('#ContinueButton').click();
        await page.waitForTimeout(1500);
        record('stayed', page.url() === before);
        record('prompts', (await page.locator('.formError:visible .formErrorContent').allInnerTexts()).sort());
    });

    test('text field max length and read-only field', async ({ page, app, credentials, fixtures, record }) => {
        await signIn(page, app, credentials.admin);
        await addNewResponse(page, fixtures.kitchenSinkId);
        await field(page, 'TextField').fill('x'.repeat(40));
        record('maxLength', await field(page, 'TextField').getAttribute('maxlength'));
        record('truncatedLength', (await field(page, 'TextField').inputValue()).length);
        const readOnly = field(page, 'ReadOnlyText');
        record('readOnly', { disabled: await readOnly.isDisabled(), editable: await readOnly.isEditable() });
        expect(await readOnly.isEditable()).toBe(false);
    });

    test('unsaved changes prompt on exit', async ({ page, app, credentials, fixtures, record }) => {
        await signIn(page, app, credentials.admin);
        await addNewResponse(page, fixtures.kitchenSinkId);
        await fillText(page, 'TextField', 'unsaved');
        await expect(page.locator('#FormHasChanged')).toHaveValue('True');
        await page.locator('#Close').click();
        const dialog = page.locator('.ui-dialog:has(#exitdialog)');
        await expect(dialog).toBeVisible();
        record('dialog', await dialog.innerText());
        record('buttons', await dialog.locator('button').allInnerTexts());
        await dialog.getByRole('button', { name: 'Cancel' }).click();
        await expect(dialog).toBeHidden();
    });

    test('save and close returns to the response list @xb', async ({ page, app, credentials, fixtures, record }) => {
        await signIn(page, app, credentials.admin);
        await addNewResponse(page, fixtures.kitchenSinkId);
        await fillText(page, 'TextField', 'Listed record');
        await fillText(page, 'NumberField', '7');
        await fillText(page, 'RequiredText', values.requiredtext);
        await Promise.all([
            page.waitForURL(/\/Home/i, { timeout: 45000 }),
            page.locator('#Savebutton1').click()
        ]);
        record('landing', new URL(page.url()).pathname);
        await page.waitForLoadState('networkidle');
        if (await page.locator('#right #hidFormId').count() === 0 ||
            await page.locator('#right #hidFormId').inputValue() !== fixtures.kitchenSinkId) {
            await openResponses(page, fixtures.kitchenSinkId);
        }
        const rows = await responseRows(page);
        record('rows', rows);
        expect(rows.some(row => row.includes('Listed record'))).toBe(true);
    });

    test('existing response opens from the list', async ({ page, app, credentials, fixtures, record }) => {
        await signIn(page, app, credentials.admin);
        await openResponses(page, fixtures.surveyId);
        await Promise.all([
            page.waitForURL(/\/Survey\//i, { timeout: 45000 }),
            page.locator('#recordstable button[name="EditForm"]').first().click()
        ]);
        await page.locator('#epiform').waitFor();
        record('state', await fieldState(page));
    });

    test('related child and grandchild records @xb', async ({ page, app, credentials, fixtures, record }, testInfo) => {
        await signIn(page, app, credentials.admin);
        const parentId = await addNewResponse(page, fixtures.kitchenSinkId);
        await fillText(page, 'RequiredText', values.requiredtext);
        await fillText(page, 'TextField', 'Parent record');
        await continueTo(page, false);
        await continueTo(page, false);

        await Promise.all([
            field(page, 'ChildText').waitFor({ state: 'visible', timeout: 45000 }),
            field(page, 'ChildButton').click()
        ]);
        const childId = new URL(page.url()).pathname.match(/[0-9a-f-]{36}/i)?.[0];
        expect(childId).not.toBe(parentId);
        record('childFields', await fieldState(page));
        record('childNav', await page.locator('#relatenav button:visible').allInnerTexts());
        await recordScreenshot(page, testInfo, 'survey-child');
        await fillText(page, 'ChildText', 'Child record');
        await fillText(page, 'ChildDate', '3/4/2024');
        await closePickers(page);

        await Promise.all([
            field(page, 'GrandText').waitFor({ state: 'visible', timeout: 45000 }),
            field(page, 'GrandchildButton').click()
        ]);
        record('grandchildFields', await fieldState(page));
        await fillText(page, 'GrandText', 'Grandchild record');
        await save(page, testInfo);

        await Promise.all([
            field(page, 'ChildText').waitFor({ state: 'visible', timeout: 45000 }),
            page.locator('#LevelUp').click()
        ]);
        record('backAtChild', await fieldState(page));
        await expect(field(page, 'ChildText')).toHaveValue('Child record');

        await Promise.all([
            page.waitForURL(new RegExp(parentId, 'i'), { timeout: 45000 }),
            page.locator('#Home').click()
        ]);
        await page.locator('#epiform').waitFor();
        record('backAtParent', await fieldState(page));

        await page.goto(app(`/Survey/${parentId}/3`));
        await field(page, 'ChildButton').click();
        await page.waitForTimeout(2000);
        const relateDialog = page.locator('.ui-dialog:has(#RelateNavigation)');
        record('relateDialogVisible', await relateDialog.isVisible());
        if (await relateDialog.isVisible()) record('relateDialog', await relateDialog.innerText());
    });

    test('closed survey cannot take new records', async ({ page, app, credentials, fixtures, record }) => {
        await signIn(page, app, credentials.admin);
        await openResponses(page, fixtures.closedId);
        await page.locator('#addnew button[name="AddNewFormId"]').click();
        await page.waitForLoadState('domcontentloaded');
        await page.waitForTimeout(1500);
        record('url', new URL(page.url()).pathname.replace(/[0-9a-f-]{36}/i, '<id>'));
        record('text', (await page.locator('body').innerText()).slice(0, 600));
    });

    test('mobile survey uses native date and time inputs @mobile', async ({ page, app, credentials, fixtures, record }, testInfo) => {
        test.skip(!isMobileLayout(testInfo), 'mobile layout only');
        await signIn(page, app, credentials.admin);
        await addNewResponse(page, fixtures.kitchenSinkId);
        record('dateType', await field(page, 'DateField').getAttribute('type'));
        record('timeType', await field(page, 'TimeField').getAttribute('type'));
        record('controls', await page.locator('#myform button:visible, #myform a.next, #myform a.prev').evaluateAll(elements =>
            elements.map(element => element.innerText.trim() || element.className)));
        await recordAxe(page, record, 'mobile-survey');
    });
});
