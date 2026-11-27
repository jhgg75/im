import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const configuredUrl = new URL(process.env.IM_TEST_API_URL || 'http://localhost:58034');
if (!['http:', 'https:'].includes(configuredUrl.protocol) || configuredUrl.username || configuredUrl.password || configuredUrl.search || configuredUrl.hash) {
    throw new Error('IM_TEST_API_URL must be an HTTP(S) base URL without credentials, query, or fragment.');
}
const base = configuredUrl.toString().replace(/\/+$/, '');
const outputDirectory = resolve(dirname(fileURLToPath(import.meta.url)), '../../TestResults/acceptance');
const outputFile = resolve(outputDirectory, 'moment-pagination-author-acceptance.json');
const checks = [];
const report = { passed: false, totalChecks: 0, checks };

function check(value, name) {
    assert.ok(value, name);
    checks.push(name);
}

function credentials() {
    const names = ['IM_TEST_OWNER_USERNAME', 'IM_TEST_OWNER_PASSWORD', 'IM_TEST_FRIEND_USERNAME', 'IM_TEST_FRIEND_PASSWORD', 'IM_TEST_STRANGER_USERNAME', 'IM_TEST_STRANGER_PASSWORD'];
    const values = {};
    for (const name of names) {
        values[name] = process.env[name];
        delete process.env[name];
    }
    const missing = names.filter(name => !values[name]);
    if (missing.length) throw new Error(`Supply required environment variables: ${missing.join(', ')}.`);
    if (new Set([values.IM_TEST_OWNER_USERNAME, values.IM_TEST_FRIEND_USERNAME, values.IM_TEST_STRANGER_USERNAME]).size !== 3) {
        throw new Error('Owner, friend, and stranger must be three distinct test accounts.');
    }
    return values;
}

async function api(path, token, method = 'GET', value) {
    const response = await fetch(base + path, {
        method,
        headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: value === undefined ? undefined : JSON.stringify(value),
        redirect: 'error',
        signal: AbortSignal.timeout(20000)
    });
    const body = await response.json();
    if (!response.ok || body.success !== true) throw new Error(`${method} ${path.split('?')[0]} returned HTTP ${response.status}`);
    return body.data;
}

async function main() {
    const values = credentials();
    const owner = await api('/api/auth/login', null, 'POST', { username: values.IM_TEST_OWNER_USERNAME, password: values.IM_TEST_OWNER_PASSWORD });
    const friendAccount = await api('/api/auth/login', null, 'POST', { username: values.IM_TEST_FRIEND_USERNAME, password: values.IM_TEST_FRIEND_PASSWORD });
    const stranger = await api('/api/auth/login', null, 'POST', { username: values.IM_TEST_STRANGER_USERNAME, password: values.IM_TEST_STRANGER_PASSWORD });
    const mine = await api(`/api/moments?page=1&pageSize=50&userId=${owner.userId}`, owner.token);
    check(mine.length > 0 && mine.every(item => item.userId === owner.userId), 'Author filter returns only the selected owner');
    const friend = await api(`/api/moments?page=1&pageSize=50&userId=${friendAccount.userId}`, owner.token);
    check(friend.length > 0 && friend.every(item => item.userId === friendAccount.userId), 'A mutual friend remains visible under author filtering');
    const strangerReadsOwner = await api(`/api/moments?page=1&pageSize=50&userId=${owner.userId}`, stranger.token);
    check(strangerReadsOwner.length === 0, 'A stranger cannot expand visibility by supplying an author GUID');
    const strangerReadsFriend = await api(`/api/moments?page=1&pageSize=50&userId=${friendAccount.userId}`, stranger.token);
    check(strangerReadsFriend.length === 0, 'A stranger cannot retrieve another user known to have posts');
    const friendReadsOwner = await api(`/api/moments?page=1&pageSize=50&userId=${owner.userId}`, friendAccount.token);
    check(friendReadsOwner.length > 0 && friendReadsOwner.every(item => item.userId === owner.userId), 'The existing mutual-friend policy is preserved in the reverse direction');

    const ids = items => items.map(item => item.id);
    let defaults, first, second, after;
    for (let attempt = 0; attempt < 2; attempt++) {
        defaults = await api('/api/moments/notifications', owner.token);
        first = await api('/api/moments/notifications?page=1&pageSize=5', owner.token);
        second = await api('/api/moments/notifications?page=2&pageSize=5', owner.token);
        after = await api('/api/moments/notifications', owner.token);
        if (JSON.stringify(ids(defaults)) === JSON.stringify(ids(after))) break;
    }
    check(JSON.stringify(ids(defaults)) === JSON.stringify(ids(after)), 'Notification data remained stable during the read-only pagination check');
    check(defaults.length <= 30 && Array.isArray(defaults), 'The legacy notification call remains a list capped at 30');
    check(first.length === 5 && second.length > 0 && second.length <= 5, 'Notification page and pageSize are honored by the server');
    check(new Set([...ids(first), ...ids(second)]).size === first.length + second.length, 'Successive notification pages do not overlap');
    check(JSON.stringify(ids(defaults).slice(0, first.length + second.length)) === JSON.stringify([...ids(first), ...ids(second)]), 'Paged notifications preserve the legacy deterministic order');
    const repeated = await api('/api/moments/notifications?page=1&pageSize=5', owner.token);
    check(JSON.stringify(ids(first)) === JSON.stringify(ids(repeated)), 'A repeated page has stable ordering for tied timestamps');
    const empty = await api('/api/moments/notifications?page=100000&pageSize=50', owner.token);
    check(empty.length === 0, 'A page beyond the end returns an empty list');
    const clamped = await api('/api/moments/notifications?page=0&pageSize=-5', owner.token);
    check(clamped.length === 1 && clamped[0].id === first[0].id, 'Invalid page bounds clamp safely');
    const largePage = await api('/api/moments/notifications?page=2147483647&pageSize=50', owner.token);
    check(largePage.length === 0, 'Large page offsets do not overflow');
    const other = await api(`/api/moments/notifications?page=1&pageSize=50&ownerUserId=${owner.userId}`, friendAccount.token);
    check(!other.some(item => defaults.some(owned => owned.id === item.id)), 'Notification owner remains tied to the authenticated user');
    report.notificationPages = { legacy: defaults.length, first: first.length, second: second.length };
    report.authorRows = { owner: mine.length, friend: friend.length };
    report.passed = true;
}

try { await main(); }
catch (error) { report.error = error.message; }
report.totalChecks = checks.length;
report.finishedAt = new Date().toISOString();
mkdirSync(outputDirectory, { recursive: true });
writeFileSync(outputFile, JSON.stringify(report, null, 2));
console.log(JSON.stringify({ passed: report.passed, totalChecks: report.totalChecks, error: report.error, report: 'TestResults/acceptance/moment-pagination-author-acceptance.json' }));
if (!report.passed) process.exitCode = 1;
