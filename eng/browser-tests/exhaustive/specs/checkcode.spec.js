'use strict';

const { test, expect, signIn, addNewResponse, field, recordScreenshot, isMobileLayout } = require('../support');

// The kitchen sink check code (eng\exhaustive\Seed-WebEnterExhaustiveFixtures.ps1) drives each assertion below.
async function controlState(page, name) {
    return page.evaluate(lower => {
        const input = document.getElementById(`mvcdynamicfield_${lower}`);
        const wrapper = document.getElementById(`mvcdynamicfield_${lower}_fieldWrapper`);
        const shown = element => !!element && getComputedStyle(element).display !== 'none' &&
            getComputedStyle(element).visibility !== 'hidden';
        const highlighted = !!wrapper && [wrapper, ...wrapper.querySelectorAll('*')].some(element =>
            /255, 255, 0|yellow/i.test(getComputedStyle(element).backgroundColor));
        return {
            exists: !!input,
            wrapperShown: shown(wrapper),
            inputShown: shown(input),
            disabled: !!input && input.disabled,
            required: !!input && /validate\[[^\]]*required/.test(input.className),
            highlighted,
            value: input ? input.value : null
        };
    }, name.toLowerCase());
}

async function blurWith(page, name, value) {
    const input = field(page, name);
    await input.fill(value);
    await input.press('Tab');
}

async function continueTo(page, testInfo) {
    const next = isMobileLayout(testInfo) ? page.locator('a.next, #anchorNext').first() : page.locator('#ContinueButton');
    await Promise.all([page.waitForNavigation({ waitUntil: 'domcontentloaded', timeout: 45000 }), next.click()]);
    await page.locator('#epiform, #myform').first().waitFor({ state: 'attached' });
}

test.describe('check code', () => {
    test.beforeEach(async ({ page, app, credentials, fixtures }) => {
        await signIn(page, app, credentials.admin);
        await addNewResponse(page, fixtures.kitchenSinkId);
    });

    test('field after: ASSIGN, HIDE and UNHIDE @xb @mobile', async ({ page, record }, testInfo) => {
        record('initial', { multi: await controlState(page, 'MultiField'), result: await controlState(page, 'CheckResult') });

        await blurWith(page, 'NumberField', '75');
        const big = { multi: await controlState(page, 'MultiField'), result: await controlState(page, 'CheckResult') };
        record('afterBig', big);
        expect(big.result.value).toBe('big');
        expect(big.multi.wrapperShown && big.multi.inputShown).toBe(false);
        await field(page, 'DateField').blur();
        const datepicker = page.locator('#ui-datepicker-div');
        if (await datepicker.count()) await datepicker.evaluate(element => { element.style.display = 'none'; });
        await expect(datepicker).toBeHidden();
        await recordScreenshot(page, testInfo, 'checkcode-hidden');

        await blurWith(page, 'NumberField', '10');
        const small = { multi: await controlState(page, 'MultiField'), result: await controlState(page, 'CheckResult') };
        record('afterSmall', small);
        expect(small.result.value).toBe('small');
        expect(small.multi.inputShown).toBe(true);
    });

    test('checkbox click: DISABLE and ENABLE @xb', async ({ page, record }) => {
        const id = await field(page, 'CheckField').getAttribute('id');
        record('initial', await controlState(page, 'YesNoField'));

        await page.locator(`label[for="${id}"]`).click();
        const checked = await controlState(page, 'YesNoField');
        record('afterCheck', checked);
        expect(checked.disabled).toBe(true);

        await page.locator(`label[for="${id}"]`).click();
        const unchecked = await controlState(page, 'YesNoField');
        record('afterUncheck', unchecked);
        expect(unchecked.disabled).toBe(false);
    });

    test('field after: SET-REQUIRED blocks continue until filled', async ({ page, record }) => {
        await blurWith(page, 'RequiredText', 'Required answer');
        record('initial', await controlState(page, 'MultiField'));

        await blurWith(page, 'TextField', 'require');
        const required = await controlState(page, 'MultiField');
        record('afterRequire', required);
        expect(required.required).toBe(true);

        const before = page.url();
        await page.locator('#ContinueButton').click();
        await page.waitForTimeout(1500);
        record('blocked', page.url() === before);
        record('prompts', (await page.locator('.formError:visible .formErrorContent').allInnerTexts()).sort());

        await blurWith(page, 'TextField', 'optional');
        const optional = await controlState(page, 'MultiField');
        record('afterOptional', optional);
        expect(optional.required).toBe(false);
    });

    test('page before: HIGHLIGHT @xb @mobile', async ({ page, record }, testInfo) => {
        await blurWith(page, 'RequiredText', 'Required answer');
        await continueTo(page, testInfo);
        const radio = await controlState(page, 'RadioField');
        record('radio', radio);
        record('wrapperStyle', await page.locator('#mvcdynamicfield_radiofield_fieldWrapper').evaluate(element => ({
            background: getComputedStyle(element).backgroundColor,
            spans: [...element.querySelectorAll('span')].map(span => getComputedStyle(span).backgroundColor)
        })).catch(() => null));
        await recordScreenshot(page, testInfo, 'checkcode-highlight');
    });

    test('check code state survives save and reload', async ({ page, app, record }) => {
        await blurWith(page, 'RequiredText', 'Required answer');
        await blurWith(page, 'NumberField', '90');
        const responseId = new URL(page.url()).pathname.match(/[0-9a-f-]{36}/i)[0];
        await Promise.all([
            page.waitForFunction(() => document.querySelector('#successContent')?.textContent.includes('saved'), null, { timeout: 45000 }),
            page.locator('#Savebutton2').click()
        ]);
        await page.goto(app(`/Survey/${responseId}/1`), { waitUntil: 'domcontentloaded' });
        await page.locator('#epiform').waitFor();
        const state = { multi: await controlState(page, 'MultiField'), result: await controlState(page, 'CheckResult') };
        record('reloaded', state);
        expect(state.result.value).toBe('big');
    });
});
