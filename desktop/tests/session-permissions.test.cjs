const { test } = require('node:test');
const assert = require('node:assert/strict');
const { configureSessionPermissions } = require('../session-permissions.cjs');

function fixture({ origin = 'https://im.example.test', development = false, response = 0 } = {}) {
    let destroyed = false;
    let prompts = 0;
    let prompt = async () => ({ response });
    const state = { origin, url: origin };
    const requester = { isDestroyed: () => destroyed, getURL: () => state.url };
    const target = { isDestroyed: () => destroyed, webContents: requester };
    const session = {
        setPermissionCheckHandler(handler) { this.check = handler; },
        setPermissionRequestHandler(handler) { this.request = handler; }
    };
    configureSessionPermissions({ session, development, getWindow: () => target, getOrigin: () => state.origin,
        dialog: { async showMessageBox() { prompts++; return prompt(); } } });
    const details = { requestingUrl: origin + '/#/pages/index/index', isMainFrame: true, mediaTypes: ['audio'], mediaType: 'audio' };
    return { state, requester, session, details, prompts: () => prompts, destroy: () => { destroyed = true; },
        setPrompt: value => { prompt = value; },
        request: (permission = 'media', extra = {}, sender = requester) =>
            new Promise(resolve => session.request(sender, permission, resolve, { ...details, ...extra })),
        check: (permission = 'media', extra = {}, sender = requester) =>
            session.check(sender, permission, state.origin, { ...details, ...extra }) };
}

test('microphone requires explicit consent and only audio is granted for this application session', async () => {
    const f = fixture();
    assert.equal(f.check(), false);
    assert.equal(await f.request(), true);
    assert.equal(f.prompts(), 1);
    assert.equal(f.check(), true);
    assert.equal(f.check('media', { mediaType: 'unknown' }), false);
    assert.equal(f.check('media', { mediaType: 'video' }), false);
    assert.equal(await f.request(), true);
    assert.equal(f.prompts(), 1);
    assert.equal(fixture().check(), false);
});

test('camera, mixed media, screen, missing media types, frames and unrelated windows stay denied', async () => {
    const f = fixture();
    for (const extra of [{ mediaTypes: ['video'] }, { mediaTypes: ['audio', 'video'] }, { mediaTypes: [] },
        { mediaTypes: undefined }, { isMainFrame: false }, { securityOrigin: 'https://other.example.test' },
        { requestingUrl: 'https://im.example.test.evil.test/' }]) {
        assert.equal(await f.request('media', extra), false);
    }
    assert.equal(await f.request('display-capture'), false);
    assert.equal(await f.request('media', {}, { getURL: () => f.state.url, isDestroyed: () => false }), false);
    assert.equal(f.prompts(), 0);
});

test('remote HTTP remains denied even in trial builds; only development loopback is allowed', async () => {
    for (const origin of ['http://192.0.2.1:8080', 'http://localhost.evil.test']) {
        const f = fixture({ origin, development: true });
        assert.equal(await f.request(), false);
        assert.equal(f.prompts(), 0);
    }
    assert.equal(await fixture({ origin: 'http://localhost', development: false }).request(), false);
    assert.equal(await fixture({ origin: 'http://127.0.0.1:5173', development: true }).request(), true);
});

test('denial or a failed permission prompt never grants microphone access', async () => {
    const f = fixture({ response: 1 });
    assert.equal(await f.request(), false);
    assert.equal(f.check(), false);
    f.setPrompt(async () => { throw Error('closed'); });
    assert.equal(await f.request(), false);
    assert.equal(f.check(), false);
});

test('concurrent requests share one prompt and revalidate the page after the answer', async () => {
    const f = fixture();
    let answer;
    f.setPrompt(() => new Promise(resolve => { answer = resolve; }));
    const a = f.request(), b = f.request();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(f.prompts(), 1);
    f.state.url = 'https://outside.example.test';
    answer({ response: 0 });
    assert.deepEqual(await Promise.all([a, b]), [false, false]);
    assert.equal(f.check(), false);
});

test('system notification permissions stay denied while tray attention uses its own IPC', async () => {
    const f = fixture();
    assert.equal(f.check('notifications'), false);
    assert.equal(await f.request('notifications'), false);
    assert.equal(await f.request('notifications', { isMainFrame: false }), false);
    f.destroy();
    assert.equal(f.check('notifications'), false);
    assert.equal(await f.request(), false);
    assert.equal(f.prompts(), 0);
});

test('video fullscreen is allowed only for the trusted main chat frame without microphone access', async () => {
    const f = fixture();
    assert.equal(f.check('fullscreen'), true);
    assert.equal(await f.request('fullscreen'), true);
    assert.equal(await f.request('fullscreen', { isMainFrame: false }), false);
    assert.equal(await f.request('fullscreen', { securityOrigin: 'https://other.example.test' }), false);
    assert.equal(f.check('media'), false); assert.equal(f.prompts(), 0);
});
