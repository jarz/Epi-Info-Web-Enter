'use strict';

// Exhaustive Web Enter regression suite. Run through eng\Invoke-WebEnterExhaustiveSuite.ps1, which hosts the
// synthetic environment and sets EPI_EX_* / EPI_EXHAUSTIVE_* variables. See docs/CI.md.
const path = require('node:path');
const { defineConfig, devices } = require('@playwright/test');

const results = process.env.EPI_EXHAUSTIVE_RESULTS || path.join(__dirname, '..', '..', '..', 'artifacts', 'tests', 'exhaustive', 'adhoc');
const deterministic = { locale: 'en-US', timezoneId: 'America/New_York', colorScheme: 'light' };

// Tags: @xb runs on every desktop engine, @mobile on the mobile-layout user agents (Android, iPad, iPhone).
const projects = [
    { name: 'edge-mvc', use: { ...devices['Desktop Edge'], channel: 'msedge', appPath: 'mvc' } },
    { name: 'edge-integrated', use: { ...devices['Desktop Edge'], channel: 'msedge', appPath: 'integrated' } },
    { name: 'chrome-mvc', grep: /@xb/, use: { ...devices['Desktop Chrome'], channel: 'chrome', appPath: 'mvc' } },
    { name: 'firefox-mvc', grep: /@xb/, use: { ...devices['Desktop Firefox'], appPath: 'mvc' } },
    { name: 'webkit-mvc', grep: /@xb/, use: { ...devices['Desktop Safari'], appPath: 'mvc' } },
    { name: 'android-mvc', grep: /@mobile/, use: { ...devices['Pixel 7'], channel: 'msedge', appPath: 'mvc' } },
    { name: 'android-integrated', grep: /@mobile/, use: { ...devices['Pixel 7'], channel: 'msedge', appPath: 'integrated' } },
    { name: 'ipad-mvc', grep: /@mobile/, use: { ...devices['iPad Pro 11'], appPath: 'mvc' } },
    { name: 'iphone-mvc', grep: /@mobile/, use: { ...devices['iPhone 14'], appPath: 'mvc' } }
].map(project => ({ ...project, use: { ...deterministic, ...project.use } }));

module.exports = defineConfig({
    testDir: path.join(__dirname, 'specs'),
    outputDir: path.join(results, 'test-output'),
    // Specs share one synthetic database; serial execution keeps response lists and recordings deterministic.
    fullyParallel: false,
    workers: 1,
    retries: 0,
    timeout: 120000,
    expect: { timeout: 15000 },
    reporter: [
        ['list'],
        ['json', { outputFile: path.join(results, 'report.json') }],
        ['html', { outputFolder: path.join(results, 'html'), open: 'never' }]
    ],
    use: {
        trace: 'retain-on-failure',
        screenshot: 'only-on-failure',
        actionTimeout: 20000,
        navigationTimeout: 45000
    },
    projects: process.env.EPI_EXHAUSTIVE_PROJECTS
        ? projects.filter(project => process.env.EPI_EXHAUSTIVE_PROJECTS.split(',').includes(project.name))
        : projects
});
