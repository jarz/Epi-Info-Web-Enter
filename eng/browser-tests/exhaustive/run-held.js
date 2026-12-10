'use strict';

// Runs the exhaustive specs against an environment started with
//   Invoke-WebEnterExhaustiveSuite.ps1 -Target Current|Baseline -Hold -ResultsDirectory <dir>
// Usage: node exhaustive/run-held.js <dir>\<target> [playwright test arguments...]
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const [results, ...args] = process.argv.slice(2);
if (!results) throw new Error('Usage: node exhaustive/run-held.js <results>\\<target> [playwright arguments]');
const resolved = path.resolve(results);
const held = JSON.parse(fs.readFileSync(path.join(resolved, 'hold.env.json'), 'utf8'));
const fixtures = JSON.parse(fs.readFileSync(held.EPI_EX_FIXTURES, 'utf8'));
const env = { ...process.env, ...held, EPI_EXHAUSTIVE_RESULTS: resolved, EPI_EXHAUSTIVE_TARGET: fixtures.target };
const cli = require.resolve('@playwright/test/cli');
const run = spawnSync(process.execPath, [cli, 'test', '--config', path.join(__dirname, 'playwright.config.js'), ...args],
    { env, stdio: 'inherit', cwd: path.join(__dirname, '..') });
process.exit(run.status ?? 1);
