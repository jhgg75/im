const { test } = require('node:test');
const assert = require('node:assert/strict');
const { normalizeServerUrl, isSameOrigin } = require('../server-url.cjs');

test('HTTPS root addresses are normalized', () => {
    assert.equal(normalizeServerUrl(' https://example.com:8443/ '), 'https://example.com:8443');
    assert.equal(normalizeServerUrl('https://1.2.3.4'), 'https://1.2.3.4');
});
test('production rejects plaintext, custom protocols, credentials and non-root routes', () => {
    for (const value of ['http://localhost', 'http://example.com', 'file:///C:/', 'javascript:alert(1)', 'https://user:pass@example.com', 'https://example.com/admin', 'https://example.com/?token=x', 'https://example.com/#x', 'invalid']) {
        assert.throws(() => normalizeServerUrl(value), value);
    }
});
test('development plaintext exception is limited to loopback', () => {
    assert.equal(normalizeServerUrl('http://localhost:3000', true), 'http://localhost:3000');
    assert.throws(() => normalizeServerUrl('http://192.168.1.1', true));
    assert.throws(() => normalizeServerUrl('http://localhost.example.com', true));
});
test('navigation cannot escape the exact trusted origin', () => {
    assert.equal(isSameOrigin('https://example.com/#/pages/login/login', 'https://example.com'), true);
    for (const value of ['https://example.com.evil.test', 'https://example.com:444/', 'http://example.com', 'file:///tmp/test', 'about:blank']) {
        assert.equal(isSameOrigin(value, 'https://example.com'), false);
    }
});
test('HTTP test builds require an explicit opt in and still reject credentials and custom protocols', () => {
    assert.equal(normalizeServerUrl('http://192.0.2.1:8080', false, true), 'http://192.0.2.1:8080');
    assert.throws(() => normalizeServerUrl('http://192.0.2.1:8080', false, false));
    assert.throws(() => normalizeServerUrl('http://user:password@192.0.2.1', false, true));
    assert.throws(() => normalizeServerUrl('file:///C:/test', false, true));
});
