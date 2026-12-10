'use strict';

const fs = require('node:fs');
const path = require('node:path');
const pixelmatch = require('pixelmatch');
const { PNG } = require('pngjs');

const [baselineDirArg, currentDirArg, reportPathArg] = process.argv.slice(2);
if (!baselineDirArg || !currentDirArg || !reportPathArg) {
    throw new Error('Usage: node exhaustive/compare-differential.js <baseline-dir> <current-dir> <report-json>');
}

const baselineDir = path.resolve(baselineDirArg);
const currentDir = path.resolve(currentDirArg);
const reportPath = path.resolve(reportPathArg);
const allowlistPath = path.join(__dirname, 'expected-differences.json');

const allowlist = loadAllowlist(allowlistPath);
const findings = [];
const skippedComparisons = [];
const baselineTestResults = loadTestResults(baselineDir, 'baseline');
const currentTestResults = loadTestResults(currentDir, 'current');
const stats = {
    recordingsCompared: 0,
    recordingsSkipped: 0,
    screenshotsCompared: 0,
    screenshotsSkipped: 0,
    axeCheckpointsCompared: 0,
    problemListsCompared: 0,
    serverErrorsSkipped: 0,
    dbSnapshotsSkipped: 0
};

compareDbSnapshots();
compareRecordings();
compareScreenshots();
compareServerErrors();

const { unexpected, suppressed } = applyAllowlist(findings, allowlist);
const report = {
    baselineDir,
    currentDir,
    generatedAt: new Date().toISOString(),
    stats,
    skippedComparisons,
    allowlist: { path: allowlistPath, entries: allowlist.length, suppressed: suppressed.length },
    unexpected
};

fs.mkdirSync(path.dirname(reportPath), { recursive: true });
fs.writeFileSync(reportPath, JSON.stringify(report, null, 2));
console.log(`Differential report written to ${reportPath}`);
console.log(`Compared ${stats.recordingsCompared} recordings, ${stats.screenshotsCompared} screenshots, ${stats.axeCheckpointsCompared} axe checkpoints.`);
console.log(`Skipped ${skippedComparisons.length} comparisons because test evidence was incomplete.`);
if (unexpected.length) {
    console.error(`Found ${unexpected.length} unexpected differences:`);
    unexpected.forEach((finding, index) => {
        console.error(`${index + 1}. [${finding.type}] ${finding.path || ''} ${finding.message || ''}`.trim());
    });
    process.exit(1);
}
console.log(`No unexpected baseline/current differences (${suppressed.length} allowlisted).`);

function compareDbSnapshots() {
    const baselinePath = path.join(baselineDir, 'db-snapshot.json');
    const currentPath = path.join(currentDir, 'db-snapshot.json');
    const baseline = readJsonIfExists(baselinePath);
    const current = readJsonIfExists(currentPath);
    const incompleteRuns = [
        ['baseline', baselineTestResults],
        ['current', currentTestResults]
    ].filter(([, results]) => results && [...results.values()].some(result =>
        result.status !== 'passed' && result.status !== 'skipped'));
    if (incompleteRuns.length) {
        stats.dbSnapshotsSkipped++;
        skippedComparisons.push({
            type: 'db-snapshot',
            path: 'db-snapshot.json',
            reason: `A test did not pass in ${incompleteRuns.map(([name]) => name).join(' and ')}; the aggregate snapshot cannot be attributed to passing tests.`
        });
        return;
    }
    if (!baseline || !current) {
        findings.push({
            type: 'db-snapshot-missing',
            path: !baseline ? baselinePath : currentPath,
            message: 'db-snapshot.json is missing'
        });
        return;
    }

    const stableBaseline = stableStringify(normalizeSnapshot(baseline));
    const stableCurrent = stableStringify(normalizeSnapshot(current));
    if (stableBaseline !== stableCurrent) {
        findings.push({
            type: 'db-snapshot-diff',
            path: 'db-snapshot.json',
            message: 'Stored response snapshot differs',
            details: summarizeTextDiff(stableBaseline, stableCurrent)
        });
    }
}

