'use strict';

const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { afterEach, test } = require('node:test');

const comparator = path.join(__dirname, 'compare-differential.js');
const temporaryDirectories = [];

afterEach(() => {
    for (const directory of temporaryDirectories.splice(0)) {
        fs.rmSync(directory, { recursive: true, force: true });
    }
});

test('incomplete test evidence is reported as skipped, not as regressions', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'exhaustive-diff-'));
    temporaryDirectories.push(root);
    const baseline = path.join(root, 'baseline');
    const current = path.join(root, 'current');
    const reportPath = path.join(root, 'differential-report.json');
    writeRunReport(baseline, 'failed');
    writeRunReport(current, 'passed');
    writeJson(path.join(baseline, 'db-snapshot.json'), [{ id: 'baseline' }]);
    writeJson(path.join(current, 'db-snapshot.json'), [{ id: 'current' }]);
    writeJson(path.join(current, 'recordings', 'edge-mvc', 'suite-test-tag.json'), {
        checkpoints: { message: 'new recording' }
    });
    const screenshot = path.join(current, 'screens', 'edge-mvc', 'test.png');
    fs.mkdirSync(path.dirname(screenshot), { recursive: true });
    fs.writeFileSync(screenshot, 'not decoded when comparison is skipped');
    writeJson(`${screenshot}.json`, { recording: 'edge-mvc/suite-test-tag.json' });
    fs.mkdirSync(path.join(current, 'server-errors', 'edge-mvc'), { recursive: true });
    fs.writeFileSync(path.join(current, 'server-errors', 'edge-mvc', 'suite-test-tag.txt'), 'expected error');

    const result = runComparator(baseline, current, reportPath);
    const report = JSON.parse(fs.readFileSync(reportPath, 'utf8'));

    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(report.unexpected, []);
    assert.deepEqual(
        new Set(report.skippedComparisons.map(item => item.type)),
        new Set(['recording', 'screenshot', 'server-error', 'db-snapshot'])
    );
    assert.equal(report.stats.recordingsCompared, 0);
    assert.equal(report.stats.screenshotsCompared, 0);
});

test('differences remain failures when the test passed in both runs', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'exhaustive-diff-'));
    temporaryDirectories.push(root);
    const baseline = path.join(root, 'baseline');
    const current = path.join(root, 'current');
    const reportPath = path.join(root, 'differential-report.json');
    writeRunReport(baseline, 'passed');
    writeRunReport(current, 'passed');
    writeJson(path.join(baseline, 'recordings', 'edge-mvc', 'suite-test-tag.json'), {
        checkpoints: { message: 'baseline value' }
    });
    writeJson(path.join(current, 'recordings', 'edge-mvc', 'suite-test-tag.json'), {
        checkpoints: { message: 'current value' }
    });

    const result = runComparator(baseline, current, reportPath);
    const report = JSON.parse(fs.readFileSync(reportPath, 'utf8'));

    assert.equal(result.status, 1);
    assert.equal(report.unexpected.length, 1);
    assert.equal(report.unexpected[0].type, 'recording-checkpoint-diff');
    assert.equal(report.unexpected[0].checkpoint, 'message');
});

test('flaky test evidence is not treated as a stable baseline', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'exhaustive-diff-'));
    temporaryDirectories.push(root);
    const baseline = path.join(root, 'baseline');
    const current = path.join(root, 'current');
    const reportPath = path.join(root, 'differential-report.json');
    writeRunReport(baseline, ['passed']);
    writeRunReport(current, ['failed', 'passed']);
    writeJson(path.join(baseline, 'recordings', 'edge-mvc', 'suite-test-tag.json'), {
        checkpoints: { message: 'baseline value' }
    });
    writeJson(path.join(current, 'recordings', 'edge-mvc', 'suite-test-tag.json'), {
        checkpoints: { message: 'current value' }
    });

    const result = runComparator(baseline, current, reportPath);
    const report = JSON.parse(fs.readFileSync(reportPath, 'utf8'));

    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(report.unexpected, []);
    const skippedRecording = report.skippedComparisons.find(item => item.type === 'recording');
    assert.match(skippedRecording.reason, /current=flaky/);
});

test('passing tests without recordings are reported', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'exhaustive-diff-'));
    temporaryDirectories.push(root);
    const baseline = path.join(root, 'baseline');
    const current = path.join(root, 'current');
    const reportPath = path.join(root, 'differential-report.json');
    writeRunReport(baseline, 'passed');
    writeRunReport(current, 'passed');

    const result = runComparator(baseline, current, reportPath);
    const report = JSON.parse(fs.readFileSync(reportPath, 'utf8'));

    assert.equal(result.status, 1);
    assert.ok(report.unexpected.some(item =>
        item.type === 'recording-file-missing' && item.message === 'Missing in baseline and current'));
});

function writeRunReport(directory, status) {
    const statuses = Array.isArray(status) ? status : [status];
    writeJson(path.join(directory, 'report.json'), {
        suites: [{
            title: 'sample.spec.js',
            file: 'sample.spec.js',
            suites: [{
                title: 'suite',
                file: 'sample.spec.js',
                specs: [{
                    title: 'test @tag',
                    tests: [{
                        projectName: 'edge-mvc',
                        results: statuses.map(resultStatus => ({ status: resultStatus }))
                    }]
                }]
            }]
        }]
    });
    writeJson(path.join(directory, 'db-snapshot.json'), []);
}

function writeJson(file, value) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(value, null, 2));
}

function runComparator(baseline, current, reportPath) {
    return spawnSync(process.execPath, [comparator, baseline, current, reportPath], { encoding: 'utf8' });
}
