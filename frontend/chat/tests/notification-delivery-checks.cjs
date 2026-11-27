const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');
const requireChat = createRequire(path.resolve(__dirname, '..', 'package.json'));
const shared = requireChat('@dcloudio/uni-cli-shared');
const source = fs.readFileSync(path.resolve(__dirname, '../utils/notifications.js'), 'utf8');

async function run(platform) {
    shared.initPreContext(platform);
    const code = shared.preJs(source).replace(/export /g, '');
    const calls = { alerts: 0, permissions: 0, pushes: 0 };
    function Notification() { calls.alerts++; }
    Notification.permission = 'granted';
    Notification.requestPermission = async () => { calls.permissions++; return 'granted'; };
    const options = new Function('uni', 'window', 'document', 'Notification', 'plus', code + '; return { notifyIncomingMessage };')(
        { setStorageSync() {} }, { Notification }, { visibilityState: 'hidden' }, Notification,
        { push: { createMessage() { calls.pushes++; } } }
    );
    for (const value of [false, undefined, null, 0, 'true']) {
        await options.notifyIncomingMessage({ shouldNotify: value, content: '静音消息' });
    }
    assert.deepEqual(calls, { alerts: 0, permissions: 0, pushes: 0 });
    await options.notifyIncomingMessage({ shouldNotify: true, content: '@提醒' });
    assert.equal(platform === 'h5' ? calls.alerts : calls.pushes, 1);
}
(async () => {
    await run('h5'); await run('app-plus');
    shared.initPreContext('h5');
    const code = shared.preJs(source).replace(/export /g, '');
    let attention = 0;
    const desktop = new Function('window', 'document', code + '; return {notifyIncomingMessage, notifyIncomingFriendRequest};')(
        { imDesktop: { notifyIncomingMessage: () => attention++ } }, { visibilityState: 'visible' });
    await desktop.notifyIncomingMessage({ shouldNotify: false });
    await desktop.notifyIncomingFriendRequest({ isNewRequest: false, pendingReceivedCount: 2 });
    assert.equal(attention, 0, 'Muted messages and request status changes do not flash');
    await desktop.notifyIncomingMessage({ shouldNotify: true });
    await desktop.notifyIncomingFriendRequest({ isNewRequest: true, pendingReceivedCount: 3 });
    assert.equal(attention, 2, 'Messages and new inbound requests reach the desktop attention bridge');
    console.log('PASS: H5 and native notification gates suppress silent messages and permit server-approved alerts');
})().catch(error => { console.error(error); process.exitCode = 1; });