function compareRecordings() {
    const baselineRoot = path.join(baselineDir, 'recordings');
    const currentRoot = path.join(currentDir, 'recordings');
    const baselineFiles = listFiles(baselineRoot, '.json');
    const currentFiles = listFiles(currentRoot, '.json');
    const all = new Set([...baselineFiles.keys(), ...currentFiles.keys()]);
    for (const relative of [...all].sort()) {
        if (!isComparableTest(relative, 'recording')) continue;
        const baselineFile = baselineFiles.get(relative);
        const currentFile = currentFiles.get(relative);
        if (!baselineFile || !currentFile) {
            findings.push({
                type: 'recording-file-missing',
                path: relative,
                message: baselineFile ? 'Missing in current' : 'Missing in baseline'
            });
            continue;
        }
        const baseline = readJsonIfExists(baselineFile);
        const current = readJsonIfExists(currentFile);
        if (!baseline || !current) {
            findings.push({ type: 'recording-unreadable', path: relative, message: 'Could not parse JSON recording' });
            continue;
        }
        stats.recordingsCompared++;
        const checkpoints = new Set([
            ...Object.keys(baseline.checkpoints || {}),
            ...Object.keys(current.checkpoints || {})
        ]);
        for (const checkpoint of checkpoints) {
            const bValue = baseline.checkpoints?.[checkpoint];
            const cValue = current.checkpoints?.[checkpoint];

            if (checkpoint.startsWith('axe:')) {
                stats.axeCheckpointsCompared++;
                compareAxe(relative, checkpoint, bValue || {}, cValue || {});
                continue;
            }
            if (checkpoint === 'problems') {
                stats.problemListsCompared++;
                compareProblems(relative, bValue || [], cValue || []);
                continue;
            }
            if (checkpoint === 'knownPreexistingProblems') continue;

            if (!deepEqual(bValue, cValue)) {
                findings.push({
                    type: 'recording-checkpoint-diff',
                    path: relative,
                    checkpoint,
                    message: `Checkpoint "${checkpoint}" differs`,
                    details: summarizeTextDiff(stableStringify(bValue), stableStringify(cValue))
                });
            }
        }
    }
    for (const [relative, baseline] of baselineTestResults || []) {
        const current = currentTestResults?.get(relative);
        if (baseline.status === 'passed' && current?.status === 'passed'
            && !baselineFiles.has(relative) && !currentFiles.has(relative)) {
            findings.push({
                type: 'recording-file-missing',
                path: relative,
                message: 'Missing in baseline and current'
            });
        }
    }
}

function compareAxe(relative, checkpoint, baseline, current) {
    const rules = new Set([...Object.keys(baseline || {}), ...Object.keys(current || {})]);
    for (const rule of rules) {
        const b = Number(baseline?.[rule] || 0);
        const c = Number(current?.[rule] || 0);
        if (c > b) {
            findings.push({
                type: 'axe-regression',
                path: relative,
                checkpoint,
                rule,
                message: `Rule "${rule}" increased from ${b} to ${c}`
            });
        }
    }
}

function compareProblems(relative, baseline, current) {
    const baselineSet = new Set((baseline || []).map(String));
    for (const problem of current || []) {
        if (!baselineSet.has(String(problem))) {
            findings.push({
                type: 'problem-new',
                path: relative,
                message: String(problem)
            });
        }
    }
}

