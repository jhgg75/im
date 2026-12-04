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
    assert.equal(platform === 'h5' ? calls.alerts : calls.pushes, platform === 'h5' ? 0 : 1);
}
(async () => {
    await run('h5'); await run('app-plus');
    shared.initPreContext('h5');
    const code = shared.preJs(source).replace(/export /g, '');
    const attention = [];
    const desktop = new Function('window', 'document', 'uni', code + '; return {notifyIncomingMessage, notifyIncomingFriendRequest};')(
        { imDesktop: { notifyIncomingMessage: (sender, preview) => attention.push({ sender, preview }) } }, { visibilityState: 'visible' },
        { getStorageSync: () => false });
    await desktop.notifyIncomingMessage({ shouldNotify: false });
    await desktop.notifyIncomingFriendRequest({ isNewRequest: false, pendingReceivedCount: 2 });
    assert.equal(attention.length, 0, 'Muted messages and request status changes do not flash');
    await desktop.notifyIncomingMessage({ shouldNotify: true, senderName: '小陈', type: 1, content: '你好\n在吗' });
    await desktop.notifyIncomingMessage({ shouldNotify: true, senderName: '小陈', type: 2, content: '/api/messages/media/private' });
    await desktop.notifyIncomingFriendRequest({ isNewRequest: true, pendingReceivedCount: 3 });
    assert.deepEqual(attention, [
        { sender: '小陈', preview: '你好 在吗' },
        { sender: '小陈', preview: '[图片]' },
        { sender: '', preview: '' }
    ], 'Tray previews include text or a media type, and friend requests preserve the last chat preview');
    console.log('PASS: H5 and native notification gates suppress silent messages and permit server-approved alerts');
})().catch(error => { console.error(error); process.exitCode = 1; });
