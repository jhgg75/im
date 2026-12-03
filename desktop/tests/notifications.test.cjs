const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

test('hidden desktop and browser messages never create OS toasts or ask for notification permission', async () => {
    let notifications = 0, prompts = 0;
    const attention = [];
    class Notification {
        static permission = 'granted';
        static async requestPermission() { prompts++; return 'granted'; }
        constructor() { notifications++; }
    }
    const context = { Notification, window: { Notification, imDesktop: {
        notifyIncomingMessage: (...args) => attention.push(args)
    } }, document: { visibilityState: 'hidden' }, uni: { setStorageSync() {} } };
    const source = fs.readFileSync(path.resolve(__dirname, '../../frontend/chat/utils/notifications.js'), 'utf8')
        .replaceAll('export ', '') + '\n({notifyIncomingMessage,notifyIncomingFriendRequest,ensureNotificationPermission})';
    const api = vm.runInNewContext(source, context);
    await api.notifyIncomingMessage({ shouldNotify: true, senderName: 'DK', content: 'New message', type: 1 });
    assert.equal(attention.length, 1);
    await api.notifyIncomingMessage({ shouldNotify: false, senderName: 'Muted', content: 'Silent' });
    await api.notifyIncomingFriendRequest({ isNewRequest: true });
    assert.equal(attention.length, 2);
    assert.equal(await api.ensureNotificationPermission(), false);
    delete context.window.imDesktop;
    for (const permission of ['granted', 'denied', 'default']) {
        Notification.permission = permission;
        await api.notifyIncomingMessage({ shouldNotify: true, senderName: 'Web', content: 'Browser message' });
    }
    assert.equal(notifications, 0);
    assert.equal(prompts, 0);
});