function compareScreenshots() {
    const baselineRoot = path.join(baselineDir, 'screens');
    const currentRoot = path.join(currentDir, 'screens');
    const baselineFiles = listFiles(baselineRoot, '.png');
    const currentFiles = listFiles(currentRoot, '.png');
    const all = new Set([...baselineFiles.keys(), ...currentFiles.keys()]);
    for (const relative of [...all].sort()) {
        const baselineOwner = screenshotOwner(baselineDir, relative);
        const currentOwner = screenshotOwner(currentDir, relative);
        if (!baselineOwner && !currentOwner) {
            findings.push({
                type: 'screenshot-owner-missing',
                path: relative,
                message: 'Screenshot metadata is missing'
            });
            continue;
        }
        if (baselineOwner && currentOwner && baselineOwner !== currentOwner) {
            findings.push({
                type: 'screenshot-owner-diff',
                path: relative,
                message: 'Screenshot is associated with different tests'
            });
            continue;
        }
        if (!isComparableTest(baselineOwner || currentOwner, 'screenshot')) continue;

        const baselineFile = baselineFiles.get(relative);
        const currentFile = currentFiles.get(relative);
        if (!baselineFile || !currentFile) {
            findings.push({
                type: 'screenshot-file-missing',
                path: relative,
                message: baselineFile ? 'Missing in current' : 'Missing in baseline'
            });
            continue;
        }

        const baseline = PNG.sync.read(fs.readFileSync(baselineFile));
        const current = PNG.sync.read(fs.readFileSync(currentFile));
        if (baseline.width !== current.width || baseline.height !== current.height) {
            findings.push({
                type: 'screenshot-dimension-diff',
                path: relative,
                message: `Dimensions differ (${baseline.width}x${baseline.height} vs ${current.width}x${current.height})`
            });
            continue;
        }

        stats.screenshotsCompared++;
        const totalPixels = baseline.width * baseline.height;
        const diff = new PNG({ width: baseline.width, height: baseline.height });
        const differentPixels = pixelmatch(
            baseline.data,
            current.data,
            diff.data,
            baseline.width,
            baseline.height,
            { threshold: 0.1 }
        );
        const ratio = differentPixels / totalPixels;
        if (ratio > 0) {
            findings.push({
                type: 'screenshot-diff',
                path: relative,
                diffPixels: differentPixels,
                diffRatio: ratio,
                message: `${differentPixels} pixels differ (${(ratio * 100).toFixed(4)}%)`
            });
        }
    }
}

function compareServerErrors() {
    const baselineRoot = path.join(baselineDir, 'server-errors');
    const currentRoot = path.join(currentDir, 'server-errors');
    const baselineFiles = listFiles(baselineRoot, '.txt');
    const currentFiles = listFiles(currentRoot, '.txt');
    const all = new Set([...baselineFiles.keys(), ...currentFiles.keys()]);
    for (const relative of [...all].sort()) {
        if (!isComparableTest(relative.replace(/\.txt$/i, '.json'), 'server-error')) continue;
        const baselineFile = baselineFiles.get(relative);
        const currentFile = currentFiles.get(relative);
        if (!currentFile) continue;
        if (!baselineFile) {
            findings.push({
                type: 'server-error-new',
                path: relative,
                message: 'Server error file exists only in current'
            });
            continue;
        }
        const baselineBlocks = new Set(splitBlocks(fs.readFileSync(baselineFile, 'utf8')));
        for (const block of splitBlocks(fs.readFileSync(currentFile, 'utf8'))) {
            if (!baselineBlocks.has(block)) {
                findings.push({
                    type: 'server-error-new',
                    path: relative,
                    message: block.split('\n')[0]
                });
            }
        }
    }
}

function loadTestResults(directory, target) {
    const reportPath = path.join(directory, 'report.json');
    const report = readJsonIfExists(reportPath);
    if (!report || !Array.isArray(report.suites)) {
        findings.push({
            type: 'test-report-missing',
            path: reportPath,
            message: `Could not load the ${target} Playwright report`
        });
        return null;
    }

    const results = new Map();
    const visit = (suite, parentTitles = []) => {
        const isFileSuite = suite.file && path.basename(suite.file) === suite.title;
        const titles = suite.title && !isFileSuite ? [...parentTitles, suite.title] : parentTitles;
        for (const spec of suite.specs || []) {
            const title = [...titles, spec.title].filter(Boolean).join(' ');
            for (const test of spec.tests || []) {
                const relative = `${test.projectName}/${slug(title)}.json`;
                const testStatuses = (test.results || []).map(result => result.status);
                const status = testStatuses.at(-1) || test.status || 'unknown';
                const comparableStatus = status === 'passed' && testStatuses.some(value => value !== 'passed')
                    ? 'flaky'
                    : status;
                results.set(relative, { status: comparableStatus });
            }
        }
        for (const child of suite.suites || []) visit(child, titles);
    };
    for (const suite of report.suites) visit(suite);
    return results;
}

