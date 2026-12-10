'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const { JSDOM } = require('jsdom');

const source = fs.readFileSync(path.resolve(__dirname, '..', '..', '..', 'Epi.Web', 'Scripts', 'CheckCodeEngine.js'), 'utf8');

function createHarness(html, resolver) {
    const dom = new JSDOM(`<!doctype html><html><body>${html}</body></html>`);
    const { document } = dom.window;

    function wrap(nodes) {
        return {
            addClass(className) {
                nodes.forEach(node => {
                    const existing = (node.getAttribute('class') || '').trim();
                    const merged = [existing, className].filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
                    node.setAttribute('class', merged);
                });
                return this;
            },
            attr(name, value) {
                nodes.forEach(node => node.setAttribute(name, value));
                return this;
            },
            prop(name, value) {
                nodes.forEach(node => { node[name] = value; });
                return this;
            },
            find(selector) {
                return wrap(nodes.flatMap(node => [...node.querySelectorAll(selector)]));
            },
            each(callback) {
                nodes.forEach((node, index) => callback(index, node));
                return this;
            },
            css() {
                return this;
            },
            remove() {
                nodes.forEach(node => node.remove());
                return this;
            }
        };
    }

    const sandbox = {
        window: dom.window,
        document,
        console,
        $: selector => {
            if (typeof selector !== 'string') return wrap([]);
            if (selector === '.formError') return wrap([]);
            return wrap([...document.querySelectorAll(selector)]);
        }
    };
    sandbox.eval = expression => {
        if (expression && typeof expression === 'object' && 'value' in expression) {
            return String(expression.value).toLowerCase() === 'true';
        }
        return !!expression;
    };
    vm.runInNewContext(source, sandbox, { filename: 'CheckCodeEngine.js' });
    sandbox.cce_Context = { resolve: resolver, symbolTable: [] };
    return { dom, sandbox };
}

test('CCE_Set_Required marks text fields and tracks required list', () => {
    const { dom, sandbox } = createHarness(
        '<input id="RequiredFieldsList" value="" />' +
        '<input id="mvcdynamicfield_textfield" class="" />',
        fieldName => ({ Source: 'datasource', Type: fieldName === 'textfield' ? 'textbox' : 'checkbox' })
    );

    sandbox.CCE_Set_Required(['textfield']);
    sandbox.CCE_Set_Required(['textfield']);

    const input = dom.window.document.getElementById('mvcdynamicfield_textfield');
    assert.equal(input.classList.contains('text-input'), true);
    assert.equal(input.className.includes('validate[required]'), true);
    assert.equal(dom.window.document.getElementById('RequiredFieldsList').value, ',textfield');
});

test('CCE_Set_Required leaves checkbox fields out of required list', () => {
    const { dom, sandbox } = createHarness(
        '<input id="RequiredFieldsList" value="" />' +
        '<input id="mvcdynamicfield_checkfield" type="checkbox" class="" />',
        () => ({ Source: 'datasource', Type: 'checkbox' })
    );

    sandbox.CCE_Set_Required(['checkfield']);

    const input = dom.window.document.getElementById('mvcdynamicfield_checkfield');
    assert.equal(input.className.includes('validate[required]'), false);
    assert.equal(dom.window.document.getElementById('RequiredFieldsList').value, '');
});

test('CCE_Disable disables desktop input fields and records state', () => {
    const { dom, sandbox } = createHarness(
        '<input id="IsMobile" value="false" />' +
        '<input id="DisabledFieldsList" value="" />' +
        '<input id="mvcdynamicfield_textfield" />',
        () => ({ Source: 'datasource', Type: 'textbox' })
    );

    sandbox.CCE_Disable(['textfield'], false);

    assert.equal(dom.window.document.getElementById('mvcdynamicfield_textfield').getAttribute('disabled'), 'disabled');
    assert.equal(dom.window.document.getElementById('DisabledFieldsList').value, ',textfield');
});
