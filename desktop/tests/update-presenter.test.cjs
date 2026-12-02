const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { createUpdatePresenter } = require('../update-presenter.cjs');

function fixture() {
    const handlers = new Map(), ipcMain = new EventEmitter(), contents = new EventEmitter(), frame = {};
    ipcMain.handle = (name, handler) => handlers.set(name, handler);
    ipcMain.removeHandler = name => handlers.delete(name);
    contents.mainFrame = frame;
    const window = { webContents: contents, isDestroyed: () => false };
    const calls = { fallback: [], download: 0, install: 0, cancel: 0 };
    const event = { sender: contents, senderFrame: frame, authenticated: true };
    const updater = { state: () => ({ status: 'current', version: '1.0.26' }), download: () => calls.download++, install: () => calls.install++, cancel: () => calls.cancel++ };
    const presenter = createUpdatePresenter({ ipcMain, getWindow: () => window, getUpdater: () => updater,
        trusted: candidate => candidate.authenticated && candidate.sender === contents && candidate.senderFrame === contents.mainFrame,
        fallback: { show: async state => calls.fallback.push(state), close: () => {} }, timeoutMs: 15 });
    return { handlers, ipcMain, contents, frame, event, calls, presenter };
}

test('Only a current trusted renderer acknowledgement replaces the local update window', async () => {
    const f = fixture();
    const state = { status: 'available', availableVersion: '1.0.27' };
    await f.handlers.get('chat:update-ui-ready')(f.event);
    f.contents.send = (name, request) => {
        assert.equal(name, 'chat:show-update'); assert.equal(request.state, state);
        f.ipcMain.emit('chat:update-ui-shown', { ...f.event, authenticated: false }, request.ticket);
        setImmediate(() => f.ipcMain.emit('chat:update-ui-shown', f.event, request.ticket));
    };
    await f.presenter.show(state); assert.equal(f.calls.fallback.length, 0);
    assert.throws(() => f.handlers.get('chat:update-ui-ready')({ ...f.event, authenticated: false }), /无效/);
    f.presenter.close();
});

test('A missing acknowledgement or navigation safely uses the local window', async () => {
    const f = fixture();
    await f.handlers.get('chat:update-ui-ready')(f.event);
    f.contents.send = (name, request) => f.ipcMain.emit('chat:update-ui-shown', f.event, 'stale-' + request.ticket);
    await f.presenter.show({ status: 'available' });
    assert.equal(f.calls.fallback.length, 1);
    f.contents.emit('did-start-loading');
    f.contents.send = () => assert.fail('A navigating renderer is not ready');
    await f.presenter.show({ status: 'downloaded' });
    assert.equal(f.calls.fallback.length, 2);
    f.presenter.close();
});

test('Update actions reject foreign frames and unknown commands without invoking installation', async () => {
    const f = fixture(), action = f.handlers.get('chat:update-ui-action');
    assert.throws(() => action({ ...f.event, senderFrame: {} }, 'install'), /无效/);
    assert.throws(() => action(f.event, 'execute'), /无效/);
    assert.equal(f.calls.install, 0);
    action(f.event, 'download'); action(f.event, 'cancel'); action(f.event, 'install');
    assert.deepEqual([f.calls.download, f.calls.cancel, f.calls.install], [1, 1, 1]);
    f.presenter.close(); assert.equal(f.handlers.size, 0);
});