function isComparableTest(relative, type) {
    const baseline = baselineTestResults?.get(relative);
    const current = currentTestResults?.get(relative);
    if (!baseline || !current) {
        skippedComparisons.push({
            type,
            path: relative,
            reason: 'A matching test result is missing from one or both Playwright reports.'
        });
        if (type === 'recording') stats.recordingsSkipped++;
        else if (type === 'screenshot') stats.screenshotsSkipped++;
        else if (type === 'server-error') stats.serverErrorsSkipped++;
        return false;
    }
    if (baseline.status === 'passed' && current.status === 'passed') return true;

    skippedComparisons.push({
        type,
        path: relative,
        reason: `Test status was baseline=${baseline.status}, current=${current.status}.`
    });
    if (type === 'recording') stats.recordingsSkipped++;
    else if (type === 'screenshot') stats.screenshotsSkipped++;
    else if (type === 'server-error') stats.serverErrorsSkipped++;
    return false;
}

function screenshotOwner(directory, relative) {
    const metadataPath = path.join(directory, 'screens', ...relative.split('/')) + '.json';
    const metadata = readJsonIfExists(metadataPath);
    return typeof metadata?.recording === 'string' ? metadata.recording : null;
}

function applyAllowlist(allFindings, entries) {
    const suppressed = [];
    const unexpected = [];
    for (const finding of allFindings) {
        if (entries.some(entry => matches(entry, finding))) suppressed.push(finding);
        else unexpected.push(finding);
    }
    return { unexpected, suppressed };
}

function matches(entry, finding) {
    if (entry.type && !valueMatches(entry.type, finding.type)) return false;
    if (entry.path && !valueMatches(entry.path, finding.path || '')) return false;
    if (entry.checkpoint && !valueMatches(entry.checkpoint, finding.checkpoint || '')) return false;
    if (entry.message && !valueMatches(entry.message, finding.message || '')) return false;
    if (typeof entry.maxDiffRatio === 'number') {
        if (typeof finding.diffRatio !== 'number' || finding.diffRatio > entry.maxDiffRatio) return false;
    }
    return true;
}

function valueMatches(expected, actual) {
    if (typeof expected !== 'string') return expected === actual;
    if (/^\/.*\/[a-z]*$/i.test(expected)) {
        const last = expected.lastIndexOf('/');
        const pattern = expected.slice(1, last);
        const flags = expected.slice(last + 1);
        return new RegExp(pattern, flags).test(String(actual));
    }
    return String(actual) === expected;
}

function loadAllowlist(file) {
    if (!fs.existsSync(file)) return [];
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    return Array.isArray(data) ? data : (Array.isArray(data.entries) ? data.entries : []);
}

function listFiles(root, extension) {
    const files = new Map();
    if (!fs.existsSync(root)) return files;
    walk(root, file => {
        if (!file.toLowerCase().endsWith(extension)) return;
        const relative = path.relative(root, file).split(path.sep).join('/');
        files.set(relative, file);
    });
    return files;
}

function walk(directory, onFile) {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
        const full = path.join(directory, entry.name);
        if (entry.isDirectory()) walk(full, onFile);
        else if (entry.isFile()) onFile(full);
    }
}

function readJsonIfExists(file) {
    if (!fs.existsSync(file)) return null;
    return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function splitBlocks(text) {
    return text.split(/\r?\n\r?\n+/).map(block => block.trim()).filter(Boolean);
}

function slug(text) {
    return text.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').toLowerCase();
}

function normalizeSnapshot(snapshot) {
    return (snapshot || []).map(item => ({
        ...item,
        values: sortObject(item.values || {})
    })).sort((a, b) => stableStringify(a).localeCompare(stableStringify(b)));
}

function sortObject(value) {
    if (Array.isArray(value)) return value.map(sortObject);
    if (!value || typeof value !== 'object') return value;
    return Object.fromEntries(Object.keys(value).sort().map(key => [key, sortObject(value[key])]));
}

function stableStringify(value) {
    return JSON.stringify(sortObject(value));
}

function deepEqual(a, b) {
    return stableStringify(a) === stableStringify(b);
}

function summarizeTextDiff(baseline, current) {
    const left = String(baseline || '');
    const right = String(current || '');
    if (left === right) return '';
    return `baseline=${left.slice(0, 300)} | current=${right.slice(0, 300)}`;
}
